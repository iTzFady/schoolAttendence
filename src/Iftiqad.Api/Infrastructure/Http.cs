using System.Security.Claims;
using System.Text.Json;
using Iftiqad.Application;
using Iftiqad.Domain;
using Iftiqad.Infrastructure.Persistence;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Api.Infrastructure;

public class CurrentUser : ICurrentUser
{
    public Guid UserId { get; set; }
    public Guid SchoolId { get; set; }
    public Role Role { get; set; } = Role.Viewer;
    public string? IpAddress { get; set; }
    public string? Device { get; set; }
    public bool IsSchoolAdmin => SchoolId != Guid.Empty && Role >= Role.SchoolAdmin;
}

public static class Problems
{
    public static IResult Result(int status, string code, string detail, object? data = null, string? title = null)
    {
        var problem = new ProblemDetails { Status = status, Title = title ?? code, Detail = detail };
        problem.Extensions["code"] = code;
        if (data is not null) problem.Extensions["data"] = data;
        return Results.Json(problem, statusCode: status, contentType: "application/problem+json");
    }
}

/// <summary>
/// Reads the JWT user, then the X-School-Id header, and checks the user really belongs to that school.
/// Everything after this point (query filters, access rules) trusts the result.
/// </summary>
public class TenantMiddleware(RequestDelegate next)
{
    public async Task Invoke(HttpContext ctx, CurrentUser current, TenantContext tenant, AppDbContext db)
    {
        current.IpAddress = ctx.Connection.RemoteIpAddress?.ToString();
        var deviceHeader = ctx.Request.Headers["X-Device-Id"].FirstOrDefault();
        current.Device = string.IsNullOrWhiteSpace(deviceHeader) ? null : deviceHeader.ToString()[..Math.Min(deviceHeader.ToString().Length, 120)];

        if (ctx.User.Identity?.IsAuthenticated == true && Guid.TryParse(ctx.User.FindFirstValue("sub"), out var userId))
        {
            current.UserId = userId;
            if (ctx.Request.Headers.TryGetValue("X-School-Id", out var header) && !string.IsNullOrWhiteSpace(header))
            {
                if (!Guid.TryParse(header, out var schoolId))
                {
                    await WriteProblemAsync(ctx, 400, "invalid_school", "X-School-Id is not a valid id");
                    return;
                }
                var membership = await db.SchoolMemberships.AsNoTracking()
                    .FirstOrDefaultAsync(x => x.UserId == userId && x.SchoolId == schoolId && x.IsActive, ctx.RequestAborted);
                if (membership is null)
                {
                    await WriteProblemAsync(ctx, 403, "not_a_member", "You do not belong to this school");
                    return;
                }
                current.SchoolId = schoolId;
                current.Role = membership.Role;
                tenant.SchoolId = schoolId;
            }
        }
        await next(ctx);
    }

    private static async Task WriteProblemAsync(HttpContext ctx, int status, string code, string detail)
    {
        var problem = new ProblemDetails { Status = status, Title = code, Detail = detail };
        problem.Extensions["code"] = code;
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/problem+json";
        await ctx.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json");
    }
}

public class RequireSchoolFilter(ICurrentUser user) : IEndpointFilter
{
    public ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next) =>
        user.SchoolId == Guid.Empty
            ? ValueTask.FromResult<object?>(Problems.Result(400, "school_required", "Send the X-School-Id header with the school you are acting in"))
            : next(context);
}

public class AppExceptionHandler(ILogger<AppExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        int status; string code; string detail = ex.Message; object? data = null;
        switch (ex)
        {
            case AppException app:
                status = app.Status; code = app.Code; data = app.ErrorData; break;
            case DbUpdateConcurrencyException:
                status = 409; code = "concurrency"; detail = "Someone else changed this record"; break;
            case DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: "23505" } }:
                status = 409; code = "duplicate"; detail = "This record already exists"; break;
            case DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: "23503" } }:
                status = 409; code = "in_use"; detail = "This record is still referenced by other records"; break;
            case BadHttpRequestException bad:
                status = bad.StatusCode; code = "bad_request"; detail = "The request could not be read"; break;
            case JsonException:
                status = 400; code = "invalid_json"; detail = "The request body is not valid JSON"; break;
            case OperationCanceledException when ctx.RequestAborted.IsCancellationRequested:
                return false;
            default:
                log.LogError(ex, "Unhandled error on {Method} {Path}", ctx.Request.Method, ctx.Request.Path);
                status = 500; code = "server_error"; detail = "Something went wrong on the server"; break;
        }
        var problem = new ProblemDetails { Status = status, Title = code, Detail = detail, Instance = ctx.Request.Path };
        problem.Extensions["code"] = code;
        problem.Extensions["traceId"] = ctx.TraceIdentifier;
        if (data is not null) problem.Extensions["data"] = data;
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/problem+json";
        await ctx.Response.WriteAsJsonAsync(problem, options: null, contentType: "application/problem+json", cancellationToken: ct);
        return true;
    }
}
