using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class AttendanceTests(AppFixture app)
{
    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    [Fact]
    public async Task Quick_attendance_creates_or_reuses_the_days_session_and_later_marks_win()
    {
        var teacher = await app.TeacherAsync();
        var admin = await app.AdminAsync();
        var (klass, kids) = await app.TeacherClassAsync();
        var classId = klass.GetProperty("id").GetString()!;
        var today = DateTime.Today.ToString("yyyy-MM-dd");

        // an out-of-class child used to prove the server skips records for children not in the class
        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var classKidIds = kids.Select(k => k.GetProperty("id").GetString()).ToHashSet();
        var outsiderId = all.First(k => !classKidIds.Contains(k.GetProperty("id").GetString())).GetProperty("id").GetString()!;

        var records = kids.Select((k, i) => new
        {
            childId = k.GetProperty("id").GetString()!,
            status = i == kids.Count - 1 ? "Absent" : "Present",
            reason = i == kids.Count - 1 ? "مرض" : null
        }).ToList();

        var quick = await app.PostAsync($"/classes/{classId}/attendance/quick", teacher.Token, teacher.SchoolId, new { date = today, records });
        Assert.Equal(HttpStatusCode.OK, quick.Status);
        Assert.Equal(kids.Count, quick.Json.GetProperty("accepted").GetInt32());
        var sessionId = quick.Json.GetProperty("sessionId").GetString()!;
        Assert.Equal(kids.Count, quick.Json.GetProperty("detail").GetProperty("roster").GetArrayLength());

        // Re-sending quick attendance for the same class and day reuses the session (no duplicates).
        var replay = await app.PostAsync($"/classes/{classId}/attendance/quick", teacher.Token, teacher.SchoolId, new
        {
            date = today,
            records = new[] { new { childId = kids[0].GetProperty("id").GetString()!, status = "Late" } }
        });
        Assert.Equal(HttpStatusCode.OK, replay.Status);
        Assert.Equal(sessionId, replay.Json.GetProperty("sessionId").GetString());

        // A newer mark wins.
        var newer = new[]
        {
            new { id = Guid.NewGuid(), childId = kids[0].GetProperty("id").GetString()!, status = "Late", reason = "تأخر", note = (string?)null, markedAt = Iso(DateTime.UtcNow.AddSeconds(2)) }
        };
        var upsert = await app.PutAsync($"/attendance/sessions/{sessionId}/records", teacher.Token, teacher.SchoolId, newer);
        Assert.Equal(HttpStatusCode.OK, upsert.Status);
        Assert.Equal(1, upsert.Json.GetProperty("accepted").GetInt32());
        Assert.Equal(0, upsert.Json.GetProperty("skipped").GetInt32());

        var detail = await app.GetAsync($"/attendance/sessions/{sessionId}", teacher.Token, teacher.SchoolId);
        var mine = detail.Json.GetProperty("roster").EnumerateArray().First(x => x.GetProperty("childId").GetString() == kids[0].GetProperty("id").GetString());
        Assert.Equal("Late", mine.GetProperty("status").GetString());

        // An older mark never overwrites a newer one, and a child outside the class is skipped — both are reported, not thrown.
        var stale = new object[]
        {
            new { id = Guid.NewGuid(), childId = kids[0].GetProperty("id").GetString()!, status = "Present", reason = (string?)null, note = (string?)null, markedAt = "2020-01-01T00:00:00Z" },
            new { id = Guid.NewGuid(), childId = outsiderId, status = "Present", reason = (string?)null, note = (string?)null, markedAt = Iso(DateTime.UtcNow) }
        };
        var skipped = await app.PutAsync($"/attendance/sessions/{sessionId}/records", teacher.Token, teacher.SchoolId, stale);
        Assert.Equal(HttpStatusCode.OK, skipped.Status);
        Assert.Equal(0, skipped.Json.GetProperty("accepted").GetInt32());
        Assert.Equal(2, skipped.Json.GetProperty("skipped").GetInt32());

        var after = await app.GetAsync($"/attendance/sessions/{sessionId}", teacher.Token, teacher.SchoolId);
        var stillLate = after.Json.GetProperty("roster").EnumerateArray().First(x => x.GetProperty("childId").GetString() == kids[0].GetProperty("id").GetString());
        Assert.Equal("Late", stillLate.GetProperty("status").GetString());

        // Child history and summary reflect the records.
        var summary = await app.GetAsync($"/children/{kids[0].GetProperty("id").GetString()}/attendance/summary", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, summary.Status);
        Assert.True(summary.Json.GetProperty("total").GetInt32() >= 1);
        Assert.True(summary.Json.TryGetProperty("rate", out _));

        var history = await app.GetAsync($"/children/{kids[0].GetProperty("id").GetString()}/attendance?from=2020-01-01&to=2030-12-31", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, history.Status);
        Assert.True(history.Json.GetArrayLength() >= 1);
    }

    [Fact]
    public async Task Closed_session_rejects_further_marks()
    {
        var teacher = await app.TeacherAsync();
        var (klass, kids) = await app.TeacherClassAsync();
        var classId = klass.GetProperty("id").GetString()!;
        var day = DateTime.Today.AddDays(-1).ToString("yyyy-MM-dd");

        var quick = await app.PostAsync($"/classes/{classId}/attendance/quick", teacher.Token, teacher.SchoolId, new
        {
            date = day,
            records = new[] { new { childId = kids[0].GetProperty("id").GetString()!, status = "Present" } }
        });
        Assert.Equal(HttpStatusCode.OK, quick.Status);
        var sessionId = quick.Json.GetProperty("sessionId").GetString()!;

        var close = await app.PostAsync($"/attendance/sessions/{sessionId}/close", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.NoContent, close.Status);

        var mark = await app.PutAsync($"/attendance/sessions/{sessionId}/records", teacher.Token, teacher.SchoolId, new[]
        {
            new { id = Guid.NewGuid(), childId = kids[0].GetProperty("id").GetString()!, status = "Absent", reason = (string?)null, note = (string?)null, markedAt = Iso(DateTime.UtcNow) }
        });
        Assert.Equal(HttpStatusCode.Conflict, mark.Status);
        Assert.Equal("session_closed", mark.Code);
    }

    [Fact]
    public async Task Attendance_endpoints_enforce_class_scope()
    {
        var teacher2 = await app.Teacher2Async();
        var (klass, _) = await app.TeacherClassAsync(); // class of the first teacher — teacher2 has no assignment there
        var res = await app.PostAsync($"/classes/{klass.GetProperty("id").GetString()}/attendance/quick", teacher2.Token, teacher2.SchoolId, new
        {
            date = DateTime.Today.ToString("yyyy-MM-dd"),
            records = Array.Empty<object>()
        });
        Assert.Equal(HttpStatusCode.Forbidden, res.Status);
    }
}
