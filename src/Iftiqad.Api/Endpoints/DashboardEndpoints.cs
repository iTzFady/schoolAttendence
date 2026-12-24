using System.Text.Json;
using Iftiqad.Api.Infrastructure;
using Iftiqad.Application;
using Iftiqad.Infrastructure.Services;
using Microsoft.Extensions.Primitives;

namespace Iftiqad.Api.Endpoints;

public static class DashboardEndpoints
{
    public static void MapDashboardAndReports(this RouteGroupBuilder g)
    {
        g.MapGet("/dashboard", (DashboardService s, CancellationToken ct) => s.OverviewAsync(ct));

        // ----- school profile & settings -----
        g.MapGet("/school", (SchoolService s, CancellationToken ct) => s.GetAsync(ct));
        g.MapPut("/school", (UpdateSchoolDto d, SchoolService s, CancellationToken ct) => s.UpdateAsync(d, ct));
        g.MapGet("/school/export", async (SchoolService s, CancellationToken ct) =>
        {
            var data = await s.ExportAsync(ct);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(data, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = false });
            return Results.File(bytes, "application/json", $"school-export-{DateTime.UtcNow:yyyyMMdd-HHmm}.json");
        });

        // ----- reports (PDF / Excel) -----
        g.MapGet("/reports/attendance", async (Guid classId, DateOnly from, DateOnly to, string? format, ReportsService s, IReportExporter exporter, CancellationToken ct) =>
        {
            var (name, doc) = await s.AttendanceAsync(classId, from, to, ct);
            return File(exporter, doc, name, format);
        });
        g.MapGet("/reports/roster", async (Guid classId, string? format, ReportsService s, IReportExporter exporter, CancellationToken ct) =>
        {
            var (name, doc) = await s.RosterAsync(classId, ct);
            return File(exporter, doc, name, format);
        });
        g.MapGet("/reports/follow-up", async (string? format, ReportsService s, IReportExporter exporter, CancellationToken ct) =>
        {
            var (name, doc) = await s.FollowUpAsync(ct);
            return File(exporter, doc, name, format);
        });
        g.MapGet("/reports/child/{id:guid}", async (Guid id, string? format, ReportsService s, IReportExporter exporter, CancellationToken ct) =>
        {
            var (name, doc) = await s.ChildAsync(id, ct);
            return File(exporter, doc, name, format);
        });

        // ----- Excel import of children -----
        g.MapPost("/imports/children", async (HttpContext ctx, ImportService s, CancellationToken ct) =>
        {
            if (!ctx.Request.HasFormContentType) return Problems.Result(400, "file_required", "Upload the .xlsx file as multipart/form-data in the field 'file'");
            var form = await ctx.Request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null) return Problems.Result(400, "file_required", "Choose an .xlsx file");
            if (file.Length > 5 * 1024 * 1024) return Problems.Result(400, "file_too_large", "The file is larger than 5 MB");
            using var buffer = new MemoryStream();
            await using (var input = file.OpenReadStream()) await input.CopyToAsync(buffer, ct);
            return Results.Ok(await s.UploadAsync(file.FileName, buffer.ToArray(), ct));
        });
        g.MapGet("/imports", (int? page, int? pageSize, ImportService s, CancellationToken ct) => s.ListAsync(page ?? 1, pageSize ?? 20, ct));
        g.MapGet("/imports/{id:guid}", (Guid id, ImportService s, CancellationToken ct) => s.GetAsync(id, ct));
        g.MapPost("/imports/{id:guid}/map", (Guid id, ImportMappingDto d, ImportService s, CancellationToken ct) => s.MapAsync(id, d, ct));
    }

    private static IResult File(IReportExporter exporter, ReportDocument doc, string name, string? format)
    {
        var safe = new string(name.Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' or ' ' ? ch : '-').ToArray()).Trim();
        if (safe.Length == 0) safe = "report";
        if (string.Equals(format, "xlsx", StringComparison.OrdinalIgnoreCase) || string.Equals(format, "excel", StringComparison.OrdinalIgnoreCase))
            return Results.File(exporter.ToXlsx(doc), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", safe + ".xlsx");
        return Results.File(exporter.ToPdf(doc), "application/pdf", safe + ".pdf");
    }
}

/// <summary>
/// Local storage provider: upload/download through time-limited HMAC-signed URLs. Anonymous by design (the signature is
/// the credential), exactly like a presigned S3 URL, so the mobile app talks to the same shape for both providers.
/// </summary>
public static class BlobEndpoints
{
    private static string Secret(IFileStorage storage, IConfiguration config) =>
        storage is LocalFileStorage local ? local.SigningKey : config["Storage:SigningKey"] ?? config["Jwt:Key"] ?? "iftiqad-dev-blob-key";

    public static void MapBlobs(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/v1/blob/{**key}", async (string key, string op, long exp, string sig, IFileStorage storage, IConfiguration config, CancellationToken ct) =>
        {
            if (op != "get" || !BlobSignatures.Verify(Secret(storage, config), "get", key, exp, sig))
                return Problems.Result(403, "invalid_signature", "This link is invalid or has expired");
            var bytes = await storage.GetAsync(key, ct);
            if (bytes is null) return Problems.Result(404, "not_found", "File not found");
            var mime = Path.GetExtension(key).ToLowerInvariant() switch
            {
                ".png" => "image/png",
                ".webp" => "image/webp",
                ".heic" => "image/heic",
                ".xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                _ => "image/jpeg"
            };
            return Results.File(bytes, mime);
        }).AllowAnonymous();

        app.MapPut("/api/v1/blob/{**key}", async (string key, string op, long exp, string sig, HttpContext ctx, IFileStorage storage,
            IConfiguration config, CancellationToken ct) =>
        {
            if (op != "put" || !BlobSignatures.Verify(Secret(storage, config), "put", key, exp, sig))
                return Problems.Result(403, "invalid_signature", "This link is invalid or has expired");
            var contentType = ctx.Request.ContentType ?? "image/jpeg";
            if (!contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
                return Problems.Result(400, "invalid_type", "Only images can be uploaded here");
            const int maxBytes = 12 * 1024 * 1024;
            if (ctx.Request.ContentLength > maxBytes) return Problems.Result(413, "too_large", "The photo is larger than 12 MB");
            using var buffer = new MemoryStream();
            var chunk = new byte[81920];
            int read;
            while ((read = await ctx.Request.Body.ReadAsync(chunk, ct)) > 0)
            {
                if (buffer.Length + read > maxBytes) return Problems.Result(413, "too_large", "The photo is larger than 12 MB");
                buffer.Write(chunk, 0, read);
            }
            if (buffer.Length == 0) return Problems.Result(400, "empty", "The uploaded file is empty");
            await storage.PutAsync(key, buffer.ToArray(), contentType, ct);
            return Results.NoContent();
        }).AllowAnonymous();
    }
}
