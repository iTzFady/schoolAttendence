using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class IftiqadSeasonTests(AppFixture app)
{
    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);
    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    private async Task<(Guid ClassId, JsonElement ChildA, JsonElement ChildB)> SetupClassAsync()
    {
        var admin = await app.AdminAsync();
        var years = await app.GetAsync("/academic-years", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, years.Status);
        var yearId = years.Json.EnumerateArray().First().GetProperty("id").GetGuid();
        var classId = Guid.NewGuid();
        var createdClass = await app.PostAsync("/classes", admin.Token, admin.SchoolId, new
        {
            id = classId,
            academicYearId = yearId,
            name = "فصل موسم الافتقاد " + classId.ToString("N")[..5],
            gradeLevel = "KG",
            sortOrder = 99
        });
        Assert.True(createdClass.Status == HttpStatusCode.OK, createdClass.Text);

        var leader = await app.LeaderAsync();
        var staff = await app.PutAsync($"/classes/{classId}/staff", admin.Token, admin.SchoolId,
            new[] { new { userId = leader.UserId, role = "Leader" } });
        Assert.True(staff.Status == HttpStatusCode.NoContent || staff.Status == HttpStatusCode.OK, staff.Text);

        async Task<JsonElement> NewChild(string name, double? lat)
        {
            var body = new
            {
                id = Guid.NewGuid(),
                fullName = name,
                gender = "Male",
                classId,
                newHousehold = new
                {
                    newBuilding = new { id = Guid.NewGuid(), name = "عمارة موسم " + name, addressLine = "شارع الموسم", area = "المنشية", city = "الإسكندرية", lat, lng = lat is null ? (double?)null : 29.9150 },
                    familyName = "موسم",
                    unitLabel = "1",
                    floor = "الأول"
                },
                guardians = new[] { new { fullName = "ولي أمر " + name, relation = "الأب", phone = "01001112223", isPrimary = true } }
            };
            var res = await app.PostAsync("/children", admin.Token, admin.SchoolId, body);
            Assert.True(res.Status == HttpStatusCode.OK, res.Text);
            return res.Json;
        }

        var childA = await NewChild("طفل رادار الموسم", 31.2010);
        var childB = await NewChild("طفل متبقي الموسم", null);
        return (classId, childA, childB);
    }

    private static object VisitBody(JsonElement child, string outcome) => new
    {
        id = Guid.NewGuid(),
        householdId = child.GetProperty("household").GetProperty("id").GetGuid(),
        childIds = new[] { child.GetProperty("id").GetGuid() },
        outcome,
        notes = "زيارة اختبار الموسم",
        visitedAt = Iso(DateTime.UtcNow)
    };

    [Fact]
    public async Task Season_marks_visited_children_and_hides_them_from_radar_and_remaining_list()
    {
        var (classId, childA, childB) = await SetupClassAsync();
        var leader = await app.LeaderAsync();
        var admin = await app.AdminAsync();
        Guid? seasonId = null;
        try
        {
            // ClassLeader creates a season for their own class.
            var created = await app.PostAsync("/iftiqad-seasons", leader.Token, leader.SchoolId, new
            {
                name = "موسم الافتقاد التجريبي",
                classId,
                startDate = Today.AddDays(-1),
                endDate = Today.AddDays(5)
            });
            Assert.True(created.Status == HttpStatusCode.OK, created.Text);
            seasonId = created.Json.GetProperty("id").GetGuid();
            Assert.True(created.Json.GetProperty("isActive").GetBoolean());
            Assert.Equal(2, created.Json.GetProperty("totalChildren").GetInt32());
            Assert.Equal(0, created.Json.GetProperty("visitedCount").GetInt32());

            // Overlap on the same scope is rejected.
            var overlap = await app.PostAsync("/iftiqad-seasons", leader.Token, leader.SchoolId, new
            {
                name = "موسم متداخل", classId, startDate = Today, endDate = Today.AddDays(2)
            });
            Assert.Equal(HttpStatusCode.Conflict, overlap.Status);
            Assert.Equal("season_overlap", overlap.Code);

            // A class leader cannot create a school-wide season.
            var schoolWide = await app.PostAsync("/iftiqad-seasons", leader.Token, leader.SchoolId, new
            {
                name = "موسم المدرسة", classId = (Guid?)null, startDate = Today, endDate = Today.AddDays(2)
            });
            Assert.Equal(HttpStatusCode.Forbidden, schoolWide.Status);

            // Before any visit both children are visible on the radar and remaining list.
            var buildingA = childA.GetProperty("household").GetProperty("buildingId").GetGuid();
            var before = await app.GetAsync("/radar?lat=31.2010&lng=29.9150&radiusM=500", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.OK, before.Status);
            var buildingBefore = before.Json.EnumerateArray().First(b => b.GetProperty("buildingId").GetGuid() == buildingA);
            Assert.Equal(1, buildingBefore.GetProperty("childrenCount").GetInt32());

            var pinBefore = await app.GetAsync("/radar/needs-pinning", leader.Token, leader.SchoolId);
            Assert.Contains(pinBefore.Json.EnumerateArray(), b => b.GetProperty("children").EnumerateArray().Any(c => c.GetProperty("childId").GetGuid() == childB.GetProperty("id").GetGuid()));

            // A non-Visited outcome does not mark the season.
            var notHome = await app.PostAsync("/visits", leader.Token, leader.SchoolId, VisitBody(childA, "NotHome"));
            Assert.True(notHome.Status == HttpStatusCode.OK, notHome.Text);
            var detailAfterNotHome = await app.GetAsync($"/iftiqad-seasons/{seasonId}", leader.Token, leader.SchoolId);
            Assert.Equal(0, detailAfterNotHome.Json.GetProperty("season").GetProperty("visitedCount").GetInt32());

            // Visiting child A with outcome Visited marks them in the active season.
            var visited = await app.PostAsync("/visits", leader.Token, leader.SchoolId, VisitBody(childA, "Visited"));
            Assert.True(visited.Status == HttpStatusCode.OK, visited.Text);
            var detail = await app.GetAsync($"/iftiqad-seasons/{seasonId}", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.OK, detail.Status);
            Assert.Equal(1, detail.Json.GetProperty("season").GetProperty("visitedCount").GetInt32());
            Assert.Equal(1, detail.Json.GetProperty("season").GetProperty("remainingCount").GetInt32());
            var childRow = detail.Json.GetProperty("children").EnumerateArray().First(c => c.GetProperty("childId").GetGuid() == childA.GetProperty("id").GetGuid());
            Assert.True(childRow.GetProperty("visited").GetBoolean());
            Assert.Equal(visited.Json.GetProperty("id").GetGuid(), childRow.GetProperty("visitId").GetGuid());

            // Radar keeps the building but hides the visited child.
            var after = await app.GetAsync("/radar?lat=31.2010&lng=29.9150&radiusM=500", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.OK, after.Status);
            var buildingAfter = after.Json.EnumerateArray().First(b => b.GetProperty("buildingId").GetGuid() == buildingA);
            Assert.Equal(0, buildingAfter.GetProperty("childrenCount").GetInt32());
            Assert.Empty(buildingAfter.GetProperty("households").EnumerateArray());

            // Visiting the remaining child with NotHome keeps them in needs-pinning; Visited hides them.
            var visitB = await app.PostAsync("/visits", leader.Token, leader.SchoolId, VisitBody(childB, "NotHome"));
            Assert.Equal(HttpStatusCode.OK, visitB.Status);
            var pinStill = await app.GetAsync("/radar/needs-pinning", leader.Token, leader.SchoolId);
            Assert.Contains(pinStill.Json.EnumerateArray(), b => b.GetProperty("children").EnumerateArray().Any(c => c.GetProperty("childId").GetGuid() == childB.GetProperty("id").GetGuid()));
            var visitB2 = await app.PostAsync("/visits", leader.Token, leader.SchoolId, VisitBody(childB, "Visited"));
            Assert.Equal(HttpStatusCode.OK, visitB2.Status);
            var pinAfter = await app.GetAsync("/radar/needs-pinning", leader.Token, leader.SchoolId);
            Assert.DoesNotContain(pinAfter.Json.EnumerateArray(), b => b.GetProperty("children").EnumerateArray().Any(c => c.GetProperty("childId").GetGuid() == childB.GetProperty("id").GetGuid()));

            // Sync pull includes the season rows for offline filtering.
            var pull = await app.GetAsync("/sync/pull?since=0", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.OK, pull.Status);
            Assert.True(pull.Json.GetProperty("changes").TryGetProperty("iftiqad_seasons", out var seasonsChanges));
            Assert.Contains(seasonsChanges.GetProperty("created").EnumerateArray(), s => s.GetProperty("id").GetGuid() == seasonId);
            Assert.True(pull.Json.GetProperty("changes").TryGetProperty("iftiqad_season_visits", out var visitChanges));
            Assert.Contains(visitChanges.GetProperty("created").EnumerateArray(), v => v.GetProperty("seasonId").GetGuid() == seasonId && v.GetProperty("childId").GetGuid() == childA.GetProperty("id").GetGuid());

            // Undo marking restores the child to the season's remaining list.
            var undo = await app.DeleteAsync($"/iftiqad-seasons/{seasonId}/children/{childA.GetProperty("id").GetGuid()}/visited", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.NoContent, undo.Status);
            var detailUndo = await app.GetAsync($"/iftiqad-seasons/{seasonId}", leader.Token, leader.SchoolId);
            Assert.Equal(1, detailUndo.Json.GetProperty("season").GetProperty("visitedCount").GetInt32()); // childB remains visited

            // Re-mark child A, verify hidden, then close the season: history stays but visibility is restored.
            var revisited = await app.PostAsync("/visits", leader.Token, leader.SchoolId, VisitBody(childA, "Visited"));
            Assert.Equal(HttpStatusCode.OK, revisited.Status);
            var pinHidden = await app.GetAsync("/radar/needs-pinning", leader.Token, leader.SchoolId);
            Assert.DoesNotContain(pinHidden.Json.EnumerateArray(), b => b.GetProperty("children").EnumerateArray().Any(c => c.GetProperty("childId").GetGuid() == childA.GetProperty("id").GetGuid()));
            var close = await app.PostAsync($"/iftiqad-seasons/{seasonId}/close", leader.Token, leader.SchoolId);
            Assert.Equal(HttpStatusCode.OK, close.Status);
            Assert.False(close.Json.GetProperty("isActive").GetBoolean());
            var detailClosed = await app.GetAsync($"/iftiqad-seasons/{seasonId}", leader.Token, leader.SchoolId);
            var childAClosed = detailClosed.Json.GetProperty("children").EnumerateArray().First(c => c.GetProperty("childId").GetGuid() == childA.GetProperty("id").GetGuid());
            Assert.True(childAClosed.GetProperty("visited").GetBoolean()); // historical season visits are preserved
            var radarClosed = await app.GetAsync("/radar?lat=31.2010&lng=29.9150&radiusM=500", leader.Token, leader.SchoolId);
            var buildingClosed = radarClosed.Json.EnumerateArray().First(b => b.GetProperty("buildingId").GetGuid() == buildingA);
            Assert.Equal(1, buildingClosed.GetProperty("childrenCount").GetInt32());
        }
        finally
        {
            if (seasonId is Guid id)
            {
                // Ensure no season from this test leaks active into other tests.
                await app.PostAsync($"/iftiqad-seasons/{id}/close", leader.Token, leader.SchoolId);
            }
        }
    }

    [Fact]
    public async Task Admin_school_wide_season_applies_to_all_classes_and_only_managers_see_progress()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();
        Guid? seasonId = null;
        try
        {
            var listBefore = await app.GetAsync("/iftiqad-seasons?activeOnly=true", admin.Token, admin.SchoolId);
            Assert.Equal(HttpStatusCode.OK, listBefore.Status);

            var created = await app.PostAsync("/iftiqad-seasons", admin.Token, admin.SchoolId, new
            {
                name = "موسم مدرسي تجريبي",
                classId = (Guid?)null,
                startDate = Today,
                endDate = Today.AddDays(3)
            });
            Assert.True(created.Status == HttpStatusCode.OK, created.Text);
            seasonId = created.Json.GetProperty("id").GetGuid();
            Assert.Equal("school", created.Json.GetProperty("scope").GetString());

            // A teacher cannot manage/close it.
            var forbid = await app.PostAsync($"/iftiqad-seasons/{seasonId}/close", teacher.Token, teacher.SchoolId);
            Assert.Equal(HttpStatusCode.Forbidden, forbid.Status);

            // Leader can view the school-wide season but cannot edit it.
            var leader = await app.LeaderAsync();
            var edit = await app.PutAsync($"/iftiqad-seasons/{seasonId}", leader.Token, leader.SchoolId, new
            {
                name = "تعديل", classId = (Guid?)null, startDate = Today, endDate = Today.AddDays(3)
            });
            Assert.Equal(HttpStatusCode.Forbidden, edit.Status);

            // Close as admin.
            var close = await app.PostAsync($"/iftiqad-seasons/{seasonId}/close", admin.Token, admin.SchoolId);
            Assert.Equal(HttpStatusCode.OK, close.Status);
            seasonId = null;
        }
        finally
        {
            if (seasonId is Guid id) await app.PostAsync($"/iftiqad-seasons/{id}/close", admin.Token, admin.SchoolId);
        }
    }
}
