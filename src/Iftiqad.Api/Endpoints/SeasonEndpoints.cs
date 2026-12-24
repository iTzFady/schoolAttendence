using Iftiqad.Application;

namespace Iftiqad.Api.Endpoints;

public static class SeasonEndpoints
{
    public static void MapSeasons(this RouteGroupBuilder g)
    {
        g.MapGet("/iftiqad-seasons", (Guid? classId, bool? includeEnded, bool? activeOnly, IftiqadSeasonService s, CancellationToken ct) =>
            s.ListAsync(classId, includeEnded ?? false, activeOnly ?? false, ct));
        g.MapPost("/iftiqad-seasons", (CreateIftiqadSeasonDto d, IftiqadSeasonService s, CancellationToken ct) =>
            s.CreateAsync(d, ct));
        g.MapGet("/iftiqad-seasons/{id:guid}", (Guid id, IftiqadSeasonService s, CancellationToken ct) =>
            s.GetAsync(id, ct));
        g.MapPut("/iftiqad-seasons/{id:guid}", (Guid id, UpdateIftiqadSeasonDto d, IftiqadSeasonService s, CancellationToken ct) =>
            s.UpdateAsync(id, d, ct));
        g.MapPost("/iftiqad-seasons/{id:guid}/close", (Guid id, IftiqadSeasonService s, CancellationToken ct) =>
            s.CloseAsync(id, ct));
        g.MapPost("/iftiqad-seasons/{id:guid}/reopen", (Guid id, IftiqadSeasonService s, CancellationToken ct) =>
            s.ReopenAsync(id, ct));
        g.MapDelete("/iftiqad-seasons/{id:guid}/children/{childId:guid}/visited", async (Guid id, Guid childId,
            IftiqadSeasonService s, CancellationToken ct) =>
        {
            await s.UnmarkChildAsync(id, childId, ct);
            return Results.NoContent();
        });
    }
}
