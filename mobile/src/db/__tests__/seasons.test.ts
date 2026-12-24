import type { Database } from "@nozbe/watermelondb";
import type { PullResponse } from "../../api/endpoints";
import { createDatabase } from "../factory";
import { applyPull } from "../sync";
import {
  getActiveSeasonVisitedChildIds,
  getRadarBuildings,
  listSeasonsWithProgress,
  listUnpinnedBuildings,
  utcDateString,
} from "../queries";

let counter = 0;
function freshDb(): Database {
  counter += 1;
  return createDatabase("loki", `iftiqad-season-test-${counter}-${Date.now()}`);
}

const row = (id: string, values: Record<string, unknown>) => ({
  id,
  ...values,
});

function seasonPull(): PullResponse {
  const today = utcDateString();
  return {
    timestamp: 9999,
    reset: false,
    changes: {
      classes: {
        created: [row("c1", { name: "أولى ابتدائي", sortOrder: 1, isActive: true })],
        updated: [],
        deleted: [],
      },
      buildings: {
        created: [
          row("b1", {
            name: "Pinned building",
            lat: 31.2,
            lng: 29.9,
            locationSource: "VisitCaptured",
            rowVersion: 1,
          }),
          row("b2", {
            name: "Unpinned building",
            lat: null,
            lng: null,
            locationSource: "None",
            rowVersion: 1,
          }),
        ],
        updated: [],
        deleted: [],
      },
      households: {
        created: [
          row("h1", { buildingId: "b1", familyName: "A", rowVersion: 1 }),
          row("h2", { buildingId: "b2", familyName: "B", rowVersion: 1 }),
        ],
        updated: [],
        deleted: [],
      },
      children: {
        created: [
          row("k1", {
            householdId: "h1",
            fullName: "Child A",
            gender: "Male",
            status: "Active",
            rowVersion: 1,
          }),
          row("k2", {
            householdId: "h2",
            fullName: "Child B",
            gender: "Female",
            status: "Active",
            rowVersion: 1,
          }),
        ],
        updated: [],
        deleted: [],
      },
      enrollments: {
        created: [
          row("e1", { childId: "k1", classId: "c1", isActive: true }),
          row("e2", { childId: "k2", classId: "c1", isActive: true }),
        ],
        updated: [],
        deleted: [],
      },
      iftiqad_seasons: {
        created: [
          row("s1", {
            name: "Winter season",
            classId: "c1",
            startDate: today,
            endDate: today,
            isClosed: false,
            closedAt: null,
          }),
        ],
        updated: [],
        deleted: [],
      },
      iftiqad_season_visits: {
        created: [
          row("sv1", {
            seasonId: "s1",
            childId: "k1",
            visitId: "v1",
            markedByUserId: "u1",
            markedAt: new Date().toISOString(),
          }),
        ],
        updated: [],
        deleted: [],
      },
    },
  } as unknown as PullResponse;
}

describe("Iftiqad seasons local mirror", () => {
  it("maps pulled seasons, hides only visited children, and keeps all-visited buildings on the radar", async () => {
    const db = freshDb();
    await applyPull(db, seasonPull());

    const visited = await getActiveSeasonVisitedChildIds(db);
    expect(visited.has("k1")).toBe(true);
    expect(visited.has("k2")).toBe(false);

    const progress = await listSeasonsWithProgress(true, db);
    expect(progress).toHaveLength(1);
    expect(progress[0].season.name).toBe("Winter season");
    expect(progress[0].total).toBe(2);
    expect(progress[0].visited).toBe(1);
    expect(progress[0].remaining).toBe(1);

    // Buildings stay on radar/map even when all their children are visited.
    const radar = await getRadarBuildings(db);
    const b1 = radar.find((b) => b.building.id === "b1");
    expect(b1).toBeTruthy();
    expect(b1?.childrenCount).toBe(0);
    expect(b1?.households).toHaveLength(0);

    // Remaining lists still skip buildings with no remaining children.
    const unpinned = await listUnpinnedBuildings(db);
    expect(unpinned.map((b) => b.building.id)).toEqual(["b2"]);
  });

  it("stops hiding children once the season is closed", async () => {
    const db = freshDb();
    const pull = seasonPull();
    const seasons = pull.changes?.iftiqad_seasons as {
      created: Array<Record<string, unknown>>;
    };
    seasons.created[0].isClosed = true;
    await applyPull(db, pull);

    const visited = await getActiveSeasonVisitedChildIds(db);
    expect(visited.size).toBe(0);
    const radar = await getRadarBuildings(db);
    const b1 = radar.find((b) => b.building.id === "b1");
    expect(b1?.childrenCount).toBe(1);
    expect((await listUnpinnedBuildings(db)).map((b) => b.building.id)).toEqual([
      "b2",
    ]);
  });
});
