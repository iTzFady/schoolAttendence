using Iftiqad.Application;
using Iftiqad.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Api.Endpoints;

public record AuditLogPage(IReadOnlyList<AuditLogRow> Items, int Total);
public record AuditLogRow(Guid Id, Guid UserId, string? UserName, string Action, string EntityType, Guid? EntityId,
    string? IpAddress, string? Device, string? MetadataJson, DateTime CreatedAt);

public static class AdminEndpoints
{
    public static void MapAdmin(this RouteGroupBuilder g)
    {
        // ----- academic years -----
        g.MapGet("/academic-years", (AdminService s, CancellationToken ct) => s.YearsAsync(ct));
        g.MapPost("/academic-years", (YearDto d, AdminService s, CancellationToken ct) => s.CreateYearAsync(d, ct));
        g.MapPut("/academic-years/{id:guid}", (Guid id, YearDto d, AdminService s, CancellationToken ct) => s.UpdateYearAsync(id, d, ct));
        g.MapPost("/academic-years/{id:guid}/current", (Guid id, AdminService s, CancellationToken ct) => s.SetCurrentYearAsync(id, ct));

        // ----- classes -----
        g.MapGet("/classes", (AdminService s, CancellationToken ct) => s.MyClassesAsync(ct));
        g.MapPost("/classes", (CreateClassDto d, AdminService s, CancellationToken ct) => s.CreateClassAsync(d, ct));
        g.MapGet("/classes/{id:guid}", (Guid id, AdminService s, CancellationToken ct) => s.GetClassAsync(id, ct));
        g.MapPut("/classes/{id:guid}", (Guid id, UpdateClassDto d, AdminService s, CancellationToken ct) => s.UpdateClassAsync(id, d, ct));
        g.MapDelete("/classes/{id:guid}", async (Guid id, AdminService s, CancellationToken ct) =>
        { await s.DeleteClassAsync(id, ct); return Results.NoContent(); });
        g.MapGet("/classes/{id:guid}/children", (Guid id, AdminService s, CancellationToken ct) => s.RosterAsync(id, ct));
        g.MapGet("/classes/{id:guid}/staff", (Guid id, AdminService s, CancellationToken ct) => s.ClassStaffAsync(id, ct));
        g.MapPut("/classes/{id:guid}/staff", async (Guid id, List<StaffAssignment> staff, AdminService s, CancellationToken ct) =>
        { await s.SetClassStaffAsync(id, staff, ct); return Results.NoContent(); });
        g.MapPost("/classes/{id:guid}/promote", (Guid id, PromoteDto d, AdminService s, CancellationToken ct) => s.PromoteAsync(id, d, ct));

        // ----- staff -----
        g.MapGet("/staff", (string? q, int? page, int? pageSize, AdminService s, CancellationToken ct) =>
            s.StaffAsync(q, page ?? 1, pageSize ?? 50, ct));
        g.MapPost("/staff", async (InviteStaffDto d, AdminService s, IEmailSender email, ICurrentUser cu, IAppDbContext db, IConfiguration config,
            ILoggerFactory logs, CancellationToken ct) =>
        {
            var result = await s.InviteStaffAsync(d, ct);
            if (result.InviteToken is { } token && !string.IsNullOrWhiteSpace(d.Email))
            {
                var template = config["App:InviteUrl"] ?? "iftiqad://accept-invite?token={token}";
                var link = template.Replace("{token}", Uri.EscapeDataString(token));
                var schoolName = await db.Set<Iftiqad.Domain.School>().Where(x => x.Id == cu.SchoolId).Select(x => x.Name).FirstOrDefaultAsync(ct) ?? "Iftiqad";
                var (subject, html) = ServerText.InviteEmail(d.PreferredLanguage ?? "ar", d.FullName ?? d.Email, schoolName, link);
                try { await email.SendAsync(d.Email.Trim().ToLowerInvariant(), subject, html, ct); }
                catch (Exception ex) { logs.CreateLogger("AdminEndpoints").LogWarning(ex, "Could not send the staff invite email"); }
            }
            return result;
        });
        g.MapPut("/staff/{userId:guid}", (Guid userId, UpdateStaffDto d, AdminService s, CancellationToken ct) => s.UpdateStaffAsync(userId, d, ct));
        g.MapDelete("/staff/{userId:guid}", async (Guid userId, AdminService s, CancellationToken ct) =>
        { await s.DeactivateStaffAsync(userId, ct); return Results.NoContent(); });

        // ----- custom fields -----
        g.MapGet("/custom-fields", (HouseholdService s, CancellationToken ct) => s.CustomFieldsAsync(ct));
        g.MapPost("/custom-fields", (SaveCustomFieldDto d, HouseholdService s, CancellationToken ct) => s.CreateCustomFieldAsync(d, ct));
        g.MapPut("/custom-fields/{id:guid}", (Guid id, SaveCustomFieldDto d, HouseholdService s, CancellationToken ct) => s.UpdateCustomFieldAsync(id, d, ct));
        g.MapDelete("/custom-fields/{id:guid}", async (Guid id, HouseholdService s, CancellationToken ct) =>
        { await s.DeleteCustomFieldAsync(id, ct); return Results.NoContent(); });

        // ----- audit trail (privacy: who looked at which child, who saw guardian numbers) -----
        g.MapGet("/audit-logs", async (Guid? userId, string? entityType, Guid? entityId, string? action, DateTime? from, DateTime? to,
            int? page, int? pageSize, IAppDbContext db, ChildAccess access, CancellationToken ct) =>
        {
            access.RequireAdmin();
            var query = db.Set<Iftiqad.Domain.AuditLog>().AsQueryable();
            if (userId is Guid u) query = query.Where(x => x.UserId == u);
            if (!string.IsNullOrEmpty(entityType)) query = query.Where(x => x.EntityType == entityType);
            if (entityId is Guid eid) query = query.Where(x => x.EntityId == eid);
            if (!string.IsNullOrEmpty(action)) query = query.Where(x => x.Action == action);
            if (from is DateTime f) query = query.Where(x => x.CreatedAt >= f.ToUniversalTime());
            if (to is DateTime t) query = query.Where(x => x.CreatedAt <= t.ToUniversalTime());
            var total = await query.CountAsync(ct);
            var (_, size, skip) = Paging.Normalize(page ?? 1, pageSize ?? 50);
            var rows = await query.OrderByDescending(x => x.CreatedAt).Skip(skip).Take(size).ToListAsync(ct);
            var ids = rows.Select(x => x.UserId).Distinct().ToList();
            var names = await db.Set<Iftiqad.Domain.User>().Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
            var items = rows.Select(x => new AuditLogRow(x.Id, x.UserId, names.GetValueOrDefault(x.UserId), x.Action, x.EntityType, x.EntityId,
                x.IpAddress, x.Device, x.MetadataJson, x.CreatedAt)).ToList();
            return new AuditLogPage(items, total);
        });
    }
}
