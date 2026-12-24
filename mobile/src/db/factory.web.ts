import { Database } from "@nozbe/watermelondb";
import { migrations, schema } from "./schema";
import { models } from "./models";

export type AdapterKind = "sqlite" | "loki";

/**
 * Web build of the database factory. Only the LokiJS adapter is bundled on web (IndexedDB in the
 * browser), so the native SQLite driver and its Node-only `better-sqlite3` dependency never enter
 * the web bundle.
 */
export function createDatabase(
  _kind: AdapterKind,
  dbName = "iftiqad",
): Database {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const LokiJSAdapter = require("@nozbe/watermelondb/adapters/lokijs").default;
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
