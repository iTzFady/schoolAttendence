using System.Globalization;
using System.Text.Json;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record ImportMappingDto(
    Guid ClassId, string FullNameColumn, string? BirthDateColumn = null, string? GenderColumn = null,
    string? GuardianNameColumn = null, string? GuardianPhoneColumn = null, string? GuardianRelationColumn = null,
    string? FamilyNameColumn = null, string? AddressColumn = null, string? AreaColumn = null, string? BuildingNameColumn = null,
    string? NotesColumn = null, double? Lat = null, double? Lng = null);
public record ImportJobDto(Guid Id, string FileName, ImportStatus Status, int TotalRows, List<string> Columns, string? MappingJson,
    string? SummaryJson, DateTime CreatedAt);
public record ImportSummary(int Total, int Created, int Skipped, int BuildingsCreated, int HouseholdsCreated, List<ImportRowError> Errors);
public record ImportRowError(int Row, string Message);

/// <summary>Excel import of children. Step 1: upload the sheet and read its headers. Step 2: map columns and create the rows.</summary>
public class ImportService(IAppDbContext db, ICurrentUser user, ChildAccess access, IFileStorage storage, ISpreadsheetReader sheets,
    ChildService children, Audit audit)
{
    private const long MaxBytes = 5 * 1024 * 1024;
    // Stored JSON is read by the app after a round-trip through the API, so it follows the same camelCase contract.
    private static readonly JsonSerializerOptions JsonOut = new(JsonSerializerDefaults.Web);

    public async Task<ImportJobDto> UploadAsync(string fileName, byte[] content, CancellationToken ct)
    {
        access.RequireAdmin();
        if (content.Length == 0) throw AppException.Invalid("The file is empty");
        if (content.Length > MaxBytes) throw AppException.Invalid("The file is larger than 5 MB");
        var safeName = Path.GetFileName(fileName ?? "children.xlsx");
        if (!string.Equals(Path.GetExtension(safeName), ".xlsx", StringComparison.OrdinalIgnoreCase)) throw AppException.Invalid("Upload an .xlsx file");

        var sheet = sheets.Read(content) ?? throw AppException.Invalid("The Excel file could not be read");
        if (sheet.Headers.Count == 0) throw AppException.Invalid("The first row must contain column titles");
        if (sheet.Rows.Count == 0) throw AppException.Invalid("The sheet has no data rows");

        var job = new ImportJob
        {
            UserId = user.UserId,
            FileName = safeName,
            TotalRows = sheet.Rows.Count,
            Status = ImportStatus.Uploaded,
            FileKey = $"schools/{user.SchoolId}/imports/{Guid.NewGuid():N}.xlsx"
        };
        await storage.PutAsync(job.FileKey, content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ct);
        db.Set<ImportJob>().Add(job);
        audit.Record("UploadImport", nameof(ImportJob), job.Id, new { safeName, rows = sheet.Rows.Count });
        await db.SaveChangesAsync(ct);
        return ToDto(job, sheet.Headers);
    }

    public async Task<Paged<ImportJobDto>> ListAsync(int page, int pageSize, CancellationToken ct)
    {
        access.RequireAdmin();
        var query = db.Set<ImportJob>().OrderByDescending(x => x.CreatedAt);
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await query.Skip(skip).Take(size).ToListAsync(ct);
        var items = new List<ImportJobDto>();
        foreach (var row in rows) items.Add(ToDto(row, ReadHeaders(await storage.GetAsync(row.FileKey, ct))));
        return new Paged<ImportJobDto>(items, total);
    }

    public async Task<ImportJobDto> GetAsync(Guid id, CancellationToken ct)
    {
        access.RequireAdmin();
        var job = await db.Set<ImportJob>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Import");
        return ToDto(job, ReadHeaders(await storage.GetAsync(job.FileKey, ct)));
    }

    public async Task<ImportJobDto> MapAsync(Guid id, ImportMappingDto mapping, CancellationToken ct)
    {
        access.RequireAdmin();
        var job = await db.Set<ImportJob>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Import");
        if (job.Status is ImportStatus.Completed) throw AppException.Conflict("already_completed", "This import already finished");
        var bytes = await storage.GetAsync(job.FileKey, ct) ?? throw AppException.NotFound("Import file");
        if (string.IsNullOrWhiteSpace(mapping.FullNameColumn)) throw AppException.Invalid("Choose the column that holds the child's name");
        var sheet = sheets.Read(bytes) ?? throw AppException.Invalid("The Excel file could not be read");
        if (!sheet.Headers.Contains(mapping.FullNameColumn)) throw AppException.Invalid("Name column was not found in the sheet");
        await access.EnsureClassAccessAsync(mapping.ClassId, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == mapping.ClassId, ct);

        Guid? buildingId = null;
        var buildingsCreated = 0; var householdsCreated = 0;
        var created = 0; var skipped = 0; var errors = new List<ImportRowError>();
        var jobId = job.Id; var totalRows = job.TotalRows;

        foreach (var row in sheet.Rows)
        {
            ct.ThrowIfCancellationRequested();
            string Cell(string? column) => !string.IsNullOrWhiteSpace(column) && row.Cells.TryGetValue(column, out var v) ? v.Trim() : "";
            var name = Cell(mapping.FullNameColumn);
            if (name.Length == 0) { skipped++; continue; }
            try
            {
                if (buildingId is null)
                {
                    var bName = Cell(mapping.BuildingNameColumn); var bAddress = Cell(mapping.AddressColumn); var bArea = Cell(mapping.AreaColumn);
                    var existing = await db.Set<Building>().FirstOrDefaultAsync(x =>
                        x.Name == (bName == "" ? null : bName) && x.AddressLine == (bAddress == "" ? null : bAddress) && x.Area == (bArea == "" ? null : bArea), ct);
                    if (existing is null)
                    {
                        var hasPin = mapping.Lat is double && mapping.Lng is double;
                        var createdBuilding = new Building
                        {
                            Name = bName == "" ? null : bName,
                            AddressLine = bAddress == "" ? null : bAddress,
                            Area = bArea == "" ? null : bArea,
                            Location = hasPin ? Geo.Make(mapping.Lat!.Value, mapping.Lng!.Value) : null,
                            LocationSource = hasPin ? LocationSource.ManualPin : LocationSource.None,
                            LocationCapturedAt = hasPin ? DateTime.UtcNow : null,
                            LocationCapturedBy = hasPin ? user.UserId : null
                        };
                        db.Set<Building>().Add(createdBuilding);
                        await db.SaveChangesAsync(ct);
                        buildingsCreated++;
                        buildingId = createdBuilding.Id;
                    }
                    else buildingId = existing.Id;
                }

                var gender = Cell(mapping.GenderColumn).ToLowerInvariant() switch
                {
                    "male" or "m" or "ذكر" or "ولد" => Gender.Male,
                    "female" or "f" or "أنثى" or "انثى" or "بنت" => Gender.Female,
                    _ => Gender.Unknown
                };
                DateOnly? birth = null;
                var birthText = Cell(mapping.BirthDateColumn);
                if (birthText != "")
                {
                    if (DateTime.TryParse(birthText, CultureInfo.InvariantCulture, DateTimeStyles.None, out var dt)) birth = DateOnly.FromDateTime(dt);
                    else if (DateOnly.TryParseExact(birthText, ["yyyy-MM-dd", "dd/MM/yyyy", "d/M/yyyy"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) birth = d;
                }
                var guardianName = Cell(mapping.GuardianNameColumn);
                var phone = Cell(mapping.GuardianPhoneColumn);
                var guardians = guardianName == "" ? null : new List<GuardianInput>
                {
                    new(guardianName, Cell(mapping.GuardianRelationColumn) is { Length: > 0 } rel ? rel : "ولي الأمر", phone, phone, true)
                };
                var familyName = Cell(mapping.FamilyNameColumn);
                var notes = Cell(mapping.NotesColumn);
                var dto = new CreateChildDto(null, name, null, gender, birth, klass.Id, null,
                    new NewHouseholdDto(buildingId, null, familyName == "" ? null : familyName, null, null, phone == "" ? null : phone, notes == "" ? null : notes),
                    guardians, notes == "" ? null : notes);
                await children.CreateAsync(dto, ct);
                created++;
                householdsCreated++;
            }
            catch (AppException ex)
            {
                db.DiscardChanges();
                skipped++;
                errors.Add(new ImportRowError(row.RowNumber, ex.Message));
            }
            catch (Exception)
            {
                db.DiscardChanges();
                skipped++;
                errors.Add(new ImportRowError(row.RowNumber, "The row could not be imported"));
            }
        }

        // Every row saved on its own; re-load the job after the tracker was cleared for a failed row.
        job = await db.Set<ImportJob>().FirstAsync(x => x.Id == jobId, ct);
        job.MappingJson = JsonSerializer.Serialize(mapping, JsonOut);
        job.Status = ImportStatus.Completed;
        job.SummaryJson = JsonSerializer.Serialize(new ImportSummary(totalRows, created, skipped, buildingsCreated, householdsCreated, errors.Take(100).ToList()), JsonOut);
        audit.Record("CompleteImport", nameof(ImportJob), jobId, new { created, skipped });
        await db.SaveChangesAsync(ct);
        return ToDto(job, sheet.Headers);
    }

    private List<string> ReadHeaders(byte[]? bytes) => bytes is null ? [] : sheets.Read(bytes)?.Headers ?? [];

    private static ImportJobDto ToDto(ImportJob job, List<string> columns) =>
        new(job.Id, job.FileName, job.Status, job.TotalRows, columns, job.MappingJson, job.SummaryJson, job.CreatedAt);
}
