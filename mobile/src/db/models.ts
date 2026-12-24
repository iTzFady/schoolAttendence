import { Model } from "@nozbe/watermelondb";
import { field, text } from "@nozbe/watermelondb/decorators";

/** Decorators are legacy (see babel.config.js) — the pattern recommended by WatermelonDB. */

export class ClassModel extends Model {
  static table = "classes";
  @text("name") name: string;
  @text("grade_level") gradeLevel?: string;
  @field("sort_order") sortOrder: number;
  @field("is_active") isActive: boolean;
}

export class ChildModel extends Model {
  static table = "children";
  @text("household_id") householdId: string;
  @text("full_name") fullName: string;
  @text("nickname") nickname?: string;
  @text("gender") gender: string;
  @field("date_of_birth") dateOfBirth?: number;
  @text("photo_key") photoKey?: string;
  @text("photo_url") photoUrl?: string;
  @text("status") status: string;
  @text("notes") notes?: string;
  @field("row_version") rowVersion: number;
}

export class HouseholdModel extends Model {
  static table = "households";
  @text("building_id") buildingId: string;
  @text("family_name") familyName?: string;
  @text("unit_label") unitLabel?: string;
  @text("floor") floor?: string;
  @text("primary_phone") primaryPhone?: string;
  @field("row_version") rowVersion: number;
}

export class BuildingModel extends Model {
  static table = "buildings";
  @text("name") name?: string;
  @text("address_line") addressLine?: string;
  @text("area") area?: string;
  @text("city") city?: string;
  @text("entrance_notes") entranceNotes?: string;
  @field("lat") lat?: number;
  @field("lng") lng?: number;
  @text("location_source") locationSource: string;
  @field("location_captured_at") locationCapturedAt?: number;
  @field("row_version") rowVersion: number;
}

export class GuardianModel extends Model {
  static table = "guardians";
  @text("household_id") householdId: string;
  @text("full_name") fullName: string;
  @text("relation") relation: string;
  @text("phone") phone?: string;
  @text("whatsapp") whatsapp?: string;
  @field("is_primary") isPrimary: boolean;
}

export class EnrollmentModel extends Model {
  static table = "enrollments";
  @text("child_id") childId: string;
  @text("class_id") classId: string;
  @field("is_active") isActive: boolean;
}

export class RelationshipModel extends Model {
  static table = "relationships";
  @text("child_id") childId: string;
  @text("related_child_id") relatedChildId: string;
  @text("relation_type") relationType: string;
}

export class AttendanceSessionModel extends Model {
  static table = "attendance_sessions";
  @text("class_id") classId: string;
  @text("session_date") sessionDate: string;
  @text("title") title?: string;
  @text("session_type") sessionType: string;
  @field("is_counted") isCounted: boolean;
  @field("closed_at") closedAt?: number;
  @field("pending") pending?: boolean;
}

export class AttendanceRecordModel extends Model {
  static table = "attendance_records";
  @text("session_id") sessionId: string;
  @text("child_id") childId: string;
  @text("status") status: string;
  @text("reason") reason?: string;
  @text("note") note?: string;
  @field("marked_at") markedAt: number;
}

export class VisitModel extends Model {
  static table = "visits";
  @text("household_id") householdId: string;
  @text("visited_by") visitedBy: string;
  @field("visited_at") visitedAt: number;
  @text("outcome") outcome: string;
  @text("notes") notes?: string;
  @field("pending") pending?: boolean;
}

export class VisitChildModel extends Model {
  static table = "visit_children";
  @text("visit_id") visitId: string;
  @text("child_id") childId: string;
  @field("added_during_visit") addedDuringVisit: boolean;
}

export class LocationPhotoModel extends Model {
  static table = "location_photos";
  @text("building_id") buildingId: string;
  @text("household_id") householdId?: string;
  @text("photo_key") photoKey?: string;
  @text("kind") kind: string;
  @text("caption") caption?: string;
  @field("taken_at") takenAt: number;
  @field("sort_order") sortOrder: number;
  @text("local_uri") localUri?: string;
  @text("remote_url") remoteUrl?: string;
  @field("pending") pending?: boolean;
}

export class ChildStatsModel extends Model {
  static table = "child_stats";
  @text("child_id") childId: string;
  @field("consecutive_absences") consecutiveAbsences: number;
  @field("attendance_rate_90d") attendanceRate90d: number;
  @field("last_visit_at") lastVisitAt?: number;
  @field("last_contact_at") lastContactAt?: number;
  @field("priority_score") priorityScore: number;
  @field("high_risk") highRisk: boolean;
}

export class FamilySuggestionModel extends Model {
  static table = "family_suggestions";
  @text("child_id") childId: string;
  @text("suggested_child_id") suggestedChildId: string;
  @text("reason") reason: string;
  @text("status") status: string;
}

export class IftiqadSeasonModel extends Model {
  static table = "iftiqad_seasons";
  @text("name") name: string;
  @text("class_id") classId?: string;
  @text("start_date") startDate: string;
  @text("end_date") endDate: string;
  @field("is_closed") isClosed: boolean;
  @field("closed_at") closedAt?: number;
}

export class IftiqadSeasonVisitModel extends Model {
  static table = "iftiqad_season_visits";
  @text("season_id") seasonId: string;
  @text("child_id") childId: string;
  @text("visit_id") visitId?: string;
  @text("marked_by_user_id") markedByUserId: string;
  @field("marked_at") markedAt: number;
}

// ----- local-only tables -------------------------------------------------------

export class PendingOpModel extends Model {
  static table = "pending_ops";
  @text("kind") kind: string;
  @text("entity_id") entityId: string;
  @text("payload") payload: string;
  @text("status") status: string;
  @text("error") error?: string;
  @field("attempts") attempts: number;
  @field("created_at") createdAt: number;
}

export class PhotoQueueModel extends Model {
  static table = "photo_queue";
  @text("kind") kind: string;
  @text("entity_id") entityId: string;
  @text("building_id") buildingId?: string;
  @text("local_uri") localUri: string;
  @text("content_type") contentType: string;
  @text("caption") caption?: string;
  @text("photo_kind") photoKind?: string;
  @field("lat") lat?: number;
  @field("lng") lng?: number;
  @text("status") status: string;
  @field("attempts") attempts: number;
  @text("error") error?: string;
  @field("created_at") createdAt: number;
}

export class AppMetaModel extends Model {
  static table = "app_meta";
  @text("key") key: string;
  @text("value") value: string;
}

export const models = [
  ClassModel,
  ChildModel,
  HouseholdModel,
  BuildingModel,
  GuardianModel,
  EnrollmentModel,
  RelationshipModel,
  AttendanceSessionModel,
  AttendanceRecordModel,
  VisitModel,
  VisitChildModel,
  LocationPhotoModel,
  ChildStatsModel,
  FamilySuggestionModel,
  IftiqadSeasonModel,
  IftiqadSeasonVisitModel,
  PendingOpModel,
  PhotoQueueModel,
  AppMetaModel,
];
