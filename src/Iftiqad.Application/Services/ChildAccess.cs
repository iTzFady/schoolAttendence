using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

/// <summary>The single place that decides which children and classes a user may touch.</summary>
public class ChildAccess(IAppDbContext db, ICurrentUser user)
{
    public IQueryable<Guid> MyClassIds()
    {
        var uid = user.UserId;
        return db.Set<ClassStaff>().Where(x => x.UserId == uid).Select(x => x.ClassId);
    }

    public IQueryable<Child> Accessible() => Accessible(db.Set<Child>());

    /// <summary>Children in the user's classes, plus children granted through a home visit. Admins see everyone.</summary>
    public IQueryable<Child> Accessible(IQueryable<Child> source)
    {
        if (user.IsSchoolAdmin) return source;
        var uid = user.UserId;
        var now = DateTime.UtcNow;
        var myClasses = MyClassIds();
        var enrollments = db.Set<ChildEnrollment>();
        var grants = db.Set<ChildAccessGrant>();
        return source.Where(c =>
            enrollments.Any(e => e.ChildId == c.Id && e.IsActive && myClasses.Contains(e.ClassId)) ||
            grants.Any(g => g.ChildId == c.Id && g.UserId == uid && (g.ExpiresAt == null || g.ExpiresAt > now)));
    }

    public async Task EnsureChildAccessAsync(Guid childId, CancellationToken ct = default)
    {
        if (!await Accessible().AnyAsync(c => c.Id == childId, ct))
            throw AppException.Forbidden("This child is not in one of your classes");
    }

    public async Task EnsureClassAccessAsync(Guid classId, CancellationToken ct = default)
    {
        if (!await db.Set<SchoolClass>().AnyAsync(c => c.Id == classId, ct)) throw AppException.NotFound("Class");
        if (user.IsSchoolAdmin) return;
        var uid = user.UserId;
        if (!await db.Set<ClassStaff>().AnyAsync(x => x.ClassId == classId && x.UserId == uid, ct))
            throw AppException.Forbidden("You are not on this class");
    }

    public void RequireWriter() { if (user.Role < Role.Teacher) throw AppException.Forbidden("Read-only account"); }
    public void RequireAdmin() { if (!user.IsSchoolAdmin) throw AppException.Forbidden("Admins only"); }
}

public class Audit(IAppDbContext db, ICurrentUser user)
{
    /// <summary>Adds an audit row. It is saved together with the caller's next SaveChanges.</summary>
    public void Record(string action, string entityType, Guid? entityId = null, object? metadata = null) =>
        db.Set<AuditLog>().Add(new AuditLog
        {
            UserId = user.UserId,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            IpAddress = user.IpAddress,
            Device = user.Device,
            MetadataJson = metadata is null ? null : System.Text.Json.JsonSerializer.Serialize(metadata)
        });
}
