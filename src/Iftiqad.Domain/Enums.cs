namespace Iftiqad.Domain;

public enum Role { Viewer = 0, Teacher = 1, ClassLeader = 2, SchoolAdmin = 3, OrgAdmin = 4 }
public enum ClassStaffRole { Teacher, Leader }
public enum ChildStatus { Active, Inactive, Moved, Graduated }
public enum Gender { Unknown, Male, Female }
public enum AttendanceStatus { Present, Absent, Late, Excused }
public enum SessionType { Regular, Event, Holiday }
public enum VisitOutcome { Visited, NotHome, Phoned, Refused, MovedAway }
public enum ContactChannel { Call, WhatsApp, Sms }
public enum LocationSource { None, Geocoded, VisitCaptured, ManualPin }
public enum RelationType { Sibling, HalfSibling, Cousin, Relative, Other }
public enum LinkSource { Manual, Suggestion, Visit }
public enum SuggestionReason { SameGuardianPhone, SameFamilyNameAndBuilding, SameHouseholdNotLinked }
public enum SuggestionStatus { Open, Accepted, Dismissed }
public enum PhotoKind { BuildingFront, Entrance, Landmark, DoorOrNameplate, Other }
public enum TokenPurpose { PasswordReset, Invite }
public enum AssignmentStatus { Open, Done, Cancelled }
public enum VisitPlanStopStatus { Pending, Visited, Skipped }
public enum ImportStatus { Uploaded, Mapped, Completed, Failed }
public enum CustomFieldType { Text, Number, Date, Dropdown, Boolean }
public enum CustomFieldEntity { Child, Household }
