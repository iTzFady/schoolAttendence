using Iftiqad.Application;
using Iftiqad.Domain;

namespace Iftiqad.Api.Endpoints;

public record MoveHouseholdBody(Guid HouseholdId);
public record MoveBuildingBody(Guid BuildingId);
public record ChangeClassBody(Guid ClassId);
public record ContactBody(Guid? Id, Guid? GuardianId, ContactChannel Channel, DateTime? OccurredAt, string? Note);

public static class ChildrenEndpoints
{
    public static void MapChildren(this RouteGroupBuilder g)
    {
        g.MapGet("/children", (Guid? classId, ChildStatus? status, string? q, bool? needsPinning, bool? hasLocation, bool? needsVisit,
            int? page, int? pageSize, ChildService s, CancellationToken ct) =>
            s.ListAsync(new ChildQuery(classId, status, q, needsPinning, hasLocation, needsVisit, page ?? 1, pageSize ?? 50), ct));
        g.MapGet("/children/lookup", (string q, ChildService s, CancellationToken ct) => s.LookupAsync(q, ct));
        g.MapPost("/children", (CreateChildDto d, ChildService s, CancellationToken ct) => s.CreateAsync(d, ct));
        g.MapGet("/children/{id:guid}", (Guid id, ChildService s, CancellationToken ct) => s.GetAsync(id, ct));
        g.MapPut("/children/{id:guid}", (Guid id, UpdateChildDto d, ChildService s, CancellationToken ct) => s.UpdateAsync(id, d, ct));
        g.MapDelete("/children/{id:guid}", async (Guid id, ChildService s, CancellationToken ct) =>
        { await s.DeleteAsync(id, ct); return Results.NoContent(); });
        g.MapPost("/children/{id:guid}/photo", (Guid id, string? contentType, ChildService s, CancellationToken ct) =>
            s.PhotoUploadUrlAsync(id, contentType ?? "image/jpeg", ct));
        g.MapPut("/children/{id:guid}/enrollment", async (Guid id, ChangeClassBody b, ChildService s, CancellationToken ct) =>
        { await s.ChangeClassAsync(id, b.ClassId, ct); return Results.NoContent(); });
        g.MapPost("/children/{id:guid}/move-household", async (Guid id, MoveHouseholdBody b, ChildService s, CancellationToken ct) =>
        { await s.MoveHouseholdAsync(id, b.HouseholdId, ct); return Results.NoContent(); });
        g.MapGet("/children/{id:guid}/attendance", (Guid id, DateOnly? from, DateOnly? to, AttendanceService s, CancellationToken ct) =>
            s.ChildAttendanceAsync(id, from, to, ct));
        g.MapGet("/children/{id:guid}/attendance/summary", (Guid id, AttendanceService s, CancellationToken ct) =>
            s.ChildSummaryAsync(id, ct));
        g.MapGet("/children/{id:guid}/timeline", (Guid id, ChildService s, CancellationToken ct) => s.TimelineAsync(id, ct));
        g.MapGet("/children/{id:guid}/contacts", (Guid id, int? page, int? pageSize, VisitService s, CancellationToken ct) =>
            s.ListContactsAsync(id, page ?? 1, pageSize ?? 50, ct));
        g.MapPost("/children/{id:guid}/contacts", async (Guid id, ContactBody b, VisitService s, CancellationToken ct) =>
            await s.LogContactAsync(new ContactLogDto(b.Id ?? Guid.NewGuid(), id, b.GuardianId, b.Channel, b.OccurredAt ?? DateTime.UtcNow, b.Note), ct));
    }
}
