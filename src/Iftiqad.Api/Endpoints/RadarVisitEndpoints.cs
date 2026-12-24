using Iftiqad.Application;
using Iftiqad.Domain;

namespace Iftiqad.Api.Endpoints;

public record AssignmentStatusBody(AssignmentStatus Status);
public record PlanStopStatusBody(VisitPlanStopStatus Status);

public static class RadarVisitEndpoints
{
    public static void MapRadarAndVisits(this RouteGroupBuilder g)
    {
        g.MapGet("/radar", (double lat, double lng, int? radiusM, Guid? classId, string? sort, bool? onlyMine, RadarService s, CancellationToken ct) =>
            s.NearbyAsync(lat, lng, radiusM ?? 500, classId, sort ?? "distance", onlyMine ?? false, ct));
        g.MapGet("/radar/needs-pinning", (RadarService s, CancellationToken ct) => s.NeedsPinningAsync(ct));

        g.MapPost("/visits", (CreateVisitDto d, VisitService s, CancellationToken ct) => s.CreateAsync(d, ct));
        g.MapGet("/visits", (Guid? childId, Guid? householdId, Guid? visitedBy, DateTime? from, DateTime? to, int? page, int? pageSize,
            VisitService s, CancellationToken ct) => s.ListAsync(childId, householdId, visitedBy, from, to, page ?? 1, pageSize ?? 50, ct));
        g.MapGet("/visits/{id:guid}", (Guid id, VisitService s, CancellationToken ct) => s.GetAsync(id, ct));
        g.MapPut("/visits/{id:guid}", (Guid id, UpdateVisitDto d, VisitService s, CancellationToken ct) => s.UpdateAsync(id, d, ct));
        g.MapDelete("/visits/{id:guid}", async (Guid id, VisitService s, CancellationToken ct) =>
        { await s.DeleteAsync(id, ct); return Results.NoContent(); });
        g.MapPost("/visits/{id:guid}/children", (Guid id, SiblingBody b, VisitService s, CancellationToken ct) =>
            s.AddSiblingAsync(id, new SiblingInput(b.ChildId, b.SameHome, b.Relation), ct));
        g.MapPost("/visits/{id:guid}/photo", (Guid id, string? contentType, VisitService s, CancellationToken ct) =>
            s.PhotoUploadUrlAsync(id, contentType ?? "image/jpeg", ct));

        g.MapPost("/contacts", (ContactLogDto d, VisitService s, CancellationToken ct) => s.LogContactAsync(d, ct));

        // ----- visit assignments -----
        g.MapGet("/assignments", (bool? mineOnly, AssignmentStatus? status, int? page, int? pageSize, PlanningService s, CancellationToken ct) =>
            s.ListAssignmentsAsync(mineOnly ?? false, status, page ?? 1, pageSize ?? 50, ct));
        g.MapPost("/assignments", (SaveAssignmentDto d, PlanningService s, CancellationToken ct) => s.CreateAssignmentAsync(d, ct));
        g.MapPut("/assignments/{id:guid}", (Guid id, UpdateAssignmentDto d, PlanningService s, CancellationToken ct) => s.UpdateAssignmentAsync(id, d, ct));
        g.MapDelete("/assignments/{id:guid}", async (Guid id, PlanningService s, CancellationToken ct) =>
        { await s.DeleteAssignmentAsync(id, ct); return Results.NoContent(); });

        // ----- day route plan -----
        g.MapGet("/plans/day", (DateOnly? date, PlanningService s, CancellationToken ct) => s.GetPlanAsync(date, ct));
        g.MapPost("/plans/{planId:guid}/stops", (Guid planId, AddPlanStopDto d, PlanningService s, CancellationToken ct) => s.AddStopAsync(planId, d, ct));
        g.MapPut("/plan-stops/{stopId:guid}", (Guid stopId, PlanStopStatusBody b, PlanningService s, CancellationToken ct) =>
            s.UpdateStopAsync(stopId, b.Status, ct));
        g.MapDelete("/plan-stops/{stopId:guid}", async (Guid stopId, PlanningService s, CancellationToken ct) =>
        { await s.RemoveStopAsync(stopId, ct); return Results.NoContent(); });
        g.MapPost("/plans/{planId:guid}/optimize", (Guid planId, double? lat, double? lng, PlanningService s, CancellationToken ct) =>
            s.OptimizeAsync(planId, lat, lng, ct));
    }
}
