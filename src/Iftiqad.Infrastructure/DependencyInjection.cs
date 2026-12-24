using Hangfire;
using Hangfire.PostgreSql;
using Iftiqad.Application;
using Iftiqad.Infrastructure.Jobs;
using Iftiqad.Infrastructure.Persistence;
using Iftiqad.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace Iftiqad.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        var connection = config.GetConnectionString("Default") ?? throw new InvalidOperationException("ConnectionStrings:Default is missing");
        var jobsMode = config["Jobs:Mode"] ?? "Hangfire";

        services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connection, npgsql => npgsql.UseNetTopologySuite()));
        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<AppDbContext>());

        services.Configure<JwtOptions>(config.GetSection("Jwt"));
        services.Configure<StorageOptions>(config.GetSection("Storage"));
        services.Configure<EmailOptions>(config.GetSection("Email"));
        services.AddSingleton<IPasswordService, PasswordService>();
        services.AddSingleton<ITokenService, TokenService>();
        services.AddSingleton<IFileStorage>(sp =>
        {
            var o = sp.GetRequiredService<IOptions<StorageOptions>>().Value;
            if (string.Equals(o.Provider, "S3", StringComparison.OrdinalIgnoreCase)) return ActivatorUtilities.CreateInstance<S3FileStorage>(sp);
            return ActivatorUtilities.CreateInstance<LocalFileStorage>(sp);
        });
        services.AddSingleton<IReportExporter, ReportExporter>();
        services.AddSingleton<ISpreadsheetReader, SpreadsheetReader>();
        if (string.Equals(config["Email:Mode"], "Smtp", StringComparison.OrdinalIgnoreCase)) services.AddSingleton<IEmailSender, SmtpEmailSender>();
        else services.AddSingleton<IEmailSender, LogEmailSender>();

        services.AddHttpClient();
        services.AddScoped<IPushSender, ExpoPushSender>();
        services.AddScoped<StatsUpdater>();
        services.AddScoped<SuggestionJob>();
        services.AddScoped<DevSeeder>();
        services.AddScoped<ProductionSeeder>();

        if (string.Equals(jobsMode, "Inline", StringComparison.OrdinalIgnoreCase))
        {
            services.AddScoped<IJobs, ImmediateJobs>();
        }
        else
        {
            services.AddScoped<IJobs, HangfireJobs>();
            services.AddHangfire(c => c
                .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
                .UseSimpleAssemblyNameTypeSerializer()
                .UseRecommendedSerializerSettings()
                .UsePostgreSqlStorage(o => o.UseNpgsqlConnection(connection)));
            if (config.GetValue("Jobs:Server", true)) services.AddHangfireServer();
        }
        return services;
    }
}
