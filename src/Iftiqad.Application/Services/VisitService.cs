using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record SiblingInput(Guid ChildId, bool SameHome, RelationType Relation = RelationType.Sibling);
public record CreateVisitDto(Guid Id, Guid HouseholdId, List<Guid> ChildIds, List<SiblingInput>? Siblings, VisitOutcome Outcome,
    string? Notes, double? Lat, double? Lng, DateTime VisitedAt, double? AccuracyM = null);
public record UpdateVisitDto(VisitOutcome Outcome, string? Notes, DateTime VisitedAt, uint? RowVersion);
public record VisitChildDto(Guid ChildId, string FullName, bool AddedDuringVisit);
public record VisitDto(Guid Id, Guid HouseholdId, string? FamilyName, string? UnitLabel, string? BuildingName, Guid VisitedBy, string? VisitedByName,
    DateTime VisitedAt, VisitOutcome Outcome, string? Notes, double? Lat, double? Lng, string? PhotoKey, string? PhotoUrl,
    List<VisitChildDto> Children, uint RowVersion, DateTime CreatedAt);
public record ContactLogDto(Guid Id, Guid ChildId, Guid? GuardianId, ContactChannel Channel, DateTime OccurredAt, string? Note);
public record ContactLogRow(Guid Id, Guid ChildId, Guid? GuardianId, string? GuardianName, Guid UserId, string? UserName, ContactChannel Channel, DateTime OccurredAt, string? Note);
public record VisitPhotoUpload(string UploadUrl, string PhotoKey);

public class VisitService(IAppDbContext db, ICurrentUser user, ChildAccess access, FamilyService family, IJobs jobs, Audit audit, IFileStorage storage, IftiqadSeasonService seasons)
{
    private string? Sign(string? key) => string.IsNullOrEmpty(key) ? null : storage.DownloadUrl(key, TimeSpan.FromMinutes(30));

    /// <summary>
    /// Creates a visit. Siblings found at the door can come from any class in the school: they are linked,
    /// optionally moved into the visited household, and the visiting teacher gets temporary access to them.
    /// </summary>
    public async Task<VisitDto> CreateAsync(CreateVisitDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        var existing = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == dto.Id, ct);
        if (existing is not null) return (await ToDtosAsync([existing], ct))[0]; // retry of an offline create

        var household = await db.Set<Household>().FirstOrDefaultAsync(x => x.Id == dto.HouseholdId, ct)
                        ?? throw AppException.NotFound("Household");
        var present = (dto.ChildIds ?? []).Distinct().ToList();
        var visible = await access.Accessible().Where(x => present.Contains(x.Id)).Select(x => x.Id).ToListAsync(ct);
        if (visible.Count != present.Count) throw AppException.Forbidden("One of the children is not yours");
        if (present.Count > 0 && await db.Set<Child>().AnyAsync(c => present.Contains(c.Id) && c.HouseholdId != household.Id, ct))
            throw AppException.Invalid("A child you marked as present does not live in this household");

        var visit = new Visit
        {
            Id = dto.Id == Guid.Empty ? Guid.NewGuid() : dto.Id,
            HouseholdId = household.Id,
            VisitedBy = user.UserId,
            VisitedAt = NormalizeVisitedAt(dto.VisitedAt),
            Outcome = dto.Outcome,
            Notes = dto.Notes,
            CapturedLocation = dto.Lat is double la && dto.Lng is double lo ? Geo.Make(la, lo) : null
        };
        db.Set<Visit>().Add(visit);
        foreach (var childId in present)
            db.Set<VisitChild>().Add(new VisitChild { VisitId = visit.Id, ChildId = childId, AddedDuringVisit = false });

        var touched = new List<Guid>(present);
        var newSiblingIds = new List<Guid>();
        foreach (var sib in (dto.Siblings ?? []).Where(s => !present.Contains(s.ChildId)).DistinctBy(s => s.ChildId))
        {
            await AddSiblingCoreAsync(visit, household, present, sib, touched, newSiblingIds, ct);
        }
        audit.Record("CreateVisit", nameof(Visit), visit.Id, new { dto.HouseholdId, dto.Outcome, children = present.Count, siblings = newSiblingIds.Count });
        if (visit.Outcome == VisitOutcome.Visited)
            await seasons.MarkVisitedAsync(present.Concat(newSiblingIds).ToList(), visit.Id, user.UserId, ct);
        await db.SaveChangesAsync(ct);
        await NotifyVisitAsync(visit, household, present.Concat(newSiblingIds).ToList(), ct);
        jobs.RefreshStats(user.SchoolId, touched);
        return (await ToDtosAsync([visit], ct))[0];
    }

    private static DateTime NormalizeVisitedAt(DateTime value)
    {
        var when = Time.AsUtc(value);
        if (when == default) when = DateTime.UtcNow;
        if (when > DateTime.UtcNow.AddHours(1)) throw AppException.Invalid("Visit time cannot be in the future");
        return when;
    }

    private async Task AddSiblingCoreAsync(Visit visit, Household household, List<Guid> present, SiblingInput sib, List<Guid> touched, List<Guid> newSiblingIds, CancellationToken ct)
    {
        var sibling = await db.Set<Child>().FirstOrDefaultAsync(x => x.Id == sib.ChildId, ct) ?? throw AppException.NotFound("Sibling");
        if (sib.SameHome && sibling.HouseholdId != household.Id)
        {   // the family said they live in the same home: share the address and pin from now on
            sibling.HouseholdId = household.Id;
            touched.Add(sibling.Id);
        }
        if (present.Count > 0)
            await family.LinkAsync(present[0], sibling.Id, sib.Relation, LinkSource.Visit, ct, save: false);

        var alreadyMine = await access.Accessible().AnyAsync(x => x.Id == sibling.Id, ct);
        if (!alreadyMine)
        {
            db.Set<ChildAccessGrant>().Add(new ChildAccessGrant
            {
                ChildId = sibling.Id,
                UserId = user.UserId,
                SourceVisitId = visit.Id,
                GrantedAt = DateTime.UtcNow,
                ExpiresAt = DateTime.UtcNow.AddDays(30)
            });
            await SyncReset.BumpAsync(db, user.SchoolId, [user.UserId], ct); // visibility changed: the phone should resync fully
            audit.Record("GrantAccess", nameof(Child), sibling.Id, new { visitId = visit.Id, expiresInDays = 30 });
        }
        db.Set<VisitChild>().Add(new VisitChild { VisitId = visit.Id, ChildId = sibling.Id, AddedDuringVisit = true });
        touched.Add(sibling.Id);
        newSiblingIds.Add(sibling.Id);
    }

    /// <summary>Adds a sibling after the visit was already saved (still active the moment it is saved and audited).</summary>
    public async Task<VisitDto> AddSiblingAsync(Guid visitId, SiblingInput sib, CancellationToken ct)
    {
        access.RequireWriter();
        var visit = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == visitId, ct) ?? throw AppException.NotFound("Visit");
        await EnsureVisitViewAsync(visit, ct);
        if (await db.Set<VisitChild>().AnyAsync(x => x.VisitId == visitId && x.ChildId == sib.ChildId, ct))
            return (await ToDtosAsync([visit], ct))[0];
        var household = await db.Set<Household>().FirstAsync(x => x.Id == visit.HouseholdId, ct);
        var present = await db.Set<VisitChild>().Where(x => x.VisitId == visitId && !x.AddedDuringVisit).Select(x => x.ChildId).ToListAsync(ct);
        var touched = new List<Guid>(); var added = new List<Guid>();
        await AddSiblingCoreAsync(visit, household, present, sib, touched, added, ct);
        audit.Record("UpdateVisit", nameof(Visit), visitId, new { addedSibling = sib.ChildId });
        if (visit.Outcome == VisitOutcome.Visited)
            await seasons.MarkVisitedAsync([sib.ChildId], visitId, user.UserId, ct);
        await db.SaveChangesAsync(ct);
        await NotifyVisitAsync(visit, household, added, ct);
        if (touched.Count > 0) jobs.RefreshStats(user.SchoolId, touched);
        return (await ToDtosAsync([visit], ct))[0];
    }

    public async Task<Paged<VisitDto>> ListAsync(Guid? childId, Guid? householdId, Guid? visitedBy, DateTime? from, DateTime? to, int page, int pageSize, CancellationToken ct)
    {
        var visitChildren = db.Set<VisitChild>();
        var query = db.Set<Visit>().AsQueryable();
        if (householdId is Guid hid) query = query.Where(x => x.HouseholdId == hid);
        if (childId is Guid cid)
        {
            await access.EnsureChildAccessAsync(cid, ct);
            query = query.Where(x => visitChildren.Any(v => v.VisitId == x.Id && v.ChildId == cid));
        }
        else if (!user.IsSchoolAdmin)
        {
            var uid = user.UserId;
            var mine = access.Accessible();
            query = query.Where(x => x.VisitedBy == uid || visitChildren.Any(v => v.VisitId == x.Id && mine.Any(c => c.Id == v.ChildId)));
        }
        if (visitedBy is Guid vb) query = query.Where(x => x.VisitedBy == vb);
        if (from is DateTime f) query = query.Where(x => x.VisitedAt >= Time.AsUtc(f));
        if (to is DateTime t) query = query.Where(x => x.VisitedAt <= Time.AsUtc(t));
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await query.OrderByDescending(x => x.VisitedAt).Skip(skip).Take(size).ToListAsync(ct);
        return new Paged<VisitDto>(await ToDtosAsync(rows, ct), total);
    }

    public async Task<VisitDto> GetAsync(Guid id, CancellationToken ct)
    {
        var visit = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Visit");
        await EnsureVisitViewAsync(visit, ct);
        return (await ToDtosAsync([visit], ct))[0];
    }

    public async Task<VisitDto> UpdateAsync(Guid id, UpdateVisitDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        var visit = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Visit");
        if (!user.IsSchoolAdmin && visit.VisitedBy != user.UserId) throw AppException.Forbidden("Only the visitor or an admin can edit a visit");
        if (dto.RowVersion is uint expected && expected != visit.RowVersion)
            throw AppException.Conflict("stale_version", "This visit was changed by someone else", (await ToDtosAsync([visit], ct))[0]);
        visit.Outcome = dto.Outcome; visit.Notes = dto.Notes; visit.VisitedAt = NormalizeVisitedAt(dto.VisitedAt);
        if (dto.Outcome == VisitOutcome.Visited)
        {
            var childIds = await db.Set<VisitChild>().Where(x => x.VisitId == id).Select(x => x.ChildId).ToListAsync(ct);
            await seasons.MarkVisitedAsync(childIds, id, user.UserId, ct);
        }
        else
        {
            await seasons.UnmarkVisitAsync(id, ct);
        }
        audit.Record("UpdateVisit", nameof(Visit), id);
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([visit], ct))[0];
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        var visit = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Visit");
        if (!user.IsSchoolAdmin && visit.VisitedBy != user.UserId) throw AppException.Forbidden("Only the visitor or an admin can delete a visit");
        await seasons.UnmarkVisitAsync(id, ct);
        db.Set<Visit>().Remove(visit);
        foreach (var vc in await db.Set<VisitChild>().Where(x => x.VisitId == id).ToListAsync(ct)) db.Set<VisitChild>().Remove(vc);
        audit.Record("DeleteVisit", nameof(Visit), id);
        await db.SaveChangesAsync(ct);
        jobs.RefreshStats(user.SchoolId, await db.Set<VisitChild>().IgnoreQueryFilters().Where(x => x.VisitId == id).Select(x => x.ChildId).ToListAsync(ct));
    }

    public async Task<VisitPhotoUpload> PhotoUploadUrlAsync(Guid id, string contentType, CancellationToken ct)
    {
        access.RequireWriter();
        var visit = await db.Set<Visit>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Visit");
        await EnsureVisitViewAsync(visit, ct);
        var (ext, mime) = ImageTypes.Normalize(contentType);
        visit.PhotoKey = $"schools/{user.SchoolId}/visits/{id}/{Guid.NewGuid():N}.{ext}";
        audit.Record("UpdateVisit", nameof(Visit), id, new { photo = true });
        await db.SaveChangesAsync(ct);
        return new VisitPhotoUpload(storage.UploadUrl(visit.PhotoKey, mime, TimeSpan.FromMinutes(15)), visit.PhotoKey);
    }

    // ---------- contacts ----------
    public async Task<ContactLogDto> LogContactAsync(ContactLogDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        if (dto.Id != Guid.Empty && await db.Set<ContactLog>().AnyAsync(x => x.Id == dto.Id, ct)) return dto;
        await access.EnsureChildAccessAsync(dto.ChildId, ct);
        var when = Time.AsUtc(dto.OccurredAt);
        if (when == default) when = DateTime.UtcNow;
        var log = new ContactLog
        {
            Id = dto.Id == Guid.Empty ? Guid.NewGuid() : dto.Id,
            ChildId = dto.ChildId,
            GuardianId = dto.GuardianId,
            UserId = user.UserId,
            Channel = dto.Channel,
            OccurredAt = when,
            Note = dto.Note
        };
        db.Set<ContactLog>().Add(log);
        audit.Record("LogContact", nameof(Child), dto.ChildId, new { dto.Channel });
        await db.SaveChangesAsync(ct);
        jobs.RefreshStats(user.SchoolId, [dto.ChildId]);
        return dto with { Id = log.Id, OccurredAt = when };
    }

    public async Task<Paged<ContactLogRow>> ListContactsAsync(Guid childId, int page, int pageSize, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var query = db.Set<ContactLog>().Where(x => x.ChildId == childId);
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await (from c in query.OrderByDescending(x => x.OccurredAt).Skip(skip).Take(size)
                          join u in db.Set<User>() on c.UserId equals u.Id into ug
                          from u in ug.DefaultIfEmpty()
                          join g in db.Set<Guardian>() on c.GuardianId equals (Guid?)g.Id into gg
                          from g in gg.DefaultIfEmpty()
                          select new ContactLogRow(c.Id, c.ChildId, c.GuardianId, g == null ? null : g.FullName, c.UserId, u == null ? null : u.FullName,
                              c.Channel, c.OccurredAt, c.Note)).ToListAsync(ct);
        return new Paged<ContactLogRow>(rows, total);
    }

    // ---------- helpers ----------
    private async Task EnsureVisitViewAsync(Visit visit, CancellationToken ct)
    {
        if (user.IsSchoolAdmin || visit.VisitedBy == user.UserId) return;
        var ids = await db.Set<VisitChild>().Where(x => x.VisitId == visit.Id).Select(x => x.ChildId).ToListAsync(ct);
        if (await access.Accessible().AnyAsync(c => ids.Contains(c.Id), ct)) return;
        throw AppException.Forbidden("This visit is not for one of your children");
    }

    private async Task NotifyVisitAsync(Visit visit, Household household, List<Guid> childIds, CancellationToken ct)
    {
        if (childIds.Count == 0) return;
        var classIds = await db.Set<ChildEnrollment>().Where(x => childIds.Contains(x.ChildId) && x.IsActive).Select(x => x.ClassId).Distinct().ToListAsync(ct);
        if (classIds.Count == 0) return;
        var staff = await db.Set<ClassStaff>().Where(x => classIds.Contains(x.ClassId) && x.UserId != user.UserId).Select(x => x.UserId).Distinct().ToListAsync(ct);
        if (staff.Count == 0) return;
        var actor = await db.Set<User>().Where(x => x.Id == user.UserId).Select(x => x.FullName).FirstOrDefaultAsync(ct) ?? "";
        var label = household.FamilyName ?? household.UnitLabel ?? "Family";
        var languages = await db.Set<User>().Where(x => staff.Contains(x.Id)).Select(x => new { x.Id, x.PreferredLanguage }).ToListAsync(ct);
        foreach (var target in languages)
        {
            var (title, body) = ServerText.VisitNotification(target.PreferredLanguage, actor, label);
            db.Set<Notification>().Add(new Notification
            {
                UserId = target.Id,
                Type = "visit",
                Title = title,
                Body = body,
                DataJson = System.Text.Json.JsonSerializer.Serialize(new { visitId = visit.Id, householdId = household.Id })
            });
        }
        await db.SaveChangesAsync(ct);
    }

    private async Task<List<VisitDto>> ToDtosAsync(List<Visit> visits, CancellationToken ct)
    {
        if (visits.Count == 0) return [];
        var ids = visits.Select(x => x.Id).ToList();
        var householdIds = visits.Select(x => x.HouseholdId).Distinct().ToList();
        var households = await db.Set<Household>().Where(x => householdIds.Contains(x.Id)).ToListAsync(ct);
        var buildingIds = households.Select(x => x.BuildingId).Distinct().ToList();
        var buildings = await db.Set<Building>().Where(x => buildingIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name, ct);
        var userIds = visits.Select(x => x.VisitedBy).Distinct().ToList();
        var users = await db.Set<User>().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        var vcs = await db.Set<VisitChild>().Where(x => ids.Contains(x.VisitId)).ToListAsync(ct);
        var childIds = vcs.Select(x => x.ChildId).Distinct().ToList();
        var names = await db.Set<Child>().IgnoreQueryFilters().Where(x => childIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        return visits.Select(v =>
        {
            var h = households.FirstOrDefault(x => x.Id == v.HouseholdId);
            return new VisitDto(v.Id, v.HouseholdId, h?.FamilyName, h?.UnitLabel, h is null ? null : buildings.GetValueOrDefault(h.BuildingId),
                v.VisitedBy, users.GetValueOrDefault(v.VisitedBy), v.VisitedAt, v.Outcome, v.Notes, v.CapturedLocation?.Y, v.CapturedLocation?.X,
                v.PhotoKey, Sign(v.PhotoKey),
                vcs.Where(x => x.VisitId == v.Id).Select(x => new VisitChildDto(x.ChildId, names.GetValueOrDefault(x.ChildId, ""), x.AddedDuringVisit)).ToList(),
                v.RowVersion, v.CreatedAt);
        }).ToList();
    }
}
