using Iftiqad.Application;
using Iftiqad.Domain;

namespace Iftiqad.Api.Endpoints;

public record CreateSessionBody(Guid? Id, DateOnly Date, string? Title, SessionType Type = SessionType.Regular, bool IsCounted = true);
public record SessionCreated(Guid Id, Guid ClassId, DateOnly Date, string? Title, SessionType Type, bool IsCounted, DateTime? ClosedAt);
public record QuickAttendanceBody(Guid? SessionId, DateOnly? Date, string? Title, List<QuickRecord> Records);
public record QuickRecord(Guid ChildId, AttendanceStatus Status, string? Reason = null, string? Note = null);

public static class AttendanceEndpoints
{
    public static void MapAttendance(this RouteGroupBuilder g)
    {
        g.MapPost("/classes/{classId:guid}/attendance/sessions", async (Guid classId, CreateSessionBody b, AttendanceService s, CancellationToken ct) =>
        {
            var session = await s.CreateSessionAsync(new SessionDto(b.Id, classId, b.Date, b.Title, b.Type, b.IsCounted), ct);
            return new SessionCreated(session.Id, session.ClassId, session.SessionDate, session.Title, session.SessionType, session.IsCounted, session.ClosedAt);
        });
        g.MapGet("/classes/{classId:guid}/attendance/sessions", (Guid classId, DateOnly? from, DateOnly? to, int? page, int? pageSize,
            AttendanceService s, CancellationToken ct) => s.ListSessionsAsync(classId, from, to, page ?? 1, pageSize ?? 50, ct));
        g.MapGet("/attendance/sessions/{id:guid}", (Guid id, AttendanceService s, CancellationToken ct) => s.GetSessionAsync(id, ct));
        g.MapPut("/attendance/sessions/{id:guid}/records", (Guid id, List<RecordDto> records, AttendanceService s, CancellationToken ct) =>
            s.UpsertRecordsAsync(id, records, ct));
        g.MapPost("/attendance/sessions/{id:guid}/close", async (Guid id, AttendanceService s, CancellationToken ct) =>
        { await s.CloseSessionAsync(id, ct); return Results.NoContent(); });
        g.MapGet("/classes/{classId:guid}/attendance/summary", (Guid classId, DateOnly from, DateOnly to, AttendanceService s, CancellationToken ct) =>
            s.SummaryAsync(classId, from, to, ct));

        // One-call attendance for the "take attendance" screen: find-or-create today's regular session, then upsert the marks.
        g.MapPost("/classes/{classId:guid}/attendance/quick", async (Guid classId, QuickAttendanceBody b, AttendanceService s, CancellationToken ct) =>
        {
            var date = b.Date ?? DateOnly.FromDateTime(DateTime.UtcNow);
            var session = await s.CreateSessionAsync(new SessionDto(b.SessionId, classId, date, b.Title ?? "الحضور اليومي", SessionType.Regular, true), ct);
            var markedAt = DateTime.UtcNow;
            var records = b.Records.Select(r => new RecordDto(Guid.NewGuid(), r.ChildId, r.Status, r.Reason, r.Note, markedAt)).ToList();
            var result = await s.UpsertRecordsAsync(session.Id, records, ct);
            var detail = await s.GetSessionAsync(session.Id, ct);
            return new { sessionId = session.Id, result.Accepted, result.Skipped, result.SkippedChildIds, detail };
        });
    }
}
