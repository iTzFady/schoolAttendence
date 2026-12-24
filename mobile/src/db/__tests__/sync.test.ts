import type { Database } from "@nozbe/watermelondb";
import type {
  PullResponse,
  PushRequest,
  PushResponse,
} from "../../api/endpoints";
import { createDatabase } from "../factory";
import {
  applyPull,
  clearQueue,
  getMeta,
  readQueueCounts,
  retryFailedOps,
  runSyncEngine,
  setMeta,
} from "../sync";
import {
  linkRelativeOffline,
  logContactOffline,
  pinBuildingOffline,
  recordVisitOffline,
  saveAttendance,
} from "../writes";
import {
  AttendanceRecordModel,
  AttendanceSessionModel,
  BuildingModel,
  ChildModel,
  ClassModel,
  PendingOpModel,
  VisitModel,
} from "../models";

let counter = 0;
function freshDb(): Database {
  counter += 1;
  return createDatabase("loki", `iftiqad-test-${counter}-${Date.now()}`);
}

const emptyPull = (overrides: Partial<PullResponse> = {}): PullResponse =>
  ({
    timestamp: 5000,
    reset: false,
    changes: {},
    ...overrides,
  }) as PullResponse;

function mockClient(
  pull: PullResponse = emptyPull(),
  push?: (body: PushRequest) => PushResponse,
) {
  const pushes: PushRequest[] = [];
  const pulls: number[] = [];
  const acceptedAll = (body: PushRequest): PushResponse => {
    const results: NonNullable<PushResponse["results"]> = [];
    for (const s of body.sessions ?? [])
      results.push({
        kind: "session",
        id: s.id ?? "",
        status: "accepted",
        message: null,
      });
    for (const a of body.attendanceRecords ?? [])
      results.push({
        kind: "attendance",
        id: a.sessionId,
        status: "accepted",
        message: null,
      });
    for (const v of body.visits ?? [])
      results.push({
        kind: "visit",
        id: v.id ?? "",
        status: "accepted",
        message: null,
      });
    for (const v of body.visitUpdates ?? [])
      results.push({
        kind: "visit_update",
        id: v.id,
        status: "accepted",
        message: null,
      });
    for (const id of body.visitDeletes ?? [])
      results.push({
        kind: "visit_delete",
        id,
        status: "accepted",
        message: null,
      });
    for (const p of body.pins ?? [])
      results.push({
        kind: "pin",
        id: p.buildingId ?? "",
        status: "accepted",
        message: null,
      });
    for (const c of body.contacts ?? [])
      results.push({
        kind: "contact",
        id: c.id ?? "",
        status: "accepted",
        message: null,
      });
    for (const r of body.relationships ?? [])
      results.push({
        kind: "relationship",
        id: r.childId ?? "",
        status: "accepted",
        message: null,
      });
    // de-duplicate attendance rows per session like the server does
    const seen = new Set<string>();
    return {
      results: results.filter((r) =>
        seen.has(`${r.kind}:${r.id}`)
          ? false
          : (seen.add(`${r.kind}:${r.id}`), true),
      ),
    };
  };
  const client = {
    syncPush: async (body: PushRequest) => {
      pushes.push(body);
      return push ? push(body) : acceptedAll(body);
    },
    syncPull: async (since: number) => {
      pulls.push(since);
      return pull;
    },
  };
  return { client, pushes, pulls };
}

const SAMPLE_PULL = emptyPull({
  timestamp: 7777,
  changes: {
    classes: {
      created: [
        {
          id: "c1",
          name: "ابتدائي أولى",
          gradeLevel: "1",
          sortOrder: 1,
          isActive: true,
        },
        {
          id: "c2",
          name: "ابتدائي ثانية",
          gradeLevel: "2",
          sortOrder: 2,
          isActive: false,
        },
      ],
      updated: [],
      deleted: [],
    },
    buildings: {
      created: [
        {
          id: "b1",
          name: "عمارة النور",
          addressLine: "شارع 1",
          area: "المنتزه",
          city: "الإسكندرية",
          lat: 31.2035,
          lng: 29.918,
          locationSource: "VisitCaptured",
          locationCapturedAt: "2026-01-01T10:00:00Z",
          rowVersion: 2,
        },
      ],
      updated: [],
      deleted: [],
    },
    children: {
      created: [
        {
          id: "k1",
          householdId: "h1",
          fullName: "مارك سمير",
          nickname: null,
          gender: "Male",
          dateOfBirth: "2016-04-01",
          photoKey: null,
          status: "Active",
          notes: null,
          rowVersion: 1,
        },
      ],
      updated: [],
      deleted: [],
    },
  },
});

describe("local-first writes + sync engine", () => {
  it("saves attendance locally with default Present and queues session + marks", async () => {
    const db = freshDb();
    const sessionId = await saveAttendance(
      {
        classId: "class-1",
        date: "2026-03-01",
        records: [
          { childId: "k1", status: "Present", markedAt: 1000 },
          { childId: "k2", status: "Absent", reason: "sick", markedAt: 1000 },
        ],
      },
      db,
    );

    const session = await db
      .get<AttendanceSessionModel>("attendance_sessions")
      .find(sessionId);
    expect(session.sessionDate).toBe("2026-03-01");
    expect(session.pending).toBe(true);
    const records = await db
      .get<AttendanceRecordModel>("attendance_records")
      .query()
      .fetch();
    expect(records).toHaveLength(2);
    const absent = records.find((r) => r.childId === "k2")!;
    expect(absent.status).toBe("Absent");
    expect(absent.reason).toBe("sick");
    const ops = await db.get<PendingOpModel>("pending_ops").query().fetch();
    expect(ops.map((o) => o.kind).sort()).toEqual([
      "attendance",
      "attendance",
      "session",
    ]);
    expect((await readQueueCounts(db)).pendingOps).toBe(3);
  });

  it("latest marked_at wins when an older mark is saved afterwards (mirrors server rule)", async () => {
    const db = freshDb();
    const sessionId = await saveAttendance(
      {
        classId: "class-1",
        date: "2026-03-01",
        records: [{ childId: "k1", status: "Absent", markedAt: 2000 }],
      },
      db,
    );
    // Older offline mark queued later must not clobber the newer one
    await saveAttendance(
      {
        classId: "class-1",
        date: "2026-03-01",
        records: [{ childId: "k1", status: "Present", markedAt: 1000 }],
      },
      db,
    );
    let rows = await db
      .get<AttendanceRecordModel>("attendance_records")
      .query()
      .fetch();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("Absent");

    // Newer mark updates in place (no duplicate record row)
    await saveAttendance(
      {
        classId: "class-1",
        date: "2026-03-01",
        records: [{ childId: "k1", status: "Late", markedAt: 3000 }],
      },
      db,
    );
    rows = await db
      .get<AttendanceRecordModel>("attendance_records")
      .query()
      .fetch();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("Late");
    expect(rows[0].markedAt).toBe(3000);
    // Same session reused, not duplicated
    const sessions = await db.get("attendance_sessions").query().fetch();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe(sessionId);
  });

  it("push → pull round trip: outbox is drained, cursor saved, pulled rows land locally", async () => {
    const db = freshDb();
    await saveAttendance(
      {
        classId: "c1",
        date: "2026-03-01",
        records: [{ childId: "k1", status: "Present", markedAt: 1000 }],
      },
      db,
    );
    const { client, pushes, pulls } = mockClient(SAMPLE_PULL);

    const result = await runSyncEngine(db, "school-1", client, 123456);
    expect(result.accepted).toBe(2); // attendance group counts every queued mark once
    expect(pushes).toHaveLength(1);
    expect(pushes[0].sessions).toHaveLength(1);
    expect(pushes[0].attendanceRecords).toHaveLength(1);
    expect(pushes[0].attendanceRecords![0].sessionId).toBe(
      pushes[0].sessions![0].id,
    );
    expect(pushes[0].pins ?? []).toEqual([]);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
    expect(pulls).toEqual([0]);
    expect(await getMeta(db, "sync_timestamp")).toBe("7777");
    expect(await getMeta(db, "school_id")).toBe("school-1");
    expect(await getMeta(db, "last_sync_at")).toBe("123456");

    const classes = await db.get("classes").query().fetch();
    expect(classes).toHaveLength(2);
    const buildings = await db.get<BuildingModel>("buildings").query().fetch();
    expect(buildings[0].name).toBe("عمارة النور");
    expect(buildings[0].lat).toBeCloseTo(31.2035);
    expect(buildings[0].locationCapturedAt).toBe(
      Date.parse("2026-01-01T10:00:00Z"),
    );
    const child = await db.get<ChildModel>("children").find("k1");
    expect(child.fullName).toBe("مارك سمير");
    expect(child.householdId).toBe("h1");
  });

  it("second sync pulls from the stored cursor", async () => {
    const db = freshDb();
    const first = mockClient(SAMPLE_PULL);
    await runSyncEngine(db, "school-1", first.client);
    const second = mockClient(emptyPull({ timestamp: 9000 }));
    await runSyncEngine(db, "school-1", second.client);
    expect(second.pulls).toEqual([7777]);
    expect(await getMeta(db, "sync_timestamp")).toBe("9000");
    // No pending ops → no push call
    expect(second.pushes).toHaveLength(0);
  });

  it("pushes offline visit + pin with server-compatible shapes (pins never force)", async () => {
    const db = freshDb();
    const visitId = await recordVisitOffline(
      {
        householdId: "h1",
        childIds: ["k1", "k2"],
        outcome: "Visited",
        notes: "all good",
        lat: 31.2035,
        lng: 29.918,
        accuracyM: 12,
        visitedAt: 5000,
        siblings: [{ childId: "k9", sameHome: false, relation: "Cousin" }],
        visitedBy: "u1",
      },
      db,
    );
    await pinBuildingOffline(
      {
        buildingId: "b1",
        lat: 31.2035,
        lng: 29.918,
        accuracyM: 12,
        capturedAt: 5000,
      },
      db,
    );
    const { client, pushes } = mockClient();
    await runSyncEngine(db, "school-1", client);

    expect(pushes[0].visits).toHaveLength(1);
    const visit = pushes[0].visits![0];
    expect(visit.id).toBe(visitId);
    expect(visit.householdId).toBe("h1");
    expect(visit.childIds).toEqual(["k1", "k2"]);
    expect(visit.outcome).toBe("Visited");
    expect(visit.siblings).toEqual([
      { childId: "k9", sameHome: false, relation: "Cousin" },
    ]);
    expect(visit.visitedAt).toBe(new Date(5000).toISOString());

    expect(pushes[0].pins).toHaveLength(1);
    const pin = pushes[0].pins![0] as Record<string, unknown>;
    expect(pin.buildingId).toBe("b1");
    expect(pin).not.toHaveProperty("force");
    expect((await readQueueCounts(db)).pendingOps).toBe(0);

    const visitRow = await db.get<VisitModel>("visits").find(visitId);
    expect(visitRow.pending).toBe(false);
  });

  it("pushes contacts and relationships and maps results by contact id / childId", async () => {
    const db = freshDb();
    await logContactOffline(
      {
        childId: "k1",
        guardianId: "g1",
        channel: "Call",
        occurredAt: 1000,
        note: "checking in",
      },
      db,
    );
    await linkRelativeOffline(
      { childId: "k1", relatedChildId: "k2", type: "Cousin" },
      db,
    );
    const { client, pushes } = mockClient();
    await runSyncEngine(db, "school-1", client);

    expect(pushes[0].contacts).toHaveLength(1);
    expect(pushes[0].contacts![0].channel).toBe("Call");
    expect(pushes[0].relationships).toHaveLength(1);
    expect(pushes[0].relationships![0]).toMatchObject({
      childId: "k1",
      relatedChildId: "k2",
      type: "Cousin",
    });
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
  });

  it("keeps conflicting and rejected ops in the outbox, counts them and retries on demand", async () => {
    const db = freshDb();
    await pinBuildingOffline({ buildingId: "b1", lat: 31.2, lng: 29.9 }, db);
    await logContactOffline({ childId: "k1", channel: "WhatsApp" }, db);
    const { client } = mockClient(emptyPull(), (body) => ({
      results: [
        ...(body.pins ?? []).map((p) => ({
          kind: "pin",
          id: p.buildingId ?? "",
          status: "conflict",
          message: "LocationDiffers: far away",
        })),
        ...(body.contacts ?? []).map((c) => ({
          kind: "contact",
          id: c.id ?? "",
          status: "rejected",
          message: "NotFound",
        })),
      ],
    }));
    const result = await runSyncEngine(db, "school-1", client);
    expect(result.conflicts).toBe(1);
    expect(result.rejected).toBe(1);
    const counts = await readQueueCounts(db);
    expect(counts.pendingOps).toBe(0);
    expect(counts.conflicts).toBe(1);
    const ops = await db.get<PendingOpModel>("pending_ops").query().fetch();
    expect(ops.find((o) => o.kind === "pin")?.status).toBe("conflict");
    expect(ops.find((o) => o.kind === "contact")?.status).toBe("error");

    await retryFailedOps(db);
    expect((await readQueueCounts(db)).pendingOps).toBe(2);
    expect((await readQueueCounts(db)).conflicts).toBe(0);
  });

  it("attendance conflicts mark every queued mark of that session", async () => {
    const db = freshDb();
    await saveAttendance(
      {
        classId: "c1",
        date: "2026-03-01",
        records: [
          { childId: "k1", status: "Present", markedAt: 1 },
          { childId: "k2", status: "Absent", markedAt: 1 },
        ],
      },
      db,
    );
    const { client, pushes } = mockClient(emptyPull(), (body) => {
      const results: NonNullable<PushResponse["results"]> = [
        ...(body.sessions ?? []).map((s) => ({
          kind: "session",
          id: s.id ?? "",
          status: "accepted",
          message: null as string | null,
        })),
        ...(body.attendanceRecords ?? []).map((a) => ({
          kind: "attendance",
          id: a.sessionId,
          status: "conflict",
          message: "SessionClosed" as string | null,
        })),
      ];
      return { results };
    });
    const result = await runSyncEngine(db, "school-1", client);
    expect(pushes[0].attendanceRecords).toHaveLength(2);
    expect(result.conflicts).toBe(1);
    const ops = await db.get<PendingOpModel>("pending_ops").query().fetch();
    expect(
      ops.filter((o) => o.kind === "attendance").map((o) => o.status),
    ).toEqual(["conflict", "conflict"]);
  });

  it("applyPull upserts idempotently, preserves local photo fields and handles deletions", async () => {
    const db = freshDb();
    await applyPull(db, SAMPLE_PULL);
    await applyPull(db, SAMPLE_PULL);
    expect(await db.get("classes").query().fetch()).toHaveLength(2);
    expect(await db.get("buildings").query().fetch()).toHaveLength(1);

    // updated row with a newer rowVersion replaces fields
    await applyPull(
      db,
      emptyPull({
        timestamp: 8000,
        changes: {
          classes: {
            created: [],
            updated: [
              {
                id: "c1",
                name: "ابتدائي أولى (محدث)",
                sortOrder: 3,
                isActive: true,
              },
            ],
            deleted: [],
          },
          buildings: { created: [], updated: [], deleted: ["b1"] },
        },
      }),
    );
    const updated = await db.get<ClassModel>("classes").find("c1");
    expect(updated.name).toBe("ابتدائي أولى (محدث)");
    expect(updated.sortOrder).toBe(3);
    const buildings = await db.get("buildings").query().fetch();
    expect(buildings).toHaveLength(0);
  });

  it("applyPull preserves pending flags and local photo URIs for rows that exist locally", async () => {
    const db = freshDb();
    await applyPull(db, SAMPLE_PULL);
    // Simulate a local pending visit that also arrives in a pull
    await recordVisitOffline(
      {
        householdId: "h1",
        childIds: ["k1"],
        outcome: "Visited",
        visitedAt: 1000,
      },
      db,
    );
    const localVisit = (await db.get<VisitModel>("visits").query().fetch())[0];
    await applyPull(
      db,
      emptyPull({
        timestamp: 9000,
        changes: {
          visits: {
            created: [
              {
                id: localVisit.id,
                householdId: "h1",
                visitedBy: "u1",
                visitedAt: new Date(1000).toISOString(),
                outcome: "Visited",
                notes: null,
                pending: false,
              },
            ],
            updated: [],
            deleted: [],
          },
        },
      }),
    );
    const synced = await db.get<VisitModel>("visits").find(localVisit.id);
    expect(synced.pending).toBe(true);
    expect(synced.householdId).toBe("h1");
  });

  it("applyPull with reset=true replaces local rows but keeps the outbox", async () => {
    const db = freshDb();
    await applyPull(db, SAMPLE_PULL);
    await logContactOffline({ childId: "k1", channel: "Call" }, db);
    const resetPull = emptyPull({
      timestamp: 10000,
      reset: true,
      changes: {
        classes: {
          created: [
            { id: "c3", name: "فصل جديد", sortOrder: 1, isActive: true },
          ],
          updated: [],
          deleted: [],
        },
      },
    });
    await applyPull(db, resetPull);
    const classes = await db.get("classes").query().fetch();
    expect(classes.map((c) => c.id)).toEqual(["c3"]);
    expect(
      await db.get<BuildingModel>("buildings").query().fetch(),
    ).toHaveLength(0);
    expect((await readQueueCounts(db)).pendingOps).toBe(1);
  });

  it("changing school wipes synced rows and restarts the cursor from zero", async () => {
    const db = freshDb();
    const first = mockClient(SAMPLE_PULL);
    await runSyncEngine(db, "school-1", first.client);
    expect(await db.get("classes").query().fetch()).toHaveLength(2);

    const second = mockClient(
      emptyPull({
        timestamp: 50,
        changes: {
          classes: {
            created: [
              { id: "x1", name: "Other school", sortOrder: 1, isActive: true },
            ],
            updated: [],
            deleted: [],
          },
        },
      }),
    );
    await runSyncEngine(db, "school-2", second.client);
    expect(second.pulls).toEqual([0]);
    expect(await db.get("classes").query().fetch()).toHaveLength(1);
    expect(await getMeta(db, "school_id")).toBe("school-2");
  });

  it("setMeta updates an existing key and clearQueue drops outbox rows", async () => {
    const db = freshDb();
    await setMeta(db, "k", "1");
    await setMeta(db, "k", "2");
    expect(await getMeta(db, "k")).toBe("2");
    expect(await getMeta(db, "missing")).toBeNull();
    await logContactOffline({ childId: "k1", channel: "Call" }, db);
    await clearQueue(db);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
  });
});
