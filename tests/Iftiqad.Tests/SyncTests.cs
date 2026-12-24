using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class SyncTests(AppFixture app)
{
    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    [Fact]
    public async Task Pull_returns_watermelon_shaped_tables_scoped_to_the_caller()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();

        var adminPull = await app.GetAsync("/sync/pull?since=0", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, adminPull.Status);
        Assert.False(adminPull.Json.GetProperty("reset").GetBoolean());
        Assert.True(adminPull.Json.GetProperty("timestamp").GetInt64() > 0);
        var changes = adminPull.Json.GetProperty("changes");
        foreach (var table in new[] { "classes", "children", "households", "buildings", "guardians", "attendance_records", "visits" })
            Assert.True(changes.TryGetProperty(table, out _), $"missing sync table {table}");
        Assert.True(changes.GetProperty("children").GetProperty("created").GetArrayLength() >= 12);
        Assert.All(changes.GetProperty("children").GetProperty("created").EnumerateArray(), c => Assert.True(c.TryGetProperty("id", out _)));

        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var teacherKids = await app.ListKidsAsync(teacher.Token, teacher.SchoolId);
        var teacherPull = await app.GetAsync("/sync/pull?since=0", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, teacherPull.Status);
        var pulledIds = teacherPull.Json.GetProperty("changes").GetProperty("children").GetProperty("created").EnumerateArray()
            .Select(c => c.GetProperty("id").GetString()).ToHashSet();
        Assert.Equal(teacherKids.Select(k => k.GetProperty("id").GetString()).ToHashSet(), pulledIds);
        Assert.True(pulledIds.Count < all.Count);
    }

    [Fact]
    public async Task Push_applies_offline_items_idempotently_and_isolates_a_conflicting_item()
    {
        var teacher = await app.TeacherAsync();
        var (klass, kids) = await app.TeacherClassAsync();
        var (_, _, bid) = await app.CreateTestChildAsync("طفل المزامنة", lat: 31.2010, lng: 29.9150);
        var classId = klass.GetProperty("id").GetGuid();

        var sessionId = Guid.NewGuid();
        var contactId = Guid.NewGuid();
        var day = DateTime.Today.AddDays(-10).ToString("yyyy-MM-dd");
        var push = new
        {
            sessions = new[] { new { id = sessionId, classId, date = day, title = "جلسة أوفلاين", type = "Event", isCounted = false } },
            attendanceRecords = new[]
            {
                new { sessionId, record = new { id = Guid.NewGuid(), childId = kids[1].GetProperty("id").GetGuid(), status = "Present", reason = (string?)null, note = "أوفلاين", markedAt = Iso(DateTime.UtcNow) } }
            },
            // The building was created around 31.2010 / 29.9150; this pin is ~2 km away, so the server must refuse it without force.
            pins = new[] { new { buildingId = bid, lat = 31.2000, lng = 29.9000, accuracyM = 5.0, capturedAt = Iso(DateTime.UtcNow) } },
            contacts = new[] { new { id = contactId, childId = kids[1].GetProperty("id").GetGuid(), guardianId = (Guid?)null, channel = "Call", occurredAt = Iso(DateTime.UtcNow), note = "مكالمة" } },
            relationships = Array.Empty<object>()
        };

        var first = await app.PostAsync("/sync/push", teacher.Token, teacher.SchoolId, push);
        Assert.Equal(HttpStatusCode.OK, first.Status);
        var results = first.Json.GetProperty("results").EnumerateArray().ToList();
        Assert.Equal(4, results.Count);
        Assert.Equal("accepted", results[0].Str("status"));
        Assert.Equal("accepted", results[1].Str("status"));
        Assert.Equal("conflict", results[2].Str("status"));
        Assert.Contains("LocationDiffers", results[2].Str("message"));
        Assert.Equal("accepted", results[3].Str("status"));

        var sessionsBefore = await app.GetAsync($"/classes/{classId}/attendance/sessions?pageSize=100", teacher.Token, teacher.SchoolId);
        var sessionCount = sessionsBefore.Json.GetProperty("total").GetInt32();

        // The phone retries the whole batch on the next sync: nothing is duplicated and the outcome is identical.
        var second = await app.PostAsync("/sync/push", teacher.Token, teacher.SchoolId, push);
        Assert.Equal(HttpStatusCode.OK, second.Status);
        var again = second.Json.GetProperty("results").EnumerateArray().Select(r => r.Str("status")).ToList();
        Assert.Equal(new[] { "accepted", "accepted", "conflict", "accepted" }, again);

        var sessionsAfter = await app.GetAsync($"/classes/{classId}/attendance/sessions?pageSize=100", teacher.Token, teacher.SchoolId);
        Assert.Equal(sessionCount, sessionsAfter.Json.GetProperty("total").GetInt32());

        var contacts = await app.GetAsync($"/children/{kids[1].GetProperty("id").GetString()}/contacts?pageSize=100", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, contacts.Status);
        Assert.Contains(contacts.Json.GetProperty("items").EnumerateArray(), c => c.GetProperty("id").GetGuid() == contactId);
    }

    [Fact]
    public async Task Push_applies_offline_visit_edits_and_deletes()
    {
        var teacher = await app.TeacherAsync();
        var (child, _, _) = await app.CreateTestChildAsync("طفل تعديل الزيارة");
        var householdId = child.GetProperty("household").GetProperty("id").GetGuid();
        var childId = child.GetProperty("id").GetGuid();

        var visit = await app.PostAsync("/visits", teacher.Token, teacher.SchoolId, new
        {
            id = Guid.NewGuid(),
            householdId,
            childIds = new[] { childId },
            outcome = "Visited",
            notes = "أولية",
            visitedAt = Iso(DateTime.UtcNow)
        });
        Assert.Equal(HttpStatusCode.OK, visit.Status);
        var vid = visit.Json.GetProperty("id").GetGuid();

        var edit = await app.PostAsync("/sync/push", teacher.Token, teacher.SchoolId, new
        {
            visitUpdates = new[] { new { id = vid, outcome = "Phoned", notes = "تعديل أوفلاين", visitedAt = Iso(DateTime.UtcNow) } }
        });
        Assert.Equal(HttpStatusCode.OK, edit.Status);
        var editResult = edit.Json.GetProperty("results").EnumerateArray().Single();
        Assert.Equal("visit_update", editResult.Str("kind"));
        Assert.Equal("accepted", editResult.Str("status"));

        var afterEdit = await app.GetAsync($"/visits/{vid}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, afterEdit.Status);
        Assert.Equal("Phoned", afterEdit.Json.GetProperty("outcome").GetString());
        Assert.Equal("تعديل أوفلاين", afterEdit.Json.GetProperty("notes").GetString());

        var delete = await app.PostAsync("/sync/push", teacher.Token, teacher.SchoolId, new
        {
            visitDeletes = new[] { vid }
        });
        Assert.Equal(HttpStatusCode.OK, delete.Status);
        var deleteResult = delete.Json.GetProperty("results").EnumerateArray().Single();
        Assert.Equal("visit_delete", deleteResult.Str("kind"));
        Assert.Equal("accepted", deleteResult.Str("status"));

        var afterDelete = await app.GetAsync($"/visits/{vid}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.NotFound, afterDelete.Status);
    }

    [Fact]
    public async Task Pull_resets_when_a_visit_grants_visibility_to_a_new_child()
    {
        var admin = await app.AdminAsync();
        var teacher2 = await app.Teacher2Async();
        var start = await app.GetAsync("/sync/pull?since=0", teacher2.Token, teacher2.SchoolId);
        Assert.Equal(HttpStatusCode.OK, start.Status);
        var since = start.Json.GetProperty("timestamp").GetInt64();

        // Mark is in the first teacher's class; teacher2 cannot see him yet.
        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var mark = all.First(k => k.GetProperty("fullName").GetString()!.StartsWith("مارك"));
        var markId = mark.GetProperty("id").GetGuid();
        var before = await app.GetAsync($"/children/{markId}", teacher2.Token, teacher2.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, before.Status);

        // The admin records a visit at Mark's home; teacher2 was there too and adds Mark as a relative met during the visit.
        var detail = await app.GetAsync($"/children/{markId}", admin.Token, admin.SchoolId);
        var householdId = detail.Json.GetProperty("household").GetProperty("id").GetGuid();
        // teacher2 was at the same home visit and opens the visit record (she is the visitor, so no child check is needed for her).
        var visit = await app.PostAsync("/visits", teacher2.Token, teacher2.SchoolId, new
        {
            id = Guid.NewGuid(),
            householdId,
            childIds = Array.Empty<Guid>(),
            outcome = "Visited",
            notes = "زيارة مشتركة",
            lat = (double?)null,
            lng = (double?)null,
            visitedAt = Iso(DateTime.UtcNow.AddMinutes(-5))
        });
        Assert.Equal(HttpStatusCode.OK, visit.Status);
        var vid = visit.Json.GetProperty("id").GetGuid();

        // Adding Mark as a relative met during the visit grants teacher2 a time-limited access to him.
        var add = await app.PostAsync($"/visits/{vid}/children", teacher2.Token, teacher2.SchoolId, new { childId = markId, sameHome = false, relation = "Relative" });
        Assert.Equal(HttpStatusCode.OK, add.Status);
        Assert.Single(add.Json.GetProperty("children").EnumerateArray());

        var after = await app.GetAsync($"/children/{markId}", teacher2.Token, teacher2.SchoolId);
        Assert.Equal(HttpStatusCode.OK, after.Status);

        var resync = await app.GetAsync($"/sync/pull?since={since}", teacher2.Token, teacher2.SchoolId);
        Assert.Equal(HttpStatusCode.OK, resync.Status);
        Assert.True(resync.Json.GetProperty("reset").GetBoolean(), "a visibility change must force a full pull");
        var newIds = resync.Json.GetProperty("changes").GetProperty("children").GetProperty("created").EnumerateArray()
            .Select(c => c.GetProperty("id").GetGuid()).ToList();
        Assert.Contains(markId, newIds);
    }
}
