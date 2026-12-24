using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public interface ITenantContext { Guid? SchoolId { get; } }

public class TenantContext : ITenantContext { public Guid? SchoolId { get; set; } }

public interface ICurrentUser
{
    Guid UserId { get; }
    Guid SchoolId { get; }   // Guid.Empty when no school was selected
    Role Role { get; }
    bool IsSchoolAdmin { get; }
    string? IpAddress { get; }
    string? Device { get; }
}

public interface IAppDbContext
{
    DbSet<T> Set<T>() where T : class;
    /// <summary>Same school only, but soft-deleted rows included (used by sync and by "revive" logic).</summary>
    IQueryable<T> IncludingDeleted<T>() where T : TenantEntity;
    Task<int> SaveChangesAsync(CancellationToken ct = default);
    /// <summary>Forget every unsaved change (used when one item of a sync batch fails).</summary>
    void DiscardChanges();
}

public interface IJobs
{
    void RefreshStats(Guid schoolId, IReadOnlyCollection<Guid> childIds);
    void RefreshSuggestions(Guid schoolId);
}

public interface IFileStorage
{
    string UploadUrl(string key, string contentType, TimeSpan ttl);
    string DownloadUrl(string key, TimeSpan ttl);
    Task PutAsync(string key, byte[] content, string contentType, CancellationToken ct = default);
    Task<byte[]?> GetAsync(string key, CancellationToken ct = default);
    Task DeleteAsync(string key, CancellationToken ct = default);
}

public interface IPasswordService { string Hash(string password); bool Verify(string hash, string password); }
public interface ITokenService { string CreateAccessToken(User user, TimeSpan ttl); }
public interface IPushSender { Task SendAsync(IReadOnlyCollection<Guid> userIds, string title, string body, object? data = null); }

/// <summary>Generic report payload. The Infrastructure layer renders it as PDF or Excel.</summary>
public record ReportDocument(
    string Title,
    string Subtitle,
    IReadOnlyList<string> Columns,
    IReadOnlyList<IReadOnlyList<string>> Rows,
    IReadOnlyList<KeyValuePair<string, string>>? Summary = null,
    string SheetName = "Report",
    bool RightToLeft = true,
    string? Footer = null);

public interface IReportExporter
{
    byte[] ToPdf(ReportDocument document);
    byte[] ToXlsx(ReportDocument document);
}

/// <summary>First worksheet of an .xlsx file, keyed by header text. Implemented with ClosedXML in Infrastructure.</summary>
public record SpreadsheetRow(int RowNumber, Dictionary<string, string> Cells);
public record SpreadsheetSheet(List<string> Headers, List<SpreadsheetRow> Rows);
public interface ISpreadsheetReader
{
    /// <summary>Returns null when the bytes are not a readable workbook.</summary>
    SpreadsheetSheet? Read(byte[] content);
}

public class AppException(int status, string code, string message, object? errorData = null) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
    public object? ErrorData { get; } = errorData;

    public static AppException NotFound(string what) => new(404, "not_found", $"{what} not found");
    public static AppException Forbidden(string message = "You do not have access to this") => new(403, "forbidden", message);
    public static AppException Invalid(string message) => new(400, "invalid", message);
    public static AppException Conflict(string code, string message, object? data = null) => new(409, code, message, data);
}

public record Paged<T>(List<T> Items, int Total);

public static class Geo
{
    public static NetTopologySuite.Geometries.Point Make(double lat, double lng) =>
        new(lng, lat) { SRID = 4326 };

    public static double Meters(double lat1, double lng1, double lat2, double lng2)
    {
        const double r = 6371000;
        double ToRad(double d) => d * Math.PI / 180;
        var dLat = ToRad(lat2 - lat1);
        var dLng = ToRad(lng2 - lng1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(ToRad(lat1)) * Math.Cos(ToRad(lat2)) * Math.Sin(dLng / 2) * Math.Sin(dLng / 2);
        return 2 * r * Math.Asin(Math.Sqrt(a));
    }
}

public static class Phones
{
    /// <summary>Digits only (plus a leading + if present), so "0122 345 6789" and "01223456789" compare equal.</summary>
    public static string Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        var digits = new string(raw.Where(char.IsDigit).ToArray());
        return raw.TrimStart().StartsWith('+') ? "+" + digits : digits;
    }

    /// <summary>Normalised phone, or null when nothing usable was given. Used whenever a phone is stored.</summary>
    public static string? Clean(string? raw)
    {
        var value = Normalize(raw);
        return value.Length == 0 ? null : value;
    }
}

public static class Paging
{
    public static (int Page, int Size, int Skip) Normalize(int page, int pageSize, int max = 200)
    {
        var p = Math.Max(page, 1);
        var s = Math.Clamp(pageSize <= 0 ? 50 : pageSize, 1, max);
        return (p, s, (p - 1) * s);
    }
}

/// <summary>
/// When the set of rows a user may see shrinks (class change, staff change, expired grant) a phone cannot learn about
/// it from an incremental pull, so we bump SyncResetAt and the next pull asks the phone to clear and re-pull.
/// </summary>
public static class SyncReset
{
    public static async Task BumpAsync(IAppDbContext db, Guid schoolId, IEnumerable<Guid> userIds, CancellationToken ct = default)
    {
        var ids = userIds.Where(x => x != Guid.Empty).Distinct().ToList();
        if (ids.Count == 0) return;
        var now = DateTime.UtcNow;
        foreach (var m in await db.Set<SchoolMembership>()
                     .Where(x => x.SchoolId == schoolId && ids.Contains(x.UserId)).ToListAsync(ct))
            m.SyncResetAt = now;
    }

    public static async Task BumpClassStaffAsync(IAppDbContext db, Guid schoolId, IEnumerable<Guid> classIds, CancellationToken ct = default)
    {
        var ids = classIds.Distinct().ToList();
        if (ids.Count == 0) return;
        var users = await db.Set<ClassStaff>().Where(x => ids.Contains(x.ClassId)).Select(x => x.UserId).ToListAsync(ct);
        await BumpAsync(db, schoolId, users, ct);
    }
}
