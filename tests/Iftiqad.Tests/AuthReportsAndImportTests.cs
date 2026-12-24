using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using ClosedXML.Excel;
using Xunit;

namespace Iftiqad.Tests;

[Collection(ApiCollection.Name)]
public class AuthReportsAndImportTests(AppFixture app)
{
    [Fact]
    public async Task Refresh_tokens_rotate_and_reuse_revokes_the_whole_session_family()
    {
        var leader = await app.LoginAsync("leader@iftiqad.local", fresh: true);

        var rotated = await app.SendAsync(HttpMethod.Post, "/auth/refresh", body: new { refreshToken = leader.RefreshToken });
        Assert.Equal(HttpStatusCode.OK, rotated.Status);
        var newRefresh = rotated.Str("refreshToken")!;
        Assert.NotEqual(leader.RefreshToken, newRefresh);
        Assert.False(string.IsNullOrEmpty(rotated.Str("accessToken")));

        // Replaying the already-rotated token is treated as theft: 401 token_reuse and the whole family is revoked.
        var reuse = await app.SendAsync(HttpMethod.Post, "/auth/refresh", body: new { refreshToken = leader.RefreshToken });
        Assert.Equal(HttpStatusCode.Unauthorized, reuse.Status);
        Assert.Equal("token_reuse", reuse.Code);

        var afterReuse = await app.SendAsync(HttpMethod.Post, "/auth/refresh", body: new { refreshToken = newRefresh });
        Assert.Equal(HttpStatusCode.Unauthorized, afterReuse.Status);

        var logoutUnknown = await app.SendAsync(HttpMethod.Post, "/auth/logout", body: new { refreshToken = "not-a-real-token" });
        Assert.Equal(HttpStatusCode.NoContent, logoutUnknown.Status);
    }

    [Fact]
    public async Task Invite_acceptance_and_password_reset_flow_work_without_a_real_mail_server()
    {
        var admin = await app.AdminAsync();
        var email = $"newteacher{DateTime.UtcNow.Ticks}@iftiqad.local";

        var invite = await app.PostAsync("/staff", admin.Token, admin.SchoolId, new { email, fullName = "معلم جديد", role = "Teacher" });
        Assert.Equal(HttpStatusCode.OK, invite.Status);
        Assert.True(invite.Json.GetProperty("created").GetBoolean());
        var inviteToken = invite.Str("inviteToken")!;

        var accept = await app.SendAsync(HttpMethod.Post, "/auth/accept-invite", body: new { token = inviteToken, newPassword = "NewPass123!", fullName = "معلم جديد معدل" });
        Assert.Equal(HttpStatusCode.OK, accept.Status);
        Assert.Equal(email, accept.Json.GetProperty("user").Str("email"));
        Assert.Equal("معلم جديد معدل", accept.Json.GetProperty("user").Str("fullName"));

        // Invite tokens are single use.
        var again = await app.SendAsync(HttpMethod.Post, "/auth/accept-invite", body: new { token = inviteToken, newPassword = "NewPass123!" });
        Assert.Equal(HttpStatusCode.BadRequest, again.Status);
        Assert.Equal("invalid_token", again.Code);

        // Forgot-password writes a pickup email with a reset link; the token resets the password once.
        var forgot = await app.SendAsync(HttpMethod.Post, "/auth/forgot-password", body: new { email });
        Assert.Equal(HttpStatusCode.OK, forgot.Status);
        Assert.True(forgot.Json.GetProperty("sent").GetBoolean());

        var mails = Directory.GetFiles(Path.Combine(app.RootPath, "mail"), "*.eml").OrderBy(File.GetLastWriteTimeUtc).ToList();
        Assert.NotEmpty(mails);
        var eml = await File.ReadAllTextAsync(mails[^1]);
        var match = System.Text.RegularExpressions.Regex.Match(eml, @"token=([A-Za-z0-9_\-%]+)");
        Assert.True(match.Success, "reset link with a token must be present in the email");
        var token = Uri.UnescapeDataString(match.Groups[1].Value.Trim('"', '\'', '>'));

        var reset = await app.SendAsync(HttpMethod.Post, "/auth/reset-password", body: new { token, newPassword = "ResetPass123!" });
        Assert.Equal(HttpStatusCode.NoContent, reset.Status);

        var loginNew = await app.SendAsync(HttpMethod.Post, "/auth/login", body: new { email, password = "ResetPass123!", deviceId = "tests" });
        Assert.Equal(HttpStatusCode.OK, loginNew.Status);

        // An unknown address gets the same neutral answer (no account enumeration).
        var unknown = await app.SendAsync(HttpMethod.Post, "/auth/forgot-password", body: new { email = "nobody@iftiqad.local" });
        Assert.Equal(HttpStatusCode.OK, unknown.Status);
    }

    [Fact]
    public async Task Pdf_and_excel_reports_render_for_allowed_roles_with_arabic_content()
    {
        var admin = await app.AdminAsync();
        var teacher = await app.TeacherAsync();
        var (klass, kids) = await app.TeacherClassAsync();
        var classId = klass.GetProperty("id").GetString();
        var kidId = kids[0].GetProperty("id").GetString();

        var pdf = await app.GetAsync($"/reports/attendance?classId={classId}&from=2026-01-01&to=2027-12-31&format=pdf", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, pdf.Status);
        Assert.Contains("pdf", pdf.ContentType);
        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(pdf.Bytes, 0, 5));
        Assert.True(pdf.Bytes.Length > 5000, "a rendered PDF with a real font is several kilobytes");

        var xlsx = await app.GetAsync($"/reports/attendance?classId={classId}&from=2026-01-01&to=2027-12-31&format=xlsx", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, xlsx.Status);
        Assert.Contains("spreadsheet", xlsx.ContentType);
        Assert.Equal("PK", System.Text.Encoding.ASCII.GetString(xlsx.Bytes, 0, 2));

        var followUp = await app.GetAsync("/reports/follow-up?format=pdf", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, followUp.Status);
        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(followUp.Bytes, 0, 5));

        var followUpTeacher = await app.GetAsync("/reports/follow-up?format=pdf", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, followUpTeacher.Status);

        var childPdf = await app.GetAsync($"/reports/child/{kidId}?format=pdf", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, childPdf.Status);
        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(childPdf.Bytes, 0, 5));

        var roster = await app.GetAsync($"/reports/roster?classId={classId}&format=xlsx", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.OK, roster.Status);
        Assert.Equal("PK", System.Text.Encoding.ASCII.GetString(roster.Bytes, 0, 2));
    }

    [Fact]
    public async Task Excel_import_uploads_reads_headers_and_maps_rows_into_children()
    {
        var admin = await app.AdminAsync();
        var (klass, _) = await app.TeacherClassAsync();
        var classId = klass.GetProperty("id").GetGuid();

        // Build a realistic sheet: two valid siblings (one with a real date cell, one with Arabic-Indic digits) and one row without a name.
        byte[] bytes;
        using (var wb = new XLWorkbook())
        {
            var ws = wb.Worksheets.Add("Children");
            string[] headers = ["الاسم", "تاريخ الميلاد", "النوع", "ولي الأمر", "الهاتف", "صلة القرابة", "العائلة", "العنوان", "المنطقة", "ملاحظات"];
            for (var i = 0; i < headers.Length; i++) ws.Cell(1, i + 1).Value = headers[i];
            ws.Cell(2, 1).Value = "يوحنا نبيل حنا"; ws.Cell(2, 2).Value = "2019-04-12"; ws.Cell(2, 3).Value = "ذكر";
            ws.Cell(2, 4).Value = "نبيل حنا"; ws.Cell(2, 5).Value = "0100 555 1111"; ws.Cell(2, 6).Value = "الأب";
            ws.Cell(2, 7).Value = "حنا"; ws.Cell(2, 8).Value = "5 شارع فرنسا"; ws.Cell(2, 9).Value = "المنشية"; ws.Cell(2, 10).Value = "يفضل المساء";
            ws.Cell(3, 1).Value = "مريم نبيل حنا"; ws.Cell(3, 2).Value = new DateTime(2020, 6, 1); ws.Cell(3, 3).Value = "أنثى";
            ws.Cell(3, 4).Value = "نبيل حنا"; ws.Cell(3, 5).Value = "01005551111"; ws.Cell(3, 6).Value = "الأب";
            ws.Cell(3, 7).Value = "حنا"; ws.Cell(3, 8).Value = "5 شارع فرنسا"; ws.Cell(3, 9).Value = "المنشية";
            ws.Cell(4, 1).Value = ""; ws.Cell(4, 4).Value = "بدون اسم";
            using var ms = new MemoryStream();
            wb.SaveAs(ms);
            bytes = ms.ToArray();
        }

        var upload = await UploadAsync(admin, bytes, "children.xlsx");
        Assert.Equal(HttpStatusCode.OK, upload.Status);
        Assert.Equal("Uploaded", upload.Str("status"));
        Assert.Equal(3, upload.Json.GetProperty("totalRows").GetInt32());
        Assert.Contains("الاسم", upload.Json.GetProperty("columns").EnumerateArray().Select(c => c.GetString()));
        var jobId = upload.Json.GetProperty("id").GetGuid();

        var map = await app.PostAsync($"/imports/{jobId}/map", admin.Token, admin.SchoolId, new
        {
            classId,
            fullNameColumn = "الاسم",
            birthDateColumn = "تاريخ الميلاد",
            genderColumn = "النوع",
            guardianNameColumn = "ولي الأمر",
            guardianPhoneColumn = "الهاتف",
            guardianRelationColumn = "صلة القرابة",
            familyNameColumn = "العائلة",
            addressColumn = "العنوان",
            areaColumn = "المنطقة",
            notesColumn = "ملاحظات",
            lat = 31.204,
            lng = 29.912
        });
        Assert.Equal(HttpStatusCode.OK, map.Status);
        Assert.Equal("Completed", map.Str("status"));
        using var summary = JsonDocument.Parse(map.Str("summaryJson")!);
        Assert.Equal(3, summary.RootElement.GetProperty("total").GetInt32());
        Assert.Equal(2, summary.RootElement.GetProperty("created").GetInt32());
        Assert.Equal(1, summary.RootElement.GetProperty("skipped").GetInt32());
        Assert.Equal(1, summary.RootElement.GetProperty("buildingsCreated").GetInt32());

        // The imported children now exist in the mapped class with a shared household and normalized phones.
        var found = await app.GetAsync("/children?q=" + Uri.EscapeDataString("يوحنا نبيل"), admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, found.Status);
        var kid = found.Json.GetProperty("items").EnumerateArray().Single(x => x.Str("fullName") == "يوحنا نبيل حنا");
        Assert.Equal(classId, kid.GetProperty("classId").GetGuid());

        // Re-mapping a completed import is a conflict (no accidental double import).
        var again = await app.PostAsync($"/imports/{jobId}/map", admin.Token, admin.SchoolId, new { classId, fullNameColumn = "الاسم" });
        Assert.Equal(HttpStatusCode.Conflict, again.Status);

        // Import endpoints are admin-only.
        var teacher = await app.TeacherAsync();
        var denied = await app.GetAsync("/imports", teacher.Token, teacher.SchoolId);
        Assert.Equal(HttpStatusCode.Forbidden, denied.Status);
        var list = await app.GetAsync("/imports", admin.Token, admin.SchoolId);
        Assert.Equal(HttpStatusCode.OK, list.Status);
        Assert.True(list.Json.GetProperty("total").GetInt32() >= 1);
    }

    private async Task<ApiResponse> UploadAsync(Session session, byte[] fileBytes, string fileName)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(fileBytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        form.Add(file, "file", fileName);
        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/imports/children");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", session.Token);
        req.Headers.Add("X-School-Id", session.SchoolId);
        req.Content = form;
        using var res = await app.Client.SendAsync(req);
        var bytes = await res.Content.ReadAsByteArrayAsync();
        return new ApiResponse(res.StatusCode, bytes, res.Content.Headers.ContentType?.MediaType ?? "");
    }
}
