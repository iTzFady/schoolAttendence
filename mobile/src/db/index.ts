import { Platform } from "react-native";
import { Database } from "@nozbe/watermelondb";
import { createDatabase } from "./factory";
import { syncedTables } from "./schema";

/** App-wide database singleton. */
// Jest has no native SQLite module; web and tests share the LokiJS adapter.
const useLoki = Platform.OS === "web" || !!process.env.JEST_WORKER_ID;
export const database: Database = createDatabase(useLoki ? "loki" : "sqlite");

/** Privacy rule: logging out wipes every local trace of children, households and queued uploads. */
export async function wipeLocalData(db: Database = database): Promise<void> {
  await db.write(async () => {
    await db.unsafeResetDatabase();
  });
}

/** Clears only server-owned tables (used on a sync reset); outbox rows survive so nothing unsynced is lost. */
export async function clearSyncedTables(
  db: Database = database,
): Promise<void> {
  await db.write(async () => {
    const records = (
      await Promise.all(
        syncedTables.map((name) => db.get(name).query().fetch()),
      )
    ).flat();
    if (records.length > 0)
      await db.batch(
        ...records.map((record) => record.prepareDestroyPermanently()),
      );
  });
}
