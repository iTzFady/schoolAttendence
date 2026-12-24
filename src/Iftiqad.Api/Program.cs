using System.Security.Claims;
using System.Text;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Hangfire;
using Iftiqad.Api.Endpoints;
using Iftiqad.Api.Infrastructure;
using Iftiqad.Application;
using Iftiqad.Domain;
using Iftiqad.Infrastructure;
using Iftiqad.Infrastructure.Jobs;
using Iftiqad.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Scalar.AspNetCore;
using Serilog;

var builder = WebApplication.CreateBuilder(args);
var isDev = builder.Environment.IsDevelopment();
var cfg = builder.Configuration;

// ── Structured logging (Serilog) ─────────────────────────────────────────────
var logDir = cfg["Observability:LogDirectory"] ?? (isDev ? "logs" : "/app/logs");
var loggerConfig = new LoggerConfiguration()
    .MinimumLevel.Information()
    .MinimumLevel.Override("Microsoft.AspNetCore", Serilog.Events.LogEventLevel.Warning)
    .MinimumLevel.Override("Microsoft.EntityFrameworkCore", Serilog.Events.LogEventLevel.Warning)
    .MinimumLevel.Override("Hangfire", Serilog.Events.LogEventLevel.Warning)
    .Enrich.FromLogContext()
    .WriteTo.Console();
if (cfg.GetValue("Observability:FileLogs", !isDev))
{
    try { loggerConfig.WriteTo.File(Path.Combine(logDir, "iftiqad-.log"), rollingInterval: RollingInterval.Day, retainedFileCountLimit: 14); }
    catch { /* log directory not writable: console logging still works */ }
}
builder.Host.UseSerilog(loggerConfig.CreateLogger(), dispose: true);

builder.Services.AddApplication();
builder.Services.AddInfrastructure(cfg);
builder.Services.AddScoped<CurrentUser>();
builder.Services.AddScoped<ICurrentUser>(sp => sp.GetRequiredService<CurrentUser>());

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<AppExceptionHandler>();
builder.Services.AddOpenApi();

// Optional OpenTelemetry (OTLP) when an endpoint is configured.
var otlpEndpoint = cfg["Observability:OtlpEndpoint"];
if (!string.IsNullOrWhiteSpace(otlpEndpoint))
{
    builder.Services.AddOpenTelemetry()
        .ConfigureResource(r => r.AddService("iftiqad-api"))
        .WithTracing(t => t
            .AddAspNetCoreInstrumentation()
            .AddHttpClientInstrumentation()
            .AddOtlpExporter(o => o.Endpoint = new Uri(otlpEndpoint)))
        .WithMetrics(m => m
            .AddAspNetCoreInstrumentation()
            .AddHttpClientInstrumentation()
            .AddOtlpExporter(o => o.Endpoint = new Uri(otlpEndpoint)));
}

// Trust Cloudflare Tunnel / reverse-proxy headers so rate limits and scheme see the real client.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
    o.ForwardLimit = 3;
});

// Browser clients (Expo web / local tools) call the API cross-origin; native apps are unaffected.
var corsOrigins = cfg.GetSection("Cors:Origins").Get<string[]>()
    ?? ["http://localhost:8081", "http://localhost:19006", "http://localhost:8080"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(corsOrigins)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .WithExposedHeaders("Content-Disposition")));

// ── Startup configuration validation (fail fast, never run prod with dev secrets) ──
var jwtKey = cfg["Jwt:Key"];
if (isDev && string.IsNullOrWhiteSpace(jwtKey)) jwtKey = "iftiqad-development-only-signing-key-change-me-48-bytes";
if (string.IsNullOrWhiteSpace(jwtKey) || Encoding.UTF8.GetByteCount(jwtKey) < 32)
    throw new InvalidOperationException("Jwt:Key is missing or shorter than 32 bytes");
if (!isDev && (jwtKey.Contains("CHANGE-ME", StringComparison.OrdinalIgnoreCase) || jwtKey.Contains("replace-with", StringComparison.OrdinalIgnoreCase) || jwtKey.Contains("change-me", StringComparison.OrdinalIgnoreCase)))
    throw new InvalidOperationException("Jwt:Key uses a placeholder value; configure a strong random secret in production");
var storageProvider = cfg["Storage:Provider"] ?? "Local";
if (!isDev && storageProvider.Equals("Local", StringComparison.OrdinalIgnoreCase))
{
    var signing = cfg["Storage:SigningKey"];
    if (string.IsNullOrWhiteSpace(signing) || signing.Contains("replace-with", StringComparison.OrdinalIgnoreCase) || signing.Contains("change-me", StringComparison.OrdinalIgnoreCase))
        throw new InvalidOperationException("Storage:SigningKey must be configured with a strong random secret for the Local provider in production");
}
if (!isDev && storageProvider.Equals("S3", StringComparison.OrdinalIgnoreCase) &&
    (string.IsNullOrWhiteSpace(cfg["Storage:AccessKey"]) || string.IsNullOrWhiteSpace(cfg["Storage:SecretKey"])))
    throw new InvalidOperationException("Storage:AccessKey and Storage:SecretKey are required for the S3 provider in production");

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false; // keep "sub" as "sub"
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = cfg["Jwt:Issuer"] ?? "iftiqad",
        ValidateAudience = true, ValidAudience = cfg["Jwt:Audience"] ?? "iftiqad-app",
        ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
        ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30)
    };
});
builder.Services.AddAuthorization();

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) =>
    {
        var english = ServerText.IsEnglish(ctx.HttpContext.Request.Headers.AcceptLanguage.ToString());
        var detail = english ? "Too many requests. Try again in a minute." : "طلبات كثيرة جدًا. حاول مرة أخرى بعد دقيقة.";
        ctx.HttpContext.Response.ContentType = "application/problem+json";
        var problem = new ProblemDetails { Status = 429, Title = "rate_limited", Detail = detail };
        problem.Extensions["code"] = "rate_limited";
        await ctx.HttpContext.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json", cancellationToken: ct);
    };
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("RateLimits:AuthPerMinute", 20), Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("sync", ctx => RateLimitPartition.GetTokenBucketLimiter(
        ctx.User.FindFirstValue("sub") ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new TokenBucketRateLimiterOptions { TokenLimit = cfg.GetValue("RateLimits:SyncPerMinute", 120), TokensPerPeriod = cfg.GetValue("RateLimits:SyncPerMinute", 120), ReplenishmentPeriod = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
});

var app = builder.Build();

// ── Migrations and seeding ───────────────────────────────────────────────────
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    if (isDev || cfg.GetValue("Database:MigrateOnStartup", false)) await db.Database.MigrateAsync();
    if (isDev)
    {
        await scope.ServiceProvider.GetRequiredService<DevSeeder>().SeedAsync();
    }
    else if (!string.IsNullOrWhiteSpace(cfg["Seed:AdminEmail"]))
    {
        var seeded = await scope.ServiceProvider.GetRequiredService<ProductionSeeder>()
            .TryBootstrapAdminAsync(cfg["Seed:AdminEmail"]!, cfg["Seed:AdminPassword"] ?? "", cfg["Seed:AdminSchoolName"]);
        if (seeded) Log.Information("Bootstrapped the first production admin account");
    }
}

app.UseForwardedHeaders();
app.UseExceptionHandler();
if (!isDev)
{
    app.UseHsts();
    // Cloudflare enforces HTTPS; add baseline security headers for all API responses.
    app.Use(async (ctx, next) =>
    {
        ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
        ctx.Response.Headers["X-Frame-Options"] = "DENY";
        ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
        ctx.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
        await next();
    });
}
app.UseSerilogRequestLogging();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseMiddleware<TenantMiddleware>();
app.UseAuthorization();

if (isDev)
{
    app.MapOpenApi();                 // /openapi/v1.json -> feed it to openapi-typescript for the app
    app.MapScalarApiReference();      // /scalar/v1
}

if (!string.Equals(cfg["Jobs:Mode"], "Inline", StringComparison.OrdinalIgnoreCase))
{
    var recurring = app.Services.GetRequiredService<IRecurringJobManager>();
    recurring.AddOrUpdate<StatsUpdater>("stats-nightly", x => x.RecomputeAllAsync(), Cron.Daily(1));
    recurring.AddOrUpdate<SuggestionJob>("suggestions-nightly", x => x.RunAllAsync(), Cron.Daily(2));
    recurring.AddOrUpdate<SuggestionJob>("grant-expiry-nightly", x => x.ExpireGrantsAsync(), Cron.Daily(3));
}

app.MapBlobs();

async Task<IResult> HealthReady(AppDbContext db, CancellationToken ct)
{
    var ok = await db.Database.CanConnectAsync(ct);
    return ok ? Results.Ok(new { status = "ok", db = "ok", time = DateTime.UtcNow })
              : Results.Json(new { status = "degraded", db = "down", time = DateTime.UtcNow }, statusCode: 503);
}
app.MapGet("/health", HealthReady).AllowAnonymous();
app.MapGet("/health/ready", HealthReady).AllowAnonymous();
app.MapGet("/health/live", () => Results.Ok(new { status = "ok", time = DateTime.UtcNow })).AllowAnonymous();
app.MapGet("/", () => Results.Ok(new { name = "Iftiqad API", version = "1.0.0", health = "/health", docs = isDev ? "/scalar/v1" : null })).AllowAnonymous();

var api = app.MapGroup("/api/v1").RequireAuthorization();
api.MapAuth();                         // login, refresh, forgot/reset, accept invite, me, change password (no school needed)
var school = api.MapGroup("").AddEndpointFilter<RequireSchoolFilter>();
school.MapAdmin();
school.MapChildren();
school.MapHouseholds();
school.MapBuildings();
school.MapFamily();
school.MapAttendance();
school.MapRadarAndVisits();
school.MapDashboardAndReports();
school.MapSync();
school.MapMisc();
school.MapSeasons();

app.Run();

public partial class Program;
