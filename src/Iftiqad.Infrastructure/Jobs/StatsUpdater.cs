using Iftiqad.Application;
using Iftiqad.Domain;
using Iftiqad.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Infrastructure.Jobs;

/// <summary>Keeps child_stats up to date. Runs after attendance and visit changes and fully every night.</summary>
public class StatsUpdater(AppDbContext db, TenantContext tenant, IPushSender push)
{
    private record Alert(IReadOnlyCollection<Guid> Users, string Title, string Body, object? Data = null);

    public async Task RefreshAsync(Guid schoolId, List<Guid> childIds, bool sendAlerts = true)
    {
        tenant.SchoolId = schoolId;
        var alerts = new List<Alert>();
        foreach (var id in childIds.Distinct()) alerts.AddRange(await RefreshOneAsync(id));
        await db.SaveChangesAsync();
        if (sendAlerts)
            foreach (var a in alerts) await push.SendAsync(a.Users, a.Title, a.Body, a.Data);
    }

    public async Task RecomputeAllAsync()
    {
        var schoolIds = await db.Set<School>().Where(x => x.IsActive).Select(x => x.Id).ToListAsync();
        foreach (var schoolId in schoolIds)
        {
            tenant.SchoolId = schoolId;
            db.ChangeTracker.Clear();
            var ids = await db.Set<Child>().Where(x => x.Status == ChildStatus.Active).Select(x => x.Id).ToListAsync();
            foreach (var chunk in ids.Chunk(200))
            {
                foreach (var id in chunk) await RefreshOneAsync(id); // nightly run: no alerts are sent from here
                await db.SaveChangesAsync();
                db.ChangeTracker.Clear();
            }
        }
    }

    private async Task<List<Alert>> RefreshOneAsync(Guid childId)
    {
        var alerts = new List<Alert>();
        var rows = await (from r in db.Set<AttendanceRecord>().Where(x => x.ChildId == childId)
                          join s in db.Set<AttendanceSession>().Where(x => x.IsCounted) on r.SessionId equals s.Id
                          orderby s.SessionDate descending
                          select new { s.SessionDate, r.Status }).Take(200).ToListAsync();

        DateOnly? lastSession = rows.Count > 0 ? rows[0].SessionDate : null;
        DateOnly? lastPresent = rows.Where(x => x.Status is AttendanceStatus.Present or AttendanceStatus.Late)
            .Select(x => (DateOnly?)x.SessionDate).FirstOrDefault();
        var consecutive = rows.TakeWhile(x => x.Status == AttendanceStatus.Absent).Count();
        var cutoff = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-90));
        var recent = rows.Where(x => x.SessionDate >= cutoff).ToList();
        var rate = recent.Count == 0 ? 1.0 : 1.0 - recent.Count(x => x.Status == AttendanceStatus.Absent) / (double)recent.Count;

        var lastVisit = await (from vc in db.Set<VisitChild>().Where(x => x.ChildId == childId)
                               join v in db.Set<Visit>().Where(x => x.Outcome != VisitOutcome.NotHome) on vc.VisitId equals v.Id
                               select (DateTime?)v.VisitedAt).MaxAsync();
        var lastContact = await db.Set<ContactLog>().Where(x => x.ChildId == childId).MaxAsync(x => (DateTime?)x.OccurredAt);

        var daysSinceVisit = lastVisit is DateTime lv ? (DateTime.UtcNow - lv).TotalDays : 60;
        var highRisk = consecutive >= 3;
        var score = 40 * Math.Min(consecutive, 4) / 4.0 + 30 * Math.Min(daysSinceVisit / 60.0, 1) + 20 * (1 - rate) + (highRisk ? 10 : 0);

        var stats = await db.Set<ChildStats>().FirstOrDefaultAsync(x => x.ChildId == childId);
        if (stats is null) { stats = new ChildStats { ChildId = childId }; db.Set<ChildStats>().Add(stats); }
        var before = stats.ConsecutiveAbsences;
        stats.LastSessionDate = lastSession; stats.LastPresentDate = lastPresent; stats.ConsecutiveAbsences = consecutive;
        stats.AttendanceRate90d = Math.Round(rate, 3); stats.LastVisitAt = lastVisit; stats.LastContactAt = lastContact;
        stats.PriorityScore = Math.Round(score, 1); stats.HighRisk = highRisk;

        // Alerts only when a threshold is crossed: 3 in a row tells the class staff, 5 tells the admins.
        if (consecutive >= 3 && before < 3) alerts.AddRange(await NotifyAsync(childId, consecutive, admins: false));
        if (consecutive >= 5 && before < 5) alerts.AddRange(await NotifyAsync(childId, consecutive, admins: true));
        return alerts;
    }

    private async Task<List<Alert>> NotifyAsync(Guid childId, int count, bool admins)
    {
        var name = await db.Set<Child>().Where(x => x.Id == childId).Select(x => x.FullName).FirstOrDefaultAsync() ?? "";
        List<Guid> users;
        if (admins)
        {
            var sid = tenant.SchoolId!.Value;
            users = await db.Set<SchoolMembership>().Where(x => x.SchoolId == sid && x.IsActive && x.Role >= Role.SchoolAdmin)
                .Select(x => x.UserId).ToListAsync();
        }
        else
        {
            users = await (from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == childId && x.IsActive)
                           join s in db.Set<ClassStaff>() on e.ClassId equals s.ClassId
                           select s.UserId).Distinct().ToListAsync();
        }
        if (users.Count == 0) return [];
        var data = $"{{\"childId\":\"{childId}\"}}";
        var userLanguages = await db.Set<User>().Where(x => users.Contains(x.Id))
            .Select(x => new { x.Id, x.PreferredLanguage }).ToListAsync();
        var grouped = userLanguages.GroupBy(x => ServerText.Normalize(x.PreferredLanguage));
        var alerts = new List<Alert>();
        foreach (var group in grouped)
        {
            var (title, body) = ServerText.AbsenceAlert(group.Key, name, count, admins);
            var ids = group.Select(x => x.Id).ToList();
            foreach (var uid in ids)
                db.Set<Notification>().Add(new Notification { UserId = uid, Type = "absence", Title = title, Body = body, DataJson = data });
            alerts.Add(new Alert(ids, title, body, new { childId }));
        }
        return alerts;
    }
}
