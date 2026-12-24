import { Database } from "@nozbe/watermelondb";
import { migrations, schema } from "./schema";
import { models } from "./models";

export type AdapterKind = "sqlite" | "loki";

/**
 * Builds a WatermelonDB database. Native builds use SQLite (JSI); web and Jest use the LokiJS adapter
 * (IndexedDB in the browser, in-memory/file in Node). Kept free of React Native imports so tests can
 * create isolated databases.
 */
export function createDatabase(
  kind: AdapterKind,
  dbName = "iftiqad",
): Database {
  if (kind === "loki") {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const LokiJSAdapter =
      require("@nozbe/watermelondb/adapters/lokijs").default;
    const adapter = new LokiJSAdapter({
      schema,
      migrations,
      useWebWorker: false,
      useIncrementalIndexedDB: false,
      dbName,
      extraLokiOptions: { autosave: false },
    });
    return new Database({ adapter, modelClasses: models });
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const SQLiteAdapter = require("@nozbe/watermelondb/adapters/sqlite").default;
  const adapter = new SQLiteAdapter({
    schema,
    migrations,
    dbName,
    jsi: true,
    onSetUpError: (error: Error) => {
      // eslint-disable-next-line no-console
      console.error("[db] SQLite setup failed", error);
    },
  });
  return new Database({ adapter, modelClasses: models });
}
