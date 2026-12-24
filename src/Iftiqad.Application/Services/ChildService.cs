using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record GuardianInput(string FullName, string Relation, string? Phone, string? Whatsapp, bool IsPrimary);
public record NewHouseholdDto(Guid? BuildingId, CreateBuildingDto? NewBuilding, string? FamilyName, string? UnitLabel, string? Floor, string? PrimaryPhone, string? Notes = null);
public record CreateChildDto(Guid? Id, string FullName, string? Nickname, Gender Gender, DateOnly? DateOfBirth, Guid ClassId,
    Guid? HouseholdId, NewHouseholdDto? NewHousehold, List<GuardianInput>? Guardians, string? Notes, string? CustomDataJson = null);
public record UpdateChildDto(string FullName, string? Nickname, Gender Gender, DateOnly? DateOfBirth, ChildStatus Status, string? Notes, uint? RowVersion, string? CustomDataJson = null);
public record AddChildToHouseholdDto(Guid? ExistingChildId, string? FullName, Gender Gender = Gender.Unknown, DateOnly? DateOfBirth = null, Guid? ClassId = null, string? Nickname = null, string? Notes = null);
public record ChildListItem(Guid Id, string FullName, string? PhotoKey, string? PhotoUrl, ChildStatus Status, Guid HouseholdId, Guid? ClassId, string? ClassName,
    Guid BuildingId, bool HasLocation, int ConsecutiveAbsences, double? AttendanceRate90d, DateTime? LastVisitAt, double? PriorityScore);
public record ChildLookupItem(Guid Id, string FullName, string? PhotoKey, string? PhotoUrl, Guid? ClassId, string? ClassName);
public record ChildStatsDto(int ConsecutiveAbsences, double AttendanceRate90d, DateTime? LastVisitAt, DateTime? LastContactAt, double PriorityScore, bool HighRisk, DateOnly? LastSessionDate, DateOnly? LastPresentDate);
public record GuardianDto(Guid Id, string FullName, string Relation, string? Phone, string? Whatsapp, bool IsPrimary);
public record HouseholdBrief(Guid Id, Guid BuildingId, string? BuildingName, string? AddressLine, string? Area, string? City, string? FamilyName, string? UnitLabel, string? Floor, string? Notes, string? PrimaryPhone, double? Lat, double? Lng, LocationSource LocationSource, uint RowVersion);
public record ChildDetail(Guid Id, string FullName, string? Nickname, Gender Gender, DateOnly? DateOfBirth, string? PhotoKey, string? PhotoUrl,
    ChildStatus Status, string? Notes, string? CustomDataJson, uint RowVersion, Guid? ClassId, string? ClassName, HouseholdBrief Household, List<GuardianDto> Guardians, ChildStatsDto? Stats);
public record ChildQuery(Guid? ClassId, ChildStatus? Status, string? Q, bool? NeedsPinning, bool? HasLocation, bool? NeedsVisit, int Page = 1, int PageSize = 50);
public record PhotoUploadUrl(string UploadUrl, string PhotoKey);

public class ChildService(IAppDbContext db, ICurrentUser user, ChildAccess access, BuildingService buildings, Audit audit, IFileStorage storage, IJobs jobs)
{
    private static readonly TimeSpan UrlTtl = TimeSpan.FromMinutes(30);
    private string? Sign(string? key) => string.IsNullOrEmpty(key) ? null : storage.DownloadUrl(key, UrlTtl);

    public async Task<Paged<ChildListItem>> ListAsync(ChildQuery q, CancellationToken ct)
    {
        var enrollments = db.Set<ChildEnrollment>();
        var classes = db.Set<SchoolClass>();
        var stats = db.Set<ChildStats>();
        var query = access.Accessible().AsQueryable();
        if (q.Status is ChildStatus status) query = query.Where(x => x.Status == status);
        if (q.ClassId is Guid cid) query = query.Where(x => enrollments.Any(e => e.ChildId == x.Id && e.IsActive && e.ClassId == cid));
        if (!string.IsNullOrWhiteSpace(q.Q)) { var p = $"%{q.Q.Trim()}%"; query = query.Where(x => EF.Functions.ILike(x.FullName, p)); }
        if (q.NeedsPinning == true || q.HasLocation == false) query = query.Where(x => x.Household.Building.Location == null);
        else if (q.HasLocation == true) query = query.Where(x => x.Household.Building.Location != null);
        if (q.NeedsVisit == true)
        {
            var cutoff = DateTime.UtcNow.AddDays(-30);
            query = query.Where(x => !stats.Any(s => s.ChildId == x.Id && s.LastVisitAt != null && s.LastVisitAt > cutoff));
        }

        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(q.Page, q.PageSize);
        var rows = await (from c in query.OrderBy(x => x.FullName).Skip(skip).Take(size)
                          join h in db.Set<Household>() on c.HouseholdId equals h.Id
                          join b in db.Set<Building>() on h.BuildingId equals b.Id
                          from e in enrollments.Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in classes.Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          from s in stats.Where(x => x.ChildId == c.Id).DefaultIfEmpty()
                          select new
                          {
                              c,
                              HouseholdId = h.Id,
                              BuildingId = b.Id,
                              HasLocation = b.Location != null,
                              ClassId = k == null ? (Guid?)null : k.Id,
                              ClassName = k == null ? null : k.Name,
                              s
                          }).ToListAsync(ct);
        var items = rows.Select(x => new ChildListItem(x.c.Id, x.c.FullName, x.c.PhotoKey, Sign(x.c.PhotoKey), x.c.Status, x.HouseholdId,
            x.ClassId, x.ClassName, x.BuildingId, x.HasLocation, x.s?.ConsecutiveAbsences ?? 0, x.s?.AttendanceRate90d, x.s?.LastVisitAt, x.s?.PriorityScore)).ToList();
        return new Paged<ChildListItem>(items, total);
    }

    /// <summary>School-wide search with minimal fields. Used to find a sibling in another class.</summary>
    public async Task<List<ChildLookupItem>> LookupAsync(string q, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 1) return [];
        var pattern = $"%{q.Trim()}%";
        var rows = await (from c in db.Set<Child>().Where(x => x.Status == ChildStatus.Active && EF.Functions.ILike(x.FullName, pattern)).OrderBy(x => x.FullName).Take(25)
                          from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in db.Set<SchoolClass>().Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          select new { c.Id, c.FullName, c.PhotoKey, ClassId = k == null ? (Guid?)null : k.Id, ClassName = k == null ? null : k.Name }).ToListAsync(ct);
        return rows.Select(x => new ChildLookupItem(x.Id, x.FullName, x.PhotoKey, Sign(x.PhotoKey), x.ClassId, x.ClassName)).ToList();
    }

    public async Task<ChildDetail> GetAsync(Guid id, CancellationToken ct, bool auditView = true)
    {
        await access.EnsureChildAccessAsync(id, ct);
        var row = await (from c in db.Set<Child>().Where(x => x.Id == id)
                         join h in db.Set<Household>() on c.HouseholdId equals h.Id
                         join b in db.Set<Building>() on h.BuildingId equals b.Id
                         from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                         from k in db.Set<SchoolClass>().Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                         select new { c, h, b, ClassId = k == null ? (Guid?)null : k.Id, ClassName = k == null ? null : k.Name }).FirstAsync(ct);
        var guardians = await db.Set<Guardian>().Where(x => x.HouseholdId == row.h.Id).OrderByDescending(x => x.IsPrimary).ThenBy(x => x.FullName)
            .Select(x => new GuardianDto(x.Id, x.FullName, x.Relation, x.Phone, x.Whatsapp, x.IsPrimary)).ToListAsync(ct);
        var st = await db.Set<ChildStats>().FirstOrDefaultAsync(x => x.ChildId == id, ct);
        if (auditView)
        {
            audit.Record("ViewChild", nameof(Child), id);
            await db.SaveChangesAsync(ct);
        }
        var hb = row.h; var bb = row.b;
        var household = new HouseholdBrief(hb.Id, bb.Id, bb.Name, bb.AddressLine, bb.Area, bb.City, hb.FamilyName, hb.UnitLabel, hb.Floor, hb.Notes, hb.PrimaryPhone,
            bb.Location?.Y, bb.Location?.X, bb.LocationSource, hb.RowVersion);
        return new ChildDetail(row.c.Id, row.c.FullName, row.c.Nickname, row.c.Gender, row.c.DateOfBirth, row.c.PhotoKey, Sign(row.c.PhotoKey),
            row.c.Status, row.c.Notes, row.c.CustomDataJson, row.c.RowVersion, row.ClassId, row.ClassName, household, guardians,
            st is null ? null : new ChildStatsDto(st.ConsecutiveAbsences, st.AttendanceRate90d, st.LastVisitAt, st.LastContactAt, st.PriorityScore, st.HighRisk, st.LastSessionDate, st.LastPresentDate));
    }

    public async Task<ChildDetail> CreateAsync(CreateChildDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        if (string.IsNullOrWhiteSpace(dto.FullName)) throw AppException.Invalid("Name is required");
        if (dto.Id is Guid wanted && await db.Set<Child>().AnyAsync(x => x.Id == wanted, ct)) return await GetAsync(wanted, ct, auditView: false);
        await access.EnsureClassAccessAsync(dto.ClassId, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == dto.ClassId, ct);

        Guid householdId;
        if (dto.HouseholdId is Guid hid)
        {
            if (!await db.Set<Household>().AnyAsync(x => x.Id == hid, ct)) throw AppException.NotFound("Household");
            householdId = hid;
        }
        else
        {
            var nh = dto.NewHousehold ?? new NewHouseholdDto(null, new CreateBuildingDto(null, null, null, null, null, null, null, null), null, null, null, null);
            Guid buildingId;
            if (nh.BuildingId is Guid bid)
            {
                if (!await db.Set<Building>().AnyAsync(x => x.Id == bid, ct)) throw AppException.NotFound("Building");
                buildingId = bid;
            }
            else
            {
                var building = buildings.NewBuilding(nh.NewBuilding ?? new CreateBuildingDto(null, null, null, null, null, null, null, null));
                db.Set<Building>().Add(building);
                buildingId = building.Id;
            }
            var household = new Household { BuildingId = buildingId, FamilyName = nh.FamilyName, UnitLabel = nh.UnitLabel, Floor = nh.Floor, PrimaryPhone = nh.PrimaryPhone, Notes = nh.Notes };
            db.Set<Household>().Add(household);
            householdId = household.Id;
        }
        foreach (var g in dto.Guardians ?? [])
        {
            if (string.IsNullOrWhiteSpace(g.FullName)) continue;
            db.Set<Guardian>().Add(new Guardian
            {
                HouseholdId = householdId,
                FullName = g.FullName.Trim(),
                Relation = g.Relation ?? "",
                Phone = Phones.Clean(g.Phone),
                Whatsapp = Phones.Clean(g.Whatsapp),
                IsPrimary = g.IsPrimary
            });
        }

        var child = new Child
        {
            Id = dto.Id ?? Guid.NewGuid(),
            HouseholdId = householdId,
            FullName = dto.FullName.Trim(),
            Nickname = dto.Nickname,
            Gender = dto.Gender,
            DateOfBirth = dto.DateOfBirth,
            Notes = dto.Notes,
            CustomDataJson = dto.CustomDataJson
        };
        db.Set<Child>().Add(child);
        db.Set<ChildEnrollment>().Add(new ChildEnrollment
        {
            ChildId = child.Id,
            ClassId = klass.Id,
            AcademicYearId = klass.AcademicYearId,
            StartDate = DateOnly.FromDateTime(DateTime.UtcNow)
        });
        db.Set<ChildStats>().Add(new ChildStats { ChildId = child.Id });
        audit.Record("CreateChild", nameof(Child), child.Id);
        await db.SaveChangesAsync(ct);
        jobs.RefreshSuggestions(user.SchoolId);
        return await GetAsync(child.Id, ct, auditView: false);
    }

    public async Task<ChildDetail> UpdateAsync(Guid id, UpdateChildDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        await access.EnsureChildAccessAsync(id, ct);
        if (string.IsNullOrWhiteSpace(dto.FullName)) throw AppException.Invalid("Name is required");
        var child = await db.Set<Child>().FirstAsync(x => x.Id == id, ct);
        if (dto.RowVersion is uint expected && expected != child.RowVersion)
            throw AppException.Conflict("stale_version", "This child was changed by someone else", await ConflictCopyAsync(child, ct));
        child.FullName = dto.FullName.Trim(); child.Nickname = dto.Nickname; child.Gender = dto.Gender;
        child.DateOfBirth = dto.DateOfBirth; child.Status = dto.Status; child.Notes = dto.Notes;
        if (dto.CustomDataJson is not null) child.CustomDataJson = dto.CustomDataJson;
        audit.Record("UpdateChild", nameof(Child), id);
        await db.SaveChangesAsync(ct);
        return await GetAsync(id, ct, auditView: false);
    }

    public async Task<object> ConflictCopyAsync(Child child, CancellationToken ct)
    {
        var classRow = await (from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == child.Id && x.IsActive)
                              join k in db.Set<SchoolClass>() on e.ClassId equals k.Id
                              select new { k.Id, k.Name }).FirstOrDefaultAsync(ct);
        return new
        {
            child.Id,
            child.FullName,
            child.Nickname,
            child.Gender,
            child.DateOfBirth,
            child.Status,
            child.Notes,
            child.CustomDataJson,
            child.RowVersion,
            ClassId = classRow?.Id,
            ClassName = classRow?.Name
        };
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        access.RequireAdmin();
        var child = await db.Set<Child>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Child");
        db.Set<Child>().Remove(child); // soft delete; enrollments stay so the deletion still reaches the right phones
        audit.Record("DeleteChild", nameof(Child), id);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Unified timeline for a child: visits, season markings, contacts, attendance and notes.</summary>
    public async Task<List<TimelineItem>> TimelineAsync(Guid childId, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var items = new List<TimelineItem>();
        var userIds = new HashSet<Guid>();

        var visitRows = await (from vc in db.Set<VisitChild>().Where(x => x.ChildId == childId)
                               join v in db.Set<Visit>() on vc.VisitId equals v.Id
                               select new { v.Id, v.VisitedAt, v.Outcome, v.Notes, v.VisitedBy }).ToListAsync(ct);
        foreach (var v in visitRows)
        {
            userIds.Add(v.VisitedBy);
            items.Add(new TimelineItem(v.Id, "visit", v.VisitedAt, v.Outcome.ToString(), v.Notes, null, v.Id));
        }

        var seasonRows = await (from sv in db.Set<IftiqadSeasonVisit>().Where(x => x.ChildId == childId)
                                join s in db.Set<IftiqadSeason>() on sv.SeasonId equals s.Id
                                select new { sv.Id, sv.MarkedAt, sv.VisitId, sv.MarkedByUserId, SeasonName = s.Name, s.StartDate, s.EndDate }).ToListAsync(ct);
        foreach (var s in seasonRows)
        {
            userIds.Add(s.MarkedByUserId);
            items.Add(new TimelineItem(s.Id, "season_visited", s.MarkedAt, s.SeasonName, $"{s.StartDate:yyyy-MM-dd} → {s.EndDate:yyyy-MM-dd}", null, s.VisitId));
        }

        var contacts = await db.Set<ContactLog>().Where(x => x.ChildId == childId).ToListAsync(ct);
        foreach (var c in contacts)
        {
            userIds.Add(c.UserId);
            items.Add(new TimelineItem(c.Id, "contact", c.OccurredAt, c.Channel.ToString(), c.Note, null, c.Id));
        }

        var records = await (from r in db.Set<AttendanceRecord>().Where(x => x.ChildId == childId)
                             join s in db.Set<AttendanceSession>() on r.SessionId equals s.Id
                             orderby s.SessionDate descending
                             select new { r.Id, s.SessionDate, r.Status, r.Reason, r.Note, r.MarkedBy }).Take(60).ToListAsync(ct);
        foreach (var r in records)
        {
            userIds.Add(r.MarkedBy);
            var detail = string.Join(" · ", new[] { r.Reason, r.Note }.Where(x => !string.IsNullOrWhiteSpace(x)));
            items.Add(new TimelineItem(r.Id, "attendance", r.SessionDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), r.Status.ToString(), string.IsNullOrEmpty(detail) ? null : detail, null, r.Id));
        }

        var names = await db.Set<User>().AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
        return items.Select(i => i.Kind switch
            {
                "visit" => i with { ActorName = names.GetValueOrDefault(visitRows.First(v => v.Id == i.Id).VisitedBy) },
                "season_visited" => i with { ActorName = names.GetValueOrDefault(seasonRows.First(s => s.Id == i.Id).MarkedByUserId) },
                "contact" => i with { ActorName = names.GetValueOrDefault(contacts.First(c => c.Id == i.Id).UserId) },
                "attendance" => i with { ActorName = names.GetValueOrDefault(records.First(r => r.Id == i.Id).MarkedBy) },
                _ => i
            })
            .OrderByDescending(i => i.At).ToList();
    }

    public async Task<PhotoUploadUrl> PhotoUploadUrlAsync(Guid id, string contentType, CancellationToken ct)
    {
        access.RequireWriter();
        await access.EnsureChildAccessAsync(id, ct);
        var child = await db.Set<Child>().FirstAsync(x => x.Id == id, ct);
        var (ext, mime) = ImageTypes.Normalize(contentType);
        child.PhotoKey = $"schools/{user.SchoolId}/children/{id}/{Guid.NewGuid():N}.{ext}";
        audit.Record("UpdateChildPhoto", nameof(Child), id);
        await db.SaveChangesAsync(ct);
        return new PhotoUploadUrl(storage.UploadUrl(child.PhotoKey, mime, TimeSpan.FromMinutes(15)), child.PhotoKey);
    }

    public async Task MoveHouseholdAsync(Guid childId, Guid householdId, CancellationToken ct)
    {
        access.RequireWriter();
        await access.EnsureChildAccessAsync(childId, ct);
        if (!await db.Set<Household>().AnyAsync(x => x.Id == householdId, ct)) throw AppException.NotFound("Household");
        var child = await db.Set<Child>().FirstAsync(x => x.Id == childId, ct);
        child.HouseholdId = householdId;
        audit.Record("MoveHousehold", nameof(Child), childId, new { householdId });
        await db.SaveChangesAsync(ct);
    }

    public async Task MoveHouseholdToBuildingAsync(Guid householdId, Guid buildingId, CancellationToken ct)
    {
        access.RequireWriter();
        var household = await db.Set<Household>().FirstOrDefaultAsync(x => x.Id == householdId, ct) ?? throw AppException.NotFound("Household");
        await buildings.EnsureBuildingAccessAsync(buildingId, ct);
        household.BuildingId = buildingId;
        audit.Record("MoveBuilding", nameof(Household), householdId, new { buildingId });
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Adds a sibling to an existing household: either move an existing child in, or create a new child there.</summary>
    public async Task<ChildDetail> AddToHouseholdAsync(Guid householdId, AddChildToHouseholdDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        if (!await db.Set<Household>().AnyAsync(x => x.Id == householdId, ct)) throw AppException.NotFound("Household");
        if (dto.ExistingChildId is Guid existing)
        {
            await MoveHouseholdAsync(existing, householdId, ct);
            return await GetAsync(existing, ct, auditView: false);
        }
        if (string.IsNullOrWhiteSpace(dto.FullName)) throw AppException.Invalid("Name is required");
        if (dto.ClassId is not Guid classId) throw AppException.Invalid("Class is required");
        return await CreateAsync(new CreateChildDto(null, dto.FullName, dto.Nickname, dto.Gender, dto.DateOfBirth, classId, householdId, null, null, dto.Notes), ct);
    }

    public async Task ChangeClassAsync(Guid childId, Guid classId, CancellationToken ct)
    {
        access.RequireWriter();
        await access.EnsureChildAccessAsync(childId, ct);
        await access.EnsureClassAccessAsync(classId, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == classId, ct);
        var yearId = klass.AcademicYearId;
        var active = await db.Set<ChildEnrollment>().Where(x => x.ChildId == childId && x.IsActive).ToListAsync(ct);
        if (active.Count == 1 && active[0].ClassId == classId) return;
        var oldClassIds = active.Select(x => x.ClassId).ToList();
        foreach (var e in active) { e.IsActive = false; e.EndDate = DateOnly.FromDateTime(DateTime.UtcNow); }
        db.Set<ChildEnrollment>().Add(new ChildEnrollment
        {
            ChildId = childId,
            ClassId = classId,
            AcademicYearId = yearId,
            StartDate = DateOnly.FromDateTime(DateTime.UtcNow)
        });
        audit.Record("ChangeClass", nameof(Child), childId, new { from = oldClassIds, to = classId });
        await SyncReset.BumpClassStaffAsync(db, user.SchoolId, oldClassIds.Append(classId), ct);
        await db.SaveChangesAsync(ct);
    }
}

public static class ImageTypes
{
    private static readonly Dictionary<string, (string Ext, string Mime)> Map = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = ("jpg", "image/jpeg"),
        ["image/jpg"] = ("jpg", "image/jpeg"),
        ["image/png"] = ("png", "image/png"),
        ["image/webp"] = ("webp", "image/webp"),
        ["image/heic"] = ("heic", "image/heic")
    };

    public static (string Ext, string Mime) Normalize(string? contentType) =>
        Map.TryGetValue((contentType ?? "image/jpeg").Split(';')[0].Trim(), out var v) ? v : ("jpg", "image/jpeg");
}
