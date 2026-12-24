using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record DashboardCounts(int Children, int Classes, int NeedsPinningBuildings, int HighRisk, int AbsentToday,
    int Visits30d, int OpenSuggestions, int OpenAssignments);
public record DashboardVisit(Guid VisitId, Guid HouseholdId, string? FamilyName, string? BuildingName, string? VisitedByName, DateTime VisitedAt, VisitOutcome Outcome);
public record DashboardChild(Guid ChildId, string FullName, string? PhotoKey, string? PhotoUrl, Guid? ClassId, string? ClassName,
    double PriorityScore, int ConsecutiveAbsences, DateTime? LastVisitAt);
public record DashboardDto(DashboardCounts Counts, List<DashboardVisit> RecentVisits, List<DashboardChild> TopPriority,
    List<NeedsPinningBuilding> NeedsPinning, DateTime GeneratedAt);

public class DashboardService(IAppDbContext db, ICurrentUser user, ChildAccess access, RadarService radar, IFileStorage storage)
{
    public async Task<DashboardDto> OverviewAsync(CancellationToken ct)
    {
        var uid = user.UserId;
        var admin = user.IsSchoolAdmin;
        var myClasses = access.MyClassIds();
        var kids = access.Accessible().Where(x => x.Status == ChildStatus.Active);
        var kidIds = kids.Select(x => x.Id);

        var childrenCount = await kids.CountAsync(ct);
        var classCount = admin
            ? await db.Set<SchoolClass>().CountAsync(x => x.IsActive, ct)
            : await db.Set<SchoolClass>().CountAsync(x => x.IsActive && myClasses.Contains(x.Id), ct);

        var needsPinning = await radar.NeedsPinningAsync(ct);
        var stats = db.Set<ChildStats>();
        var highRisk = await stats.CountAsync(x => x.HighRisk && kidIds.Contains(x.ChildId), ct);

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var sessions = db.Set<AttendanceSession>();
        var records = db.Set<AttendanceRecord>();
        var absentToday = await records.CountAsync(r => r.Status == AttendanceStatus.Absent &&
            sessions.Any(s => s.Id == r.SessionId && s.SessionDate == today && s.IsCounted) && kidIds.Contains(r.ChildId), ct);

        var cutoff = DateTime.UtcNow.AddDays(-30);
        var visitChildren = db.Set<VisitChild>();
        var visits = db.Set<Visit>();
        var scopedVisits = admin
            ? visits
            : visits.Where(v => v.VisitedBy == uid || visitChildren.Any(vc => vc.VisitId == v.Id && kidIds.Contains(vc.ChildId)));
        var visits30 = await scopedVisits.CountAsync(v => v.VisitedAt >= cutoff, ct);

        var suggestions = await db.Set<FamilyLinkSuggestion>().CountAsync(x => x.Status == SuggestionStatus.Open && kidIds.Contains(x.ChildId), ct);
        var openAssignments = await db.Set<VisitAssignment>().CountAsync(x => x.AssignedTo == uid && x.Status == AssignmentStatus.Open, ct);

        var recentVisitRows = await scopedVisits.OrderByDescending(v => v.VisitedAt).Take(5).ToListAsync(ct);
        var householdIds = recentVisitRows.Select(v => v.HouseholdId).Distinct().ToList();
        var households = await db.Set<Household>().Where(h => householdIds.Contains(h.Id)).ToDictionaryAsync(h => h.Id, ct);
        var buildingIds = households.Values.Select(h => h.BuildingId).Distinct().ToList();
        var buildings = await db.Set<Building>().Where(b => buildingIds.Contains(b.Id)).ToDictionaryAsync(b => b.Id, x => x.Name, ct);
        var visitUserIds = recentVisitRows.Select(v => v.VisitedBy).Distinct().ToList();
        var users = await db.Set<User>().Where(u => visitUserIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.FullName, ct);
        var recentVisits = recentVisitRows.Select(v =>
        {
            households.TryGetValue(v.HouseholdId, out var h);
            return new DashboardVisit(v.Id, v.HouseholdId, h?.FamilyName, h is null ? null : buildings.GetValueOrDefault(h.BuildingId),
                users.GetValueOrDefault(v.VisitedBy), v.VisitedAt, v.Outcome);
        }).ToList();

        var topRows = await (from k in kids
                             join s in stats on k.Id equals s.ChildId
                             orderby s.PriorityScore descending, s.ConsecutiveAbsences descending
                             select new { k.Id, k.FullName, k.PhotoKey, s.PriorityScore, s.ConsecutiveAbsences, s.LastVisitAt }).Take(5).ToListAsync(ct);
        var topIds = topRows.Select(x => x.Id).ToList();
        var topClasses = await (from e in db.Set<ChildEnrollment>().Where(x => x.IsActive && topIds.Contains(x.ChildId))
                                join c in db.Set<SchoolClass>() on e.ClassId equals c.Id
                                select new { e.ChildId, c.Id, c.Name }).ToListAsync(ct);
        var topPriority = topRows.Select(x =>
        {
            var klass = topClasses.FirstOrDefault(c => c.ChildId == x.Id);
            return new DashboardChild(x.Id, x.FullName, x.PhotoKey,
                string.IsNullOrEmpty(x.PhotoKey) ? null : storage.DownloadUrl(x.PhotoKey, TimeSpan.FromMinutes(30)),
                klass?.Id, klass?.Name, x.PriorityScore, x.ConsecutiveAbsences, x.LastVisitAt);
        }).ToList();

        return new DashboardDto(
            new DashboardCounts(childrenCount, classCount, needsPinning.Count, highRisk, absentToday, visits30, suggestions, openAssignments),
            recentVisits, topPriority, needsPinning, DateTime.UtcNow);
    }
}
