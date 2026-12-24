using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Application;

public record LinkResult(Guid RelationshipId, bool Created, bool HouseholdsDiffer);
public record GuardianContact(string FullName, string Relation, string? Phone, string? Whatsapp);
public record RelativeCard(Guid ChildId, string FullName, string? PhotoKey, string? PhotoUrl, Guid? ClassId, string? ClassName,
    string? ClassTeacherName, string? ClassTeacherPhone, string Relation, bool IsLimited, Guid? RelationshipId,
    List<GuardianContact> Guardians);
public record SuggestionDto(Guid Id, Guid ChildId, Guid SuggestedChildId, string FullName, string? PhotoKey, string? PhotoUrl, Guid? ClassId, string? ClassName, SuggestionReason Reason);
public record RecentLinkDto(Guid Id, Guid ChildId, Guid RelatedChildId, RelationType RelationType, LinkSource Source, Guid CreatedBy, Guid? RemovedBy, bool Removed, DateTime CreatedAt, DateTime? RemovedAt, DateTime UpdatedAt);

public class FamilyService(IAppDbContext db, ICurrentUser user, ChildAccess access, Audit audit, IFileStorage storage)
{
    private string? Sign(string? key) => string.IsNullOrEmpty(key) ? null : storage.DownloadUrl(key, TimeSpan.FromMinutes(30));

    /// <summary>Any teacher in the school can link relatives. Links are active immediately and audited.</summary>
    public async Task<LinkResult> LinkAsync(Guid childId, Guid otherId, RelationType type, LinkSource source, CancellationToken ct, bool save = true)
    {
        access.RequireWriter();
        if (childId == otherId) throw AppException.Invalid("A child cannot be linked to themselves");
        var pair = await db.Set<Child>().Where(x => x.Id == childId || x.Id == otherId).ToListAsync(ct);
        if (pair.Count != 2) throw AppException.NotFound("Child");

        var (lo, hi) = childId.CompareTo(otherId) < 0 ? (childId, otherId) : (otherId, childId);
        var differ = pair[0].HouseholdId != pair[1].HouseholdId;
        var existing = await db.IncludingDeleted<ChildRelationship>()
            .FirstOrDefaultAsync(x => x.ChildId == lo && x.RelatedChildId == hi, ct);
        Guid relId;
        bool created;
        if (existing is null)
        {
            var link = new ChildRelationship { ChildId = lo, RelatedChildId = hi, RelationType = type, Source = source, CreatedBy = user.UserId };
            db.Set<ChildRelationship>().Add(link);
            relId = link.Id; created = true;
        }
        else if (existing.DeletedAt is not null)
        {
            existing.DeletedAt = null; existing.RemovedBy = null; existing.RelationType = type;
            existing.Source = source; existing.CreatedBy = user.UserId;
            relId = existing.Id; created = true;
        }
        else { relId = existing.Id; created = false; }

        var open = await db.Set<FamilyLinkSuggestion>().Where(x => x.Status == SuggestionStatus.Open &&
            ((x.ChildId == lo && x.SuggestedChildId == hi) || (x.ChildId == hi && x.SuggestedChildId == lo))).ToListAsync(ct);
        foreach (var item in open) { item.Status = SuggestionStatus.Accepted; item.DecidedBy = user.UserId; item.DecidedAt = DateTime.UtcNow; }

        if (created)
        {
            audit.Record("LinkRelatives", nameof(ChildRelationship), relId, new { childId, otherId, type, source });
            await NotifyLinkAsync(childId, otherId, type, ct);
        }
        if (save) await db.SaveChangesAsync(ct);
        return new LinkResult(relId, created, differ);
    }

    private async Task NotifyLinkAsync(Guid childId, Guid otherId, RelationType type, CancellationToken ct)
    {
        var kids = await db.Set<Child>().Where(x => x.Id == childId || x.Id == otherId).ToListAsync(ct);
        var a = kids.FirstOrDefault(x => x.Id == childId); var b = kids.FirstOrDefault(x => x.Id == otherId);
        if (a is null || b is null) return;
        var aClass = await ActiveClassIdAsync(a.Id, ct);
        var bClass = await ActiveClassIdAsync(b.Id, ct);
        var classIds = new[] { aClass, bClass }.Where(x => x is not null).Select(x => x!.Value).Distinct().ToList();
        if (classIds.Count == 0) return;
        var staff = await db.Set<ClassStaff>().Where(x => classIds.Contains(x.ClassId) && x.UserId != user.UserId).Select(x => x.UserId).Distinct().ToListAsync(ct);
        var label = type switch
        {
            RelationType.Sibling => "أخ/أخت",
            RelationType.HalfSibling => "أخ/أخت (نصف شقيق)",
            RelationType.Cousin => "ابن/ابنة عم",
            RelationType.Relative => "قريب",
            _ => "قريب"
        };
        foreach (var uid in staff)
            db.Set<Notification>().Add(new Notification
            {
                UserId = uid,
                Type = "link",
                Title = "تم ربط قريب جديد",
                Body = $"تم ربط {b.FullName} و{a.FullName} كـ {label}.",
                DataJson = System.Text.Json.JsonSerializer.Serialize(new { childId = otherId, relatedChildId = childId })
            });
    }

    private async Task<Guid?> ActiveClassIdAsync(Guid childId, CancellationToken ct) =>
        await db.Set<ChildEnrollment>().Where(x => x.ChildId == childId && x.IsActive).Select(x => (Guid?)x.ClassId).FirstOrDefaultAsync(ct);

    public async Task RemoveAsync(Guid relationshipId, CancellationToken ct)
    {
        var link = await db.Set<ChildRelationship>().FirstOrDefaultAsync(x => x.Id == relationshipId, ct)
                   ?? throw AppException.NotFound("Link");
        var allowed = user.IsSchoolAdmin || link.CreatedBy == user.UserId;
        if (!allowed)
        {
            var uid = user.UserId;
            var a = link.ChildId; var b = link.RelatedChildId;
            allowed = await (from e in db.Set<ChildEnrollment>().Where(x => x.IsActive && (x.ChildId == a || x.ChildId == b))
                             join s in db.Set<ClassStaff>() on e.ClassId equals s.ClassId
                             where s.UserId == uid && s.StaffRole == ClassStaffRole.Leader
                             select s.Id).AnyAsync(ct);
        }
        if (!allowed) throw AppException.Forbidden("Only the creator, a class leader, or an admin can remove a link");
        link.RemovedBy = user.UserId;
        audit.Record("UnlinkRelatives", nameof(ChildRelationship), link.Id, new { link.ChildId, link.RelatedChildId });
        db.Set<ChildRelationship>().Remove(link); // soft delete, history stays in the audit log
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Household members and linked relatives. Relatives outside the teacher's classes come back as limited cards.</summary>
    public async Task<List<RelativeCard>> GetFamilyAsync(Guid childId, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var me = await db.Set<Child>().FirstOrDefaultAsync(x => x.Id == childId, ct) ?? throw AppException.NotFound("Child");
        var relations = new Dictionary<Guid, (string Relation, Guid? RelId)>();
        var members = await db.Set<Child>().Where(x => x.HouseholdId == me.HouseholdId && x.Id != childId && x.Status != ChildStatus.Graduated).Select(x => x.Id).ToListAsync(ct);
        foreach (var id in members) relations[id] = ("Household", null);
        var links = await db.Set<ChildRelationship>().Where(x => x.ChildId == childId || x.RelatedChildId == childId).ToListAsync(ct);
        foreach (var link in links)
            relations[link.ChildId == childId ? link.RelatedChildId : link.ChildId] = (link.RelationType.ToString(), link.Id);

        var ids = relations.Keys.ToList();
        if (ids.Count == 0) return [];
        var kids = await db.Set<Child>().Where(x => ids.Contains(x.Id)).ToListAsync(ct);
        var visibleIds = (await access.Accessible().Where(x => ids.Contains(x.Id)).Select(x => x.Id).ToListAsync(ct)).ToHashSet();

        var classRows = await (from e in db.Set<ChildEnrollment>().Where(x => x.IsActive && ids.Contains(x.ChildId))
                               join c in db.Set<SchoolClass>() on e.ClassId equals c.Id
                               select new { e.ChildId, ClassId = c.Id, ClassName = c.Name }).ToListAsync(ct);
        var classIds = classRows.Select(x => x.ClassId).Distinct().ToList();
        var teachers = await (from s in db.Set<ClassStaff>().Where(x => classIds.Contains(x.ClassId))
                              join u in db.Set<User>() on s.UserId equals u.Id
                              select new { s.ClassId, s.StaffRole, u.FullName, u.Phone }).ToListAsync(ct);
        var householdIds = kids.Select(x => x.HouseholdId).Distinct().ToList();
        var guardians = await db.Set<Guardian>().Where(x => householdIds.Contains(x.HouseholdId)).ToListAsync(ct);

        var cards = new List<RelativeCard>();
        foreach (var kid in kids)
        {
            var klass = classRows.FirstOrDefault(x => x.ChildId == kid.Id);
            var teacher = klass is null ? null : teachers.Where(x => x.ClassId == klass.ClassId).OrderByDescending(x => x.StaffRole).FirstOrDefault();
            var contacts = guardians.Where(x => x.HouseholdId == kid.HouseholdId).OrderByDescending(x => x.IsPrimary)
                .Select(x => new GuardianContact(x.FullName, x.Relation, x.Phone, x.Whatsapp)).ToList();
            var (relation, relId) = relations[kid.Id];
            cards.Add(new RelativeCard(kid.Id, kid.FullName, kid.PhotoKey, Sign(kid.PhotoKey), klass?.ClassId, klass?.ClassName,
                teacher?.FullName, teacher?.Phone, relation, !visibleIds.Contains(kid.Id), relId, contacts));
        }
        if (cards.Any(x => x.IsLimited && x.Guardians.Count > 0))
        {
            audit.Record("ViewFamilyContact", nameof(Child), childId, new { limitedCards = cards.Count(x => x.IsLimited) });
            await db.SaveChangesAsync(ct);
        }
        return cards.OrderBy(x => x.IsLimited).ThenBy(x => x.FullName).ToList();
    }

    public async Task<List<SuggestionDto>> SuggestionsAsync(Guid childId, CancellationToken ct)
    {
        await access.EnsureChildAccessAsync(childId, ct);
        var rows = await (from s in db.Set<FamilyLinkSuggestion>().Where(x => x.Status == SuggestionStatus.Open && x.ChildId == childId)
                          join c in db.Set<Child>() on s.SuggestedChildId equals c.Id
                          from e in db.Set<ChildEnrollment>().Where(x => x.ChildId == c.Id && x.IsActive).DefaultIfEmpty()
                          from k in db.Set<SchoolClass>().Where(x => e != null && x.Id == e.ClassId).DefaultIfEmpty()
                          select new { s.Id, ChildId = c.Id, c.FullName, c.PhotoKey, ClassId = k == null ? (Guid?)null : k.Id, ClassName = k == null ? null : k.Name, s.Reason }).ToListAsync(ct);
        return rows.Select(x => new SuggestionDto(x.Id, childId, x.ChildId, x.FullName, x.PhotoKey, Sign(x.PhotoKey), x.ClassId, x.ClassName, x.Reason)).ToList();
    }

    public async Task<LinkResult> AcceptSuggestionAsync(Guid suggestionId, CancellationToken ct)
    {
        var suggestion = await db.Set<FamilyLinkSuggestion>().FirstOrDefaultAsync(x => x.Id == suggestionId, ct) ?? throw AppException.NotFound("Suggestion");
        if (suggestion.Status != SuggestionStatus.Open) throw AppException.Conflict("already_decided", "This suggestion was already handled");
        var result = await LinkAsync(suggestion.ChildId, suggestion.SuggestedChildId, RelationType.Sibling, LinkSource.Suggestion, ct, save: false);
        foreach (var mirrored in await db.Set<FamilyLinkSuggestion>().Where(x => x.Id != suggestionId && x.Status == SuggestionStatus.Open &&
                     x.ChildId == suggestion.SuggestedChildId && x.SuggestedChildId == suggestion.ChildId).ToListAsync(ct))
        { mirrored.Status = SuggestionStatus.Accepted; mirrored.DecidedBy = user.UserId; mirrored.DecidedAt = DateTime.UtcNow; }
        await db.SaveChangesAsync(ct);
        return result;
    }

    public async Task DismissSuggestionAsync(Guid suggestionId, CancellationToken ct)
    {
        access.RequireWriter();
        var suggestion = await db.Set<FamilyLinkSuggestion>().FirstOrDefaultAsync(x => x.Id == suggestionId, ct) ?? throw AppException.NotFound("Suggestion");
        var related = suggestion.SuggestedChildId; var child = suggestion.ChildId;
        suggestion.Status = SuggestionStatus.Dismissed; suggestion.DecidedBy = user.UserId; suggestion.DecidedAt = DateTime.UtcNow;
        foreach (var mirrored in await db.Set<FamilyLinkSuggestion>().Where(x => x.Status == SuggestionStatus.Open && x.ChildId == related && x.SuggestedChildId == child).ToListAsync(ct))
        { mirrored.Status = SuggestionStatus.Dismissed; mirrored.DecidedBy = user.UserId; mirrored.DecidedAt = DateTime.UtcNow; }
        await db.SaveChangesAsync(ct);
    }

    public async Task<Paged<RecentLinkDto>> RecentLinksAsync(DateTime? from, DateTime? to, Guid? createdBy, int page, int pageSize, CancellationToken ct)
    {
        access.RequireAdmin();
        var query = db.IncludingDeleted<ChildRelationship>().AsQueryable();
        if (from is DateTime f) query = query.Where(x => x.UpdatedAt >= f.ToUniversalTime());
        if (to is DateTime t) query = query.Where(x => x.UpdatedAt <= t.ToUniversalTime());
        if (createdBy is Guid c) query = query.Where(x => x.CreatedBy == c);
        var total = await query.CountAsync(ct);
        var (_, size, skip) = Paging.Normalize(page, pageSize);
        var rows = await query.OrderByDescending(x => x.UpdatedAt).Skip(skip).Take(size).ToListAsync(ct);
        var items = rows.Select(x => new RecentLinkDto(x.Id, x.ChildId, x.RelatedChildId, x.RelationType, x.Source, x.CreatedBy, x.RemovedBy,
            x.DeletedAt != null, x.CreatedAt, x.DeletedAt, x.UpdatedAt)).ToList();
        return new Paged<RecentLinkDto>(items, total);
    }
}
