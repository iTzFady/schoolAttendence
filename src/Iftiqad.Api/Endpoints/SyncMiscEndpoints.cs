using Iftiqad.Api.Infrastructure;
using Iftiqad.Application;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Api.Endpoints;

public static class SyncMiscEndpoints
{
    public static void MapSync(this RouteGroupBuilder g)
    {
        g.MapGet("/sync/pull", (long? since, SyncService s, CancellationToken ct) => s.PullAsync(since ?? 0, ct)).RequireRateLimiting("sync");
        g.MapPost("/sync/push", (PushRequest r, SyncService s, CancellationToken ct) => s.PushAsync(r, ct)).RequireRateLimiting("sync");
    }

    public static void MapMisc(this RouteGroupBuilder g)
    {
        g.MapGet("/notifications", (bool? unread, NotificationService s, CancellationToken ct) => s.ListAsync(unread ?? false, ct));
        g.MapGet("/notifications/unread-count", async (ICurrentUser user, IAppDbContext db, CancellationToken ct) =>
            new { count = await db.Set<Notification>().CountAsync(x => x.UserId == user.UserId && x.ReadAt == null, ct) });
        g.MapPost("/notifications/read-all", async (NotificationService s, CancellationToken ct) =>
        { await s.MarkReadAsync(null, ct); return Results.NoContent(); });
        g.MapPost("/notifications/{id:guid}/read", async (Guid id, NotificationService s, CancellationToken ct) =>
        { await s.MarkReadAsync(id, ct); return Results.NoContent(); });

        // Signed download URL for a photo key the app got from sync. Keys of other schools are refused.
        g.MapGet("/media/sign", (string key, ICurrentUser user, IFileStorage storage) =>
            key.StartsWith($"schools/{user.SchoolId}/", StringComparison.Ordinal) && !key.Contains("..") &&
            key.Split('/').All(part => part.Length > 0 && part != "." && part != "..")
                ? Results.Ok(new { url = storage.DownloadUrl(key, TimeSpan.FromMinutes(10)) })
                : Problems.Result(403, "forbidden", "Not your school's file"));
    }
}
