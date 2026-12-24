using System.Linq.Expressions;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

// ---- Rows sent to the phone (one record type per local table) ----
public record ClassRow(Guid Id, string Name, string? GradeLevel, int SortOrder, bool IsActive);
public record ChildRow(Guid Id, Guid HouseholdId, string FullName, string? Nickname, Gender Gender, DateOnly? DateOfBirth, string? PhotoKey, ChildStatus Status, string? Notes, uint RowVersion);
public record HouseholdRow(Guid Id, Guid BuildingId, string? FamilyName, string? UnitLabel, string? Floor, string? PrimaryPhone, uint RowVersion);
public record BuildingRow(Guid Id, string? Name, string? AddressLine, string? Area, string? City, string? EntranceNotes, double? Lat, double? Lng, LocationSource LocationSource, DateTime? LocationCapturedAt, uint RowVersion);
public record GuardianRow(Guid Id, Guid HouseholdId, string FullName, string Relation, string? Phone, string? Whatsapp, bool IsPrimary);
public record EnrollmentRow(Guid Id, Guid ChildId, Guid ClassId, bool IsActive);
public record RelationshipRow(Guid Id, Guid ChildId, Guid RelatedChildId, RelationType RelationType);
public record SessionRow(Guid Id, Guid ClassId, DateOnly SessionDate, string? Title, SessionType SessionType, bool IsCounted, DateTime? ClosedAt);
public record RecordRow(Guid Id, Guid SessionId, Guid ChildId, AttendanceStatus Status, string? Reason, string? Note, DateTime MarkedAt);
public record VisitRow(Guid Id, Guid HouseholdId, Guid VisitedBy, DateTime VisitedAt, VisitOutcome Outcome, string? Notes);
public record VisitChildRow(Guid Id, Guid VisitId, Guid ChildId, bool AddedDuringVisit);
public record PhotoRow(Guid Id, Guid BuildingId, Guid? HouseholdId, string PhotoKey, PhotoKind Kind, string? Caption, DateTime TakenAt, int SortOrder);
public record StatsRow(Guid Id, Guid ChildId, int ConsecutiveAbsences, double AttendanceRate90d, DateTime? LastVisitAt, DateTime? LastContactAt, double PriorityScore, bool HighRisk);
public record SuggestionRow(Guid Id, Guid ChildId, Guid SuggestedChildId, SuggestionReason Reason, SuggestionStatus Status);
public record SeasonRow(Guid Id, string Name, Guid? ClassId, DateOnly StartDate, DateOnly EndDate, bool IsClosed, DateTime? ClosedAt);
public record SeasonVisitRow(Guid Id, Guid SeasonId, Guid ChildId, Guid? VisitId, Guid MarkedByUserId, DateTime MarkedAt);
public record TimelineItem(Guid Id, string Kind, DateTime At, string Title, string? Detail, string? ActorName, Guid? RefId);

public record TableChanges(IReadOnlyList<object> Created, IReadOnlyList<object> Updated, IReadOnlyList<Guid> Deleted);
/// <summary>Shape follows WatermelonDB's sync protocol. Reset = true means: clear local tables, then apply everything.</summary>
public record PullResponse(bool Reset, long Timestamp, Dictionary<string, TableChanges> Changes);

public record PushRecord(Guid SessionId, RecordDto Record);
public record PinDto(Guid BuildingId, double Lat, double Lng, double? AccuracyM, DateTime CapturedAt);
public record RelationshipPush(Guid ChildId, Guid RelatedChildId, RelationType Type);
public record VisitUpdatePush(Guid Id, VisitOutcome Outcome, string? Notes, DateTime VisitedAt);
public record PushRequest(List<SessionDto>? Sessions, List<PushRecord>? AttendanceRecords, List<CreateVisitDto>? Visits,
    List<PinDto>? Pins, List<ContactLogDto>? Contacts, List<RelationshipPush>? Relationships,
    List<VisitUpdatePush>? VisitUpdates = null, List<Guid>? VisitDeletes = null);
public record ItemResult(string Kind, Guid Id, string Status, string? Message);
public record PushResponse(List<ItemResult> Results);

public class SyncService(IAppDbContext db, ICurrentUser user, ChildAccess access, AttendanceService attendance,
    VisitService visits, BuildingService buildings, FamilyService family)
{
    public async Task<PullResponse> PullAsync(long sinceMs, CancellationToken ct)
    {
        var uid = user.UserId; var sid = user.SchoolId;
        var since = DateTime.UnixEpoch.AddMilliseconds(Math.Max(sinceMs, 0));
        var reset = false;
        var membership = await db.Set<SchoolMembership>().AsNoTracking().FirstAsync(x => x.UserId == uid && x.SchoolId == sid, ct);
        if (sinceMs > 0 && membership.SyncResetAt > since) { since = DateTime.UnixEpoch; reset = true; }
        // Overlap a few seconds so rows committed during this request are never missed. Re-applying a row is harmless.
        var cursor = DateTime.UtcNow.AddSeconds(-5);

        var admin = user.IsSchoolAdmin;
        var myClasses = access.MyClassIds();
        var recent = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-120));
        var recentVisit = DateTime.UtcNow.AddMonths(-12);

        var kids = access.Accessible(db.IncludingDeleted<Child>());
        var kidIds = kids.Select(x => x.Id);
        var households = db.IncludingDeleted<Household>().Where(h => kids.Any(c => c.HouseholdId == h.Id));
        var householdIds = households.Select(h => h.Id);
        var buildingScope = db.IncludingDeleted<Building>().Where(b => households.Any(h => h.BuildingId == b.Id));
        var sessions = db.IncludingDeleted<AttendanceSession>().Where(x => (admin || myClasses.Contains(x.ClassId)) && x.SessionDate >= recent);
        var sessionIds = sessions.Select(x => x.Id);
        var visitScope = db.IncludingDeleted<Visit>().Where(v => householdIds.Contains(v.HouseholdId) && v.VisitedAt > recentVisit);
        var visitIds = visitScope.Select(v => v.Id);

        var changes = new Dictionary<string, TableChanges>
        {
            ["classes"] = await ChangesAsync(db.IncludingDeleted<SchoolClass>().Where(x => admin || myClasses.Contains(x.Id)), since,
                x => new ClassRow(x.Id, x.Name, x.GradeLevel, x.SortOrder, x.IsActive), ct),
            ["children"] = await ChangesAsync(kids, since,
                x => new ChildRow(x.Id, x.HouseholdId, x.FullName, x.Nickname, x.Gender, x.DateOfBirth, x.PhotoKey, x.Status, x.Notes, x.RowVersion), ct),
            ["households"] = await ChangesAsync(households, since,
                x => new HouseholdRow(x.Id, x.BuildingId, x.FamilyName, x.UnitLabel, x.Floor, x.PrimaryPhone, x.RowVersion), ct),
            // Location is a PostGIS geography column: read it on the client (ST_Y(geography) does not exist server-side).
            ["buildings"] = await ChangesInMemoryAsync(buildingScope, since,
                x => new BuildingRow(x.Id, x.Name, x.AddressLine, x.Area, x.City, x.EntranceNotes,
                    x.Location == null ? (double?)null : x.Location.Y, x.Location == null ? (double?)null : x.Location.X,
                    x.LocationSource, x.LocationCapturedAt, x.RowVersion), ct),
            ["guardians"] = await ChangesAsync(db.IncludingDeleted<Guardian>().Where(x => householdIds.Contains(x.HouseholdId)), since,
                x => new GuardianRow(x.Id, x.HouseholdId, x.FullName, x.Relation, x.Phone, x.Whatsapp, x.IsPrimary), ct),
            ["enrollments"] = await ChangesAsync(db.IncludingDeleted<ChildEnrollment>().Where(x => kidIds.Contains(x.ChildId)), since,
                x => new EnrollmentRow(x.Id, x.ChildId, x.ClassId, x.IsActive), ct),
            ["relationships"] = await ChangesAsync(db.IncludingDeleted<ChildRelationship>().Where(x => kidIds.Contains(x.ChildId) || kidIds.Contains(x.RelatedChildId)), since,
                x => new RelationshipRow(x.Id, x.ChildId, x.RelatedChildId, x.RelationType), ct),
            ["attendance_sessions"] = await ChangesAsync(sessions, since,
                x => new SessionRow(x.Id, x.ClassId, x.SessionDate, x.Title, x.SessionType, x.IsCounted, x.ClosedAt), ct),
            ["attendance_records"] = await ChangesAsync(db.IncludingDeleted<AttendanceRecord>().Where(x => sessionIds.Contains(x.SessionId)), since,
                x => new RecordRow(x.Id, x.SessionId, x.ChildId, x.Status, x.Reason, x.Note, x.MarkedAt), ct),
            ["visits"] = await ChangesAsync(visitScope, since,
                x => new VisitRow(x.Id, x.HouseholdId, x.VisitedBy, x.VisitedAt, x.Outcome, x.Notes), ct),
            ["visit_children"] = await ChangesAsync(db.IncludingDeleted<VisitChild>().Where(x => visitIds.Contains(x.VisitId)), since,
                x => new VisitChildRow(x.Id, x.VisitId, x.ChildId, x.AddedDuringVisit), ct),
            ["location_photos"] = await ChangesAsync(db.IncludingDeleted<LocationPhoto>().Where(p => p.IsUploaded && buildingScope.Any(b => b.Id == p.BuildingId)), since,
                x => new PhotoRow(x.Id, x.BuildingId, x.HouseholdId, x.PhotoKey, x.Kind, x.Caption, x.TakenAt, x.SortOrder), ct),
            ["child_stats"] = await ChangesAsync(db.IncludingDeleted<ChildStats>().Where(x => kidIds.Contains(x.ChildId)), since,
                x => new StatsRow(x.Id, x.ChildId, x.ConsecutiveAbsences, x.AttendanceRate90d, x.LastVisitAt, x.LastContactAt, x.PriorityScore, x.HighRisk), ct),
            ["family_suggestions"] = await ChangesAsync(db.IncludingDeleted<FamilyLinkSuggestion>().Where(x => kidIds.Contains(x.ChildId)), since,
                x => new SuggestionRow(x.Id, x.ChildId, x.SuggestedChildId, x.Reason, x.Status), ct),
            ["iftiqad_seasons"] = await ChangesAsync(db.IncludingDeleted<IftiqadSeason>()
                .Where(x => admin || x.ClassId == null || (x.ClassId != null && myClasses.Contains(x.ClassId.Value))), since,
                x => new SeasonRow(x.Id, x.Name, x.ClassId, x.StartDate, x.EndDate, x.IsClosed, x.ClosedAt), ct),
            ["iftiqad_season_visits"] = await ChangesAsync(db.IncludingDeleted<IftiqadSeasonVisit>().Where(x => kidIds.Contains(x.ChildId)), since,
                x => new SeasonVisitRow(x.Id, x.SeasonId, x.ChildId, x.VisitId, x.MarkedByUserId, x.MarkedAt), ct)
        };
        return new PullResponse(reset, new DateTimeOffset(cursor).ToUnixTimeMilliseconds(), changes);
    }

    private static async Task<TableChanges> ChangesAsync<T, TDto>(IQueryable<T> scope, DateTime since,
        Expression<Func<T, TDto>> map, CancellationToken ct) where T : TenantEntity
    {
        var created = await scope.Where(x => x.DeletedAt == null && x.CreatedAt > since).Select(map).ToListAsync(ct);
        var updated = await scope.Where(x => x.DeletedAt == null && x.CreatedAt <= since && x.UpdatedAt > since).Select(map).ToListAsync(ct);
        var deleted = await scope.Where(x => x.DeletedAt != null && x.CreatedAt <= since && x.UpdatedAt > since).Select(x => x.Id).ToListAsync(ct);
        return new TableChanges(created.Cast<object>().ToList(), updated.Cast<object>().ToList(), deleted);
    }

    private static async Task<TableChanges> ChangesInMemoryAsync<T, TDto>(IQueryable<T> scope, DateTime since,
        Func<T, TDto> map, CancellationToken ct) where T : TenantEntity
    {
        var rows = await scope.Where(x => x.UpdatedAt > since).ToListAsync(ct);
        var created = rows.Where(x => x.DeletedAt == null && x.CreatedAt > since).Select(map).Cast<object>().ToList();
        var updated = rows.Where(x => x.DeletedAt == null && x.CreatedAt <= since).Select(map).Cast<object>().ToList();
        var deleted = rows.Where(x => x.DeletedAt != null && x.CreatedAt <= since).Select(x => x.Id).ToList();
        return new TableChanges(created, updated, deleted);
    }

    /// <summary>
    /// Applies offline changes one item at a time. A failing item is reported and rolled back without
    /// affecting the rest, and every operation is idempotent, so the phone can safely retry the whole batch.
    /// </summary>
    public async Task<PushResponse> PushAsync(PushRequest req, CancellationToken ct)
    {
        var results = new List<ItemResult>();

        async Task Run(string kind, Guid id, Func<Task> work)
        {
            try { await work(); results.Add(new ItemResult(kind, id, "accepted", null)); }
            catch (AppException ex)
            {
                db.DiscardChanges();
                results.Add(new ItemResult(kind, id, ex.Status == 409 ? "conflict" : "rejected", ex.Code + ": " + ex.Message));
            }
        }

        foreach (var s in req.Sessions ?? []) await Run("session", s.Id ?? Guid.Empty, () => attendance.CreateSessionAsync(s, ct));
        foreach (var group in (req.AttendanceRecords ?? []).GroupBy(x => x.SessionId))
        {
            var recs = group.Select(x => x.Record).ToList();
            await Run("attendance", group.Key, async () =>
            {
                var r = await attendance.UpsertRecordsAsync(group.Key, recs, ct);
                if (r.Skipped > 0 && r.Accepted == 0) throw AppException.Conflict("skipped", $"{r.Skipped} records were older or not in this class");
            });
        }
        foreach (var v in req.Visits ?? []) await Run("visit", v.Id, () => visits.CreateAsync(v, ct));
        foreach (var p in req.Pins ?? []) await Run("pin", p.BuildingId, () => buildings.PinAsync(p.BuildingId, p.Lat, p.Lng, p.AccuracyM, p.CapturedAt, false, ct));
        foreach (var c in req.Contacts ?? []) await Run("contact", c.Id, () => visits.LogContactAsync(c, ct));
        foreach (var l in req.Relationships ?? []) await Run("relationship", l.ChildId, () => family.LinkAsync(l.ChildId, l.RelatedChildId, l.Type, LinkSource.Manual, ct));
        foreach (var u in req.VisitUpdates ?? []) await Run("visit_update", u.Id, () => visits.UpdateAsync(u.Id, new UpdateVisitDto(u.Outcome, u.Notes, u.VisitedAt, null), ct));
        foreach (var id in req.VisitDeletes ?? []) await Run("visit_delete", id, () => visits.DeleteAsync(id, ct));
        return new PushResponse(results);
    }
}
