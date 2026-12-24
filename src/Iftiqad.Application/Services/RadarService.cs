using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record RadarChild(Guid ChildId, string FullName, string? PhotoKey, double PriorityScore, DateTime? LastVisitAt, int ConsecutiveAbsences, bool IsMine);
public record RadarHousehold(Guid HouseholdId, string? FamilyName, string? UnitLabel, string? Floor, List<RadarChild> Children);
public record RadarBuilding(Guid BuildingId, string? Name, string? AddressLine, string? Area, double Meters, int PhotoCount, int ChildrenCount, double MaxPriority, List<RadarHousehold> Households);
public record NeedsPinningBuilding(Guid BuildingId, string? Name, string? AddressLine, string? Area, string? EntranceNotes, List<NeedsPinningChild> Children);
public record NeedsPinningChild(Guid ChildId, string FullName, Guid HouseholdId, string? UnitLabel, string? Floor);

public class RadarService(IAppDbContext db, ICurrentUser user, ChildAccess access, IftiqadSeasonService seasons)
{
    public async Task<List<RadarBuilding>> NearbyAsync(double lat, double lng, int radiusM, Guid? classId, string sort, bool onlyMine, CancellationToken ct)
    {
        radiusM = Math.Clamp(radiusM <= 0 ? 500 : radiusM, 50, 5000);
        var me = Geo.Make(lat, lng);
        var enrollments = db.Set<ChildEnrollment>();
        var photos = db.Set<LocationPhoto>();
        var stats = db.Set<ChildStats>();
        var myClasses = access.MyClassIds();
        var visited = await seasons.ActiveVisitedChildIdsAsync(ct);

        var children = onlyMine
            ? db.Set<Child>().Where(c => c.Status == ChildStatus.Active && enrollments.Any(e => e.ChildId == c.Id && e.IsActive && myClasses.Contains(e.ClassId)))
            : access.Accessible().Where(x => x.Status == ChildStatus.Active);
        if (classId is Guid cid)
            children = children.Where(x => enrollments.Any(e => e.ChildId == x.Id && e.IsActive && e.ClassId == cid));

        var rows = await (
            from b in db.Set<Building>().Where(x => x.Location != null && x.Location!.IsWithinDistance(me, radiusM))
            join h in db.Set<Household>() on b.Id equals h.BuildingId
            join c in children on h.Id equals c.HouseholdId
            from s in stats.Where(x => x.ChildId == c.Id).DefaultIfEmpty()
            select new
            {
                BuildingId = b.Id,
                b.Name,
                b.AddressLine,
                b.Area,
                Meters = b.Location!.Distance(me),
                PhotoCount = photos.Count(p => p.BuildingId == b.Id && p.IsUploaded),
                HouseholdId = h.Id,
                h.FamilyName,
                h.UnitLabel,
                h.Floor,
                ChildId = c.Id,
                c.FullName,
                c.PhotoKey,
                IsMine = enrollments.Any(e => e.ChildId == c.Id && e.IsActive && myClasses.Contains(e.ClassId)),
                Priority = s == null ? 0 : s.PriorityScore,
                LastVisit = s == null ? (DateTime?)null : s.LastVisitAt,
                Absences = s == null ? 0 : s.ConsecutiveAbsences
            }).ToListAsync(ct);

        // Iftiqad seasons: hide visited children, but keep the building on the radar/map (with no remaining children).
        var buildings = rows.GroupBy(x => x.BuildingId).Select(g =>
        {
            var first = g.First();
            var remaining = g.Where(x => !visited.Contains(x.ChildId)).ToList();
            var households = remaining.GroupBy(x => x.HouseholdId).Select(hg => new RadarHousehold(
                hg.Key, hg.First().FamilyName, hg.First().UnitLabel, hg.First().Floor,
                hg.Select(x => new RadarChild(x.ChildId, x.FullName, x.PhotoKey, x.Priority, x.LastVisit, x.Absences, user.IsSchoolAdmin || x.IsMine))
                  .OrderByDescending(x => x.IsMine).ThenByDescending(x => x.PriorityScore).ToList()))
                .OrderBy(x => x.Floor).ThenBy(x => x.UnitLabel).ToList();
            return new RadarBuilding(g.Key, first.Name, first.AddressLine, first.Area, first.Meters, first.PhotoCount, remaining.Count,
                remaining.Count == 0 ? 0 : remaining.Max(x => x.Priority), households);
        });

        return (sort switch
        {
            "priority" => buildings.OrderByDescending(x => x.MaxPriority).ThenBy(x => x.Meters),
            "lastVisit" => buildings.OrderBy(x => x.Households.SelectMany(h => h.Children).Select(c => c.LastVisitAt ?? DateTime.MinValue).DefaultIfEmpty(DateTime.MinValue).Min()).ThenBy(x => x.Meters),
            _ => buildings.OrderBy(x => x.Meters)
        }).ToList();
    }

    /// <summary>Buildings with remaining (non-season-visited) children the user can see but no GPS pin yet.</summary>
    public async Task<List<NeedsPinningBuilding>> NeedsPinningAsync(CancellationToken ct)
    {
        var children = access.Accessible().Where(x => x.Status == ChildStatus.Active);
        var visited = await seasons.ActiveVisitedChildIdsAsync(ct);
        var rows = await (
            from b in db.Set<Building>().Where(x => x.Location == null)
            join h in db.Set<Household>() on b.Id equals h.BuildingId
            join c in children on h.Id equals c.HouseholdId
            select new { BuildingId = b.Id, b.Name, b.AddressLine, b.Area, b.EntranceNotes, HouseholdId = h.Id, h.UnitLabel, h.Floor, ChildId = c.Id, c.FullName }).ToListAsync(ct);
        return rows.Where(x => !visited.Contains(x.ChildId)).GroupBy(x => x.BuildingId)
            .Where(g => g.Any()).Select(g => new NeedsPinningBuilding(
                g.Key, g.First().Name, g.First().AddressLine, g.First().Area, g.First().EntranceNotes,
                g.Select(x => new NeedsPinningChild(x.ChildId, x.FullName, x.HouseholdId, x.UnitLabel, x.Floor)).ToList())).ToList();
    }
}
