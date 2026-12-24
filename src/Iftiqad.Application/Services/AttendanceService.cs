using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record SessionDto(Guid? Id, Guid ClassId, DateOnly Date, string? Title, SessionType Type = SessionType.Regular, bool IsCounted = true);
public record RecordDto(Guid Id, Guid ChildId, AttendanceStatus Status, string? Reason, string? Note, DateTime MarkedAt);
public record UpsertResult(int Accepted, int Skipped, List<Guid> SkippedChildIds);
public record RosterItem(Guid ChildId, string FullName, string? PhotoKey, AttendanceStatus? Status, string? Reason, string? Note);
public record SessionDetail(Guid Id, Guid ClassId, DateOnly Date, string? Title, SessionType Type, bool IsCounted, DateTime? ClosedAt, List<RosterItem> Roster);
public record SessionSummary(Guid Id, Guid ClassId, DateOnly Date, string? Title, SessionType Type, bool IsCounted, DateTime? ClosedAt, int Present, int Absent, int Late, int Excused, int Recorded, int Total);
public record AttendanceSummaryRow(Guid ChildId, string FullName, int Present, int Absent, int Late, int Excused);
public record ChildAttendanceRow(Guid SessionId, DateOnly SessionDate, string? Title, SessionType Type, bool IsCounted, AttendanceStatus Status, string? Reason, string? Note, DateTime MarkedAt);
public record ChildAttendanceSummary(int Present, int Absent, int Late, int Excused, int Total, double Rate, int ConsecutiveAbsences, DateOnly? LastSessionDate, DateOnly? LastPresentDate);

public class AttendanceService(IAppDbContext db, ICurrentUser user, ChildAccess access, IJobs jobs, Audit audit)
{
    public async Task<AttendanceSession> CreateSessionAsync(SessionDto dto, CancellationToken ct)
    {
        access.RequireWriter();
        await access.EnsureClassAccessAsync(dto.ClassId, ct);
        var sessions = db.Set<AttendanceSession>();

        if (dto.Id is Guid wantedId)
        {
            var byId = await sessions.FirstOrDefaultAsync(x => x.Id == wantedId, ct);
            if (byId is not null) return byId; // retry of an offline create
        }
        if (dto.Type == SessionType.Regular)
        {
            var same = await sessions.FirstOrDefaultAsync(x =>
                x.ClassId == dto.ClassId && x.SessionDate == dto.Date && x.SessionType == SessionType.Regular, ct);
            if (same is not null) return same;
        }
        var created = new AttendanceSession
        {
            Id = dto.Id ?? Guid.NewGuid(),
            ClassId = dto.ClassId,
            SessionDate = dto.Date,
            Title = dto.Title,
            SessionType = dto.Type,
            IsCounted = dto.Type == SessionType.Regular && dto.IsCounted,
            CreatedBy = user.UserId
        };
        sessions.Add(created);
        audit.Record("CreateSession", nameof(AttendanceSession), created.Id, new { dto.ClassId, dto.Date, dto.Type });
        await db.SaveChangesAsync(ct);
        return created;
    }

    public async Task<Paged<SessionSummary>> ListSessionsAsync(Guid classId, DateOnly? from, DateOnly? to, int page, int pageSize, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        var query = db.Set<AttendanceSession>().Where(x => x.ClassId == classId);
        if (from is DateOnly f) query = query.Where(x => x.SessionDate >= f);
        if (to is DateOnly t) query = query.Where(x => x.SessionDate <= t);
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var sessions = await query.OrderByDescending(x => x.SessionDate).ThenByDescending(x => x.CreatedAt).Skip(skip).Take(size).ToListAsync(ct);
        var ids = sessions.Select(x => x.Id).ToList();
        var counts = await db.Set<AttendanceRecord>().Where(x => ids.Contains(x.SessionId))
            .GroupBy(x => new { x.SessionId, x.Status })
            .Select(g => new { g.Key.SessionId, g.Key.Status, Count = g.Count() }).ToListAsync(ct);
        var rosterCount = (await db.Set<ChildEnrollment>().Where(x => x.ClassId == classId && x.IsActive).Select(x => x.ChildId).ToListAsync(ct)).Count;
        var items = sessions.Select(s =>
        {
            int C(AttendanceStatus st) => counts.Where(c => c.SessionId == s.Id && c.Status == st).Sum(c => c.Count);
            var recorded = counts.Where(c => c.SessionId == s.Id).Sum(c => c.Count);
            return new SessionSummary(s.Id, s.ClassId, s.SessionDate, s.Title, s.SessionType, s.IsCounted, s.ClosedAt,
                C(AttendanceStatus.Present), C(AttendanceStatus.Absent), C(AttendanceStatus.Late), C(AttendanceStatus.Excused), recorded, rosterCount);
        }).ToList();
        return new Paged<SessionSummary>(items, total);
    }

    public async Task<SessionDetail> GetSessionAsync(Guid sessionId, CancellationToken ct)
    {
        var session = await db.Set<AttendanceSession>().FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                      ?? throw AppException.NotFound("Session");
        await access.EnsureClassAccessAsync(session.ClassId, ct);
        var classId = session.ClassId;
        var records = db.Set<AttendanceRecord>().Where(x => x.SessionId == sessionId);
        var roster = await (
            from e in db.Set<ChildEnrollment>().Where(x => x.ClassId == classId && x.IsActive)
            join c in db.Set<Child>() on e.ChildId equals c.Id
            from r in records.Where(x => x.ChildId == c.Id).DefaultIfEmpty()
            where c.Status == ChildStatus.Active
            orderby c.FullName
            select new RosterItem(c.Id, c.FullName, c.PhotoKey,
                r == null ? (AttendanceStatus?)null : r.Status, r == null ? null : r.Reason, r == null ? null : r.Note)
        ).ToListAsync(ct);
        return new SessionDetail(session.Id, session.ClassId, session.SessionDate, session.Title, session.SessionType,
            session.IsCounted, session.ClosedAt, roster);
    }

    /// <summary>Bulk, idempotent upsert. Latest MarkedAt wins, so replays and offline edits are safe.</summary>
    public async Task<UpsertResult> UpsertRecordsAsync(Guid sessionId, IReadOnlyList<RecordDto> dtos, CancellationToken ct)
    {
        access.RequireWriter();
        var session = await db.Set<AttendanceSession>().FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                      ?? throw AppException.NotFound("Session");
        await access.EnsureClassAccessAsync(session.ClassId, ct);
        if (session.ClosedAt is not null && !user.IsSchoolAdmin)
            throw AppException.Conflict("session_closed", "This session is closed");

        var classId = session.ClassId;
        var childIds = dtos.Select(x => x.ChildId).Distinct().ToList();
        var enrolled = (await db.Set<ChildEnrollment>()
            .Where(x => x.ClassId == classId && x.IsActive && childIds.Contains(x.ChildId))
            .Select(x => x.ChildId).ToListAsync(ct)).ToHashSet();
        var existing = (await db.Set<AttendanceRecord>()
            .Where(x => x.SessionId == sessionId && childIds.Contains(x.ChildId)).ToListAsync(ct))
            .ToDictionary(x => x.ChildId);

        var accepted = new List<Guid>();
        var skipped = new List<Guid>();
        foreach (var dto in dtos)
        {
            if (!enrolled.Contains(dto.ChildId)) { skipped.Add(dto.ChildId); continue; }
            var markedAt = Time.AsUtc(dto.MarkedAt);
            if (markedAt == default) markedAt = DateTime.UtcNow;
            if (existing.TryGetValue(dto.ChildId, out var current))
            {
                if (markedAt < current.MarkedAt) { skipped.Add(dto.ChildId); continue; }
                current.Status = dto.Status; current.Reason = dto.Reason; current.Note = dto.Note;
                current.MarkedAt = markedAt; current.MarkedBy = user.UserId;
            }
            else
            {
                var record = new AttendanceRecord
                {
                    Id = dto.Id == Guid.Empty ? Guid.NewGuid() : dto.Id,
                    SessionId = sessionId,
                    ChildId = dto.ChildId,
                    Status = dto.Status,
                    Reason = dto.Reason,
                    Note = dto.Note,
                    MarkedAt = markedAt,
                    MarkedBy = user.UserId
                };
                db.Set<AttendanceRecord>().Add(record);
                existing[dto.ChildId] = record;
            }
            if (!accepted.Contains(dto.ChildId)) accepted.Add(dto.ChildId);
        }
        if (accepted.Count > 0) audit.Record("MarkAttendance", nameof(AttendanceSession), sessionId, new { count = accepted.Count });
        await db.SaveChangesAsync(ct);
        if (accepted.Count > 0) jobs.RefreshStats(user.SchoolId, accepted);
        return new UpsertResult(accepted.Count, skipped.Count, skipped);
    }

    public async Task CloseSessionAsync(Guid sessionId, CancellationToken ct)
    {
        access.RequireWriter();
        var session = await db.Set<AttendanceSession>().FirstOrDefaultAsync(x => x.Id == sessionId, ct)
                      ?? throw AppException.NotFound("Session");
        await access.EnsureClassAccessAsync(session.ClassId, ct);
        session.ClosedAt ??= DateTime.UtcNow;
        audit.Record("CloseSession", nameof(AttendanceSession), sessionId);
        await db.SaveChangesAsync(ct);
    }

    public async Task<List<AttendanceSummaryRow>> SummaryAsync(Guid classId, DateOnly fromDate, DateOnly toDate, CancellationToken ct)
    {
        await access.EnsureClassAccessAsync(classId, ct);
        var rows = await (
            from r in db.Set<AttendanceRecord>()
            join s in db.Set<AttendanceSession>() on r.SessionId equals s.Id
            where s.ClassId == classId && s.IsCounted && s.SessionDate >= fromDate && s.SessionDate <= toDate
            group r by new { r.ChildId, r.Status } into g
            select new { g.Key.ChildId, g.Key.Status, Count = g.Count() }).ToListAsync(ct);
        var ids = rows.Select(x => x.ChildId).Distinct().ToList();
        var names = await db.Set<Child>().Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct);
        return rows.GroupBy(x => x.ChildId).Select(g => new AttendanceSummaryRow(
            g.Key, names.GetValueOrDefault(g.Key, ""),
            g.Where(x => x.Status == AttendanceStatus.Present).Sum(x => x.Count),
            g.Where(x => x.Status == AttendanceStatus.Absent).Sum(x => x.Count),
            g.Where(x => x.Status == AttendanceStatus.Late).Sum(x => x.Count),
            g.Where(x => x.Status == AttendanceStatus.Excused).Sum(x => x.Count)))
            .OrderBy(x => x.FullName).ToList();
    }

    public async Task<List<ChildAttendanceRow>> ChildAttendanceAsync(Guid childId, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var query = from r in db.Set<AttendanceRecord>().Where(x => x.ChildId == childId)
                    join s in db.Set<AttendanceSession>() on r.SessionId equals s.Id
                    select new { r, s };
        if (from is DateOnly f) query = query.Where(x => x.s.SessionDate >= f);
        if (to is DateOnly t) query = query.Where(x => x.s.SessionDate <= t);
        var rows = await query.OrderByDescending(x => x.s.SessionDate).Take(300).ToListAsync(ct);
        return rows.Select(x => new ChildAttendanceRow(x.s.Id, x.s.SessionDate, x.s.Title, x.s.SessionType, x.s.IsCounted,
            x.r.Status, x.r.Reason, x.r.Note, x.r.MarkedAt)).ToList();
    }

    public async Task<ChildAttendanceSummary> ChildSummaryAsync(Guid childId, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var rows = await (from r in db.Set<AttendanceRecord>().Where(x => x.ChildId == childId)
                          join s in db.Set<AttendanceSession>().Where(x => x.IsCounted) on r.SessionId equals s.Id
                          orderby s.SessionDate descending
                          select new { r.Status, s.SessionDate }).ToListAsync(ct);
        int C(AttendanceStatus st) => rows.Count(x => x.Status == st);
        var present = C(AttendanceStatus.Present); var absent = C(AttendanceStatus.Absent); var late = C(AttendanceStatus.Late); var excused = C(AttendanceStatus.Excused);
        var total = rows.Count;
        var consecutive = rows.TakeWhile(x => x.Status == AttendanceStatus.Absent).Count();
        var lastPresent = rows.Where(x => x.Status is AttendanceStatus.Present or AttendanceStatus.Late).Select(x => (DateOnly?)x.SessionDate).FirstOrDefault();
        return new ChildAttendanceSummary(present, absent, late, excused, total, total == 0 ? 1 : Math.Round(1 - absent / (double)total, 3), consecutive,
            rows.Count > 0 ? rows[0].SessionDate : null, lastPresent);
    }
}

public static class Time
{
    /// <summary>Dates without an offset are treated as UTC, never as the server's local time.</summary>
    public static DateTime AsUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };
}
