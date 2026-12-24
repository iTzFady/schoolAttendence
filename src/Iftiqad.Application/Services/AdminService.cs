using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record YearDto(Guid? Id, string Name, DateOnly StartDate, DateOnly EndDate, bool IsCurrent);
public record ClassDto(Guid Id, string Name, string? GradeLevel, int SortOrder, Guid AcademicYearId, bool IsActive,
    int ChildrenCount = 0, string? LeaderName = null, DateOnly? LastSessionDate = null);
public record CreateClassDto(Guid? Id, Guid AcademicYearId, string Name, string? GradeLevel, int SortOrder);
public record UpdateClassDto(Guid AcademicYearId, string Name, string? GradeLevel, int SortOrder, bool IsActive);
public record StaffAssignment(Guid UserId, ClassStaffRole Role);
public record ClassStaffDto(Guid UserId, string FullName, string Email, string? Phone, ClassStaffRole Role);
public record InviteStaffDto(string Email, string FullName, string? Phone, string? TempPassword, Role Role, string? PreferredLanguage = null);
public record UpdateStaffDto(Role Role, bool IsActive);
public record StaffDto(Guid UserId, string FullName, string Email, string? Phone, Role Role, bool IsActive, List<ClassStaffDto>? Classes = null);
public record InviteResult(Guid UserId, string? InviteToken, bool Created);
public record RosterChild(Guid ChildId, string FullName, string? PhotoKey, string? PhotoUrl);
public record PromoteDto(Guid TargetClassId, Guid? AcademicYearId = null);
public record PromoteResult(int Moved, Guid SourceClassId, Guid TargetClassId);

public class AdminService(IAppDbContext db, ICurrentUser user, ChildAccess access, IPasswordService passwords, AuthService auth, IFileStorage storage, Audit audit)
{
    // ---------- academic years ----------
    public async Task<List<YearDto>> YearsAsync(CancellationToken ct) =>
        await db.Set<AcademicYear>().OrderByDescending(x => x.StartDate).Select(x => new YearDto(x.Id, x.Name, x.StartDate, x.EndDate, x.IsCurrent)).ToListAsync(ct);

    public async Task<YearDto> CreateYearAsync(YearDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (string.IsNullOrWhiteSpace(dto.Name)) throw AppException.Invalid("Name is required");
        if (dto.EndDate < dto.StartDate) throw AppException.Invalid("End date must be after the start date");
        if (dto.IsCurrent) await ClearCurrentYearAsync(ct);
        var year = new AcademicYear { Id = dto.Id ?? Guid.NewGuid(), Name = dto.Name.Trim(), StartDate = dto.StartDate, EndDate = dto.EndDate, IsCurrent = dto.IsCurrent };
        db.Set<AcademicYear>().Add(year);
        audit.Record("CreateAcademicYear", nameof(AcademicYear), year.Id);
        await db.SaveChangesAsync(ct);
        return new YearDto(year.Id, year.Name, year.StartDate, year.EndDate, year.IsCurrent);
    }

    public async Task<YearDto> UpdateYearAsync(Guid id, YearDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        var year = await db.Set<AcademicYear>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Academic year");
        if (string.IsNullOrWhiteSpace(dto.Name)) throw AppException.Invalid("Name is required");
        if (dto.EndDate < dto.StartDate) throw AppException.Invalid("End date must be after the start date");
        if (dto.IsCurrent && !year.IsCurrent) await ClearCurrentYearAsync(ct);
        year.Name = dto.Name.Trim(); year.StartDate = dto.StartDate; year.EndDate = dto.EndDate; year.IsCurrent = dto.IsCurrent;
        await db.SaveChangesAsync(ct);
        return new YearDto(year.Id, year.Name, year.StartDate, year.EndDate, year.IsCurrent);
    }

    public async Task<YearDto> SetCurrentYearAsync(Guid id, CancellationToken ct)
    {
        access.RequireAdmin();
        var year = await db.Set<AcademicYear>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Academic year");
        await ClearCurrentYearAsync(ct);
        year.IsCurrent = true;
        await db.SaveChangesAsync(ct);
        return new YearDto(year.Id, year.Name, year.StartDate, year.EndDate, year.IsCurrent);
    }

    private async Task ClearCurrentYearAsync(CancellationToken ct)
    {
        foreach (var other in await db.Set<AcademicYear>().Where(x => x.IsCurrent).ToListAsync(ct)) other.IsCurrent = false;
    }

    // ---------- classes ----------
    public async Task<List<ClassDto>> MyClassesAsync(CancellationToken ct)
    {
        var query = db.Set<SchoolClass>().Where(x => x.IsActive);
        if (!user.IsSchoolAdmin) { var mine = access.MyClassIds(); query = query.Where(x => mine.Contains(x.Id)); }
        var classes = await query.OrderBy(x => x.SortOrder).ThenBy(x => x.Name).ToListAsync(ct);
        return await EnrichAsync(classes, ct);
    }

    private async Task<List<ClassDto>> EnrichAsync(List<SchoolClass> classes, CancellationToken ct)
    {
        var ids = classes.Select(x => x.Id).ToList();
        var counts = await db.Set<ChildEnrollment>().Where(x => x.IsActive && ids.Contains(x.ClassId)).GroupBy(x => x.ClassId)
            .Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.Count, ct);
        var leaders = await (from s in db.Set<ClassStaff>().Where(x => ids.Contains(x.ClassId) && x.StaffRole == ClassStaffRole.Leader)
                             join u in db.Set<User>() on s.UserId equals u.Id
                             select new { s.ClassId, u.FullName }).ToListAsync(ct);
        var lastSessions = await db.Set<AttendanceSession>().Where(x => ids.Contains(x.ClassId) && x.IsCounted && x.SessionType == SessionType.Regular)
            .GroupBy(x => x.ClassId).Select(g => new { g.Key, Last = g.Max(x => x.SessionDate) }).ToDictionaryAsync(x => x.Key, x => x.Last, ct);
        return classes.Select(c => new ClassDto(c.Id, c.Name, c.GradeLevel, c.SortOrder, c.AcademicYearId, c.IsActive,
            counts.GetValueOrDefault(c.Id), leaders.FirstOrDefault(x => x.ClassId == c.Id)?.FullName, lastSessions.TryGetValue(c.Id, out var d) ? d : null)).ToList();
    }

    public async Task<ClassDto> GetClassAsync(Guid id, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(id, ct);
        var klass = await db.Set<SchoolClass>().FirstAsync(x => x.Id == id, ct);
        return (await EnrichAsync([klass], ct))[0];
    }

    public async Task<ClassDto> CreateClassAsync(CreateClassDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (string.IsNullOrWhiteSpace(dto.Name)) throw AppException.Invalid("Name is required");
        if (!await db.Set<AcademicYear>().AnyAsync(x => x.Id == dto.AcademicYearId, ct)) throw AppException.NotFound("Academic year");
        var klass = new SchoolClass { Id = dto.Id ?? Guid.NewGuid(), AcademicYearId = dto.AcademicYearId, Name = dto.Name.Trim(), GradeLevel = dto.GradeLevel, SortOrder = dto.SortOrder };
        db.Set<SchoolClass>().Add(klass);
        audit.Record("CreateClass", nameof(SchoolClass), klass.Id);
        await db.SaveChangesAsync(ct);
        return (await EnrichAsync([klass], ct))[0];
    }

    public async Task<ClassDto> UpdateClassAsync(Guid id, UpdateClassDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        var klass = await db.Set<SchoolClass>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Class");
        if (string.IsNullOrWhiteSpace(dto.Name)) throw AppException.Invalid("Name is required");
        if (!await db.Set<AcademicYear>().AnyAsync(x => x.Id == dto.AcademicYearId, ct)) throw AppException.NotFound("Academic year");
        klass.AcademicYearId = dto.AcademicYearId; klass.Name = dto.Name.Trim(); klass.GradeLevel = dto.GradeLevel; klass.SortOrder = dto.SortOrder; klass.IsActive = dto.IsActive;
        if (!klass.IsActive) await SyncReset.BumpClassStaffAsync(db, user.SchoolId, [id], ct);
        await db.SaveChangesAsync(ct);
        return (await EnrichAsync([klass], ct))[0];
    }

    public async Task DeleteClassAsync(Guid id, CancellationToken ct)
    {
        access.RequireAdmin();
        var klass = await db.Set<SchoolClass>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw AppException.NotFound("Class");
        var active = await db.Set<ChildEnrollment>().CountAsync(x => x.ClassId == id && x.IsActive, ct);
        if (active > 0) throw AppException.Conflict("class_not_empty", $"This class still has {active} children. Move them first.", new { active });
        await SyncReset.BumpClassStaffAsync(db, user.SchoolId, [id], ct);
        foreach (var cs in await db.Set<ClassStaff>().Where(x => x.ClassId == id).ToListAsync(ct)) db.Set<ClassStaff>().Remove(cs);
        db.Set<SchoolClass>().Remove(klass);
        audit.Record("DeleteClass", nameof(SchoolClass), id);
        await db.SaveChangesAsync(ct);
    }

    public async Task<List<RosterChild>> RosterAsync(Guid classId, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        var rows = await (from e in db.Set<ChildEnrollment>().Where(x => x.ClassId == classId && x.IsActive)
                          join c in db.Set<Child>().Where(x => x.Status == ChildStatus.Active) on e.ChildId equals c.Id
                          orderby c.FullName
                          select new { c.Id, c.FullName, c.PhotoKey }).ToListAsync(ct);
        return rows.Select(x => new RosterChild(x.Id, x.FullName, x.PhotoKey,
            string.IsNullOrEmpty(x.PhotoKey) ? null : storage.DownloadUrl(x.PhotoKey, TimeSpan.FromMinutes(30)))).ToList();
    }

    public async Task<List<ClassStaffDto>> ClassStaffAsync(Guid classId, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        return await (from s in db.Set<ClassStaff>().Where(x => x.ClassId == classId)
                      join u in db.Set<User>() on s.UserId equals u.Id
                      orderby s.StaffRole descending, u.FullName
                      select new ClassStaffDto(u.Id, u.FullName, u.Email, u.Phone, s.StaffRole)).ToListAsync(ct);
    }

    /// <summary>Replaces the staff of a class and tells affected phones to resync.</summary>
    public async Task SetClassStaffAsync(Guid classId, List<StaffAssignment> staff, CancellationToken ct)
    {
        access.RequireAdmin();
        if (!await db.Set<SchoolClass>().AnyAsync(x => x.Id == classId, ct)) throw AppException.NotFound("Class");
        var wanted = staff.GroupBy(x => x.UserId).Select(g => new StaffAssignment(g.Key, g.Last().Role)).ToList();
        var members = await db.Set<SchoolMembership>().Where(x => x.SchoolId == user.SchoolId && wanted.Select(w => w.UserId).Contains(x.UserId) && x.IsActive).Select(x => x.UserId).ToListAsync(ct);
        if (members.Count != wanted.Count) throw AppException.Invalid("Every staff member must be an active member of this school");

        var current = await db.Set<ClassStaff>().Where(x => x.ClassId == classId).ToListAsync(ct);
        var affected = current.Select(x => x.UserId).Concat(wanted.Select(x => x.UserId)).Distinct().ToList();
        foreach (var gone in current.Where(c => wanted.All(s => s.UserId != c.UserId)))
        {   // soft delete, so the unique (class, user) index needs the row removed from the active set only
            db.Set<ClassStaff>().Remove(gone);
        }
        foreach (var s in wanted)
        {
            var existing = current.FirstOrDefault(x => x.UserId == s.UserId);
            if (existing is null) db.Set<ClassStaff>().Add(new ClassStaff { ClassId = classId, UserId = s.UserId, StaffRole = s.Role });
            else existing.StaffRole = s.Role;
        }
        await SyncReset.BumpAsync(db, user.SchoolId, affected, ct);
        audit.Record("UpdateClassStaff", nameof(SchoolClass), classId, new { staff = wanted.Count });
        await db.SaveChangesAsync(ct);
    }

    public async Task<PromoteResult> PromoteAsync(Guid sourceClassId, PromoteDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (sourceClassId == dto.TargetClassId) throw AppException.Invalid("Choose a different target class");
        var classes = await db.Set<SchoolClass>().Where(x => x.Id == sourceClassId || x.Id == dto.TargetClassId).ToListAsync(ct);
        _ = classes.FirstOrDefault(x => x.Id == sourceClassId) ?? throw AppException.NotFound("Source class");
        var target = classes.FirstOrDefault(x => x.Id == dto.TargetClassId) ?? throw AppException.NotFound("Target class");
        var yearId = dto.AcademicYearId ?? target.AcademicYearId;
        if (yearId != target.AcademicYearId) throw AppException.Invalid("Target class does not belong to that academic year");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var active = await db.Set<ChildEnrollment>().Where(x => x.ClassId == sourceClassId && x.IsActive).ToListAsync(ct);
        foreach (var e in active)
        {
            e.IsActive = false; e.EndDate = today;
            db.Set<ChildEnrollment>().Add(new ChildEnrollment { ChildId = e.ChildId, ClassId = target.Id, AcademicYearId = yearId, StartDate = today, IsActive = true });
        }
        await SyncReset.BumpClassStaffAsync(db, user.SchoolId, [sourceClassId, dto.TargetClassId], ct);
        audit.Record("PromoteClass", nameof(SchoolClass), sourceClassId, new { targetClassId = dto.TargetClassId, moved = active.Count });
        await db.SaveChangesAsync(ct);
        return new PromoteResult(active.Count, sourceClassId, dto.TargetClassId);
    }

    // ---------- staff ----------
    public async Task<Paged<StaffDto>> StaffAsync(string? q, int page, int pageSize, CancellationToken ct)
    {
        access.RequireAdmin();
        var sid = user.SchoolId;
        var query = from m in db.Set<SchoolMembership>().Where(x => x.SchoolId == sid && x.IsActive)
                    join u in db.Set<User>() on m.UserId equals u.Id
                    select new { m, u };
        if (!string.IsNullOrWhiteSpace(q))
        {
            var p = $"%{q.Trim()}%";
            query = query.Where(x => EF.Functions.ILike(x.u.FullName, p) || EF.Functions.ILike(x.u.Email, p));
        }
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await query.OrderBy(x => x.u.FullName).Skip(skip).Take(size).ToListAsync(ct);
        var userIds = rows.Select(x => x.u.Id).ToList();
        var staffRows = await (from s in db.Set<ClassStaff>().Where(x => userIds.Contains(x.UserId))
                               join k in db.Set<SchoolClass>() on s.ClassId equals k.Id
                               join u in db.Set<User>() on s.UserId equals u.Id
                               select new { s.UserId, k.Id, k.Name, u.FullName, u.Email, u.Phone, s.StaffRole }).ToListAsync(ct);
        var items = rows.Select(x => new StaffDto(x.u.Id, x.u.FullName, x.u.Email, x.u.Phone, x.m.Role, x.m.IsActive,
            staffRows.Where(c => c.UserId == x.u.Id).Select(c => new ClassStaffDto(c.UserId, c.FullName, c.Email, c.Phone, c.StaffRole)).ToList())).ToList();
        return new Paged<StaffDto>(items, total);
    }

    /// <summary>Invites a teacher/admin to the school. Returns an invite token when the person has to choose a password.</summary>
    public async Task<InviteResult> InviteStaffAsync(InviteStaffDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (dto.Role >= Role.OrgAdmin && user.Role < Role.OrgAdmin) throw AppException.Forbidden("Only org admins can create org admins");
        var email = (dto.Email ?? "").Trim().ToLowerInvariant();
        if (!email.Contains('@') || email.Length < 5) throw AppException.Invalid("A valid email is required");
        var account = await db.Set<User>().FirstOrDefaultAsync(x => x.Email == email, ct);
        var created = false;
        if (account is null)
        {
            if (string.IsNullOrWhiteSpace(dto.FullName)) throw AppException.Invalid("Full name is required");
            created = true;
            account = new User
            {
                Email = email,
                FullName = dto.FullName.Trim(),
                Phone = dto.Phone,
                PreferredLanguage = ServerText.Normalize(dto.PreferredLanguage),
                PasswordHash = passwords.Hash(string.IsNullOrEmpty(dto.TempPassword) ? Guid.NewGuid().ToString("N") + "!Aa1" : dto.TempPassword)
            };
            if (!string.IsNullOrEmpty(dto.TempPassword) && dto.TempPassword.Length < 8) throw AppException.Invalid("Password must be at least 8 characters");
            db.Set<User>().Add(account);
        }
        else if (!string.IsNullOrWhiteSpace(dto.FullName)) account.FullName = dto.FullName.Trim();

        var sid = user.SchoolId;
        var membership = await db.Set<SchoolMembership>().FirstOrDefaultAsync(x => x.UserId == account.Id && x.SchoolId == sid, ct);
        if (membership is null)
        {
            membership = new SchoolMembership { UserId = account.Id, SchoolId = sid, Role = dto.Role, SyncResetAt = DateTime.UtcNow };
            db.Set<SchoolMembership>().Add(membership);
        }
        else { membership.Role = dto.Role; membership.IsActive = true; membership.SyncResetAt = DateTime.UtcNow; }
        audit.Record("InviteStaff", nameof(User), account.Id, new { email, role = dto.Role.ToString() });
        await db.SaveChangesAsync(ct);

        string? inviteToken = null;
        if (created && string.IsNullOrEmpty(dto.TempPassword))
            inviteToken = await auth.CreateTokenAsync(account.Id, TokenPurpose.Invite, AuthService.InviteTtl, ct);
        return new InviteResult(account.Id, inviteToken, created);
    }

    public async Task<StaffDto> UpdateStaffAsync(Guid userId, UpdateStaffDto dto, CancellationToken ct)
    {
        access.RequireAdmin();
        if (dto.Role >= Role.OrgAdmin && user.Role < Role.OrgAdmin) throw AppException.Forbidden("Only org admins can grant org admin");
        if (userId == user.UserId && (!dto.IsActive || dto.Role < Role.SchoolAdmin)) throw AppException.Invalid("You cannot remove your own admin access");
        var sid = user.SchoolId;
        var membership = await db.Set<SchoolMembership>().FirstOrDefaultAsync(x => x.UserId == userId && x.SchoolId == sid, ct)
                         ?? throw AppException.NotFound("Staff member");
        membership.Role = dto.Role; membership.IsActive = dto.IsActive; membership.SyncResetAt = DateTime.UtcNow;
        var u = await db.Set<User>().FirstAsync(x => x.Id == userId, ct);
        audit.Record("UpdateStaff", nameof(User), userId, new { role = dto.Role.ToString(), dto.IsActive });
        await db.SaveChangesAsync(ct);
        return new StaffDto(u.Id, u.FullName, u.Email, u.Phone, membership.Role, membership.IsActive);
    }

    public async Task DeactivateStaffAsync(Guid userId, CancellationToken ct)
    {
        access.RequireAdmin();
        var sid = user.SchoolId;
        var membership = await db.Set<SchoolMembership>().FirstOrDefaultAsync(x => x.UserId == userId && x.SchoolId == sid, ct)
                         ?? throw AppException.NotFound("Staff member");
        if (userId == user.UserId) throw AppException.Invalid("You cannot remove your own admin access");
        membership.IsActive = false; membership.SyncResetAt = DateTime.UtcNow;
        audit.Record("DeactivateStaff", nameof(User), userId);
        await db.SaveChangesAsync(ct);
    }
}
