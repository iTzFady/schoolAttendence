using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record NotificationDto(Guid Id, string Type, string Title, string Body, string? DataJson, DateTime CreatedAt, DateTime? ReadAt);

public class NotificationService(IAppDbContext db, ICurrentUser user)
{
    public async Task<List<NotificationDto>> ListAsync(bool unreadOnly, CancellationToken ct)
    {
        var uid = user.UserId;
        var query = db.Set<Notification>().Where(x => x.UserId == uid);
        if (unreadOnly) query = query.Where(x => x.ReadAt == null);
        return await query.OrderByDescending(x => x.CreatedAt).Take(100)
            .Select(x => new NotificationDto(x.Id, x.Type, x.Title, x.Body, x.DataJson, x.CreatedAt, x.ReadAt)).ToListAsync(ct);
    }

    public async Task MarkReadAsync(Guid? id, CancellationToken ct)
    {
        var uid = user.UserId;
        var query = db.Set<Notification>().Where(x => x.UserId == uid && x.ReadAt == null);
        if (id is Guid one) query = query.Where(x => x.Id == one);
        foreach (var n in await query.ToListAsync(ct)) n.ReadAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
    }
}
