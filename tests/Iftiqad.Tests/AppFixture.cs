using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Npgsql;
using Xunit;

namespace Iftiqad.Tests;

/// <summary>
/// Boots the real API in-process against the local PostgreSQL test database (no Docker required; PostGIS and pg_trgm are
/// created by the initial migration). Background jobs run inline, blobs and emails go to a throw-away temp folder, and
/// authentication rate limits are raised so the suite can log in freely.
/// </summary>
public sealed class AppFixture : IAsyncLifetime
{
    public const string DemoPassword = "ChangeMe123!";
    public const string DefaultTestDb = "Host=localhost;Port=5432;Database=iftiqad_test;Username=iftiqad;Password=iftiqad";

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        DefaultIgnoreCondition = JsonIgnoreCondition.Never
    };

    private readonly Dictionary<string, Session> _sessions = new();
    private readonly Dictionary<string, string?> _previousEnv = new();
    private string _root = "";

    public WebApplicationFactory<Program> Factory { get; private set; } = null!;
    public HttpClient Client { get; private set; } = null!;

    public string RootPath => _root;

    public async Task InitializeAsync()
    {
        var conn = Environment.GetEnvironmentVariable("IFTIQAD_TEST_DB") ?? DefaultTestDb;
        _root = Path.Combine(Path.GetTempPath(), "iftiqad-tests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_root);

        await using (var c = new NpgsqlConnection(conn))
        {
            await c.OpenAsync();
            await using var cmd = new NpgsqlCommand("DROP SCHEMA public CASCADE; CREATE SCHEMA public;", c);
            await cmd.ExecuteNonQueryAsync();
        }

        SetEnv("ConnectionStrings__Default", conn);
        SetEnv("Jobs__Mode", "Inline");
        SetEnv("Storage__Provider", "Local");
        SetEnv("Storage__RootPath", Path.Combine(_root, "blob"));
        SetEnv("Storage__PublicBaseUrl", "http://localhost");
        SetEnv("Email__Mode", "Log");
        SetEnv("Email__PickupDirectory", Path.Combine(_root, "mail"));
        SetEnv("RateLimits__AuthPerMinute", "10000");
        SetEnv("RateLimits__SyncPerMinute", "100000");

        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseEnvironment("Development"));
        Client = Factory.CreateClient(); // starts the host: migrates + seeds the demo school
    }

    private void SetEnv(string key, string value)
    {
        _previousEnv[key] = Environment.GetEnvironmentVariable(key);
        Environment.SetEnvironmentVariable(key, value);
    }

    public async Task DisposeAsync()
    {
        Client?.Dispose();
        if (Factory is not null) await Factory.DisposeAsync();
        foreach (var (key, value) in _previousEnv) Environment.SetEnvironmentVariable(key, value);
        try { if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true); } catch { /* best effort */ }
    }

    // ----- HTTP helpers -------------------------------------------------------------------------------------------

    public async Task<ApiResponse> SendAsync(HttpMethod method, string path, string? token = null, string? school = null, object? body = null)
    {
        var req = new HttpRequestMessage(method, path.StartsWith("http") ? path : "/api/v1" + path);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (school is not null) req.Headers.Add("X-School-Id", school);
        if (body is not null)
        {
            req.Content = new StringContent(JsonSerializer.Serialize(body, Json), Encoding.UTF8, "application/json");
        }
        using var res = await Client.SendAsync(req);
        var bytes = await res.Content.ReadAsByteArrayAsync();
        return new ApiResponse(res.StatusCode, bytes, res.Content.Headers.ContentType?.MediaType ?? res.Content.Headers.ContentType?.ToString() ?? "");
    }

    public Task<ApiResponse> GetAsync(string path, string token, string school) => SendAsync(HttpMethod.Get, path, token, school);
    public Task<ApiResponse> PostAsync(string path, string token, string school, object? body = null) => SendAsync(HttpMethod.Post, path, token, school, body);
    public Task<ApiResponse> PutAsync(string path, string token, string school, object body) => SendAsync(HttpMethod.Put, path, token, school, body);
    public Task<ApiResponse> DeleteAsync(string path, string token, string school) => SendAsync(HttpMethod.Delete, path, token, school);

    public async Task<ApiResponse> SendRawAsync(HttpMethod method, string path, string? token, string? school, byte[] bytes, string contentType)
    {
        var req = new HttpRequestMessage(method, path.StartsWith("http") ? path : "/api/v1" + path);
        if (token is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (school is not null) req.Headers.Add("X-School-Id", school);
        req.Content = new ByteArrayContent(bytes);
        req.Content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        using var res = await Client.SendAsync(req);
        var result = await res.Content.ReadAsByteArrayAsync();
        return new ApiResponse(res.StatusCode, result, res.Content.Headers.ContentType?.MediaType ?? "");
    }

    // ----- auth helpers -------------------------------------------------------------------------------------------

    public async Task<Session> LoginAsync(string email, bool fresh = false)
    {
        if (!fresh && _sessions.TryGetValue(email, out var cached)) return cached;
        var res = await SendAsync(HttpMethod.Post, "/auth/login", body: new { email, password = DemoPassword, deviceId = "tests" });
        Assert.True(res.Status == System.Net.HttpStatusCode.OK, $"login {email} failed: {res.Status} {res.Text}");
        var json = res.Json;
        var userId = json.GetProperty("user").GetProperty("id").GetGuid();
        var session = new Session(
            json.GetProperty("accessToken").GetString()!,
            json.GetProperty("refreshToken").GetString()!,
            json.GetProperty("user").GetProperty("memberships")[0].GetProperty("schoolId").GetString()!,
            userId);
        _sessions[email] = session;
        return session;
    }

    public Task<Session> AdminAsync() => LoginAsync("admin@iftiqad.local");
    public Task<Session> TeacherAsync() => LoginAsync("teacher@iftiqad.local");
    public Task<Session> Teacher2Async() => LoginAsync("teacher2@iftiqad.local");
    public Task<Session> LeaderAsync() => LoginAsync("leader@iftiqad.local");
    public Task<Session> ViewerAsync() => LoginAsync("viewer@iftiqad.local");

    // ----- domain helpers -----------------------------------------------------------------------------------------

    public async Task<JsonElement> ClassesAsync(string token, string school)
    {
        var res = await GetAsync("/classes", token, school);
        Assert.Equal(System.Net.HttpStatusCode.OK, res.Status);
        return res.Json;
    }

    public async Task<(JsonElement Class, List<JsonElement> Kids)> TeacherClassAsync()
    {
        var teacher = await TeacherAsync();
        var classes = await ClassesAsync(teacher.Token, teacher.SchoolId);
        var kids = await ListKidsAsync(teacher.Token, teacher.SchoolId, "?pageSize=100");
        // the teacher is assigned to exactly one class in the demo seed: the class whose roster matches the visible children
        foreach (var klass in classes.EnumerateArray())
        {
            var roster = await GetAsync($"/classes/{klass.GetProperty("id").GetString()}/children", teacher.Token, teacher.SchoolId);
            var rosterIds = roster.Json.EnumerateArray().Select(x => x.TryGetProperty("childId", out var cid) ? cid.GetString() : x.GetProperty("id").GetString()).ToHashSet();
            if (rosterIds.Count > 0 && rosterIds.SetEquals(kids.Select(k => k.GetProperty("id").GetString())))
                return (klass, kids);
        }
        throw new InvalidOperationException("Teacher class not found");
    }

    public async Task<List<JsonElement>> ListKidsAsync(string token, string school, string query = "?pageSize=100")
    {
        var res = await GetAsync("/children" + query, token, school);
        Assert.Equal(System.Net.HttpStatusCode.OK, res.Status);
        return res.Json.GetProperty("items").EnumerateArray().ToList();
    }

    /// <summary>Creates a child in the teacher's class under a brand-new building with a known pin, and returns the child JSON.
    /// Tests use it to get an isolated building to exercise pin / sync / merge rules without disturbing the seeded buildings.</summary>
    public async Task<(JsonElement Child, Guid ChildId, Guid BuildingId)> CreateTestChildAsync(string name = "طفل اختبار", double lat = 31.2010, double lng = 29.9150)
    {
        var teacher = await TeacherAsync();
        var (klass, _) = await TeacherClassAsync();
        var childId = Guid.NewGuid();
        var buildingId = Guid.NewGuid();
        var body = new
        {
            id = childId,
            fullName = name,
            gender = "Male",
            dateOfBirth = "2018-05-01",
            classId = klass.GetProperty("id").GetGuid(),
            newHousehold = new
            {
                newBuilding = new { id = buildingId, name = "عمارة الاختبار " + buildingId.ToString("N")[..6], addressLine = "1 شارع الاختبار", area = "المنشية", city = "الإسكندرية", lat, lng },
                familyName = "اختبار",
                unitLabel = "1",
                floor = "الأول",
                primaryPhone = "0100 999 8888"
            },
            guardians = new[] { new { fullName = "ولي الأمر اختبار", relation = "الأب", phone = "01009998888", whatsapp = "+20 100 999 8888", isPrimary = true } }
        };
        var res = await PostAsync("/children", teacher.Token, teacher.SchoolId, body);
        Assert.True(res.Status == System.Net.HttpStatusCode.OK, $"create test child failed: {res.Status} {res.Text}");
        return (res.Json, childId, buildingId);
    }
}

public sealed record Session(string Token, string RefreshToken, string SchoolId, Guid UserId);

public sealed class ApiResponse(System.Net.HttpStatusCode status, byte[] bytes, string contentType)
{
    public System.Net.HttpStatusCode Status { get; } = status;
    public byte[] Bytes { get; } = bytes;
    public string ContentType { get; } = contentType;
    public string Text => Encoding.UTF8.GetString(Bytes);
    private JsonElement? _json;
    public JsonElement Json
    {
        get
        {
            if (_json is null)
            {
                using var doc = JsonDocument.Parse(Bytes);
                _json = doc.RootElement.Clone();
            }
            return _json.Value;
        }
    }
    /// <summary>RFC 7807 "code" (same as "title") for problem responses.</summary>
    public string? Code => Json.ValueKind == JsonValueKind.Object && Json.TryGetProperty("code", out var c) ? c.GetString() : null;
    public JsonElement? Data => Json.ValueKind == JsonValueKind.Object && Json.TryGetProperty("data", out var d) && d.ValueKind != JsonValueKind.Null ? d : null;
    public string? Str(string snakeOrCamel) => Json.ValueKind == JsonValueKind.Object && Json.TryGetProperty(snakeOrCamel, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}

public static class JsonExtensions
{
    /// <summary>Reads a string property from an object element, returning null when it is missing or not a string.</summary>
    public static string? Str(this JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}

[CollectionDefinition(Name)]
public sealed class ApiCollection : ICollectionFixture<AppFixture>
{
    public const string Name = "api";
}
