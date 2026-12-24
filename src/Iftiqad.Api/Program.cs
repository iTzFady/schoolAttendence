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
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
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

// Browser clients (Expo web / local tools) call the API cross-origin; native apps are unaffected.
// Configure additional origins with Cors:Origins (array) in appsettings or environment variables.
var corsOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>()
    ?? ["http://localhost:8081", "http://localhost:19006", "http://localhost:8080"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(corsOrigins)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .WithExposedHeaders("Content-Disposition")));

var jwtKey = builder.Configuration["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is missing");
if (Encoding.UTF8.GetByteCount(jwtKey) < 32) throw new InvalidOperationException("Jwt:Key must be at least 32 bytes long");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false; // keep "sub" as "sub"
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidateAudience = true, ValidAudience = builder.Configuration["Jwt:Audience"],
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
        ctx.HttpContext.Response.ContentType = "application/problem+json";
        var problem = new ProblemDetails { Status = 429, Title = "rate_limited", Detail = "Too many requests. Try again in a minute." };
        problem.Extensions["code"] = "rate_limited";
        await ctx.HttpContext.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json", cancellationToken: ct);
    };
    // Login / refresh / reset: tight per-IP window.
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = builder.Configuration.GetValue("RateLimits:AuthPerMinute", 20), Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Sync can fire often on a phone on a flaky network: generous, but per user so one device cannot starve the school.
    o.AddPolicy("sync", ctx => RateLimitPartition.GetTokenBucketLimiter(
        ctx.User.FindFirstValue("sub") ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new TokenBucketRateLimiterOptions { TokenLimit = builder.Configuration.GetValue("RateLimits:SyncPerMinute", 120), TokensPerPeriod = builder.Configuration.GetValue("RateLimits:SyncPerMinute", 120), ReplenishmentPeriod = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true }));
});

var app = builder.Build();

app.UseExceptionHandler();
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseMiddleware<TenantMiddleware>();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();                 // /openapi/v1.json -> feed it to openapi-typescript for the app
    app.MapScalarApiReference();      // /scalar/v1
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
    await scope.ServiceProvider.GetRequiredService<DevSeeder>().SeedAsync();
}

if (!string.Equals(app.Configuration["Jobs:Mode"], "Inline", StringComparison.OrdinalIgnoreCase))
{
    var recurring = app.Services.GetRequiredService<IRecurringJobManager>();
    recurring.AddOrUpdate<StatsUpdater>("stats-nightly", x => x.RecomputeAllAsync(), Cron.Daily(1));
    recurring.AddOrUpdate<SuggestionJob>("suggestions-nightly", x => x.RunAllAsync(), Cron.Daily(2));
    recurring.AddOrUpdate<SuggestionJob>("grant-expiry-nightly", x => x.ExpireGrantsAsync(), Cron.Daily(3));
}

app.MapBlobs();
app.MapGet("/health", async (AppDbContext db, CancellationToken ct) =>
{
    var ok = await db.Database.CanConnectAsync(ct);
    return ok
        ? Results.Ok(new { status = "ok", db = "ok", time = DateTime.UtcNow })
        : Results.Json(new { status = "degraded", db = "down", time = DateTime.UtcNow }, statusCode: 503);
}).AllowAnonymous();

var api = app.MapGroup("/api/v1").RequireAuthorization();
api.MapAuth();                         // login, refresh, forgot/reset, accept invite, me (no school needed)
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

app.Run();

public partial class Program;
