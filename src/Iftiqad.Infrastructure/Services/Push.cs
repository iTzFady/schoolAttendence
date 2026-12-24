using System.Net.Http.Json;
using Hangfire;
using Iftiqad.Application;
using Iftiqad.Domain;
using Iftiqad.Infrastructure.Jobs;
using Iftiqad.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Iftiqad.Infrastructure.Services;

/// <summary>Production wiring: jobs go through Hangfire (PostgreSQL storage), so they survive restarts and retry.</summary>
public class HangfireJobs(IBackgroundJobClient client) : IJobs
{
    public void RefreshStats(Guid schoolId, IReadOnlyCollection<Guid> childIds)
    {
        var ids = childIds.Distinct().ToList();
        if (ids.Count == 0) return;
        client.Enqueue<StatsUpdater>(x => x.RefreshAsync(schoolId, ids, true));
    }

    public void RefreshSuggestions(Guid schoolId) => client.Enqueue<SuggestionJob>(x => x.RunForSchoolAsync(schoolId));
}

/// <summary>Test / no-background-server wiring: jobs run immediately in their own DI scope.</summary>
public class ImmediateJobs(IServiceScopeFactory scopes) : IJobs
{
    public void RefreshStats(Guid schoolId, IReadOnlyCollection<Guid> childIds)
    {
        var ids = childIds.Distinct().ToList();
        if (ids.Count == 0) return;
        using var scope = scopes.CreateScope();
        scope.ServiceProvider.GetRequiredService<StatsUpdater>().RefreshAsync(schoolId, ids, sendAlerts: false).GetAwaiter().GetResult();
    }

    public void RefreshSuggestions(Guid schoolId)
    {
        using var scope = scopes.CreateScope();
        scope.ServiceProvider.GetRequiredService<SuggestionJob>().RunForSchoolAsync(schoolId).GetAwaiter().GetResult();
    }
}

public class ExpoPushSender(AppDbContext db, IHttpClientFactory http) : IPushSender
{
    public async Task SendAsync(IReadOnlyCollection<Guid> userIds, string title, string body, object? data = null)
    {
        try
        {
            var ids = userIds.ToList();
            var tokens = await db.Set<Device>().Where(x => ids.Contains(x.UserId)).Select(x => x.PushToken).ToListAsync();
            if (tokens.Count == 0) return;
            var client = http.CreateClient();
            foreach (var chunk in tokens.Chunk(100))
            {
                var messages = chunk.Select(t => new { to = t, title, body, data, sound = "default" }).ToList();
                await client.PostAsJsonAsync("https://exp.host/--/api/v2/push/send", messages);
            }
        }
        catch { /* a failed push must never fail the job that triggered it */ }
    }
}
