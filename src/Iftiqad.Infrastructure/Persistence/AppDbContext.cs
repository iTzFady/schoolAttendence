using System.Linq.Expressions;
using System.Reflection;
using Iftiqad.Application;
using Iftiqad.Domain;
using Microsoft.EntityFrameworkCore;

namespace Iftiqad.Infrastructure.Persistence;

public class AppDbContext(DbContextOptions<AppDbContext> options, ITenantContext tenant) : DbContext(options), IAppDbContext
{
    /// <summary>Read at query time, so the same context class works for requests and for background jobs.</summary>
    public Guid CurrentSchoolId => tenant.SchoolId ?? Guid.Empty;

    public DbSet<Organization> Organizations => Set<Organization>();
    public DbSet<School> Schools => Set<School>();
    public DbSet<User> Users => Set<User>();
    public DbSet<SchoolMembership> SchoolMemberships => Set<SchoolMembership>();
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<AcademicYear> AcademicYears => Set<AcademicYear>();
    public DbSet<SchoolClass> Classes => Set<SchoolClass>();
    public DbSet<ClassStaff> ClassStaff => Set<ClassStaff>();
    public DbSet<Building> Buildings => Set<Building>();
    public DbSet<Household> Households => Set<Household>();
    public DbSet<Guardian> Guardians => Set<Guardian>();
    public DbSet<Child> Children => Set<Child>();
    public DbSet<ChildEnrollment> ChildEnrollments => Set<ChildEnrollment>();
    public DbSet<ChildRelationship> ChildRelationships => Set<ChildRelationship>();
    public DbSet<FamilyLinkSuggestion> FamilyLinkSuggestions => Set<FamilyLinkSuggestion>();
    public DbSet<AttendanceSession> AttendanceSessions => Set<AttendanceSession>();
    public DbSet<AttendanceRecord> AttendanceRecords => Set<AttendanceRecord>();
    public DbSet<Visit> Visits => Set<Visit>();
    public DbSet<VisitChild> VisitChildren => Set<VisitChild>();
    public DbSet<ChildAccessGrant> ChildAccessGrants => Set<ChildAccessGrant>();
    public DbSet<LocationPhoto> LocationPhotos => Set<LocationPhoto>();
    public DbSet<ContactLog> ContactLogs => Set<ContactLog>();
    public DbSet<ChildStats> ChildStats => Set<ChildStats>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<PasswordToken> PasswordTokens => Set<PasswordToken>();
    public DbSet<CustomFieldDefinition> CustomFieldDefinitions => Set<CustomFieldDefinition>();
    public DbSet<VisitAssignment> VisitAssignments => Set<VisitAssignment>();
    public DbSet<VisitPlan> VisitPlans => Set<VisitPlan>();
    public DbSet<VisitPlanStop> VisitPlanStops => Set<VisitPlanStop>();
    public DbSet<ImportJob> ImportJobs => Set<ImportJob>();
    public DbSet<IftiqadSeason> IftiqadSeasons => Set<IftiqadSeason>();
    public DbSet<IftiqadSeasonVisit> IftiqadSeasonVisits => Set<IftiqadSeasonVisit>();

    public IQueryable<T> IncludingDeleted<T>() where T : TenantEntity =>
        Set<T>().IgnoreQueryFilters().Where(x => x.SchoolId == CurrentSchoolId);

    public void DiscardChanges() => ChangeTracker.Clear();

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        // Store every enum as readable text.
        b.Properties<Role>().HaveConversion<string>();
        b.Properties<ClassStaffRole>().HaveConversion<string>();
        b.Properties<ChildStatus>().HaveConversion<string>();
        b.Properties<Gender>().HaveConversion<string>();
        b.Properties<AttendanceStatus>().HaveConversion<string>();
        b.Properties<SessionType>().HaveConversion<string>();
        b.Properties<VisitOutcome>().HaveConversion<string>();
        b.Properties<ContactChannel>().HaveConversion<string>();
        b.Properties<LocationSource>().HaveConversion<string>();
        b.Properties<RelationType>().HaveConversion<string>();
        b.Properties<LinkSource>().HaveConversion<string>();
        b.Properties<SuggestionReason>().HaveConversion<string>();
        b.Properties<SuggestionStatus>().HaveConversion<string>();
        b.Properties<PhotoKind>().HaveConversion<string>();
        b.Properties<TokenPurpose>().HaveConversion<string>();
        b.Properties<AssignmentStatus>().HaveConversion<string>();
        b.Properties<VisitPlanStopStatus>().HaveConversion<string>();
        b.Properties<ImportStatus>().HaveConversion<string>();
        b.Properties<CustomFieldType>().HaveConversion<string>();
        b.Properties<CustomFieldEntity>().HaveConversion<string>();
    }

    private static readonly MethodInfo TenantSetup = typeof(AppDbContext)
        .GetMethod(nameof(ConfigureTenantEntity), BindingFlags.NonPublic | BindingFlags.Instance)!;

    private void ConfigureTenantEntity<T>(ModelBuilder mb) where T : TenantEntity
    {
        mb.Entity<T>().HasQueryFilter(x => x.DeletedAt == null && x.SchoolId == CurrentSchoolId);
        mb.Entity<T>().Property(x => x.RowVersion).IsRowVersion(); // Postgres xmin
        mb.Entity<T>().HasOne<School>().WithMany().HasForeignKey(x => x.SchoolId).OnDelete(DeleteBehavior.Restrict);
    }

    private static void Fk<TDep, TPrincipal>(ModelBuilder mb, Expression<Func<TDep, object?>> key)
        where TDep : class where TPrincipal : class =>
        mb.Entity<TDep>().HasOne<TPrincipal>().WithMany().HasForeignKey(key).OnDelete(DeleteBehavior.Restrict);

    protected override void OnModelCreating(ModelBuilder mb)
    {
        mb.HasPostgresExtension("postgis");
        mb.HasPostgresExtension("pg_trgm");

        foreach (var type in mb.Model.GetEntityTypes().Select(x => x.ClrType).Where(x => typeof(TenantEntity).IsAssignableFrom(x)).ToList())
            TenantSetup.MakeGenericMethod(type).Invoke(this, [mb]);

        // ----- identity -----
        mb.Entity<User>().HasIndex(x => x.Email).IsUnique();
        mb.Entity<SchoolMembership>().HasIndex(x => new { x.UserId, x.SchoolId }).IsUnique();
        mb.Entity<RefreshToken>().HasIndex(x => x.TokenHash).IsUnique();
        mb.Entity<Device>().HasIndex(x => x.PushToken).IsUnique();
        Fk<School, Organization>(mb, x => x.OrganizationId);
        Fk<SchoolMembership, User>(mb, x => x.UserId);
        Fk<SchoolMembership, School>(mb, x => x.SchoolId);
        Fk<RefreshToken, User>(mb, x => x.UserId);
        Fk<Device, User>(mb, x => x.UserId);

        // ----- structure -----
        Fk<SchoolClass, AcademicYear>(mb, x => x.AcademicYearId);
        Fk<ClassStaff, SchoolClass>(mb, x => x.ClassId);
        Fk<ClassStaff, User>(mb, x => x.UserId);
        mb.Entity<ClassStaff>().HasIndex(x => new { x.ClassId, x.UserId }).IsUnique().HasFilter("\"DeletedAt\" IS NULL");

        // ----- places and people -----
        mb.Entity<Building>().Property(x => x.Location).HasColumnType("geography (point, 4326)");
        mb.Entity<Building>().HasIndex(x => x.Location).HasMethod("gist");
        mb.Entity<Household>().HasIndex(x => x.BuildingId);
        Fk<Guardian, Household>(mb, x => x.HouseholdId);
        mb.Entity<Guardian>().HasIndex(x => x.Phone);
        mb.Entity<Child>().Property(x => x.CustomDataJson).HasColumnType("jsonb");
        mb.Entity<Child>().HasIndex(x => new { x.SchoolId, x.Status });
        mb.Entity<Child>().HasIndex(x => x.HouseholdId);
        mb.Entity<Child>().HasIndex(x => x.FullName).HasMethod("gin").HasOperators("gin_trgm_ops");

        Fk<ChildEnrollment, Child>(mb, x => x.ChildId);
        Fk<ChildEnrollment, SchoolClass>(mb, x => x.ClassId);
        Fk<ChildEnrollment, AcademicYear>(mb, x => x.AcademicYearId);
        mb.Entity<ChildEnrollment>().HasIndex(x => new { x.ClassId, x.IsActive });
        mb.Entity<ChildEnrollment>().HasIndex(x => x.ChildId);

        Fk<ChildRelationship, Child>(mb, x => x.ChildId);
        Fk<ChildRelationship, Child>(mb, x => x.RelatedChildId);
        mb.Entity<ChildRelationship>().HasIndex(x => new { x.ChildId, x.RelatedChildId }).IsUnique(); // soft-deleted rows are revived, not duplicated
        mb.Entity<ChildRelationship>().HasIndex(x => x.RelatedChildId);
        mb.Entity<ChildRelationship>().ToTable(t => t.HasCheckConstraint("CK_ChildRelationships_Order", "\"ChildId\" < \"RelatedChildId\""));
        Fk<FamilyLinkSuggestion, Child>(mb, x => x.ChildId);
        Fk<FamilyLinkSuggestion, Child>(mb, x => x.SuggestedChildId);
        mb.Entity<FamilyLinkSuggestion>().HasIndex(x => new { x.ChildId, x.Status });

        // ----- attendance -----
        Fk<AttendanceSession, SchoolClass>(mb, x => x.ClassId);
        mb.Entity<AttendanceSession>().HasIndex(x => new { x.ClassId, x.SessionDate }).IsUnique()
            .HasFilter("\"SessionType\" = 'Regular' AND \"DeletedAt\" IS NULL");
        Fk<AttendanceRecord, AttendanceSession>(mb, x => x.SessionId);
        Fk<AttendanceRecord, Child>(mb, x => x.ChildId);
        mb.Entity<AttendanceRecord>().HasIndex(x => new { x.SessionId, x.ChildId }).IsUnique().HasFilter("\"DeletedAt\" IS NULL");
        mb.Entity<AttendanceRecord>().HasIndex(x => new { x.ChildId, x.MarkedAt });

        // ----- visits -----
        Fk<Visit, Household>(mb, x => x.HouseholdId);
        mb.Entity<Visit>().Property(x => x.CapturedLocation).HasColumnType("geography (point, 4326)");
        mb.Entity<Visit>().HasIndex(x => new { x.HouseholdId, x.VisitedAt });
        mb.Entity<Visit>().HasIndex(x => new { x.VisitedBy, x.VisitedAt });
        Fk<VisitChild, Visit>(mb, x => x.VisitId);
        Fk<VisitChild, Child>(mb, x => x.ChildId);
        mb.Entity<VisitChild>().HasIndex(x => new { x.VisitId, x.ChildId }).IsUnique();
        Fk<ChildAccessGrant, Child>(mb, x => x.ChildId);
        Fk<ChildAccessGrant, User>(mb, x => x.UserId);
        mb.Entity<ChildAccessGrant>().HasIndex(x => new { x.UserId, x.ChildId });
        Fk<LocationPhoto, Building>(mb, x => x.BuildingId);
        mb.Entity<LocationPhoto>().Property(x => x.CapturedLocation).HasColumnType("geography (point, 4326)");
        mb.Entity<LocationPhoto>().HasIndex(x => new { x.BuildingId, x.SortOrder });
        Fk<ContactLog, Child>(mb, x => x.ChildId);

        // ----- derived and system -----
        Fk<ChildStats, Child>(mb, x => x.ChildId);
        mb.Entity<ChildStats>().HasIndex(x => x.ChildId).IsUnique().HasFilter("\"DeletedAt\" IS NULL");
        mb.Entity<ChildStats>().HasIndex(x => new { x.SchoolId, x.PriorityScore });
        mb.Entity<Notification>().Property(x => x.DataJson).HasColumnType("jsonb");
        mb.Entity<Notification>().HasIndex(x => new { x.UserId, x.ReadAt });
        mb.Entity<AuditLog>().Property(x => x.MetadataJson).HasColumnType("jsonb");
        mb.Entity<AuditLog>().HasIndex(x => new { x.SchoolId, x.CreatedAt });
        mb.Entity<AuditLog>().HasIndex(x => new { x.SchoolId, x.EntityType, x.EntityId });
        Fk<PasswordToken, User>(mb, x => x.UserId);
        mb.Entity<PasswordToken>().HasIndex(x => x.TokenHash).IsUnique();
        mb.Entity<School>().Property(x => x.SettingsJson).HasColumnType("jsonb");
        mb.Entity<Household>().Property(x => x.CustomDataJson).HasColumnType("jsonb");
        mb.Entity<CustomFieldDefinition>().HasIndex(x => new { x.SchoolId, x.Entity, x.Key }).IsUnique().HasFilter("\"DeletedAt\" IS NULL");
        Fk<VisitAssignment, Household>(mb, x => x.HouseholdId);
        mb.Entity<VisitAssignment>().HasIndex(x => new { x.SchoolId, x.AssignedTo, x.Status });
        mb.Entity<VisitAssignment>().HasIndex(x => x.HouseholdId);
        Fk<VisitPlan, User>(mb, x => x.UserId);
        mb.Entity<VisitPlan>().HasIndex(x => new { x.SchoolId, x.UserId, x.PlanDate });
        Fk<VisitPlanStop, VisitPlan>(mb, x => x.PlanId);
        Fk<VisitPlanStop, Building>(mb, x => x.BuildingId);
        mb.Entity<VisitPlanStop>().HasIndex(x => new { x.PlanId, x.BuildingId }).IsUnique().HasFilter("\"DeletedAt\" IS NULL");
        Fk<ImportJob, User>(mb, x => x.UserId);

        // ----- iftiqad seasons -----
        Fk<IftiqadSeason, SchoolClass>(mb, x => x.ClassId);
        mb.Entity<IftiqadSeason>().HasIndex(x => new { x.SchoolId, x.ClassId, x.StartDate, x.EndDate });
        Fk<IftiqadSeasonVisit, IftiqadSeason>(mb, x => x.SeasonId);
        Fk<IftiqadSeasonVisit, Child>(mb, x => x.ChildId);
        mb.Entity<IftiqadSeasonVisit>().HasIndex(x => new { x.SeasonId, x.ChildId }).IsUnique().HasFilter("\"DeletedAt\" IS NULL");
        mb.Entity<IftiqadSeasonVisit>().HasIndex(x => new { x.SeasonId, x.MarkedAt });
    }

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<BaseEntity>().ToList())
        {
            switch (entry.State)
            {
                case EntityState.Added:
                    entry.Entity.CreatedAt = now;
                    entry.Entity.UpdatedAt = now;
                    if (entry.Entity is TenantEntity added && added.SchoolId == Guid.Empty)
                    {
                        if (CurrentSchoolId == Guid.Empty) throw new InvalidOperationException("No school selected for a school-owned row");
                        added.SchoolId = CurrentSchoolId;
                    }
                    break;
                case EntityState.Modified:
                    entry.Entity.UpdatedAt = now;
                    break;
                case EntityState.Deleted when entry.Entity is TenantEntity gone:
                    entry.State = EntityState.Modified; // soft delete
                    gone.DeletedAt = now;
                    gone.UpdatedAt = now;
                    break;
            }
        }
        return base.SaveChangesAsync(ct);
    }
}
