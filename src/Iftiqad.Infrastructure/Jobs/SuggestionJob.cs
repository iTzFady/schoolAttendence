using Iftiqad.Application;
using Iftiqad.Domain;
using Iftiqad.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Infrastructure.Jobs;

/// <summary>Finds children who are probably relatives so a teacher can confirm the link with one tap.</summary>
public class SuggestionJob(AppDbContext db, TenantContext tenant)
{
    public async Task RunAllAsync()
    {
        var schoolIds = await db.Set<School>().Where(x => x.IsActive).Select(x => x.Id).ToListAsync();
        foreach (var schoolId in schoolIds) await RunForSchoolAsync(schoolId);
    }

    public async Task RunForSchoolAsync(Guid schoolId)
    {
        tenant.SchoolId = schoolId;
        db.ChangeTracker.Clear();
        await RunForSchoolCoreAsync();
    }

    private static (Guid Lo, Guid Hi) Norm(Guid a, Guid b) => a.CompareTo(b) < 0 ? (a, b) : (b, a);

    private async Task RunForSchoolCoreAsync()
    {
        var guardians = db.Set<Guardian>();
        var households = db.Set<Household>();
        var children = db.Set<Child>().Where(x => x.Status == ChildStatus.Active);

        // Phone numbers are stored normalised (digits only), so a plain equality join is enough.
        var byPhone = await (from g1 in guardians.Where(x => x.Phone != null && x.Phone != "")
                             join g2 in guardians on g1.Phone equals g2.Phone
                             where g1.HouseholdId != g2.HouseholdId
                             join c1 in children on g1.HouseholdId equals c1.HouseholdId
                             join c2 in children on g2.HouseholdId equals c2.HouseholdId
                             where c1.Id != c2.Id
                             select new { A = c1.Id, B = c2.Id }).Distinct().Take(2000).ToListAsync();

        var byName = await (from h1 in households.Where(x => x.FamilyName != null && x.FamilyName != "")
                            join h2 in households on new { h1.BuildingId, h1.FamilyName } equals new { h2.BuildingId, h2.FamilyName }
                            where h1.Id != h2.Id
                            join c1 in children on h1.Id equals c1.HouseholdId
                            join c2 in children on h2.Id equals c2.HouseholdId
                            where c1.Id != c2.Id
                            select new { A = c1.Id, B = c2.Id }).Distinct().Take(2000).ToListAsync();

        var sameHome = await (from c1 in children
                              join c2 in children on c1.HouseholdId equals c2.HouseholdId
                              where c1.Id != c2.Id
                              select new { A = c1.Id, B = c2.Id }).Distinct().Take(2000).ToListAsync();

        var candidates = new Dictionary<(Guid, Guid), SuggestionReason>();
        void AddAll(IEnumerable<(Guid A, Guid B)> pairs, SuggestionReason reason)
        {
            foreach (var (a, b) in pairs) candidates.TryAdd(Norm(a, b), reason); // first reason wins (strongest first)
        }
        AddAll(byPhone.Select(x => (x.A, x.B)), SuggestionReason.SameGuardianPhone);
        AddAll(byName.Select(x => (x.A, x.B)), SuggestionReason.SameFamilyNameAndBuilding);
        AddAll(sameHome.Select(x => (x.A, x.B)), SuggestionReason.SameHouseholdNotLinked);

        // Dismissed or already-linked pairs (including soft-deleted links that were explicitly removed) never come back.
        var linked = (await db.IncludingDeleted<ChildRelationship>().Select(x => new { x.ChildId, x.RelatedChildId }).ToListAsync())
            .Select(x => Norm(x.ChildId, x.RelatedChildId)).ToHashSet();
        var suggested = (await db.IncludingDeleted<FamilyLinkSuggestion>().Select(x => new { x.ChildId, x.SuggestedChildId }).ToListAsync())
            .Select(x => Norm(x.ChildId, x.SuggestedChildId)).ToHashSet();

        var added = 0;
        foreach (var (pair, reason) in candidates)
        {
            if (linked.Contains(pair) || suggested.Contains(pair)) continue;
            if (added++ >= 500) break;
            // one row per direction, so the suggestion shows on both children's profiles
            db.Set<FamilyLinkSuggestion>().Add(new FamilyLinkSuggestion { ChildId = pair.Item1, SuggestedChildId = pair.Item2, Reason = reason });
            db.Set<FamilyLinkSuggestion>().Add(new FamilyLinkSuggestion { ChildId = pair.Item2, SuggestedChildId = pair.Item1, Reason = reason });
        }
        if (added > 0) await db.SaveChangesAsync();
    }

    /// <summary>Nightly: visit grants expire; the users who lose access are told to fully resync their phone.</summary>
    public async Task ExpireGrantsAsync()
    {
        var schoolIds = await db.Set<School>().Where(x => x.IsActive).Select(x => x.Id).ToListAsync();
        var now = DateTime.UtcNow;
        foreach (var schoolId in schoolIds)
        {
            tenant.SchoolId = schoolId;
            db.ChangeTracker.Clear();
            var expired = await db.Set<ChildAccessGrant>().Where(x => x.ExpiresAt != null && x.ExpiresAt <= now).ToListAsync();
            if (expired.Count == 0) continue;
            await SyncReset.BumpAsync(db, schoolId, expired.Select(x => x.UserId), CancellationToken.None);
            foreach (var grant in expired) db.Set<ChildAccessGrant>().Remove(grant); // soft delete keeps the history
            await db.SaveChangesAsync();
        }
    }
}
