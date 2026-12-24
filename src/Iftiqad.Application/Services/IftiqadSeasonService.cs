using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record IftiqadSeasonDto(Guid Id, string Name, Guid? ClassId, string? ClassName, string Scope,
    DateOnly StartDate, DateOnly EndDate, bool IsActive, bool IsClosed, DateTime? ClosedAt,
    Guid CreatedByUserId, string? CreatedByName, int TotalChildren, int VisitedCount, int RemainingCount, DateTime CreatedAt);
public record IftiqadSeasonChildDto(Guid ChildId, string FullName, Guid? ClassId, string? ClassName, bool Visited, DateTime? VisitedAt, Guid? VisitId);
public record IftiqadSeasonDetailDto(IftiqadSeasonDto Season, List<IftiqadSeasonChildDto> Children);
public record CreateIftiqadSeasonDto(string Name, Guid? ClassId, DateOnly StartDate, DateOnly EndDate);
public record UpdateIftiqadSeasonDto(string Name, Guid? ClassId, DateOnly StartDate, DateOnly EndDate);

/// <summary>
/// Iftiqad seasons mark which children were visited during a follow-up campaign and hide them from the radar/map
/// and remaining lists. SchoolAdmin can manage any season (class or school-wide); ClassLeader can manage seasons
/// for their own classes. Visits with outcome Visited automatically add season-visit rows.
/// </summary>
public class IftiqadSeasonService(IAppDbContext db, ICurrentUser user, ChildAccess access, Audit audit)
{
    public static DateOnly Today() => DateOnly.FromDateTime(DateTime.UtcNow);

    public async Task<List<IftiqadSeasonDto>> ListAsync(Guid? classId, bool includeEnded, bool activeOnly, CancellationToken ct)
    {
        var today = Today();
        var myClasses = access.MyClassIds();
        var query = db.Set<IftiqadSeason>().AsNoTracking().AsQueryable();
        if (!user.IsSchoolAdmin)
            query = query.Where(s => s.ClassId == null || (s.ClassId != null && myClasses.Contains(s.ClassId.Value)));
        if (classId is Guid cid) query = query.Where(s => s.ClassId == cid);
        if (activeOnly) query = query.Where(s => !s.IsClosed && s.StartDate <= today && s.EndDate >= today);
        else if (!includeEnded) query = query.Where(s => s.IsClosed || s.EndDate >= today);
        var seasons = await query.OrderByDescending(s => s.StartDate).ThenByDescending(s => s.CreatedAt).ToListAsync(ct);
        return await ToDtosAsync(seasons, includeCounts: true, ct);
    }

    public async Task<IftiqadSeasonDetailDto> GetAsync(Guid id, CancellationToken ct)
    {
        var season = await LoadVisibleAsync(id, ct);
        var dto = (await ToDtosAsync([season], includeCounts: true, ct))[0];
        var classes = await ClassNamesAsync(ct);
        var visited = await db.Set<IftiqadSeasonVisit>().AsNoTracking().Where(v => v.SeasonId == id)
            .Select(v => new { v.ChildId, v.MarkedAt, v.VisitId }).ToListAsync(ct);
        var visitedMap = visited.GroupBy(v => v.ChildId).ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.MarkedAt).First());
        var kids = await ScopeChildrenAsync(season.ClassId, ct);
        var items = kids.Select(k => new IftiqadSeasonChildDto(k.Id, k.FullName, k.ClassId, k.ClassId is Guid cid ? classes.GetValueOrDefault(cid) : null,
            visitedMap.ContainsKey(k.Id), visitedMap.GetValueOrDefault(k.Id)?.MarkedAt, visitedMap.GetValueOrDefault(k.Id)?.VisitId))
            .OrderBy(x => x.Visited).ThenBy(x => x.FullName).ToList();
        return new IftiqadSeasonDetailDto(dto, items);
    }

    public async Task<IftiqadSeasonDto> CreateAsync(CreateIftiqadSeasonDto dto, CancellationToken ct)
    {
        var name = Validate(dto.Name, dto.StartDate, dto.EndDate);
        await EnsureCanManageAsync(dto.ClassId, ct);
        await EnsureNoOverlapAsync(dto.ClassId, dto.StartDate, dto.EndDate, null, ct);
        var season = new IftiqadSeason
        {
            Name = name,
            ClassId = dto.ClassId,
            StartDate = dto.StartDate,
            EndDate = dto.EndDate,
            CreatedByUserId = user.UserId
        };
        db.Set<IftiqadSeason>().Add(season);
        audit.Record("CreateIftiqadSeason", nameof(IftiqadSeason), season.Id, new { season.Name, season.ClassId, season.StartDate, season.EndDate });
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([season], includeCounts: true, ct))[0];
    }

    public async Task<IftiqadSeasonDto> UpdateAsync(Guid id, UpdateIftiqadSeasonDto dto, CancellationToken ct)
    {
        var season = await LoadVisibleAsync(id, ct);
        await EnsureCanManageAsync(season.ClassId, ct);
        await EnsureCanManageAsync(dto.ClassId, ct);
        var name = Validate(dto.Name, dto.StartDate, dto.EndDate);
        await EnsureNoOverlapAsync(dto.ClassId, dto.StartDate, dto.EndDate, id, ct);
        season.Name = name;
        season.ClassId = dto.ClassId;
        season.StartDate = dto.StartDate;
        season.EndDate = dto.EndDate;
        audit.Record("UpdateIftiqadSeason", nameof(IftiqadSeason), id, new { season.Name, season.ClassId, season.StartDate, season.EndDate });
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([season], includeCounts: true, ct))[0];
    }

    public async Task<IftiqadSeasonDto> CloseAsync(Guid id, CancellationToken ct)
    {
        var season = await LoadVisibleAsync(id, ct);
        await EnsureCanManageAsync(season.ClassId, ct);
        if (!season.IsClosed)
        {
            season.IsClosed = true;
            season.ClosedAt = DateTime.UtcNow;
            audit.Record("CloseIftiqadSeason", nameof(IftiqadSeason), id);
            await db.SaveChangesAsync(ct);
        }
        return (await ToDtosAsync([season], includeCounts: true, ct))[0];
    }

    public async Task<IftiqadSeasonDto> ReopenAsync(Guid id, CancellationToken ct)
    {
        var season = await LoadVisibleAsync(id, ct);
        await EnsureCanManageAsync(season.ClassId, ct);
        if (season.IsClosed)
        {
            await EnsureNoOverlapAsync(season.ClassId, season.StartDate, season.EndDate, id, ct);
            season.IsClosed = false;
            season.ClosedAt = null;
            audit.Record("ReopenIftiqadSeason", nameof(IftiqadSeason), id);
            await db.SaveChangesAsync(ct);
        }
        return (await ToDtosAsync([season], includeCounts: true, ct))[0];
    }

    public async Task UnmarkChildAsync(Guid seasonId, Guid childId, CancellationToken ct)
    {
        var season = await LoadVisibleAsync(seasonId, ct);
        await EnsureCanManageAsync(season.ClassId, ct);
        var rows = await db.Set<IftiqadSeasonVisit>().Where(v => v.SeasonId == seasonId && v.ChildId == childId).ToListAsync(ct);
        foreach (var row in rows) db.Set<IftiqadSeasonVisit>().Remove(row);
        audit.Record("UnmarkIftiqadSeasonChild", nameof(IftiqadSeason), seasonId, new { childId });
        await db.SaveChangesAsync(ct);
    }

    // ---------- visit integration ----------

    /// <summary>Marks each child visited in every currently active applicable season. Idempotent; does not call SaveChanges.</summary>
    public async Task MarkVisitedAsync(IReadOnlyCollection<Guid> childIds, Guid? visitId, Guid markedByUserId, CancellationToken ct)
    {
        var ids = childIds.Where(x => x != Guid.Empty).Distinct().ToList();
        if (ids.Count == 0) return;
        var today = Today();
        var seasons = await db.Set<IftiqadSeason>().Where(s => !s.IsClosed && s.StartDate <= today && s.EndDate >= today).ToListAsync(ct);
        if (seasons.Count == 0) return;
        var seasonIds = seasons.Select(s => s.Id).ToList();
        var enrollments = await db.Set<ChildEnrollment>().Where(e => e.IsActive && ids.Contains(e.ChildId))
            .Select(e => new { e.ChildId, e.ClassId }).ToListAsync(ct);
        var existing = await db.IncludingDeleted<IftiqadSeasonVisit>()
            .Where(v => seasonIds.Contains(v.SeasonId) && ids.Contains(v.ChildId)).ToListAsync(ct);
        var now = DateTime.UtcNow;
        foreach (var season in seasons)
        foreach (var childId in ids)
        {
            if (season.ClassId is Guid cid && !enrollments.Any(e => e.ChildId == childId && e.ClassId == cid)) continue;
            var row = existing.FirstOrDefault(v => v.SeasonId == season.Id && v.ChildId == childId);
            if (row is null)
            {
                db.Set<IftiqadSeasonVisit>().Add(new IftiqadSeasonVisit
                {
                    SeasonId = season.Id, ChildId = childId, VisitId = visitId, MarkedByUserId = markedByUserId, MarkedAt = now
                });
            }
            else
            {
                row.DeletedAt = null;
                row.VisitId = visitId;
                row.MarkedByUserId = markedByUserId;
                row.MarkedAt = now;
            }
        }
    }

    /// <summary>Undoes season-visit rows tied to a visit that changed away from Visited or was deleted. Does not call SaveChanges.</summary>
    public async Task UnmarkVisitAsync(Guid visitId, CancellationToken ct)
    {
        var rows = await db.Set<IftiqadSeasonVisit>().Where(v => v.VisitId == visitId).ToListAsync(ct);
        foreach (var row in rows) db.Set<IftiqadSeasonVisit>().Remove(row);
    }

    /// <summary>Ids of children season-visited in any currently active season applicable to them (used by radar/map/remaining).</summary>
    public async Task<HashSet<Guid>> ActiveVisitedChildIdsAsync(CancellationToken ct)
    {
        var today = Today();
        var seasons = await db.Set<IftiqadSeason>().AsNoTracking()
            .Where(s => !s.IsClosed && s.StartDate <= today && s.EndDate >= today)
            .Select(s => new { s.Id, s.ClassId }).ToListAsync(ct);
        if (seasons.Count == 0) return [];
        var seasonIds = seasons.Select(s => s.Id).ToList();
        var rows = await db.Set<IftiqadSeasonVisit>().AsNoTracking()
            .Where(v => seasonIds.Contains(v.SeasonId)).Select(v => new { v.SeasonId, v.ChildId }).ToListAsync(ct);
        if (rows.Count == 0) return [];
        var schoolWide = seasons.Where(s => s.ClassId == null).Select(s => s.Id).ToHashSet();
        var classMap = seasons.Where(s => s.ClassId != null).ToDictionary(s => s.Id, s => s.ClassId!.Value);
        var childIds = rows.Select(r => r.ChildId).Distinct().ToList();
        var enrollments = await db.Set<ChildEnrollment>().AsNoTracking()
            .Where(e => e.IsActive && childIds.Contains(e.ChildId)).Select(e => new { e.ChildId, e.ClassId }).ToListAsync(ct);
        var result = new HashSet<Guid>();
        foreach (var row in rows)
        {
            if (schoolWide.Contains(row.SeasonId)) result.Add(row.ChildId);
            else if (classMap.TryGetValue(row.SeasonId, out var cid) && enrollments.Any(e => e.ChildId == row.ChildId && e.ClassId == cid))
                result.Add(row.ChildId);
        }
        return result;
    }

    // ---------- helpers ----------

    private static string Validate(string name, DateOnly start, DateOnly end)
    {
        var clean = (name ?? "").Trim();
        if (clean.Length == 0) throw AppException.Invalid("Season name is required");
        if (clean.Length > 120) throw AppException.Invalid("Season name is too long");
        if (end < start) throw AppException.Invalid("End date must be on or after the start date");
        if (start.Year < 2000 || start.Year > 2100) throw AppException.Invalid("Start date is out of range");
        return clean;
    }

    private async Task EnsureCanManageAsync(Guid? classId, CancellationToken ct)
    {
        if (user.IsSchoolAdmin)
        {
            if (classId is Guid adminClass && !await db.Set<SchoolClass>().AnyAsync(c => c.Id == adminClass, ct))
                throw AppException.NotFound("Class");
            return;
        }
        if (user.Role < Role.ClassLeader) throw AppException.Forbidden("Only class leaders and admins can manage Iftiqad seasons");
        if (classId is not Guid cid) throw AppException.Forbidden("Only school admins can manage school-wide seasons");
        if (!await db.Set<SchoolClass>().AnyAsync(c => c.Id == cid, ct)) throw AppException.NotFound("Class");
        var uid = user.UserId;
        if (!await db.Set<ClassStaff>().AnyAsync(x => x.ClassId == cid && x.UserId == uid, ct))
            throw AppException.Forbidden("You can only manage seasons for your own class");
    }

    private async Task EnsureNoOverlapAsync(Guid? classId, DateOnly start, DateOnly end, Guid? excludeId, CancellationToken ct)
    {
        var overlapping = await db.Set<IftiqadSeason>().AsNoTracking().AnyAsync(s =>
            !s.IsClosed && s.ClassId == classId && (excludeId == null || s.Id != excludeId) &&
            s.StartDate <= end && s.EndDate >= start, ct);
        if (overlapping) throw AppException.Conflict("season_overlap", "Another open season for this scope overlaps these dates");
    }

    private async Task<IftiqadSeason> LoadVisibleAsync(Guid id, CancellationToken ct)
    {
        var season = await db.Set<IftiqadSeason>().FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw AppException.NotFound("Season");
        if (!user.IsSchoolAdmin && season.ClassId is Guid cid)
        {
            var uid = user.UserId;
            if (!await db.Set<ClassStaff>().AnyAsync(x => x.ClassId == cid && x.UserId == uid, ct))
                throw AppException.Forbidden("This season is not for one of your classes");
        }
        return season;
    }

    private async Task<List<SeasonChild>> ScopeChildrenAsync(Guid? classId, CancellationToken ct)
    {
        var enrollments = db.Set<ChildEnrollment>();
        var classes = db.Set<SchoolClass>();
        var query = access.Accessible().AsNoTracking().Where(c => c.Status == ChildStatus.Active);
        if (classId is Guid cid)
            query = query.Where(c => enrollments.Any(e => e.ChildId == c.Id && e.IsActive && e.ClassId == cid));
        return await (from c in query
                      from e in enrollments.Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                      from k in classes.Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                      select new SeasonChild(c.Id, c.FullName, k == null ? (Guid?)null : k.Id)).ToListAsync(ct);
    }

    private async Task<Dictionary<Guid, string>> ClassNamesAsync(CancellationToken ct) =>
        await db.Set<SchoolClass>().AsNoTracking().ToDictionaryAsync(k => k.Id, k => k.Name, ct);

    private async Task<List<IftiqadSeasonDto>> ToDtosAsync(List<IftiqadSeason> seasons, bool includeCounts, CancellationToken ct)
    {
        if (seasons.Count == 0) return [];
        var classNames = await ClassNamesAsync(ct);
        var ids = seasons.Select(s => s.Id).ToList();
        var userIds = seasons.Select(s => s.CreatedByUserId).Distinct().ToList();
        var users = await db.Set<User>().AsNoTracking().Where(u => userIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
        var visited = await db.Set<IftiqadSeasonVisit>().AsNoTracking().Where(v => ids.Contains(v.SeasonId))
            .Select(v => new { v.SeasonId, v.ChildId }).ToListAsync(ct);
        var counts = new Dictionary<Guid, (int Total, int Visited)>();
        if (includeCounts)
        {
            foreach (var season in seasons)
            {
                var kids = await ScopeChildrenAsync(season.ClassId, ct);
                var visitedKids = visited.Where(v => v.SeasonId == season.Id).Select(v => v.ChildId).ToHashSet();
                var inScope = kids.Count(k => visitedKids.Contains(k.Id));
                counts[season.Id] = (kids.Count, inScope);
            }
        }
        var today = Today();
        return seasons.Select(s =>
        {
            var c = counts.GetValueOrDefault(s.Id);
            return new IftiqadSeasonDto(s.Id, s.Name, s.ClassId, s.ClassId is Guid cid ? classNames.GetValueOrDefault(cid) : null,
                s.ClassId == null ? "school" : "class", s.StartDate, s.EndDate,
                !s.IsClosed && s.StartDate <= today && s.EndDate >= today, s.IsClosed, s.ClosedAt,
                s.CreatedByUserId, users.GetValueOrDefault(s.CreatedByUserId), c.Total, c.Visited, Math.Max(0, c.Total - c.Visited), s.CreatedAt);
        }).ToList();
    }

    private record SeasonChild(Guid Id, string FullName, Guid? ClassId);
}
