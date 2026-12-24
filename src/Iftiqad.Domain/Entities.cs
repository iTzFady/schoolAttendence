using NetTopologySuite.Geometries;

namespace Iftiqad.Domain;

// ---------- Tenancy and identity (not tenant-filtered) ----------
public class Organization : BaseEntity { public string Name { get; set; } = ""; }

public class School : BaseEntity
{
    public Guid OrganizationId { get; set; }
    public string Name { get; set; } = "";
    public string? Address { get; set; }
    public string Timezone { get; set; } = "Africa/Cairo";
    public string DefaultLanguage { get; set; } = "ar";
    public bool IsActive { get; set; } = true;
    /// <summary>School-level settings as a JSON object (radar radius, alert thresholds, etc.).</summary>
    public string? SettingsJson { get; set; }
}

public class User : BaseEntity
{
    public string Email { get; set; } = "";
    public string? Phone { get; set; }
    public string PasswordHash { get; set; } = "";
    public string FullName { get; set; } = "";
    public string? AvatarKey { get; set; }
    public string PreferredLanguage { get; set; } = "ar";
    public bool IsActive { get; set; } = true;
    public DateTime? LastLoginAt { get; set; }
}

public class SchoolMembership : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid SchoolId { get; set; }
    public Role Role { get; set; }
    public bool IsActive { get; set; } = true;
    /// <summary>When the set of data this user may see changed. Phones older than this do a full resync.</summary>
    public DateTime SyncResetAt { get; set; }
}

public class RefreshToken : BaseEntity
{
    public Guid UserId { get; set; }
    public string TokenHash { get; set; } = "";
    public string? DeviceId { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? RevokedAt { get; set; }
}

public class PasswordToken : BaseEntity
{
    public Guid UserId { get; set; }
    public string TokenHash { get; set; } = "";
    public TokenPurpose Purpose { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? UsedAt { get; set; }
}

public class Device : BaseEntity
{
    public Guid UserId { get; set; }
    public string Platform { get; set; } = "";
    public string PushToken { get; set; } = "";
    public DateTime LastSeenAt { get; set; }
}

// ---------- Academic structure ----------
public class AcademicYear : TenantEntity
{
    public string Name { get; set; } = "";
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public bool IsCurrent { get; set; }
}

public class SchoolClass : TenantEntity
{
    public Guid AcademicYearId { get; set; }
    public string Name { get; set; } = "";
    public string? GradeLevel { get; set; }
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ClassStaff : TenantEntity
{
    public Guid ClassId { get; set; }
    public Guid UserId { get; set; }
    public ClassStaffRole StaffRole { get; set; }
}

// ---------- Places, families, children ----------
public class Building : TenantEntity
{
    public string? Name { get; set; }
    public string? AddressLine { get; set; }
    public string? Area { get; set; }
    public string? City { get; set; }
    public string? EntranceNotes { get; set; }
    public Point? Location { get; set; } // geography(Point,4326): X = longitude, Y = latitude
    public LocationSource LocationSource { get; set; }
    public double? LocationAccuracyM { get; set; }
    public DateTime? LocationCapturedAt { get; set; }
    public Guid? LocationCapturedBy { get; set; }
}

public class Household : TenantEntity
{
    public Guid BuildingId { get; set; }
    public Building Building { get; set; } = null!;
    public string? FamilyName { get; set; }
    public string? UnitLabel { get; set; }
    public string? Floor { get; set; }
    public string? Notes { get; set; }
    public string? PrimaryPhone { get; set; }
    public string? CustomDataJson { get; set; }
}

public class Guardian : TenantEntity
{
    public Guid HouseholdId { get; set; }
    public string FullName { get; set; } = "";
    public string Relation { get; set; } = "";
    public string? Phone { get; set; }
    public string? Whatsapp { get; set; }
    public bool IsPrimary { get; set; }
}

public class Child : TenantEntity
{
    public Guid HouseholdId { get; set; }
    public Household Household { get; set; } = null!;
    public string FullName { get; set; } = "";
    public string? Nickname { get; set; }
    public Gender Gender { get; set; }
    public DateOnly? DateOfBirth { get; set; }
    public string? PhotoKey { get; set; }
    public ChildStatus Status { get; set; } = ChildStatus.Active;
    public string? Notes { get; set; }
    public string? CustomDataJson { get; set; }
}

public class ChildEnrollment : TenantEntity
{
    public Guid ChildId { get; set; }
    public Guid ClassId { get; set; }
    public Guid AcademicYearId { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly? EndDate { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ChildRelationship : TenantEntity
{
    public Guid ChildId { get; set; }        // always the smaller Guid of the pair
    public Guid RelatedChildId { get; set; } // always the larger Guid of the pair
    public RelationType RelationType { get; set; }
    public LinkSource Source { get; set; }
    public Guid CreatedBy { get; set; }
    public Guid? RemovedBy { get; set; }     // removal = soft delete (DeletedAt)
}

public class FamilyLinkSuggestion : TenantEntity
{
    public Guid ChildId { get; set; }
    public Guid SuggestedChildId { get; set; }
    public SuggestionReason Reason { get; set; }
    public SuggestionStatus Status { get; set; } = SuggestionStatus.Open;
    public Guid? DecidedBy { get; set; }
    public DateTime? DecidedAt { get; set; }
}

public class CustomFieldDefinition : TenantEntity
{
    public CustomFieldEntity Entity { get; set; }
    public string Key { get; set; } = "";
    public string LabelAr { get; set; } = "";
    public string LabelEn { get; set; } = "";
    public CustomFieldType Type { get; set; }
    public string? OptionsJson { get; set; }
    public bool IsRequired { get; set; }
    public int SortOrder { get; set; }
}

// ---------- Attendance ----------
public class AttendanceSession : TenantEntity
{
    public Guid ClassId { get; set; }
    public DateOnly SessionDate { get; set; }
    public string? Title { get; set; }
    public SessionType SessionType { get; set; }
    public bool IsCounted { get; set; } = true;
    public Guid CreatedBy { get; set; }
    public DateTime? ClosedAt { get; set; }
}

public class AttendanceRecord : TenantEntity
{
    public Guid SessionId { get; set; }
    public Guid ChildId { get; set; }
    public AttendanceStatus Status { get; set; }
    public string? Reason { get; set; }
    public string? Note { get; set; }
    public Guid MarkedBy { get; set; }
    public DateTime MarkedAt { get; set; }
}

// ---------- Visits ----------
public class Visit : TenantEntity
{
    public Guid HouseholdId { get; set; }
    public Guid VisitedBy { get; set; }
    public DateTime VisitedAt { get; set; }
    public VisitOutcome Outcome { get; set; }
    public string? Notes { get; set; }
    public Point? CapturedLocation { get; set; }
    public string? PhotoKey { get; set; }
}

public class VisitChild : TenantEntity
{
    public Guid VisitId { get; set; }
    public Guid ChildId { get; set; }
    public bool AddedDuringVisit { get; set; }
}

public class ChildAccessGrant : TenantEntity
{
    public Guid ChildId { get; set; }
    public Guid UserId { get; set; }
    public Guid? SourceVisitId { get; set; }
    public DateTime GrantedAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
}

public class LocationPhoto : TenantEntity
{
    public Guid BuildingId { get; set; }
    public Guid? HouseholdId { get; set; }
    public string PhotoKey { get; set; } = "";
    public PhotoKind Kind { get; set; }
    public string? Caption { get; set; }
    public Guid TakenBy { get; set; }
    public DateTime TakenAt { get; set; }
    public Point? CapturedLocation { get; set; }
    public int SortOrder { get; set; }
    public bool IsUploaded { get; set; }
}

public class ContactLog : TenantEntity
{
    public Guid ChildId { get; set; }
    public Guid? GuardianId { get; set; }
    public Guid UserId { get; set; }
    public ContactChannel Channel { get; set; }
    public DateTime OccurredAt { get; set; }
    public string? Note { get; set; }
}

public class VisitAssignment : TenantEntity
{
    public Guid HouseholdId { get; set; }
    public Guid? ChildId { get; set; }
    public Guid AssignedTo { get; set; }
    public Guid AssignedBy { get; set; }
    public DateOnly DueDate { get; set; }
    public AssignmentStatus Status { get; set; } = AssignmentStatus.Open;
    public string? Note { get; set; }
}

public class VisitPlan : TenantEntity
{
    public Guid UserId { get; set; }
    public DateOnly PlanDate { get; set; }
}

public class VisitPlanStop : TenantEntity
{
    public Guid PlanId { get; set; }
    public Guid BuildingId { get; set; }
    public Guid? HouseholdId { get; set; }
    public int SortOrder { get; set; }
    public VisitPlanStopStatus Status { get; set; } = VisitPlanStopStatus.Pending;
}

// ---------- Iftiqad seasons ----------
/// <summary>A follow-up campaign window. ClassId = null means school-wide; otherwise class-scoped.</summary>
public class IftiqadSeason : TenantEntity
{
    public string Name { get; set; } = "";
    public Guid? ClassId { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public bool IsClosed { get; set; }
    public DateTime? ClosedAt { get; set; }
    public Guid CreatedByUserId { get; set; }
}

/// <summary>Marks a child as visited during a season (created automatically for Visit outcome = Visited).</summary>
public class IftiqadSeasonVisit : TenantEntity
{
    public Guid SeasonId { get; set; }
    public Guid ChildId { get; set; }
    public Guid? VisitId { get; set; }
    public Guid MarkedByUserId { get; set; }
    public DateTime MarkedAt { get; set; }
}

// ---------- Derived and system ----------
public class ChildStats : TenantEntity
{
    public Guid ChildId { get; set; }
    public DateOnly? LastSessionDate { get; set; }
    public DateOnly? LastPresentDate { get; set; }
    public int ConsecutiveAbsences { get; set; }
    public double AttendanceRate90d { get; set; } = 1;
    public DateTime? LastVisitAt { get; set; }
    public DateTime? LastContactAt { get; set; }
    public double PriorityScore { get; set; }
    public bool HighRisk { get; set; }
}

public class Notification : TenantEntity
{
    public Guid UserId { get; set; }
    public string Type { get; set; } = "";
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public string? DataJson { get; set; }
    public DateTime? ReadAt { get; set; }
}

public class AuditLog : TenantEntity
{
    public Guid UserId { get; set; }
    public string Action { get; set; } = "";
    public string EntityType { get; set; } = "";
    public Guid? EntityId { get; set; }
    public string? IpAddress { get; set; }
    public string? Device { get; set; }
    public string? MetadataJson { get; set; }
}

public class ImportJob : TenantEntity
{
    public Guid UserId { get; set; }
    public string FileName { get; set; } = "";
    public string FileKey { get; set; } = "";
    public ImportStatus Status { get; set; } = ImportStatus.Uploaded;
    public string? MappingJson { get; set; }
    public string? SummaryJson { get; set; }
    public int TotalRows { get; set; }
}
