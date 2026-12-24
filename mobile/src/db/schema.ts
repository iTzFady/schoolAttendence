import { appSchema, tableSchema } from "@nozbe/watermelondb";
import { createTable, schemaMigrations } from "@nozbe/watermelondb/Schema/migrations";

const seasonColumns = [
  { name: "name", type: "string" as const },
  { name: "class_id", type: "string" as const, isOptional: true, isIndexed: true },
  { name: "start_date", type: "string" as const },
  { name: "end_date", type: "string" as const },
  { name: "is_closed", type: "boolean" as const },
  { name: "closed_at", type: "number" as const, isOptional: true },
];

const seasonVisitColumns = [
  { name: "season_id", type: "string" as const, isIndexed: true },
  { name: "child_id", type: "string" as const, isIndexed: true },
  { name: "visit_id", type: "string" as const, isOptional: true },
  { name: "marked_by_user_id", type: "string" as const },
  { name: "marked_at", type: "number" as const },
];

/**
 * Local mirror of everything the API returns from /sync/pull (see SyncService.cs for the server rows),
 * plus a small outbox so every write can happen offline first. Column names are snake_case Dart-style
 * as WatermelonDB expects; screens never touch the outbox directly.
 */
export const schema = appSchema({
  version: 2,
  tables: [
    tableSchema({
      name: "classes",
      columns: [
        { name: "name", type: "string" },
        { name: "grade_level", type: "string", isOptional: true },
        { name: "sort_order", type: "number" },
        { name: "is_active", type: "boolean" },
      ],
    }),
    tableSchema({
      name: "children",
      columns: [
        { name: "household_id", type: "string", isIndexed: true },
        { name: "full_name", type: "string" },
        { name: "nickname", type: "string", isOptional: true },
        { name: "gender", type: "string" },
        { name: "date_of_birth", type: "number", isOptional: true },
        { name: "photo_key", type: "string", isOptional: true },
        { name: "photo_url", type: "string", isOptional: true },
        { name: "status", type: "string" },
        { name: "notes", type: "string", isOptional: true },
        { name: "row_version", type: "number" },
      ],
    }),
    tableSchema({
      name: "households",
      columns: [
        { name: "building_id", type: "string", isIndexed: true },
        { name: "family_name", type: "string", isOptional: true },
        { name: "unit_label", type: "string", isOptional: true },
        { name: "floor", type: "string", isOptional: true },
        { name: "primary_phone", type: "string", isOptional: true },
        { name: "row_version", type: "number" },
      ],
    }),
    tableSchema({
      name: "buildings",
      columns: [
        { name: "name", type: "string", isOptional: true },
        { name: "address_line", type: "string", isOptional: true },
        { name: "area", type: "string", isOptional: true },
        { name: "city", type: "string", isOptional: true },
        { name: "entrance_notes", type: "string", isOptional: true },
        { name: "lat", type: "number", isOptional: true },
        { name: "lng", type: "number", isOptional: true },
        { name: "location_source", type: "string" },
        { name: "location_captured_at", type: "number", isOptional: true },
        { name: "row_version", type: "number" },
      ],
    }),
    tableSchema({
      name: "guardians",
      columns: [
        { name: "household_id", type: "string", isIndexed: true },
        { name: "full_name", type: "string" },
        { name: "relation", type: "string" },
        { name: "phone", type: "string", isOptional: true },
        { name: "whatsapp", type: "string", isOptional: true },
        { name: "is_primary", type: "boolean" },
      ],
    }),
    tableSchema({
      name: "enrollments",
      columns: [
        { name: "child_id", type: "string", isIndexed: true },
        { name: "class_id", type: "string", isIndexed: true },
        { name: "is_active", type: "boolean" },
      ],
    }),
    tableSchema({
      name: "relationships",
      columns: [
        { name: "child_id", type: "string", isIndexed: true },
        { name: "related_child_id", type: "string", isIndexed: true },
        { name: "relation_type", type: "string" },
      ],
    }),
    tableSchema({
      name: "attendance_sessions",
      columns: [
        { name: "class_id", type: "string", isIndexed: true },
        { name: "session_date", type: "string", isIndexed: true },
        { name: "title", type: "string", isOptional: true },
        { name: "session_type", type: "string" },
        { name: "is_counted", type: "boolean" },
        { name: "closed_at", type: "number", isOptional: true },
        { name: "pending", type: "boolean", isOptional: true },
      ],
    }),
    tableSchema({
      name: "attendance_records",
      columns: [
        { name: "session_id", type: "string", isIndexed: true },
        { name: "child_id", type: "string", isIndexed: true },
        { name: "status", type: "string" },
        { name: "reason", type: "string", isOptional: true },
        { name: "note", type: "string", isOptional: true },
        { name: "marked_at", type: "number" },
      ],
    }),
    tableSchema({
      name: "visits",
      columns: [
        { name: "household_id", type: "string", isIndexed: true },
        { name: "visited_by", type: "string" },
        { name: "visited_at", type: "number" },
        { name: "outcome", type: "string" },
        { name: "notes", type: "string", isOptional: true },
        { name: "pending", type: "boolean", isOptional: true },
      ],
    }),
    tableSchema({
      name: "visit_children",
      columns: [
        { name: "visit_id", type: "string", isIndexed: true },
        { name: "child_id", type: "string", isIndexed: true },
        { name: "added_during_visit", type: "boolean" },
      ],
    }),
    tableSchema({
      name: "location_photos",
      columns: [
        { name: "building_id", type: "string", isIndexed: true },
        { name: "household_id", type: "string", isOptional: true },
        { name: "photo_key", type: "string", isOptional: true },
        { name: "kind", type: "string" },
        { name: "caption", type: "string", isOptional: true },
        { name: "taken_at", type: "number" },
        { name: "sort_order", type: "number" },
        { name: "local_uri", type: "string", isOptional: true },
        { name: "remote_url", type: "string", isOptional: true },
        { name: "pending", type: "boolean", isOptional: true },
      ],
    }),
    tableSchema({
      name: "child_stats",
      columns: [
        { name: "child_id", type: "string", isIndexed: true },
        { name: "consecutive_absences", type: "number" },
        { name: "attendance_rate_90d", type: "number" },
        { name: "last_visit_at", type: "number", isOptional: true },
        { name: "last_contact_at", type: "number", isOptional: true },
        { name: "priority_score", type: "number" },
        { name: "high_risk", type: "boolean" },
      ],
    }),
    tableSchema({
      name: "family_suggestions",
      columns: [
        { name: "child_id", type: "string", isIndexed: true },
        { name: "suggested_child_id", type: "string" },
        { name: "reason", type: "string" },
        { name: "status", type: "string" },
      ],
    }),
    tableSchema({ name: "iftiqad_seasons", columns: seasonColumns }),
    tableSchema({ name: "iftiqad_season_visits", columns: seasonVisitColumns }),
    // ----- local-only tables -------------------------------------------------
    tableSchema({
      name: "pending_ops",
      columns: [
        { name: "kind", type: "string", isIndexed: true },
        { name: "entity_id", type: "string" },
        { name: "payload", type: "string" },
        { name: "status", type: "string", isIndexed: true },
        { name: "error", type: "string", isOptional: true },
        { name: "attempts", type: "number" },
        { name: "created_at", type: "number" },
      ],
    }),
    tableSchema({
      name: "photo_queue",
      columns: [
        { name: "kind", type: "string" },
        { name: "entity_id", type: "string" },
        { name: "building_id", type: "string", isOptional: true },
        { name: "local_uri", type: "string" },
        { name: "content_type", type: "string" },
        { name: "caption", type: "string", isOptional: true },
        { name: "photo_kind", type: "string", isOptional: true },
        { name: "lat", type: "number", isOptional: true },
        { name: "lng", type: "number", isOptional: true },
        { name: "status", type: "string", isIndexed: true },
        { name: "attempts", type: "number" },
        { name: "error", type: "string", isOptional: true },
        { name: "created_at", type: "number" },
      ],
    }),
    tableSchema({
      name: "app_meta",
      columns: [
        { name: "key", type: "string", isIndexed: true },
        { name: "value", type: "string" },
      ],
    }),
  ],
});

/** Native/web schema upgrade from version 1 (no seasons tables) to version 2. */
export const migrations = schemaMigrations({
  migrations: [
    {
      toVersion: 2,
      steps: [
        createTable({ name: "iftiqad_seasons", columns: seasonColumns }),
        createTable({ name: "iftiqad_season_visits", columns: seasonVisitColumns }),
      ],
    },
  ],
});

/** Tables that are fully owned by the server and wiped on reset / logout. Local-only tables are preserved on reset. */
export const syncedTables = [
  "classes",
  "children",
  "households",
  "buildings",
  "guardians",
  "enrollments",
  "relationships",
  "attendance_sessions",
  "attendance_records",
  "visits",
  "visit_children",
  "location_photos",
  "child_stats",
  "family_suggestions",
  "iftiqad_seasons",
  "iftiqad_season_visits",
] as const;

export type SyncedTable = (typeof syncedTables)[number];

/** Pull table name on the wire → local WatermelonDB table name. */
export const wireTableToLocal: Record<string, SyncedTable> = {
  classes: "classes",
  children: "children",
  households: "households",
  buildings: "buildings",
  guardians: "guardians",
  enrollments: "enrollments",
  relationships: "relationships",
  attendance_sessions: "attendance_sessions",
  attendance_records: "attendance_records",
  visits: "visits",
  visit_children: "visit_children",
  location_photos: "location_photos",
  child_stats: "child_stats",
  family_suggestions: "family_suggestions",
  iftiqad_seasons: "iftiqad_seasons",
  iftiqad_season_visits: "iftiqad_season_visits",
};
