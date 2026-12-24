import { Database, Q } from "@nozbe/watermelondb";
import type { Collection, Model } from "@nozbe/watermelondb";
import { api, type PullResponse, type PushRequest } from "../api/endpoints";
import type { components } from "../api/schema";
import { clearSyncedTables, database } from "./index";
import { syncedTables, type SyncedTable } from "./schema";
import {
  AppMetaModel,
  AttendanceSessionModel,
  PendingOpModel,
  PhotoQueueModel,
  VisitModel,
} from "./models";

type S = components["schemas"];
type ItemResult = S["ItemResult"];

/**
 * The ONLY module allowed to call /sync/pull and /sync/push. Screens talk to WatermelonDB and to the
 * write helpers in writes.ts (which enqueue outbox rows); this engine turns those rows into push
 * batches and folds pull responses back into local tables.
 */

type SyncApi = Pick<typeof api, "syncPull" | "syncPush">;

export interface SyncEngineResult {
  results: ItemResult[];
  conflicts: number;
  rejected: number;
  accepted: number;
  reset: boolean;
  timestamp: number;
  changed: number;
}

const isoToMs = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
};

const dateOnlyToMs = isoToMs;

type WireRow = Record<string, unknown>;
type LocalValues = Record<string, string | number | boolean | null>;

/** Wire DTO (camelCase) → local WatermelonDB raw columns (snake_case). */
const mappers: Record<SyncedTable, (r: WireRow) => LocalValues> = {
  classes: (r) => ({
    name: (r.name as string) ?? "",
    grade_level: (r.gradeLevel as string | null) ?? null,
    sort_order: Number(r.sortOrder ?? 0),
    is_active: !!r.isActive,
  }),
  children: (r) => ({
    household_id: r.householdId as string,
    full_name: (r.fullName as string) ?? "",
    nickname: (r.nickname as string | null) ?? null,
    gender: (r.gender as string) ?? "Unknown",
    date_of_birth: dateOnlyToMs(r.dateOfBirth),
    photo_key: (r.photoKey as string | null) ?? null,
    status: (r.status as string) ?? "Active",
    notes: (r.notes as string | null) ?? null,
    row_version: Number(r.rowVersion ?? 0),
  }),
  households: (r) => ({
    building_id: r.buildingId as string,
    family_name: (r.familyName as string | null) ?? null,
    unit_label: (r.unitLabel as string | null) ?? null,
    floor: (r.floor as string | null) ?? null,
    primary_phone: (r.primaryPhone as string | null) ?? null,
    row_version: Number(r.rowVersion ?? 0),
  }),
  buildings: (r) => ({
    name: (r.name as string | null) ?? null,
    address_line: (r.addressLine as string | null) ?? null,
    area: (r.area as string | null) ?? null,
    city: (r.city as string | null) ?? null,
    entrance_notes: (r.entranceNotes as string | null) ?? null,
    lat: typeof r.lat === "number" ? r.lat : null,
    lng: typeof r.lng === "number" ? r.lng : null,
    location_source: (r.locationSource as string) ?? "None",
    location_captured_at: isoToMs(r.locationCapturedAt),
    row_version: Number(r.rowVersion ?? 0),
  }),
  guardians: (r) => ({
    household_id: r.householdId as string,
    full_name: (r.fullName as string) ?? "",
    relation: (r.relation as string) ?? "",
    phone: (r.phone as string | null) ?? null,
    whatsapp: (r.whatsapp as string | null) ?? null,
    is_primary: !!r.isPrimary,
  }),
  enrollments: (r) => ({
    child_id: r.childId as string,
    class_id: r.classId as string,
    is_active: !!r.isActive,
  }),
  relationships: (r) => ({
    child_id: r.childId as string,
    related_child_id: r.relatedChildId as string,
    relation_type: (r.relationType as string) ?? "Relative",
  }),
  attendance_sessions: (r) => ({
    class_id: r.classId as string,
    session_date: (r.sessionDate as string) ?? "",
    title: (r.title as string | null) ?? null,
    session_type: (r.sessionType as string) ?? "Regular",
    is_counted: !!r.isCounted,
    closed_at: isoToMs(r.closedAt),
    pending: false,
  }),
  attendance_records: (r) => ({
    session_id: r.sessionId as string,
    child_id: r.childId as string,
    status: (r.status as string) ?? "Present",
    reason: (r.reason as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    marked_at: isoToMs(r.markedAt) ?? 0,
  }),
  visits: (r) => ({
    household_id: r.householdId as string,
    visited_by: r.visitedBy as string,
    visited_at: isoToMs(r.visitedAt) ?? 0,
    outcome: (r.outcome as string) ?? "Visited",
    notes: (r.notes as string | null) ?? null,
    pending: false,
  }),
  visit_children: (r) => ({
    visit_id: r.visitId as string,
    child_id: r.childId as string,
    added_during_visit: !!r.addedDuringVisit,
  }),
  location_photos: (r) => ({
    building_id: r.buildingId as string,
    household_id: (r.householdId as string | null) ?? null,
    photo_key: (r.photoKey as string) ?? "",
    kind: (r.kind as string) ?? "Other",
    caption: (r.caption as string | null) ?? null,
    taken_at: isoToMs(r.takenAt) ?? 0,
    sort_order: Number(r.sortOrder ?? 0),
    pending: false,
  }),
  child_stats: (r) => ({
    child_id: r.childId as string,
    consecutive_absences: Number(r.consecutiveAbsences ?? 0),
    attendance_rate_90d: Number(r.attendanceRate90d ?? 0),
    last_visit_at: isoToMs(r.lastVisitAt),
    last_contact_at: isoToMs(r.lastContactAt),
    priority_score: Number(r.priorityScore ?? 0),
    high_risk: !!r.highRisk,
  }),
  family_suggestions: (r) => ({
    child_id: r.childId as string,
    suggested_child_id: r.suggestedChildId as string,
    reason: (r.reason as string) ?? "",
    status: (r.status as string) ?? "Pending",
  }),
  iftiqad_seasons: (r) => ({
    name: (r.name as string) ?? "",
    class_id: (r.classId as string | null) ?? null,
    start_date: (r.startDate as string) ?? "",
    end_date: (r.endDate as string) ?? "",
    is_closed: !!r.isClosed,
    closed_at: isoToMs(r.closedAt),
  }),
  iftiqad_season_visits: (r) => ({
    season_id: r.seasonId as string,
    child_id: r.childId as string,
    visit_id: (r.visitId as string | null) ?? null,
    marked_by_user_id: (r.markedByUserId as string) ?? "",
    marked_at: isoToMs(r.markedAt) ?? 0,
  }),
};

/** Local columns a pull must not clobber: pending flags and local photo URIs stay until confirmed. */
const preservedColumns: Partial<Record<SyncedTable, string[]>> = {
  location_photos: ["local_uri", "remote_url"],
  attendance_sessions: ["pending"],
  visits: ["pending"],
};

export async function getMeta(
  db: Database,
  key: string,
): Promise<string | null> {
  const rows = await db
    .get<AppMetaModel>("app_meta")
    .query(Q.where("key", key))
    .fetch();
  return rows[0]?.value ?? null;
}

export async function setMeta(
  db: Database,
  key: string,
  value: string,
): Promise<void> {
  await db.write(async () => {
    const rows = await db
      .get<AppMetaModel>("app_meta")
      .query(Q.where("key", key))
      .fetch();
    if (rows[0]) {
      await rows[0].update((rec) => {
        rec.value = value;
      });
    } else {
      await db.get<AppMetaModel>("app_meta").create((rec) => {
        rec.key = key;
        rec.value = value;
      });
    }
  });
}

/** Applies a pull response atomically. Exported for tests. */
export async function applyPull(
  db: Database,
  pull: PullResponse,
): Promise<number> {
  const timestamp = Number(pull.timestamp ?? 0);
  let changed = 0;
  if (pull.reset) {
    // Server truth wins on reset (e.g. a visit granted visibility to a new child). Outbox rows survive;
    // placeholders they reference re-appear on the next pull after the push completes.
    await clearSyncedTables(db);
  }

  const changes = pull.changes ?? {};
  const tables = Object.keys(changes).filter((t): t is SyncedTable =>
    (syncedTables as readonly string[]).includes(t),
  );
  if (tables.length === 0) return 0;

  await db.write(async () => {
    const prepared: Model[] = [];
    for (const table of tables) {
      const tableChanges = changes[table];
      const collection = db.get(table) as unknown as Collection<Model>;
      const mapper = mappers[table];
      const keep = preservedColumns[table] ?? [];
      const rows = [
        ...(tableChanges.created ?? []),
        ...(tableChanges.updated ?? []),
      ] as WireRow[];
      for (const row of rows) {
        const id = String(row.id ?? "");
        if (!id) continue;
        const values: LocalValues = { ...mapper(row) };
        const setRaw = (
          rec: {
            _raw: Record<string, unknown>;
            _setRaw?: (column: string, value: unknown) => void;
          },
          column: string,
          value: unknown,
        ) => {
          if (typeof rec._setRaw === "function") rec._setRaw(column, value);
          else rec._raw[column] = value;
        };
        let existing: Model | null = null;
        try {
          existing = await collection.find(id);
        } catch {
          existing = null;
        }
        if (existing) {
          const existingRaw = (
            existing as unknown as { _raw: Record<string, unknown> }
          )._raw;
          const preserved: LocalValues = {};
          for (const col of keep)
            preserved[col] = (existingRaw[col] as LocalValues[string]) ?? null;
          const target = existing;
          prepared.push(
            target.prepareUpdate((rec) => {
              const r = rec as unknown as {
                _raw: Record<string, unknown>;
                _setRaw?: (column: string, value: unknown) => void;
              };
              for (const [col, val] of Object.entries({
                ...values,
                ...preserved,
              }))
                setRaw(r, col, val);
            }),
          );
        } else {
          prepared.push(
            collection.prepareCreate((rec) => {
              const r = rec as unknown as {
                _raw: Record<string, unknown>;
                _setRaw?: (column: string, value: unknown) => void;
              };
              r._raw.id = id;
              for (const [col, val] of Object.entries(values))
                setRaw(r, col, val);
            }),
          );
        }
        changed += 1;
      }
      for (const rawId of tableChanges.deleted ?? []) {
        const id = String(rawId);
        try {
          const existing = await collection.find(id);
          prepared.push(existing.prepareDestroyPermanently());
          changed += 1;
        } catch {
          /* already gone locally */
        }
      }
    }
    if (prepared.length > 0) await db.batch(...prepared);
  });
  return changed;
}

interface PendingRow {
  op: PendingOpModel;
  payload: Record<string, unknown>;
}

/** Groups outbox rows into the server's push request shape. Exported for tests. */
export function buildPush(rows: PendingRow[]): {
  request: PushRequest;
  attendanceGroups: Map<string, PendingRow[]>;
} {
  const sessions: NonNullable<PushRequest["sessions"]> = [];
  const attendanceRecords: NonNullable<PushRequest["attendanceRecords"]> = [];
  const visits: NonNullable<PushRequest["visits"]> = [];
  const visitUpdates: NonNullable<PushRequest["visitUpdates"]> = [];
  const visitDeletes: NonNullable<PushRequest["visitDeletes"]> = [];
  const pins: NonNullable<PushRequest["pins"]> = [];
  const contacts: NonNullable<PushRequest["contacts"]> = [];
  const relationships: NonNullable<PushRequest["relationships"]> = [];
  const attendanceGroups = new Map<string, PendingRow[]>();

  for (const row of rows) {
    const p = row.payload;
    switch (row.op.kind) {
      case "session":
        sessions.push(
          p as unknown as NonNullable<PushRequest["sessions"]>[number],
        );
        break;
      case "attendance": {
        const sessionId = String(p.sessionId ?? "");
        if (!sessionId) break;
        attendanceRecords.push({ sessionId, record: p.record as never });
        const group = attendanceGroups.get(sessionId) ?? [];
        group.push(row);
        attendanceGroups.set(sessionId, group);
        break;
      }
      case "visit":
        visits.push(p as unknown as NonNullable<PushRequest["visits"]>[number]);
        break;
      case "visit_update":
        visitUpdates.push(
          p as unknown as NonNullable<PushRequest["visitUpdates"]>[number],
        );
        break;
      case "visit_delete":
        visitDeletes.push(row.op.entityId);
        break;
      case "pin":
        pins.push(p as unknown as NonNullable<PushRequest["pins"]>[number]);
        break;
      case "contact":
        contacts.push(
          p as unknown as NonNullable<PushRequest["contacts"]>[number],
        );
        break;
      case "relationship":
        relationships.push(
          p as unknown as NonNullable<PushRequest["relationships"]>[number],
        );
        break;
      default:
        break;
    }
  }
  return {
    request: {
      sessions,
      attendanceRecords,
      visits,
      visitUpdates: visitUpdates.length > 0 ? visitUpdates : undefined,
      visitDeletes: visitDeletes.length > 0 ? visitDeletes : undefined,
      pins,
      contacts,
      relationships,
    },
    attendanceGroups,
  };
}

async function pushPending(
  db: Database,
  client: SyncApi,
): Promise<{
  results: ItemResult[];
  conflicts: number;
  rejected: number;
  accepted: number;
}> {
  const pending = await db
    .get<PendingOpModel>("pending_ops")
    .query(Q.where("status", "pending"), Q.sortBy("created_at", Q.asc))
    .fetch();
  if (pending.length === 0)
    return { results: [], conflicts: 0, rejected: 0, accepted: 0 };

  const rows: PendingRow[] = pending.map((op) => ({
    op,
    payload: JSON.parse(op.payload) as Record<string, unknown>,
  }));
  const { request, attendanceGroups } = buildPush(rows);
  const response = await client.syncPush(request);
  const results = response.results ?? [];

  // Result identity is (kind, id): sessions/visits by their UUID, attendance by sessionId, pins by buildingId,
  // contacts by their UUID, relationships by childId (server semantics).
  const decide = (kind: string, id: string): ItemResult | undefined =>
    results.find(
      (r) => r.kind === kind && String(r.id).toLowerCase() === id.toLowerCase(),
    );

  const opsToDelete: PendingOpModel[] = [];
  const opUpdates: Array<{
    op: PendingOpModel;
    status: "conflict" | "error";
    error: string;
  }> = [];
  const handled = new Set<string>();
  const clearedVisits = new Set<string>();
  const clearedSessions = new Set<string>();
  let accepted = 0;
  let conflicts = 0;
  let rejected = 0;

  await db.write(async () => {
    for (const { op, payload } of rows) {
      if (op.kind === "attendance") {
        const sessionId = String(payload.sessionId ?? "");
        if (!sessionId || handled.has(`attendance:${sessionId}`)) continue;
        handled.add(`attendance:${sessionId}`);
        const res = decide("attendance", sessionId);
        const group = attendanceGroups.get(sessionId) ?? [];
        if (!res) {
          rejected += 1;
          for (const g of group)
            opUpdates.push({ op: g.op, status: "error", error: "no_result" });
        } else if (res.status === "accepted") {
          accepted += group.length;
          opsToDelete.push(...group.map((g) => g.op));
          clearedSessions.add(sessionId);
        } else {
          if (res.status === "conflict") conflicts += 1;
          else rejected += 1;
          for (const g of group)
            opUpdates.push({
              op: g.op,
              status: res.status === "conflict" ? "conflict" : "error",
              error: res.message ?? res.status,
            });
        }
        continue;
      }
      const key = `${op.kind}:${op.entityId}`;
      if (handled.has(key)) {
        // Duplicate op for the same entity: the server treated it idempotently; resolve alongside the first.
        const res = decide(op.kind, op.entityId);
        if (res?.status === "accepted") opsToDelete.push(op);
        continue;
      }
      handled.add(key);
      const res = decide(op.kind, op.entityId);
      if (!res) {
        rejected += 1;
        opUpdates.push({ op, status: "error", error: "no_result" });
      } else if (res.status === "accepted") {
        accepted += 1;
        opsToDelete.push(op);
        if (op.kind === "visit" || op.kind === "visit_update")
          clearedVisits.add(op.entityId);
        else if (op.kind === "session") clearedSessions.add(op.entityId);
      } else {
        if (res.status === "conflict") conflicts += 1;
        else rejected += 1;
        opUpdates.push({
          op,
          status: res.status === "conflict" ? "conflict" : "error",
          error: res.message ?? res.status,
        });
      }
    }

    const batched: unknown[] = [];
    for (const id of clearedVisits) {
      try {
        const visit = await db.get<VisitModel>("visits").find(id);
        batched.push(
          visit.prepareUpdate((rec) => {
            rec.pending = false;
          }),
        );
      } catch {
        /* deleted locally or never stored */
      }
    }
    for (const id of clearedSessions) {
      try {
        const session = await db
          .get<AttendanceSessionModel>("attendance_sessions")
          .find(id);
        batched.push(
          session.prepareUpdate((rec) => {
            rec.pending = false;
          }),
        );
      } catch {
        /* deleted locally or never stored */
      }
    }
    for (const op of opsToDelete) batched.push(op.prepareDestroyPermanently());
    for (const { op, status, error } of opUpdates) {
      batched.push(
        op.prepareUpdate((rec) => {
          rec.status = status;
          rec.error = error.slice(0, 500);
          rec.attempts = (rec.attempts ?? 0) + 1;
        }),
      );
    }
    if (batched.length > 0) await db.batch(...(batched as never[]));
  });

  return { results, conflicts, rejected, accepted };
}

/**
 * One sync pass: push the outbox first (so offline attendance/visits/pins reach the server), then pull
 * everything newer than the stored cursor. Idempotent: safe to call from every trigger.
 */
export async function runSyncEngine(
  db: Database,
  schoolId: string,
  client: SyncApi = api,
  nowMs: number = Date.now(),
): Promise<SyncEngineResult> {
  const storedSchool = await getMeta(db, "school_id");
  let since = Number((await getMeta(db, "sync_timestamp")) ?? 0);
  if (!Number.isFinite(since) || since < 0) since = 0;
  if (storedSchool !== schoolId) {
    if (storedSchool) {
      // A different school was selected on this device: start from scratch but keep the outbox owned by this user.
      // (On the very first sync storedSchool is null, so any offline writes made before that first sync are kept.)
      await clearSyncedTables(db);
      since = 0;
      await setMeta(db, "sync_timestamp", "0");
    }
    await setMeta(db, "school_id", schoolId);
  }

  const pushed = await pushPending(db, client);
  const pull = await client.syncPull(since);
  const changed = await applyPull(db, pull);
  await setMeta(db, "sync_timestamp", String(Number(pull.timestamp ?? 0)));
  await setMeta(db, "last_sync_at", String(nowMs));
  return {
    results: pushed.results,
    conflicts: pushed.conflicts,
    rejected: pushed.rejected,
    accepted: pushed.accepted,
    reset: !!pull.reset,
    timestamp: Number(pull.timestamp ?? 0),
    changed,
  };
}

export interface QueueCounts {
  pendingOps: number;
  queuedPhotos: number;
  conflicts: number;
}

export async function readQueueCounts(
  db: Database = database,
): Promise<QueueCounts> {
  const [ops, photos] = await Promise.all([
    db.get<PendingOpModel>("pending_ops").query().fetch(),
    db.get<PhotoQueueModel>("photo_queue").query().fetch(),
  ]);
  return {
    pendingOps: ops.filter((o) => o.status === "pending").length,
    queuedPhotos: photos.filter(
      (p) => p.status === "pending" || p.status === "error",
    ).length,
    conflicts: ops.filter((o) => o.status === "conflict").length,
  };
}

/** A failed op can be retried by the user from Settings after resolving the cause. */
export async function retryFailedOps(db: Database = database): Promise<void> {
  await db.write(async () => {
    const failed = await db
      .get<PendingOpModel>("pending_ops")
      .query(Q.where("status", Q.oneOf(["error", "conflict"])))
      .fetch();
    await db.batch(
      ...failed.map((op) =>
        op.prepareUpdate((rec) => {
          rec.status = "pending";
          rec.error = "";
        }),
      ),
    );
  });
}

/** Drops the outbox: used by Settings "clear local data" / tests. */
export async function clearQueue(db: Database = database): Promise<void> {
  await db.write(async () => {
    const ops = await db.get<PendingOpModel>("pending_ops").query().fetch();
    const photos = await db.get<PhotoQueueModel>("photo_queue").query().fetch();
    await db.batch(
      ...ops.map((o) => o.prepareDestroyPermanently()),
      ...photos.map((p) => p.prepareDestroyPermanently()),
    );
  });
}
