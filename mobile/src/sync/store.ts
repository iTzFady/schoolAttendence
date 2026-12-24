import { create } from "zustand";

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  status: SyncStatus;
  online: boolean;
  lastSyncAt: number | null;
  pendingOps: number;
  queuedPhotos: number;
  conflicts: number;
  lastError: string | null;
  /** Set by triggers.ts after every run; used by screens for "sync now". */
  run: (() => Promise<void>) | null;
  patch: (partial: Partial<Omit<SyncState, "patch" | "run">>) => void;
  setRun: (run: (() => Promise<void>) | null) => void;
}

export const useSyncStore = create<SyncState>((set) => ({
  status: "idle",
  online: true,
  lastSyncAt: null,
  pendingOps: 0,
  queuedPhotos: 0,
  conflicts: 0,
  lastError: null,
  run: null,
  patch: (partial) => set(partial),
  setRun: (run) => set({ run }),
}));

export function syncNow(): Promise<void> {
  const run = useSyncStore.getState().run;
  return run ? run() : Promise.resolve();
}
