import type { Database } from "@nozbe/watermelondb";
import type {
  PullResponse,
  PushRequest,
  PushResponse,
} from "../../api/endpoints";
import { createDatabase } from "../factory";
import { runSyncEngine, readQueueCounts } from "../sync";
import {
  deleteVisitOffline,
  editVisitOffline,
  recordVisitOffline,
} from "../writes";
import { VisitChildModel, VisitModel } from "../models";

let counter = 0;
function freshDb(): Database {
  counter += 1;
  return createDatabase("loki", `iftiqad-visit-test-${counter}-${Date.now()}`);
}

function mockClient() {
  const pushes: PushRequest[] = [];
  const pull: PullResponse = {
    timestamp: 5000,
    reset: false,
    changes: {},
  } as PullResponse;
  const syncPush = (body: PushRequest): Promise<PushResponse> => {
    pushes.push(body);
    const results: NonNullable<PushResponse["results"]> = [];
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
    return Promise.resolve({ results });
  };
  const client = {
    syncPull: () => Promise.resolve(pull),
    syncPush,
  };
  return { client, pushes };
}

const baseVisit = {
  householdId: "h1",
  childIds: ["k1", "k2"],
  outcome: "Visited" as const,
  notes: "first",
  visitedAt: 5000,
};

describe("offline visit edit & delete", () => {
  it("coalesces edits on a still-pending visit into the queued create", async () => {
    const db = freshDb();
    const visitId = await recordVisitOffline(baseVisit, db);
    await editVisitOffline(
      visitId,
      { outcome: "NotHome", notes: "nobody answered" },
      db,
    );
    const local = await db.get<VisitModel>("visits").find(visitId);
    expect(local.outcome).toBe("NotHome");
    expect(local.notes).toBe("nobody answered");

    const { client, pushes } = mockClient();
    await runSyncEngine(db, "school-1", client);
    expect(pushes).toHaveLength(1);
    expect(pushes[0].visits).toHaveLength(1);
    expect(pushes[0].visits?.[0].outcome).toBe("NotHome");
    expect(pushes[0].visits?.[0].notes).toBe("nobody answered");
    expect(pushes[0].visitUpdates ?? []).toHaveLength(0);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
  });

  it("queues a visit_update for synced visits and coalesces repeated edits", async () => {
    const db = freshDb();
    const visitId = await recordVisitOffline(baseVisit, db);
    const first = mockClient();
    await runSyncEngine(db, "school-1", first.client);

    await editVisitOffline(
      visitId,
      { outcome: "Phoned", notes: "call one" },
      db,
    );
    await editVisitOffline(
      visitId,
      { outcome: "Refused", notes: "call two" },
      db,
    );
    expect((await readQueueCounts(db)).pendingOps).toBe(1);
    const local = await db.get<VisitModel>("visits").find(visitId);
    expect(local.outcome).toBe("Refused");
    expect(local.notes).toBe("call two");

    const second = mockClient();
    await runSyncEngine(db, "school-1", second.client);
    expect(second.pushes).toHaveLength(1);
    expect(second.pushes[0].visits ?? []).toHaveLength(0);
    expect(second.pushes[0].visitUpdates).toEqual([
      {
        id: visitId,
        outcome: "Refused",
        notes: "call two",
        visitedAt: new Date(5000).toISOString(),
      },
    ]);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
  });

  it("cancels a pending create when deleted before first sync", async () => {
    const db = freshDb();
    const visitId = await recordVisitOffline(baseVisit, db);
    await deleteVisitOffline(visitId, db);
    await expect(
      db.get<VisitModel>("visits").find(visitId),
    ).rejects.toBeTruthy();
    expect(
      await db
        .get<VisitChildModel>("visit_children")
        .query()
        .fetch(),
    ).toHaveLength(0);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
    const { client, pushes } = mockClient();
    await runSyncEngine(db, "school-1", client);
    expect(pushes).toHaveLength(0);
  });

  it("removes a synced visit locally and queues the server delete (dropping pending updates)", async () => {
    const db = freshDb();
    const visitId = await recordVisitOffline(baseVisit, db);
    const first = mockClient();
    await runSyncEngine(db, "school-1", first.client);

    await editVisitOffline(
      visitId,
      { outcome: "Phoned", notes: "edited" },
      db,
    );
    await deleteVisitOffline(visitId, db);
    await expect(
      db.get<VisitModel>("visits").find(visitId),
    ).rejects.toBeTruthy();
    expect((await readQueueCounts(db)).pendingOps).toBe(1);

    const second = mockClient();
    await runSyncEngine(db, "school-1", second.client);
    expect(second.pushes[0].visitUpdates ?? []).toHaveLength(0);
    expect(second.pushes[0].visitDeletes).toEqual([visitId]);
    expect((await readQueueCounts(db)).pendingOps).toBe(0);
  });
});
