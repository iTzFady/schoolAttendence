import { Database, Q } from "@nozbe/watermelondb";
import { localDateString, newId } from "../ids";
import { database } from "./index";
import {
  AttendanceRecordModel,
  AttendanceSessionModel,
  BuildingModel,
  LocationPhotoModel,
  PendingOpModel,
  PhotoQueueModel,
  RelationshipModel,
  VisitChildModel,
  VisitModel,
} from "./models";
import { findSession } from "./queries";
import type { components } from "../api/schema";

type S = components["schemas"];
export type AttendanceStatus = S["AttendanceStatus"];
export type SessionType = S["SessionType"];
export type VisitOutcome = S["VisitOutcome"];
export type ContactChannel = S["ContactChannel"];
export type RelationType = S["RelationType"];
export type PhotoKind = S["PhotoKind"];

/**
 * Local-first mutation helpers. Every write lands in WatermelonDB immediately (screens stay fully
 * offline) and appends an outbox row (`pending_ops`) or upload row (`photo_queue`) that the sync
 * triggers pick up. Nothing here talks to the network.
 */

async function enqueueOp(
  db: Database,
  kind: string,
  entityId: string,
  payload: unknown,
): Promise<string> {
  const row = await db.get<PendingOpModel>("pending_ops").create((rec) => {
    rec.kind = kind;
    rec.entityId = entityId;
    rec.payload = JSON.stringify(payload);
    rec.status = "pending";
    rec.attempts = 0;
    rec.createdAt = Date.now();
  });
  return row.id;
}

// ----- attendance -------------------------------------------------------------

export interface AttendanceMark {
  childId: string;
  status: AttendanceStatus;
  reason?: string | null;
  note?: string | null;
  /** Epoch ms; defaults to now. Older marks never overwrite newer ones locally (mirrors the server rule). */
  markedAt?: number;
}

export interface SaveAttendanceInput {
  classId: string;
  /** YYYY-MM-DD local date; defaults to today. */
  date?: string;
  title?: string | null;
  type?: SessionType;
  records: AttendanceMark[];
}

/**
 * Saves an attendance sheet locally and queues the session (first time only) plus every mark.
 * Returns the session id so the caller can open the attendance sheet.
 */
export async function saveAttendance(
  input: SaveAttendanceInput,
  db: Database = database,
): Promise<string> {
  const date = input.date ?? localDateString();
  const type = input.type ?? "Regular";
  const title = input.title ?? null;
  let sessionId = "";
  let sessionIsNew = false;

  await db.write(async () => {
    let session = await findSession(input.classId, date, type, db);
    if (!session) {
      sessionId = newId();
      sessionIsNew = true;
      const sid = sessionId;
      session = await db
        .get<AttendanceSessionModel>("attendance_sessions")
        .create((rec) => {
          rec._raw.id = sid;
          rec.classId = input.classId;
          rec.sessionDate = date;
          rec.title = title ?? "";
          rec.sessionType = type;
          rec.isCounted = type === "Regular";
          rec.closedAt = undefined;
          rec.pending = true;
        });
    } else {
      sessionId = session.id;
      if (session.closedAt) throw new Error("session_closed");
    }

    if (sessionIsNew) {
      await enqueueOp(db, "session", sessionId, {
        id: sessionId,
        classId: input.classId,
        date,
        title,
        type,
        isCounted: type === "Regular",
      });
    }

    const existing = await db
      .get<AttendanceRecordModel>("attendance_records")
      .query(Q.where("session_id", sessionId))
      .fetch();
    const byChild = new Map(existing.map((r) => [r.childId, r]));

    for (const mark of input.records) {
      const markedAt = mark.markedAt ?? Date.now();
      const current = byChild.get(mark.childId);
      // Latest marked_at wins: a stale offline mark (e.g. from an older queue) never clobbers a newer one.
      if (current && (current.markedAt ?? 0) > markedAt) continue;
      let recordId: string;
      if (current) {
        recordId = current.id;
        await current.update((rec) => {
          rec.status = mark.status;
          rec.reason = mark.reason ?? "";
          rec.note = mark.note ?? "";
          rec.markedAt = markedAt;
        });
      } else {
        recordId = newId();
        const rid = recordId;
        const created = await db
          .get<AttendanceRecordModel>("attendance_records")
          .create((rec) => {
            rec._raw.id = rid;
            rec.sessionId = sessionId;
            rec.childId = mark.childId;
            rec.status = mark.status;
            rec.reason = mark.reason ?? "";
            rec.note = mark.note ?? "";
            rec.markedAt = markedAt;
          });
        byChild.set(mark.childId, created);
      }
      await enqueueOp(db, "attendance", recordId, {
        sessionId,
        record: {
          id: recordId,
          childId: mark.childId,
          status: mark.status,
          reason: mark.reason ?? null,
          note: mark.note ?? null,
          markedAt: new Date(markedAt).toISOString(),
        },
      });
    }
  });

  return sessionId;
}

// ----- visits -----------------------------------------------------------------

export interface RecordVisitInput {
  householdId: string;
  childIds: string[];
  outcome: VisitOutcome;
  notes?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  visitedAt?: number;
  siblings?: Array<{
    childId: string;
    sameHome: boolean;
    relation?: RelationType;
  }>;
  visitedBy?: string;
}

export async function recordVisitOffline(
  input: RecordVisitInput,
  db: Database = database,
): Promise<string> {
  const visitId = newId();
  const visitedAt = input.visitedAt ?? Date.now();
  await db.write(async () => {
    await db.get<VisitModel>("visits").create((rec) => {
      rec._raw.id = visitId;
      rec.householdId = input.householdId;
      rec.visitedBy = input.visitedBy ?? "";
      rec.visitedAt = visitedAt;
      rec.outcome = input.outcome;
      rec.notes = input.notes ?? "";
      rec.pending = true;
    });
    for (const childId of input.childIds) {
      const id = newId();
      await db.get<VisitChildModel>("visit_children").create((rec) => {
        rec._raw.id = id;
        rec.visitId = visitId;
        rec.childId = childId;
        rec.addedDuringVisit = false;
      });
    }
    await enqueueOp(db, "visit", visitId, {
      id: visitId,
      householdId: input.householdId,
      childIds: input.childIds,
      siblings: input.siblings ?? [],
      outcome: input.outcome,
      notes: input.notes ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      accuracyM: input.accuracyM ?? null,
      visitedAt: new Date(visitedAt).toISOString(),
    });
  });
  return visitId;
}

export interface EditVisitInput {
  outcome: VisitOutcome;
  notes?: string | null;
}

/**
 * Edits a visit locally. A still-queued visit keeps its create payload updated (so it uploads once
 * with the latest values), while a synced visit queues a coalesced `visit_update` op.
 */
export async function editVisitOffline(
  visitId: string,
  input: EditVisitInput,
  db: Database = database,
): Promise<void> {
  await db.write(async () => {
    const visits = db.get<VisitModel>("visits");
    let visit: VisitModel;
    try {
      visit = await visits.find(visitId);
    } catch {
      throw new Error("visit_not_found");
    }
    const notes = input.notes ?? null;
    const entityOps = await db
      .get<PendingOpModel>("pending_ops")
      .query(Q.where("entity_id", visitId))
      .fetch();
    const createOp = entityOps.find((op) => op.kind === "visit");
    const updateOp = entityOps.find(
      (op) => op.kind === "visit_update" && op.status === "pending",
    );
    if (createOp) {
      const payload = JSON.parse(createOp.payload) as Record<string, unknown>;
      payload.outcome = input.outcome;
      payload.notes = notes;
      await createOp.update((rec) => {
        rec.payload = JSON.stringify(payload);
        if (rec.status !== "pending") {
          rec.status = "pending";
          rec.error = "";
        }
      });
    } else if (updateOp) {
      const payload = JSON.parse(updateOp.payload) as Record<string, unknown>;
      payload.outcome = input.outcome;
      payload.notes = notes;
      await updateOp.update((rec) => {
        rec.payload = JSON.stringify(payload);
      });
    } else {
      await enqueueOp(db, "visit_update", visitId, {
        id: visitId,
        outcome: input.outcome,
        notes,
        visitedAt: new Date(visit.visitedAt).toISOString(),
      });
    }
    await visit.update((rec) => {
      rec.outcome = input.outcome;
      rec.notes = notes ?? "";
    });
  });
}

/**
 * Deletes a visit locally and queues the server delete. If the visit was never uploaded, its pending
 * create op is simply cancelled. Any queued update for the visit is dropped as well.
 */
export async function deleteVisitOffline(
  visitId: string,
  db: Database = database,
): Promise<void> {
  await db.write(async () => {
    const visits = db.get<VisitModel>("visits");
    let visit: VisitModel | null = null;
    try {
      visit = await visits.find(visitId);
    } catch {
      visit = null;
    }
    if (!visit) return;
    const entityOps = await db
      .get<PendingOpModel>("pending_ops")
      .query(Q.where("entity_id", visitId))
      .fetch();
    const visitOps = entityOps.filter((op) =>
      ["visit", "visit_update", "visit_delete"].includes(op.kind),
    );
    const pendingCreate = visitOps.some((op) => op.kind === "visit");
    const links = await db
      .get<VisitChildModel>("visit_children")
      .query(Q.where("visit_id", visitId))
      .fetch();
    const batch: unknown[] = [
      ...links.map((l) => l.prepareDestroyPermanently()),
      visit.prepareDestroyPermanently(),
      ...visitOps.map((op) => op.prepareDestroyPermanently()),
    ];
    if (!pendingCreate) {
      await enqueueOp(db, "visit_delete", visitId, { id: visitId });
    }
    await db.batch(...(batch as never[]));
  });
}

// ----- pins -------------------------------------------------------------------

export interface PinInput {
  buildingId: string;
  lat: number;
  lng: number;
  accuracyM?: number | null;
  capturedAt?: number;
}

/**
 * Pins a building locally and queues the pin for sync/push. The server only accepts this without
 * `force` when the new point is within 100 m of the existing one (or there was no pin); a >100 m move
 * must go through the explicit confirmation screen (online, forced) instead of the outbox.
 */
export async function pinBuildingOffline(
  input: PinInput,
  db: Database = database,
): Promise<void> {
  const capturedAt = input.capturedAt ?? Date.now();
  await db.write(async () => {
    try {
      const building = await db
        .get<BuildingModel>("buildings")
        .find(input.buildingId);
      await building.update((rec) => {
        rec.lat = input.lat;
        rec.lng = input.lng;
        rec.locationSource = "VisitCaptured";
        rec.locationCapturedAt = capturedAt;
      });
    } catch {
      /* building may not be synced locally yet; the pin op still carries the id */
    }
    await enqueueOp(db, "pin", input.buildingId, {
      buildingId: input.buildingId,
      lat: input.lat,
      lng: input.lng,
      accuracyM: input.accuracyM ?? null,
      capturedAt: new Date(capturedAt).toISOString(),
    });
  });
}

// ----- contacts & relatives ---------------------------------------------------

export interface LogContactInput {
  childId: string;
  guardianId?: string | null;
  channel: ContactChannel;
  occurredAt?: number;
  note?: string | null;
}

export async function logContactOffline(
  input: LogContactInput,
  db: Database = database,
): Promise<string> {
  const id = newId();
  const occurredAt = input.occurredAt ?? Date.now();
  await db.write(async () => {
    await enqueueOp(db, "contact", id, {
      id,
      childId: input.childId,
      guardianId: input.guardianId ?? null,
      channel: input.channel,
      occurredAt: new Date(occurredAt).toISOString(),
      note: input.note ?? null,
    });
  });
  return id;
}

export interface LinkRelativeInput {
  childId: string;
  relatedChildId: string;
  type: RelationType;
}

export async function linkRelativeOffline(
  input: LinkRelativeInput,
  db: Database = database,
): Promise<string> {
  const id = newId();
  await db.write(async () => {
    const existing = await db
      .get<RelationshipModel>("relationships")
      .query()
      .fetch();
    const already = existing.some(
      (r) =>
        r.relationType === input.type &&
        ((r.childId === input.childId &&
          r.relatedChildId === input.relatedChildId) ||
          (r.childId === input.relatedChildId &&
            r.relatedChildId === input.childId)),
    );
    if (!already) {
      await db.get<RelationshipModel>("relationships").create((rec) => {
        rec._raw.id = id;
        rec.childId = input.childId;
        rec.relatedChildId = input.relatedChildId;
        rec.relationType = input.type;
      });
    }
    await enqueueOp(db, "relationship", input.childId, {
      childId: input.childId,
      relatedChildId: input.relatedChildId,
      type: input.type,
    });
  });
  return id;
}

// ----- building photos --------------------------------------------------------

export interface EnqueuePhotoInput {
  buildingId: string;
  householdId?: string | null;
  localUri: string;
  contentType?: string;
  kind?: PhotoKind;
  caption?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/**
 * Queues a camera/gallery photo for upload. The local row (location_photos) shows the image immediately
 * from its local URI; the queue processor uploads it when a connection is available and then swaps in
 * the signed remote URL. Returns the local photo id.
 */
export async function enqueueBuildingPhoto(
  input: EnqueuePhotoInput,
  db: Database = database,
): Promise<string> {
  const photoId = newId();
  const now = Date.now();
  const kind = input.kind ?? "BuildingFront";
  await db.write(async () => {
    await db.get<LocationPhotoModel>("location_photos").create((rec) => {
      rec._raw.id = photoId;
      rec.buildingId = input.buildingId;
      rec.householdId = input.householdId ?? "";
      rec.photoKey = "";
      rec.kind = kind;
      rec.caption = input.caption ?? "";
      rec.takenAt = now;
      rec.sortOrder = 0;
      rec.localUri = input.localUri;
      rec.remoteUrl = "";
      rec.pending = true;
    });
    await db.get<PhotoQueueModel>("photo_queue").create((rec) => {
      rec.kind = "building";
      rec.entityId = photoId;
      rec.buildingId = input.buildingId;
      rec.localUri = input.localUri;
      rec.contentType = input.contentType ?? "image/jpeg";
      rec.caption = input.caption ?? "";
      rec.photoKind = kind;
      rec.lat = input.lat ?? undefined;
      rec.lng = input.lng ?? undefined;
      rec.status = "pending";
      rec.attempts = 0;
      rec.createdAt = now;
    });
  });
  return photoId;
}

/** Marks a failed queue item for manual retry (Settings → retry). */
export async function retryPhotoQueue(db: Database = database): Promise<void> {
  await db.write(async () => {
    const failed = await db
      .get<PhotoQueueModel>("photo_queue")
      .query(Q.where("status", "error"))
      .fetch();
    await db.batch(
      ...failed.map((item) =>
        item.prepareUpdate((rec) => {
          rec.status = "pending";
          rec.attempts = 0;
          rec.error = "";
        }),
      ),
    );
  });
}
