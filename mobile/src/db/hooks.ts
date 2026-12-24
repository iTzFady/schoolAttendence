import { useCallback, useEffect, useRef, useState } from "react";
import { database } from "./index";

export interface LocalQueryState<T> {
  data: T | undefined;
  loading: boolean;
  error: Error | null;
  reload: () => void;
}

/**
 * Subscribes to WatermelonDB change notifications for the given tables and re-runs a local query.
 * This is how every screen stays live after sync writes or offline edits — no network, no screens
 * calling API endpoints for data.
 */
export function useLocalQuery<T>(
  loader: () => Promise<T>,
  tables: string[],
  deps: unknown[] = [],
): LocalQueryState<T> {
  const [state, setState] = useState<{
    data?: T;
    loading: boolean;
    error: Error | null;
  }>({
    loading: true,
    error: null,
  });
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const data = await loaderRef.current();
        if (active)
          setState((prev) => ({
            data,
            loading: false,
            error: null,
            ...(prev.data !== undefined && data === undefined
              ? { data: prev.data }
              : {}),
          }));
      } catch (error) {
        if (active)
          setState({ data: undefined, loading: false, error: error as Error });
      }
    };
    const subscription = database
      .withChangesForTables(tables as never[])
      .subscribe(() => {
        void load();
      });
    void load();
    return () => {
      active = false;
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return {
    data: state.data,
    loading: state.loading,
    error: state.error,
    reload,
  };
}

export const TABLES = {
  classes: ["classes", "enrollments", "children", "child_stats"],
  classList: ["classes"],
  roster: ["children", "enrollments", "child_stats", "classes"],
  child: [
    "children",
    "households",
    "buildings",
    "guardians",
    "child_stats",
    "enrollments",
    "classes",
    "relationships",
  ],
  family: [
    "children",
    "households",
    "guardians",
    "relationships",
    "enrollments",
    "classes",
    "child_stats",
  ],
  visits: ["visits", "visit_children"],
  attendance: [
    "attendance_sessions",
    "attendance_records",
    "children",
    "enrollments",
    "child_stats",
  ],
  radar: [
    "buildings",
    "households",
    "children",
    "child_stats",
    "enrollments",
    "iftiqad_seasons",
    "iftiqad_season_visits",
  ],
  seasons: ["iftiqad_seasons", "iftiqad_season_visits", "children", "enrollments", "classes"],
  photos: ["location_photos"],
  followUp: [
    "children",
    "child_stats",
    "households",
    "buildings",
    "enrollments",
    "classes",
    "family_suggestions",
  ],
} as const;
