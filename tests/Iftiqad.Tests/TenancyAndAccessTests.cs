using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class TenancyAndAccessTests(AppFixture app)
{
    [Fact]
    public async Task Missing_token_is_401_and_me_works_without_school_header()
    {
        var anon = await app.SendAsync(HttpMethod.Get, "/me");
        Assert.Equal(HttpStatusCode.Unauthorized, anon.Status);

        var admin = await app.AdminAsync();
        var res = await app.SendAsync(HttpMethod.Get, "/me", token: admin.Token);
        Assert.Equal(HttpStatusCode.OK, res.Status);
        Assert.Equal("admin@iftiqad.local", res.Str("email"));
    }

    [Fact]
    public async Task School_header_is_required_and_must_be_a_school_the_user_belongs_to()
    {
        var admin = await app.AdminAsync();

        var missing = await app.GetAsync("/children", admin.Token, school: null!);
        Assert.Equal(HttpStatusCode.BadRequest, missing.Status);
        Assert.Equal("school_required", missing.Code);

        var foreign = await app.GetAsync("/children", admin.Token, Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Forbidden, foreign.Status);
        Assert.Equal("not_a_member", foreign.Code);

        var malformed = await app.GetAsync("/children", admin.Token, "not-a-guid");
        Assert.Equal(HttpStatusCode.BadRequest, malformed.Status);
        Assert.Equal("invalid_school", malformed.Code);
    }

    [Fact]
    public async Task Roles_scope_which_children_are_visible()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();
        var leader = await app.LeaderAsync();
        var viewer = await app.ViewerAsync();

        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var teacherKids = await app.ListKidsAsync(teacher.Token, teacher.SchoolId);
        var leaderKids = await app.ListKidsAsync(leader.Token, leader.SchoolId);
        var viewerKids = await app.ListKidsAsync(viewer.Token, viewer.SchoolId);

        Assert.True(all.Count >= 12, "the demo school seeds twelve children");
        Assert.Empty(viewerKids);
        Assert.NotNull(all[0].Str("classId"));

        // A teacher only sees children enrolled in the classes they lead or teach.
        Assert.NotEmpty(teacherKids);
        Assert.All(teacherKids, k => Assert.Contains(all, a => a.GetProperty("id").GetString() == k.GetProperty("id").GetString()));

        // The leader manages two of the three classes, so strictly fewer children than the admin but more than the teacher.
        Assert.True(leaderKids.Count > teacherKids.Count);
        Assert.True(leaderKids.Count < all.Count);

        // No child from outside the teacher's classes may leak into the list.
        var teacherClassIds = teacherKids.Select(k => k.GetProperty("classId").GetString()).Distinct().ToList();
        Assert.Single(teacherClassIds);
        Assert.DoesNotContain(leaderKids, k => k.GetProperty("className").GetString() == "ابتدائي ثالثة");

        // Random school memberships are rejected even for an admin account.
        var res = await app.GetAsync("/children?pageSize=100", admin.Token, Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Forbidden, res.Status);
    }

    [Fact]
    public async Task Teacher_cannot_read_or_write_a_child_from_another_class()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();
        var (_, teacherKids) = await app.TeacherClassAsync();
        var teacherIds = teacherKids.Select(k => k.GetProperty("id").GetString()).ToHashSet();
        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var other = all.First(k => !teacherIds.Contains(k.GetProperty("id").GetString()));

        var read = await app.GetAsync($"/children/{other.GetProperty("id").GetString()}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, read.Status);

        var attendance = await app.GetAsync($"/children/{other.GetProperty("id").GetString()}/attendance/summary", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, attendance.Status);

        var family = await app.GetAsync($"/children/{other.GetProperty("id").GetString()}/family", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, family.Status);
    }

    [Fact]
    public async Task Viewer_is_read_only()
    {
        var viewer = await app.ViewerAsync();
        var admin = await app.AdminAsync();
        var all = await app.ListKidsAsync(admin.Token, admin.SchoolId);
        var any = all[0];

        var create = await app.PostAsync("/children", viewer.Token, viewer.SchoolId, new
        {
            fullName = "x",
            gender = "Male",
            classId = any.GetProperty("classId").GetGuid(),
            newHousehold = new { }
        });
        Assert.Equal(HttpStatusCode.Forbidden, create.Status);

        var pin = await app.PutAsync($"/buildings/{Guid.NewGuid()}/location", viewer.Token, viewer.SchoolId, new { lat = 31.2, lng = 29.9 });
        Assert.Equal(HttpStatusCode.Forbidden, pin.Status);
    }

    [Fact]
    public async Task Audit_log_is_admin_only_and_captures_ip_and_device()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();

        var forbidden = await app.GetAsync("/audit-logs", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.Status);

        var res = await app.GetAsync("/audit-logs?pageSize=50", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, res.Status);
        var items = res.Json.GetProperty("items").EnumerateArray().ToList();
        Assert.NotEmpty(items);
        Assert.All(items, i =>
        {
            Assert.True(i.TryGetProperty("ipAddress", out _));
            Assert.True(i.TryGetProperty("device", out _));
            Assert.True(i.TryGetProperty("action", out _));
        });
    }

    [Fact]
    public async Task School_export_is_admin_only()
    {
        var admin = await app.AdminAsync();
        var leader = await app.LeaderAsync();

        var denied = await app.GetAsync("/school/export", leader.Token, leader.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, denied.Status);

        var ok = await app.GetAsync("/school/export", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.True(ok.Json.GetProperty("children").GetArrayLength() >= 12);
        Assert.True(ok.Json.TryGetProperty("auditLogs", out _));
    }

    [Fact]
    public async Task School_settings_must_be_a_json_object_and_are_persisted()
    {
        var admin = await app.AdminAsync();
        var bad = await app.PutAsync("/school", admin.Token, admin.SchoolId, new { name = "x", timezone = "Africa/Cairo", defaultLanguage = "ar", settingsJson = "[1,2]" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.Status);

        var ok = await app.PutAsync("/school", admin.Token, admin.SchoolId, new { name = "مدرسة القديس مارمرقس", address = "الإسكندرية", timezone = "Africa/Cairo", defaultLanguage = "ar", settingsJson = "{\"radarRadiusM\":900,\"absenceAlert\":3}" });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Contains("\"radarRadiusM\":900", ok.Str("settingsJson"));
    }

    [Fact]
    public async Task Media_signing_only_works_for_keys_inside_the_callers_school()
    {
        var teacher = await app.TeacherAsync();
        var own = await app.GetAsync($"/media/sign?key=schools/{teacher.SchoolId}/children/x/y.jpg", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, own.Status);
        Assert.Contains("/api/v1/blob/", own.Str("url"));

        var foreign = await app.GetAsync($"/media/sign?key=schools/{Guid.NewGuid()}/children/x/y.jpg", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, foreign.Status);
    }
}
