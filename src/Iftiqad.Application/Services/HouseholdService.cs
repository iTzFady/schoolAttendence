using System.Text.Json;
using System.Text.RegularExpressions;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record HouseholdDto(Guid Id, Guid BuildingId, string? BuildingName, string? AddressLine, string? Area, string? City, double? Lat, double? Lng,
    LocationSource LocationSource, string? EntranceNotes, string? FamilyName, string? UnitLabel, string? Floor, string? Notes, string? PrimaryPhone,
    string? CustomDataJson, uint RowVersion, List<GuardianDto> Guardians, List<HouseholdChildDto> Children);
public record HouseholdChildDto(Guid Id, string FullName, string? PhotoKey, string? PhotoUrl, ChildStatus Status, Guid? ClassId, string? ClassName, bool IsAccessible);
public record UpdateHouseholdDto(string? FamilyName, string? UnitLabel, string? Floor, string? Notes, string? PrimaryPhone, uint? RowVersion, string? CustomDataJson = null);
public record MergeHouseholdsResult(Guid TargetHouseholdId, int MovedChildren, int MovedGuardians, int MovedVisits, int MovedAssignments);
public record CustomFieldDto(Guid Id, CustomFieldEntity Entity, string Key, string LabelAr, string LabelEn, CustomFieldType Type, List<string>? Options, bool IsRequired, int SortOrder);
public record SaveCustomFieldDto(CustomFieldEntity Entity, string Key, string LabelAr, string LabelEn, CustomFieldType Type, List<string>? Options, bool IsRequired, int SortOrder);

public partial class HouseholdService(IAppDbContext db, ICurrentUser user, ChildAccess access, IFileStorage storage, Audit audit, IJobs jobs)
{
    [GeneratedRegex("^[a-z][a-z0-9_]{1,40}$")]
    private static partial Regex KeyPattern();

    public async Task EnsureHouseholdAccessAsync(Guid householdId, CancellationToken ct)
    {
        if (!await db.Set<Household>().AnyAsync(x => x.Id == householdId, ct)) throw AppException.NotFound("Household");
        if (user.IsSchoolAdmin) return;
        var hasChild = await (from c in access.Accessible() where c.HouseholdId == householdId select c.Id).AnyAsync(ct);
        var hasAnyChild = await db.Set<Child>().AnyAsync(x => x.HouseholdId == householdId, ct);
        if (!hasChild && hasAnyChild) throw AppException.Forbidden("None of the children in this household are yours");
    }

    public async Task<HouseholdDto> GetAsync(Guid id, CancellationToken ct)
    {
        await EnsureHouseholdAccessAsync(id, ct);
        var row = await (from h in db.Set<Household>().Where(x => x.Id == id)
                         join b in db.Set<Building>() on h.BuildingId equals b.Id
                         select new { h, b }).FirstAsync(ct);
        var guardians = await db.Set<Guardian>().Where(x => x.HouseholdId == id).OrderByDescending(x => x.IsPrimary).ThenBy(x => x.FullName)
            .Select(x => new GuardianDto(x.Id, x.FullName, x.Relation, x.Phone, x.Whatsapp, x.IsPrimary)).ToListAsync(ct);
        var kids = await (from c in db.Set<Child>().Where(x => x.HouseholdId == id)
                          from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in db.Set<SchoolClass>().Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          orderby c.FullName
                          select new { c, ClassId = k == null ? (Guid?)null : k.Id, ClassName = k == null ? null : k.Name }).ToListAsync(ct);
        var accessible = (await access.Accessible().Where(x => x.HouseholdId == id).Select(x => x.Id).ToListAsync(ct)).ToHashSet();
        var children = kids.Select(x => new HouseholdChildDto(x.c.Id, x.c.FullName, x.c.PhotoKey,
            string.IsNullOrEmpty(x.c.PhotoKey) ? null : storage.DownloadUrl(x.c.PhotoKey, TimeSpan.FromMinutes(30)),
            x.c.Status, x.ClassId, x.ClassName, accessible.Contains(x.c.Id))).ToList();
        var hh = row.h; var bb = row.b;
        return new HouseholdDto(hh.Id, bb.Id, bb.Name, bb.AddressLine, bb.Area, bb.City, bb.Location?.Y, bb.Location?.X, bb.LocationSource, bb.EntranceNotes,
            hh.FamilyName, hh.UnitLabel, hh.Floor, hh.Notes, hh.PrimaryPhone, hh.CustomDataJson, hh.RowVersion, guardians, children);
    }

    public async Task<HouseholdDto> UpdateAsync(Guid id, UpdateHouseholdDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureHouseholdAccessAsync(id, ct);
        var h = await db.Set<Household>().FirstAsync(x => x.Id == id, ct);
        if (dto.RowVersion is uint expected && expected != h.RowVersion)
            throw AppException.Conflict("stale_version", "This household was changed by someone else", ConflictCopy(h, 0));
        h.FamilyName = dto.FamilyName; h.UnitLabel = dto.UnitLabel; h.Floor = dto.Floor; h.Notes = dto.Notes;
        h.PrimaryPhone = string.IsNullOrWhiteSpace(dto.PrimaryPhone) ? null : dto.PrimaryPhone.Trim();
        if (dto.CustomDataJson is not null) h.CustomDataJson = dto.CustomDataJson;
        audit.Record("UpdateHousehold", nameof(Household), id);
        await db.SaveChangesAsync(ct);
        jobs.RefreshSuggestions(user.SchoolId);
        return await GetAsync(id, ct);
    }

    private static object ConflictCopy(Household h, int _) => new
    {
        h.Id,
        h.BuildingId,
        h.FamilyName,
        h.UnitLabel,
        h.Floor,
        h.Notes,
        h.PrimaryPhone,
        h.CustomDataJson,
        h.RowVersion
    };

    /// <summary>Admin: move everything from the duplicate household into the kept one and soft-delete the duplicate.</summary>
    public async Task<MergeHouseholdsResult> MergeAsync(Guid targetId, Guid sourceId, CancellationToken ct)
    {
        access.RequireAdmin();
        if (targetId == sourceId) throw AppException.Invalid("Choose two different households");
        var pair = await db.Set<Household>().Where(x => x.Id == targetId || x.Id == sourceId).ToListAsync(ct);
        var target = pair.FirstOrDefault(x => x.Id == targetId) ?? throw AppException.NotFound("Target household");
        var source = pair.FirstOrDefault(x => x.Id == sourceId) ?? throw AppException.NotFound("Source household");

        var children = await db.Set<Child>().Where(x => x.HouseholdId == sourceId).ToListAsync(ct);
        foreach (var c in children) c.HouseholdId = targetId;

        var targetGuardians = await db.Set<Guardian>().Where(x => x.HouseholdId == targetId).ToListAsync(ct);
        var sourceGuardians = await db.Set<Guardian>().Where(x => x.HouseholdId == sourceId).ToListAsync(ct);
        var movedGuardians = 0;
        foreach (var g in sourceGuardians)
        {
            var duplicate = targetGuardians.Any(t => Phones.Normalize(t.Phone) == Phones.Normalize(g.Phone) && Phones.Normalize(g.Phone) != ""
                                                     && t.FullName.Trim() == g.FullName.Trim());
            if (duplicate) { db.Set<Guardian>().Remove(g); continue; }
            g.HouseholdId = targetId; movedGuardians++;
        }

        var visits = await db.Set<Visit>().Where(x => x.HouseholdId == sourceId).ToListAsync(ct);
        foreach (var v in visits) v.HouseholdId = targetId;
        var assignments = await db.Set<VisitAssignment>().Where(x => x.HouseholdId == sourceId).ToListAsync(ct);
        foreach (var a in assignments) a.HouseholdId = targetId;

        if (string.IsNullOrWhiteSpace(target.PrimaryPhone)) target.PrimaryPhone = source.PrimaryPhone;
        db.Set<Household>().Remove(source);
        audit.Record("MergeHousehold", nameof(Household), targetId, new { sourceId, children = children.Count, guardians = movedGuardians, visits = visits.Count });
        await db.SaveChangesAsync(ct);
        return new MergeHouseholdsResult(targetId, children.Count, movedGuardians, visits.Count, assignments.Count);
    }

    // ---------- guardians ----------
    public async Task<List<GuardianDto>> GuardiansAsync(Guid householdId, CancellationToken ct)
    {
        await EnsureHouseholdAccessAsync(householdId, ct);
        return await db.Set<Guardian>().Where(x => x.HouseholdId == householdId).OrderByDescending(x => x.IsPrimary).ThenBy(x => x.FullName)
            .Select(x => new GuardianDto(x.Id, x.FullName, x.Relation, x.Phone, x.Whatsapp, x.IsPrimary)).ToListAsync(ct);
    }

    public async Task<GuardianDto> AddGuardianAsync(Guid householdId, GuardianInput input, CancellationToken ct)
    {
        access.RequireWriter();
        await EnsureHouseholdAccessAsync(householdId, ct);
        ValidateGuardian(input);
        if (input.IsPrimary)
            foreach (var g in await db.Set<Guardian>().Where(x => x.HouseholdId == householdId && x.IsPrimary).ToListAsync(ct)) g.IsPrimary = false;
        var guardian = new Guardian
        {
            HouseholdId = householdId,
            FullName = input.FullName.Trim(),
            Relation = input.Relation?.Trim() ?? "",
            Phone = Clean(input.Phone),
            Whatsapp = Clean(input.Whatsapp),
            IsPrimary = input.IsPrimary
        };
        db.Set<Guardian>().Add(guardian);
        audit.Record("AddGuardian", nameof(Guardian), guardian.Id, new { householdId });
        await db.SaveChangesAsync(ct);
        jobs.RefreshSuggestions(user.SchoolId);
        return new GuardianDto(guardian.Id, guardian.FullName, guardian.Relation, guardian.Phone, guardian.Whatsapp, guardian.IsPrimary);
    }

    public async Task<GuardianDto> UpdateGuardianAsync(Guid id, GuardianInput input, CancellationToken ct)
    {
        access.RequireWriter();
        var guardian = await db.Set<Guardian>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Guardian");
        await EnsureHouseholdAccessAsync(guardian.HouseholdId, ct);
        ValidateGuardian(input);
        if (input.IsPrimary)
            foreach (var g in await db.Set<Guardian>().Where(x => x.HouseholdId == guardian.HouseholdId && x.IsPrimary && x.Id != id).ToListAsync(ct)) g.IsPrimary = false;
        guardian.FullName = input.FullName.Trim(); guardian.Relation = input.Relation?.Trim() ?? "";
        guardian.Phone = Clean(input.Phone); guardian.Whatsapp = Clean(input.Whatsapp); guardian.IsPrimary = input.IsPrimary;
        audit.Record("UpdateGuardian", nameof(Guardian), id);
        await db.SaveChangesAsync(ct);
        jobs.RefreshSuggestions(user.SchoolId);
        return new GuardianDto(guardian.Id, guardian.FullName, guardian.Relation, guardian.Phone, guardian.Whatsapp, guardian.IsPrimary);
    }

    public async Task DeleteGuardianAsync(Guid id, CancellationToken ct)
    {
        access.RequireWriter();
        var guardian = await db.Set<Guardian>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Guardian");
        await EnsureHouseholdAccessAsync(guardian.HouseholdId, ct);
        db.Set<Guardian>().Remove(guardian);
        audit.Record("DeleteGuardian", nameof(Guardian), id);
        await db.SaveChangesAsync(ct);
    }

    private static void ValidateGuardian(GuardianInput input)
    {
        if (string.IsNullOrWhiteSpace(input.FullName)) throw AppException.Invalid("Guardian name is required");
    }

    private static string? Clean(string? value) => Phones.Clean(value);

    // ---------- custom fields ----------
    public async Task<List<CustomFieldDto>> CustomFieldsAsync(CancellationToken ct) =>
        (await db.Set<CustomFieldDefinition>().OrderBy(x => x.Entity).ThenBy(x => x.SortOrder).ToListAsync(ct)).Select(ToDto).ToList();

    public async Task<CustomFieldDto> CreateCustomFieldAsync(SaveCustomFieldDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        var key = NormalizeKey(dto);
        if (await db.Set<CustomFieldDefinition>().AnyAsync(x => x.Entity == dto.Entity && x.Key == key, ct))
            throw AppException.Conflict("duplicate", "A field with this key already exists");
        var field = new CustomFieldDefinition();
        Apply(field, dto, key);
        db.Set<CustomFieldDefinition>().Add(field);
        await db.SaveChangesAsync(ct);
        return ToDto(field);
    }

    public async Task<CustomFieldDto> UpdateCustomFieldAsync(Guid id, SaveCustomFieldDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        var field = await db.Set<CustomFieldDefinition>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Custom field");
        var key = NormalizeKey(dto);
        if (await db.Set<CustomFieldDefinition>().AnyAsync(x => x.Entity == dto.Entity && x.Key == key && x.Id != id, ct))
            throw AppException.Conflict("duplicate", "A field with this key already exists");
        Apply(field, dto, key);
        await db.SaveChangesAsync(ct);
        return ToDto(field);
    }

    public async Task DeleteCustomFieldAsync(Guid id, CancellationToken ct)
    {
        access.RequireAdmin();
        var field = await db.Set<CustomFieldDefinition>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Custom field");
        db.Set<CustomFieldDefinition>().Remove(field);
        await db.SaveChangesAsync(ct);
    }

    private static string NormalizeKey(SaveCustomFieldDto dto)
    {
        var key = (dto.Key ?? "").Trim().ToLowerInvariant();
        if (!KeyPattern().IsMatch(key)) throw AppException.Invalid("Key must start with a letter and use lowercase letters, digits and underscores (2-41 chars)");
        if (string.IsNullOrWhiteSpace(dto.LabelAr) && string.IsNullOrWhiteSpace(dto.LabelEn)) throw AppException.Invalid("A label is required");
        if (dto.Type == CustomFieldType.Dropdown && (dto.Options is null || dto.Options.Count == 0)) throw AppException.Invalid("Dropdown fields need options");
        return key;
    }

    private static void Apply(CustomFieldDefinition field, SaveCustomFieldDto dto, string key)
    {
        field.Entity = dto.Entity; field.Key = key; field.LabelAr = (dto.LabelAr ?? "").Trim(); field.LabelEn = (dto.LabelEn ?? "").Trim();
        field.Type = dto.Type; field.OptionsJson = dto.Options is { Count: > 0 } ? JsonSerializer.Serialize(dto.Options) : null;
        field.IsRequired = dto.IsRequired; field.SortOrder = dto.SortOrder;
    }

    private static CustomFieldDto ToDto(CustomFieldDefinition x) => new(x.Id, x.Entity, x.Key, x.LabelAr, x.LabelEn, x.Type,
        string.IsNullOrEmpty(x.OptionsJson) ? null : JsonSerializer.Deserialize<List<string>>(x.OptionsJson), x.IsRequired, x.SortOrder);
}
