using System.Net;
using System.Text.Json;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class FamilyAndHouseholdTests(AppFixture app)
{
    [Fact]
    public async Task Family_cards_mark_relatives_from_other_classes_as_limited_and_audit_their_phone_numbers()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();
        var (_, teacherKids) = await app.TeacherClassAsync();
        var mark = teacherKids.First(k => k.GetProperty("fullName").GetString()!.StartsWith("مارك"));
        var markId = mark.GetProperty("id").GetString()!;

        var res = await app.GetAsync($"/children/{markId}/family", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, res.Status);
        var cards = res.Json.EnumerateArray().ToList();

        // Same-household sibling (يوسف) is fully visible.
        Assert.Contains(cards, c => c.Str("relation") == "Household" && !c.GetProperty("isLimited").GetBoolean());

        // The cousin أنطون sits in another class: limited card, still carries a guardian phone so the servant can call the family.
        var cousin = cards.Single(c => c.Str("relation") == "Cousin");
        Assert.True(cousin.GetProperty("isLimited").GetBoolean());
        Assert.NotEqual(mark.Str("className"), cousin.Str("className"));
        Assert.NotEmpty(cousin.GetProperty("guardians").EnumerateArray());

        // Viewing limited guardian numbers is written to the audit trail with the actor and IP/device.
        var audit = await app.GetAsync("/audit-logs?action=ViewFamilyContact&pageSize=50", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, audit.Status);
        var entries = audit.Json.GetProperty("items").EnumerateArray().ToList();
        Assert.NotEmpty(entries);
        Assert.Contains(entries, e => e.Str("entityId") == markId);
    }

    [Fact]
    public async Task Relatives_can_only_be_linked_by_writers_and_linking_is_visible_in_the_family_list()
    {
        var teacher = await app.TeacherAsync();
        var viewer = await app.ViewerAsync();
        var (_, teacherKids) = await app.TeacherClassAsync();
        var mark = teacherKids.First(k => k.GetProperty("fullName").GetString()!.StartsWith("مارك"));
        var yusuf = teacherKids.First(k => k.GetProperty("fullName").GetString()!.StartsWith("يوسف"));

        var denied = await app.PostAsync($"/children/{yusuf.GetProperty("id").GetString()}/relationships", viewer.Token, viewer.SchoolId, new { relatedChildId = mark.GetProperty("id").GetString(), type = "Relative" });
        Assert.Equal(HttpStatusCode.Forbidden, denied.Status);

        var linked = await app.PostAsync($"/children/{yusuf.GetProperty("id").GetString()}/relationships", teacher.Token, teacher.SchoolId, new { relatedChildId = mark.GetProperty("id").GetString(), type = "Relative" });
        Assert.Equal(HttpStatusCode.OK, linked.Status);
        var linkId = linked.Json.GetProperty("relationshipId").GetGuid();

        var family = await app.GetAsync($"/children/{mark.GetProperty("id").GetString()}/family", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, family.Status);
        Assert.Contains(family.Json.EnumerateArray(), c => c.GetProperty("childId").GetGuid() == yusuf.GetProperty("id").GetGuid() && c.Str("relation") == "Relative");

        // The link is soft-deleted: it disappears from the family cards but stays in the audit log.
        var unlink = await app.DeleteAsync($"/children/{yusuf.GetProperty("id").GetString()}/relationships/{linkId}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.NoContent, unlink.Status);
        var after = await app.GetAsync($"/children/{mark.GetProperty("id").GetString()}/family", teacher.Token, teacher.SchoolId);
        Assert.DoesNotContain(after.Json.EnumerateArray(), c => c.Str("relation") == "Relative" && c.GetProperty("childId").GetGuid() == yusuf.GetProperty("id").GetGuid());

        var admin = await app.AdminAsync();
        var recent = await app.GetAsync("/links/recent?pageSize=20", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, recent.Status);
        Assert.Contains(recent.Json.GetProperty("items").EnumerateArray(), l => l.GetProperty("id").GetGuid() == linkId && l.GetProperty("removed").GetBoolean());
    }

    [Fact]
    public async Task Child_creation_with_a_client_uuid_is_idempotent_and_updates_guard_the_row_version()
    {
        var teacher = await app.TeacherAsync();
        var (klass, _) = await app.TeacherClassAsync();
        var before = await app.ListKidsAsync(teacher.Token, teacher.SchoolId);

        var clientId = Guid.NewGuid();
        var buildingId = Guid.NewGuid();
        var body = new
        {
            id = clientId,
            fullName = "طفل اختبار",
            gender = "Male",
            dateOfBirth = "2018-05-01",
            classId = klass.GetProperty("id").GetGuid(),
            newHousehold = new
            {
                newBuilding = new { id = buildingId, name = "عمارة الاختبار", addressLine = "1 شارع الاختبار", area = "المنشية", city = "الإسكندرية", lat = 31.2020, lng = 29.9160 },
                familyName = "اختبار",
                unitLabel = "1",
                floor = "الأول",
                primaryPhone = "0100 999 8888"
            },
            guardians = new[] { new { fullName = "ولي الأمر اختبار", relation = "الأب", phone = "0100 999 8888", whatsapp = "+20 100 999 8888", isPrimary = true } }
        };

        var created = await app.PostAsync("/children", teacher.Token, teacher.SchoolId, body);
        Assert.Equal(HttpStatusCode.OK, created.Status);
        Assert.Equal(clientId, created.Json.GetProperty("id").GetGuid());
        Assert.Equal(buildingId, created.Json.GetProperty("household").GetProperty("buildingId").GetGuid());
        Assert.Equal("01009998888", created.Json.GetProperty("guardians")[0].Str("phone"));

        // Replaying the same offline create (same client id) returns the same child and does not duplicate the household.
        var replay = await app.PostAsync("/children", teacher.Token, teacher.SchoolId, body);
        Assert.Equal(HttpStatusCode.OK, replay.Status);
        Assert.Equal(clientId, replay.Json.GetProperty("id").GetGuid());
        var after = await app.ListKidsAsync(teacher.Token, teacher.SchoolId);
        Assert.Equal(before.Count + 1, after.Count);
        Assert.Equal(created.Json.GetProperty("household").GetProperty("id").GetGuid(), replay.Json.GetProperty("household").GetProperty("id").GetGuid());

        // Editing with a stale row version returns 409 and the current server copy.
        var rv = created.Json.GetProperty("rowVersion").GetInt64();
        var stale = await app.PutAsync($"/children/{clientId}", teacher.Token, teacher.SchoolId, new
        {
            fullName = "اسم آخر",
            gender = "Male",
            dateOfBirth = "2018-05-01",
            status = "Active",
            notes = "ملاحظة",
            rowVersion = rv + 999
        });
        Assert.Equal(HttpStatusCode.Conflict, stale.Status);
        Assert.Equal("stale_version", stale.Code);
        Assert.Equal("طفل اختبار", stale.Data!.Value.Str("fullName"));

        // With the current version the edit succeeds and the version moves forward.
        var ok = await app.PutAsync($"/children/{clientId}", teacher.Token, teacher.SchoolId, new
        {
            fullName = "طفل اختبار معدل",
            gender = "Male",
            dateOfBirth = "2018-05-01",
            status = "Active",
            notes = "ملاحظة",
            rowVersion = rv
        });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Equal("طفل اختبار معدل", ok.Str("fullName"));
        Assert.NotEqual(rv, ok.Json.GetProperty("rowVersion").GetInt64());
    }

    [Fact]
    public async Task Household_update_requires_the_current_row_version()
    {
        var teacher = await app.TeacherAsync();
        var (child, _, _) = await app.CreateTestChildAsync("طفل المنزل");
        var householdId = child.GetProperty("household").GetProperty("id").GetGuid();

        var detail = await app.GetAsync($"/households/{householdId}", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, detail.Status);
        Assert.Contains(detail.Json.GetProperty("children").EnumerateArray(), c => c.GetProperty("id").GetGuid() == child.GetProperty("id").GetGuid());
        Assert.NotEmpty(detail.Json.GetProperty("guardians").EnumerateArray());
        var rv = detail.Json.GetProperty("rowVersion").GetInt64();

        var stale = await app.PutAsync($"/households/{householdId}", teacher.Token, teacher.SchoolId, new { familyName = "اختبار", unitLabel = "1", floor = "الأول", notes = "محدث", primaryPhone = "01009998888", rowVersion = rv + 5 });
        Assert.Equal(HttpStatusCode.Conflict, stale.Status);
        Assert.Equal("stale_version", stale.Code);
        Assert.Equal(householdId, stale.Data!.Value.GetProperty("id").GetGuid());

        var ok = await app.PutAsync($"/households/{householdId}", teacher.Token, teacher.SchoolId, new { familyName = "اختبار", unitLabel = "2", floor = "الثاني", notes = "محدث", primaryPhone = "0100 999 8888", rowVersion = rv });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Equal("محدث", ok.Str("notes"));
        Assert.NotEqual(rv, ok.Json.GetProperty("rowVersion").GetInt64());
    }
}
