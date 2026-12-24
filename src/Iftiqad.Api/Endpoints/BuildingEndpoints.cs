using Iftiqad.Application;

namespace Iftiqad.Api.Endpoints;

public record MergeHouseholdBody(Guid SourceHouseholdId);
public record MergeBuildingBody(Guid SourceBuildingId);
public record PinBody(double Lat, double Lng, double? AccuracyM, DateTime? CapturedAt, bool Force = false);
public record PhotoBody(Guid? Id, Iftiqad.Domain.PhotoKind Kind, string? Caption = null, Guid? HouseholdId = null,
    double? Lat = null, double? Lng = null, DateTime? TakenAt = null, string? ContentType = null);
public record PhotoOrderBody(List<Guid> PhotoIds);
public record SiblingBody(Guid ChildId, bool SameHome, Iftiqad.Domain.RelationType Relation = Iftiqad.Domain.RelationType.Sibling);

public static class BuildingEndpoints
{
    public static void MapBuildings(this RouteGroupBuilder g)
    {
        g.MapGet("/buildings", (double? lat, double? lng, int? radiusM, string? q, BuildingService s, CancellationToken ct) =>
            s.SearchAsync(lat, lng, radiusM ?? 100, q, ct));
        g.MapPost("/buildings", (CreateBuildingDto d, BuildingService s, CancellationToken ct) => s.CreateAsync(d, ct));
        g.MapGet("/buildings/{id:guid}", (Guid id, BuildingService s, CancellationToken ct) => s.GetAsync(id, ct));
        g.MapPut("/buildings/{id:guid}", (Guid id, UpdateBuildingDto d, BuildingService s, CancellationToken ct) => s.UpdateAsync(id, d, ct));
        g.MapPost("/buildings/{id:guid}/merge", (Guid id, MergeBuildingBody b, BuildingService s, CancellationToken ct) =>
            s.MergeAsync(id, b.SourceBuildingId, ct));

        // Pin the building where the teacher stands. 409 LocationDiffers if the old pin is >100 m away and Force is false.
        g.MapPut("/buildings/{id:guid}/location", (Guid id, PinBody b, BuildingService s, CancellationToken ct) =>
            s.PinAsync(id, b.Lat, b.Lng, b.AccuracyM, b.CapturedAt ?? DateTime.UtcNow, b.Force, ct));

        g.MapGet("/buildings/{id:guid}/photos", (Guid id, BuildingService s, CancellationToken ct) => s.ListPhotosAsync(id, ct));
        g.MapPost("/buildings/{id:guid}/photos", (Guid id, PhotoBody b, BuildingService s, CancellationToken ct) =>
            s.RequestPhotoAsync(id, new PhotoRequest(b.Id, b.Kind, b.Caption, b.HouseholdId, b.Lat, b.Lng, b.TakenAt, b.ContentType ?? "image/jpeg"), ct));
        g.MapPut("/buildings/{id:guid}/photos/order", async (Guid id, PhotoOrderBody b, BuildingService s, CancellationToken ct) =>
        { await s.ReorderPhotosAsync(id, b.PhotoIds, ct); return Results.NoContent(); });
        g.MapPost("/photos/{id:guid}/confirm", async (Guid id, BuildingService s, CancellationToken ct) =>
        { await s.ConfirmPhotoAsync(id, ct); return Results.NoContent(); });
        g.MapPut("/photos/{id:guid}", (Guid id, UpdatePhotoDto d, BuildingService s, CancellationToken ct) => s.UpdatePhotoAsync(id, d, ct));
        g.MapDelete("/photos/{id:guid}", async (Guid id, BuildingService s, CancellationToken ct) =>
        { await s.DeletePhotoAsync(id, ct); return Results.NoContent(); });
    }
}
