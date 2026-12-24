using Iftiqad.Application;
using Iftiqad.Domain;

namespace Iftiqad.Api.Endpoints;

public record LinkBody(Guid RelatedChildId, RelationType Type = RelationType.Sibling);

public static class FamilyEndpoints
{
    public static void MapFamily(this RouteGroupBuilder g)
    {
        g.MapGet("/children/{id:guid}/family", (Guid id, FamilyService s, CancellationToken ct) => s.GetFamilyAsync(id, ct));
        g.MapPost("/children/{id:guid}/relationships", (Guid id, LinkBody b, FamilyService s, CancellationToken ct) =>
            s.LinkAsync(id, b.RelatedChildId, b.Type, LinkSource.Manual, ct));
        g.MapDelete("/children/{id:guid}/relationships/{relId:guid}", async (Guid id, Guid relId, FamilyService s, CancellationToken ct) =>
        { await s.RemoveAsync(relId, ct); return Results.NoContent(); });

        g.MapGet("/children/{id:guid}/suggestions", (Guid id, FamilyService s, CancellationToken ct) => s.SuggestionsAsync(id, ct));
        g.MapPost("/suggestions/{id:guid}/accept", (Guid id, FamilyService s, CancellationToken ct) => s.AcceptSuggestionAsync(id, ct));
        g.MapPost("/suggestions/{id:guid}/dismiss", async (Guid id, FamilyService s, CancellationToken ct) =>
        { await s.DismissSuggestionAsync(id, ct); return Results.NoContent(); });
        g.MapGet("/links/recent", (DateTime? from, DateTime? to, Guid? createdBy, int? page, int? pageSize, FamilyService s, CancellationToken ct) =>
            s.RecentLinksAsync(from, to, createdBy, page ?? 1, pageSize ?? 50, ct));
    }
}
