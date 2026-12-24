using Iftiqad.Application;

namespace Iftiqad.Api.Endpoints;

public static class HouseholdEndpoints
{
    public static void MapHouseholds(this RouteGroupBuilder g)
    {
        g.MapGet("/households/{id:guid}", (Guid id, HouseholdService s, CancellationToken ct) => s.GetAsync(id, ct));
        g.MapPut("/households/{id:guid}", (Guid id, UpdateHouseholdDto d, HouseholdService s, CancellationToken ct) => s.UpdateAsync(id, d, ct));
        g.MapPost("/households/{id:guid}/merge", (Guid id, MergeHouseholdBody b, HouseholdService s, CancellationToken ct) =>
            s.MergeAsync(id, b.SourceHouseholdId, ct));
        g.MapPost("/households/{id:guid}/children", (Guid id, AddChildToHouseholdDto d, ChildService s, CancellationToken ct) =>
            s.AddToHouseholdAsync(id, d, ct));
        g.MapPut("/households/{id:guid}/building", async (Guid id, MoveBuildingBody b, ChildService s, CancellationToken ct) =>
        { await s.MoveHouseholdToBuildingAsync(id, b.BuildingId, ct); return Results.NoContent(); });

        g.MapGet("/households/{id:guid}/guardians", (Guid id, HouseholdService s, CancellationToken ct) => s.GuardiansAsync(id, ct));
        g.MapPost("/households/{id:guid}/guardians", (Guid id, GuardianInput d, HouseholdService s, CancellationToken ct) =>
            s.AddGuardianAsync(id, d, ct));
        g.MapPut("/guardians/{id:guid}", (Guid id, GuardianInput d, HouseholdService s, CancellationToken ct) =>
            s.UpdateGuardianAsync(id, d, ct));
        g.MapDelete("/guardians/{id:guid}", async (Guid id, HouseholdService s, CancellationToken ct) =>
        { await s.DeleteGuardianAsync(id, ct); return Results.NoContent(); });
    }
}
