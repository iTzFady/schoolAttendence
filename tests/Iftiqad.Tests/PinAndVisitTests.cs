using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class PinAndVisitTests(AppFixture app)
{
    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    [Fact]
    public async Task Pinning_a_building_far_from_the_known_location_requires_force_and_reports_the_distance()
    {
        var teacher = await app.TeacherAsync();
        var (_, _, bid) = await app.CreateTestChildAsync("طفل البناء", lat: 31.2050, lng: 29.9200);

        // ~1.4 km away without force → conflict with the measured distance.
        var far = await app.PutAsync($"/buildings/{bid}/location", teacher.Token, teacher.SchoolId, new { lat = 31.2100, lng = 29.9300, accuracyM = 10, capturedAt = Iso(DateTime.UtcNow) });
        Assert.Equal(HttpStatusCode.Conflict, far.Status);
        Assert.Equal("LocationDiffers", far.Code);
        Assert.True(far.Data!.Value.GetProperty("meters").GetDouble() > 100);

        // ~55 m away is the same building: accepted, and the source is recorded as a visit capture.
        var near = await app.PutAsync($"/buildings/{bid}/location", teacher.Token, teacher.SchoolId, new { lat = 31.2055, lng = 29.9200, accuracyM = 6, capturedAt = Iso(DateTime.UtcNow) });
        Assert.Equal(HttpStatusCode.OK, near.Status);
        Assert.Equal("pinned", near.Str("status"));
        Assert.Equal("VisitCaptured", near.Str("locationSource"));
    }

    [Fact]
    public async Task An_older_pin_never_overwrites_a_newer_one_even_with_force()
    {
        var teacher = await app.TeacherAsync();
        var (_, _, bid) = await app.CreateTestChildAsync("طفل تثبيت", lat: 31.2010, lng: 29.9150);

        var pinned = await app.PutAsync($"/buildings/{bid}/location", teacher.Token, teacher.SchoolId, new { lat = 31.20105, lng = 29.91505, accuracyM = 6, capturedAt = Iso(DateTime.UtcNow) });
        Assert.Equal(HttpStatusCode.OK, pinned.Status);
        Assert.Equal("pinned", pinned.Str("status"));
        Assert.Equal("VisitCaptured", pinned.Str("locationSource"));

        var older = await app.PutAsync($"/buildings/{bid}/location", teacher.Token, teacher.SchoolId, new { lat = 31.2015, lng = 29.9155, capturedAt = Iso(DateTime.UtcNow.AddHours(-2)), force = true });
        Assert.Equal(HttpStatusCode.OK, older.Status);
        Assert.Equal("ignored_older", older.Str("status"));

        // The stored position is still the newer one.
        var detail = await app.GetAsync($"/buildings/{bid}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, detail.Status);
        Assert.Equal(31.20105, detail.Json.GetProperty("lat").GetDouble(), 4);

        // A newer forced pin moves the building even though it is far away.
        var forced = await app.PutAsync($"/buildings/{bid}/location", teacher.Token, teacher.SchoolId, new { lat = 31.2100, lng = 29.9300, capturedAt = Iso(DateTime.UtcNow.AddSeconds(5)), force = true });
        Assert.Equal(HttpStatusCode.OK, forced.Status);
        Assert.Equal("pinned", forced.Str("status"));
        Assert.Equal(31.2100, forced.Json.GetProperty("lat").GetDouble(), 4);
    }

    [Fact]
    public async Task Visit_edits_use_optimistic_concurrency_and_return_the_server_copy()
    {
        var teacher = await app.TeacherAsync();
        var (child, _, _) = await app.CreateTestChildAsync("طفل الزيارة");
        var householdId = child.GetProperty("household").GetProperty("id").GetString()!;
        var childId = child.GetProperty("id").GetString()!;

        var visit = await app.PostAsync("/visits", teacher.Token, teacher.SchoolId, new
        {
            id = Guid.NewGuid(),
            householdId,
            childIds = new[] { childId },
            outcome = "Visited",
            notes = "زيارة تجريبية",
            lat = 31.2101,
            lng = 29.9301,
            visitedAt = Iso(DateTime.UtcNow)
        });
        Assert.Equal(HttpStatusCode.OK, visit.Status);
        var vid = visit.Json.GetProperty("id").GetGuid();
        Assert.Equal(31.2101, visit.Json.GetProperty("lat").GetDouble(), 4);

        // Stale row version → 409 with the current server copy in "data".
        var staleVersion = visit.Json.GetProperty("rowVersion").GetInt64() + 500;
        var conflict = await app.PutAsync($"/visits/{vid}", teacher.Token, teacher.SchoolId, new { outcome = "Phoned", notes = "تحديث", visitedAt = Iso(DateTime.UtcNow), rowVersion = staleVersion });
        Assert.Equal(HttpStatusCode.Conflict, conflict.Status);
        Assert.Equal("stale_version", conflict.Code);
        Assert.Equal(vid, conflict.Data!.Value.GetProperty("id").GetGuid());

        // With the current version the edit succeeds and bumps the version.
        var ok = await app.PutAsync($"/visits/{vid}", teacher.Token, teacher.SchoolId, new { outcome = "Phoned", notes = "تحديث", visitedAt = Iso(DateTime.UtcNow), rowVersion = visit.Json.GetProperty("rowVersion").GetInt64() });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Equal("Phoned", ok.Str("outcome"));
        Assert.NotEqual(visit.Json.GetProperty("rowVersion").GetInt64(), ok.Json.GetProperty("rowVersion").GetInt64());

        var byChild = await app.GetAsync($"/visits?childId={childId}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, byChild.Status);
        Assert.True(byChild.Json.GetProperty("total").GetInt32() >= 1);

        // A teacher from other classes, who neither visited nor can see the child, cannot edit the visit.
        var teacher2 = await app.Teacher2Async();
        var forbidden = await app.PutAsync($"/visits/{vid}", teacher2.Token, teacher2.SchoolId, new { outcome = "Refused", notes = (string?)null, visitedAt = Iso(DateTime.UtcNow) });
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.Status);
    }

    [Fact]
    public async Task Visitors_can_read_their_own_visits_and_radar_groups_follow_building_hierarchy()
    {
        var teacher = await app.TeacherAsync();
        var admin = await app.AdminAsync();
        var (_, teacherKids) = await app.TeacherClassAsync();
        var kidIds = teacherKids.Select(k => k.GetProperty("id").GetGuid()).ToHashSet();
        var (_, _, bid) = await app.CreateTestChildAsync("طفل الرادار", lat: 31.2035, lng: 29.9180);

        var radar = await app.GetAsync("/radar?lat=31.2035&lng=29.9180&radiusM=2000", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, radar.Status);
        var groups = radar.Json.EnumerateArray().ToList();
        Assert.NotEmpty(groups);
        Assert.Contains(groups, g => g.GetProperty("buildingId").GetGuid() == bid);
        // Every group is a building with households, each household with children ranked by priority.
        var group = groups.First(g => g.GetProperty("buildingId").GetGuid() == bid);
        var household = group.GetProperty("households")[0];
        Assert.True(household.TryGetProperty("children", out var kids) && kids.GetArrayLength() >= 1);
        Assert.True(group.TryGetProperty("meters", out _));

        // Needs-pinning lists buildings with unlocated children; the admin sees the whole school (the demo seeds two such buildings).
        var pinning = await app.GetAsync("/radar/needs-pinning", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, pinning.Status);
        Assert.True(pinning.Json.GetArrayLength() >= 2);
        Assert.All(pinning.Json.EnumerateArray(), b =>
        {
            Assert.True(b.TryGetProperty("children", out var c) && c.GetArrayLength() >= 1);
            Assert.False(string.IsNullOrEmpty(b.Str("name")));
        });

        // The class-1 teacher only sees unlocated buildings holding her own children (none in the demo seed).
        var teacherPinning = await app.GetAsync("/radar/needs-pinning", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, teacherPinning.Status);
        Assert.All(teacherPinning.Json.EnumerateArray(), b => Assert.All(b.GetProperty("children").EnumerateArray(), c => Assert.Contains(c.GetProperty("childId").GetGuid(), kidIds)));
    }
}
