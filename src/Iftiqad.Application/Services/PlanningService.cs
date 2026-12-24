using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record SaveAssignmentDto(Guid HouseholdId, Guid AssignedTo, DateOnly DueDate, Guid? ChildId = null, string? Note = null);
public record UpdateAssignmentDto(AssignmentStatus Status, DateOnly? DueDate = null, string? Note = null, Guid? AssignedTo = null);
public record AssignmentDto(Guid Id, Guid HouseholdId, string? FamilyName, Guid? ChildId, string? ChildName, Guid AssignedTo, string? AssigneeName,
    Guid AssignedBy, DateOnly DueDate, AssignmentStatus Status, string? Note, bool IsOverdue, uint RowVersion);
public record PlanStopDto(Guid Id, Guid BuildingId, string? BuildingName, string? AddressLine, double? Lat, double? Lng, int SortOrder, VisitPlanStopStatus Status, Guid? HouseholdId);
public record PlanDto(Guid Id, DateOnly PlanDate, List<PlanStopDto> Stops);
public record AddPlanStopDto(Guid BuildingId, Guid? HouseholdId = null);

/// <summary>Visit assignments (who should visit which family by when) and the day route plan.</summary>
public class PlanningService(IAppDbContext db, ICurrentUser user, ChildAccess access, Audit audit)
{
    // ---------- assignments ----------
    public async Task<Paged<AssignmentDto>> ListAssignmentsAsync(bool mineOnly, AssignmentStatus? status, int page, int pageSize, CancellationToken ct)
    {
        var uid = user.UserId;
        var query = db.Set<VisitAssignment>().AsQueryable();
        if (mineOnly || !user.IsSchoolAdmin) query = query.Where(x => x.AssignedTo == uid);
        if (status is AssignmentStatus st) query = query.Where(x => x.Status == st);
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await query.OrderBy(x => x.Status == AssignmentStatus.Open ? 0 : 1).ThenBy(x => x.DueDate).Skip(skip).Take(size).ToListAsync(ct);
        return new Paged<AssignmentDto>(await ToDtosAsync(rows, ct), total);
    }

    public async Task<AssignmentDto> CreateAssignmentAsync(SaveAssignmentDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        if (!await db.Set<Household>().AnyAsync(x => x.Id == dto.HouseholdId, ct)) throw AppException.NotFound("Household");
        if (!await db.Set<SchoolMembership>().AnyAsync(x => x.UserId == dto.AssignedTo && x.SchoolId == user.SchoolId && x.IsActive, ct))
            throw AppException.Invalid("Assign the visit to an active member of this school");
        if (dto.ChildId is Guid cid && !await db.Set<Child>().AnyAsync(x => x.Id == cid, ct)) throw AppException.NotFound("Child");
        var assignment = new VisitAssignment
        {
            HouseholdId = dto.HouseholdId,
            ChildId = dto.ChildId,
            AssignedTo = dto.AssignedTo,
            AssignedBy = user.UserId,
            DueDate = dto.DueDate,
            Note = dto.Note
        };
        db.Set<VisitAssignment>().Add(assignment);
        audit.Record("CreateAssignment", nameof(VisitAssignment), assignment.Id, new { dto.HouseholdId, dto.AssignedTo, dto.DueDate });
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([assignment], ct))[0];
    }

    public async Task<AssignmentDto> UpdateAssignmentAsync(Guid id, UpdateAssignmentDto dto, CancellationToken ct)
    {
        var assignment = await db.Set<VisitAssignment>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Assignment");
        var isAssignee = assignment.AssignedTo == user.UserId;
        if (!isAssignee && !user.IsSchoolAdmin) throw AppException.Forbidden("Only the assignee or an admin can change this assignment");
        if (dto.Status != assignment.Status) { assignment.Status = dto.Status; if (dto.Status == AssignmentStatus.Done) assignment.UpdatedAt = DateTime.UtcNow; }
        if (user.IsSchoolAdmin)
        {
            if (dto.DueDate is DateOnly due) assignment.DueDate = due;
            if (dto.Note is not null) assignment.Note = dto.Note;
            if (dto.AssignedTo is Guid to)
            {
                if (!await db.Set<SchoolMembership>().AnyAsync(x => x.UserId == to && x.SchoolId == user.SchoolId && x.IsActive, ct))
                    throw AppException.Invalid("Assign the visit to an active member of this school");
                assignment.AssignedTo = to;
            }
        }
        audit.Record("UpdateAssignment", nameof(VisitAssignment), id, new { status = assignment.Status.ToString() });
        await db.SaveChangesAsync(ct);
        return (await ToDtosAsync([assignment], ct))[0];
    }

    public async Task DeleteAssignmentAsync(Guid id, CancellationToken ct)
    {
        var assignment = await db.Set<VisitAssignment>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Assignment");
        if (!user.IsSchoolAdmin && assignment.AssignedBy != user.UserId) throw AppException.Forbidden("Only the creator or an admin can delete an assignment");
        db.Set<VisitAssignment>().Remove(assignment);
        audit.Record("DeleteAssignment", nameof(VisitAssignment), id);
        await db.SaveChangesAsync(ct);
    }

    private async Task<List<AssignmentDto>> ToDtosAsync(List<VisitAssignment> rows, CancellationToken ct)
    {
        if (rows.Count == 0) return [];
        var householdIds = rows.Select(x => x.HouseholdId).Distinct().ToList();
        var households = await db.Set<Household>().Where(x => householdIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FamilyName, ct);
        var childIds = rows.Where(x => x.ChildId != null).Select(x => x.ChildId!.Value).Distinct().ToList();
        var children = await db.Set<Child>().Where(x => childIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        var userIds = rows.Select(x => x.AssignedTo).Distinct().ToList();
        var users = await db.Set<User>().Where(x => userIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        return rows.Select(a => new AssignmentDto(a.Id, a.HouseholdId, households.GetValueOrDefault(a.HouseholdId),
            a.ChildId, a.ChildId is Guid c ? children.GetValueOrDefault(c) : null, a.AssignedTo, users.GetValueOrDefault(a.AssignedTo),
            a.AssignedBy, a.DueDate, a.Status, a.Note, a.Status == AssignmentStatus.Open && a.DueDate < today, a.RowVersion)).ToList();
    }

    // ---------- day route plan ----------
    public async Task<PlanDto> GetPlanAsync(DateOnly? date, CancellationToken ct)
    {
        var day = date ?? DateOnly.FromDateTime(DateTime.UtcNow);
        var uid = user.UserId;
        var plan = await db.Set<VisitPlan>().FirstOrDefaultAsync(x => x.UserId == uid && x.PlanDate == day, ct);
        if (plan is null)
        {
            plan = new VisitPlan { UserId = uid, PlanDate = day };
            db.Set<VisitPlan>().Add(plan);
            await db.SaveChangesAsync(ct);
        }
        return await ToPlanDtoAsync(plan, ct);
    }

    public async Task<PlanStopDto> AddStopAsync(Guid planId, AddPlanStopDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        var plan = await MyPlanAsync(planId, ct);
        if (!await db.Set<Building>().AnyAsync(x => x.Id == dto.BuildingId, ct)) throw AppException.NotFound("Building");
        var existing = await db.Set<VisitPlanStop>().FirstOrDefaultAsync(x => x.PlanId == planId && x.BuildingId == dto.BuildingId, ct);
        if (existing is null)
        {
            var count = await db.Set<VisitPlanStop>().CountAsync(x => x.PlanId == planId, ct);
            existing = new VisitPlanStop { PlanId = planId, BuildingId = dto.BuildingId, HouseholdId = dto.HouseholdId, SortOrder = count };
            db.Set<VisitPlanStop>().Add(existing);
            await db.SaveChangesAsync(ct);
        }
        var stops = await ToPlanDtoAsync(plan, ct);
        return stops.Stops.First(s => s.Id == existing.Id);
    }

    public async Task<PlanStopDto> UpdateStopAsync(Guid stopId, VisitPlanStopStatus status, CancellationToken ct)
    {
        access.RequireWriter();
        var stop = await db.Set<VisitPlanStop>().FirstOrDefaultAsync(x => x.Id == stopId, ct) ?? throw AppException.NotFound("Plan stop");
        var plan = await MyPlanAsync(stop.PlanId, ct);
        stop.Status = status;
        await db.SaveChangesAsync(ct);
        return (await ToPlanDtoAsync(plan, ct)).Stops.First(s => s.Id == stopId);
    }

    public async Task RemoveStopAsync(Guid stopId, CancellationToken ct)
    {
        access.RequireWriter();
        var stop = await db.Set<VisitPlanStop>().FirstOrDefaultAsync(x => x.Id == stopId, ct) ?? throw AppException.NotFound("Plan stop");
        await MyPlanAsync(stop.PlanId, ct);
        db.Set<VisitPlanStop>().Remove(stop);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Reorders the pending stops nearest-first, starting from the given point (or from the first stop when no point is given).</summary>
    public async Task<PlanDto> OptimizeAsync(Guid planId, double? lat, double? lng, CancellationToken ct)
    {
        access.RequireWriter();
        var plan = await MyPlanAsync(planId, ct);
        var stops = await db.Set<VisitPlanStop>().Where(x => x.PlanId == planId).ToListAsync(ct);
        if (stops.Count <= 1) return await ToPlanDtoAsync(plan, ct);
        var buildings = await db.Set<Building>().Where(b => stops.Select(s => s.BuildingId).Contains(b.Id)).ToDictionaryAsync(b => b.Id, ct);
        var remaining = stops.OrderBy(s => s.SortOrder).ToList();
        var ordered = new List<VisitPlanStop>();
        double? curLat = lat, curLng = lng;
        if (curLat is null || curLng is null)
        {
            var first = remaining.FirstOrDefault(s => buildings.TryGetValue(s.BuildingId, out var b) && b.Location != null);
            if (first is not null)
            {
                ordered.Add(first); remaining.Remove(first);
                var loc = buildings[first.BuildingId].Location!;
                curLat = loc.Y; curLng = loc.X;
            }
        }
        while (remaining.Count > 0)
        {
            VisitPlanStop next;
            if (curLat is double cla && curLng is double clo)
            {
                next = remaining.OrderBy(s =>
                {
                    var b = buildings.GetValueOrDefault(s.BuildingId);
                    return b?.Location is null ? double.MaxValue : Geo.Meters(cla, clo, b.Location.Y, b.Location.X);
                }).First();
                var nb = buildings.GetValueOrDefault(next.BuildingId);
                if (nb?.Location is not null) { curLat = nb.Location.Y; curLng = nb.Location.X; }
            }
            else next = remaining[0];
            ordered.Add(next); remaining.Remove(next);
        }
        for (var i = 0; i < ordered.Count; i++) ordered[i].SortOrder = i;
        await db.SaveChangesAsync(ct);
        return await ToPlanDtoAsync(plan, ct);
    }

    private async Task<VisitPlan> MyPlanAsync(Guid planId, CancellationToken ct)
    {
        var plan = await db.Set<VisitPlan>().FirstOrDefaultAsync(x => x.Id == planId, ct) ?? throw AppException.NotFound("Plan");
        if (plan.UserId != user.UserId && !user.IsSchoolAdmin) throw AppException.Forbidden("This is someone else's plan");
        return plan;
    }

    private async Task<PlanDto> ToPlanDtoAsync(VisitPlan plan, CancellationToken ct)
    {
        var stops = await db.Set<VisitPlanStop>().Where(x => x.PlanId == plan.Id).OrderBy(x => x.SortOrder).ToListAsync(ct);
        var ids = stops.Select(s => s.BuildingId).Distinct().ToList();
        var buildings = await db.Set<Building>().Where(b => ids.Contains(b.Id)).ToListAsync(ct);
        var dtos = stops.Select(s =>
        {
            var b = buildings.FirstOrDefault(x => x.Id == s.BuildingId);
            return new PlanStopDto(s.Id, s.BuildingId, b?.Name, b?.AddressLine, b?.Location?.Y, b?.Location?.X, s.SortOrder, s.Status, s.HouseholdId);
        }).ToList();
        return new PlanDto(plan.Id, plan.PlanDate, dtos);
    }
}
