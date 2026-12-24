import { AppState } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import * as Notifications from "expo-notifications";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/store";
import { database } from "../db";
import { getMeta, readQueueCounts, runSyncEngine } from "../db/sync";
import { processPhotoQueue } from "../photos/queue";
import { useSyncStore } from "./store";

/**
 * Sync triggers (one owner for when the engine runs):
 *  - app comes to the foreground (AppState)
 *  - any local write lands in the outbox / photo queue (debounced DB observer — screens never trigger sync)
 *  - connectivity returns (NetInfo)
 *  - pull-to-refresh (screens call syncNow() from the store)
 *  - a push notification arrives
 *  - a 5-minute safety timer while the app is active
 */

let started = false;
let running = false;
let rerunRequested = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let cleanups: Array<() => void> = [];

export async function refreshQueueCounts(): Promise<void> {
  try {
    const counts = await readQueueCounts(database);
    useSyncStore.getState().patch({
      pendingOps: counts.pendingOps,
      queuedPhotos: counts.queuedPhotos,
      conflicts: counts.conflicts,
    });
  } catch {
    /* database may be mid-reset during logout */
  }
}

export async function runSync(_reason: string = "manual"): Promise<void> {
  const auth = useAuth.getState();
  if (!auth.accessToken || !auth.selectedSchoolId) return;
  if (running) {
    rerunRequested = true;
    return;
  }
  running = true;
  const before = useSyncStore.getState();
  before.patch({
    status: before.online === false ? "offline" : "syncing",
    lastError: null,
  });

  try {
    await runSyncEngine(database, auth.selectedSchoolId);
    await processPhotoQueue(database);
    const counts = await readQueueCounts(database);
    const storedSync = Number(await getMeta(database, "last_sync_at"));
    useSyncStore.getState().patch({
      status: counts.conflicts > 0 ? "error" : "idle",
      lastSyncAt:
        Number.isFinite(storedSync) && storedSync > 0 ? storedSync : Date.now(),
      pendingOps: counts.pendingOps,
      queuedPhotos: counts.queuedPhotos,
      conflicts: counts.conflicts,
      lastError: counts.conflicts > 0 ? "conflict" : null,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.isNetwork)
        useSyncStore.getState().patch({ status: "offline", lastError: null });
      else
        useSyncStore
          .getState()
          .patch({ status: "error", lastError: error.code });
    } else {
      useSyncStore.getState().patch({
        status: "error",
        lastError: error instanceof Error ? error.message : "sync_failed",
      });
    }
    await refreshQueueCounts();
  } finally {
    running = false;
    if (rerunRequested) {
      rerunRequested = false;
      void runSync("rerun");
    }
  }
}

export function scheduleSync(delayMs = 1200): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runSync("write");
  }, delayMs);
}

export function startSyncTriggers(): () => void {
  if (started) return stopSyncTriggers;
  started = true;
  useSyncStore.getState().setRun(() => runSync("manual"));

  const appSub = AppState.addEventListener("change", (state) => {
    if (state === "active") scheduleSync(300);
  });
  cleanups.push(() => appSub.remove());

  const netUnsub = NetInfo.addEventListener((state) => {
    const online =
      state.isConnected !== false && state.isInternetReachable !== false;
    const prev = useSyncStore.getState();
    prev.patch({
      online,
      status: !online
        ? "offline"
        : prev.status === "offline"
          ? "idle"
          : prev.status,
    });
    if (online && !prev.online) scheduleSync(400);
  });
  cleanups.push(() => netUnsub());

  const dbSub = database
    .withChangesForTables(["pending_ops", "photo_queue"] as never[])
    .subscribe(() => {
      void refreshQueueCounts();
      scheduleSync(1200);
    });
  cleanups.push(() => dbSub.unsubscribe());

  const notifSub = Notifications.addNotificationReceivedListener(() => {
    scheduleSync(500);
  });
  cleanups.push(() => notifSub.remove());

  const timer = setInterval(
    () => {
      if (AppState.currentState === "active") void runSync("timer");
    },
    5 * 60 * 1000,
  );
  cleanups.push(() => clearInterval(timer));

  void refreshQueueCounts();
  void runSync("start");
  return stopSyncTriggers;
}

export function stopSyncTriggers(): void {
  if (!started) return;
  started = false;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  cleanups.forEach((fn) => fn());
  cleanups = [];
  useSyncStore.getState().setRun(null);
}
