using Microsoft.Extensions.DependencyInjection;

namespace Iftiqad.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<TenantContext>();
        services.AddScoped<ITenantContext>(sp => sp.GetRequiredService<TenantContext>());
        services.AddScoped<ChildAccess>();
        services.AddScoped<Audit>();
        services.AddScoped<AuthService>();
        services.AddScoped<AdminService>();
        services.AddScoped<ChildService>();
        services.AddScoped<BuildingService>();
        services.AddScoped<HouseholdService>();
        services.AddScoped<FamilyService>();
        services.AddScoped<AttendanceService>();
        services.AddScoped<RadarService>();
        services.AddScoped<VisitService>();
        services.AddScoped<SyncService>();
        services.AddScoped<NotificationService>();
        services.AddScoped<DashboardService>();
        services.AddScoped<SchoolService>();
        services.AddScoped<ReportsService>();
        services.AddScoped<ImportService>();
        services.AddScoped<PlanningService>();
        services.AddScoped<IftiqadSeasonService>();
        return services;
    }
}
