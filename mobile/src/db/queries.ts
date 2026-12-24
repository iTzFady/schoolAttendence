import { Database, Q } from "@nozbe/watermelondb";
import { database } from "./index";
import {
  AttendanceRecordModel,
  AttendanceSessionModel,
  BuildingModel,
  ChildModel,
  ChildStatsModel,
  ClassModel,
  EnrollmentModel,
  FamilySuggestionModel,
  GuardianModel,
  HouseholdModel,
  IftiqadSeasonModel,
  IftiqadSeasonVisitModel,
  LocationPhotoModel,
  RelationshipModel,
  VisitChildModel,
  VisitModel,
} from "./models";
import { isValidLatLng } from "../geo";
import { localDateString } from "../ids";

/**
 * Local-only read helpers. Every screen renders from these queries; nothing here touches the network.
 * All helpers accept an explicit database so tests can run against an isolated LokiJS instance.
 */

const dbOr = (db?: Database): Database => db ?? database;

const byName = <T extends { fullName: string }>(a: T, b: T): number =>
  a.fullName.localeCompare(b.fullName, "ar");

export async function listClasses(db?: Database): Promise<ClassModel[]> {
  const rows = await dbOr(db)
    .get<ClassModel>("classes")
    .query(Q.where("is_active", true))
    .fetch();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function getClass(
  classId: string,
  db?: Database,
): Promise<ClassModel | null> {
  try {
    return await dbOr(db).get<ClassModel>("classes").find(classId);
  } catch {
    return null;
  }
}

export interface ChildWithStats {
  child: ChildModel;
  stats?: ChildStatsModel;
}

export interface RosterEntry extends ChildWithStats {
  enrollment?: EnrollmentModel;
}

/** Active children of a class, with their follow-up stats. */
export async function getClassRoster(
  classId: string,
  db?: Database,
): Promise<RosterEntry[]> {
  const d = dbOr(db);
  const enrollments = await d
    .get<EnrollmentModel>("enrollments")
    .query(Q.where("class_id", classId), Q.where("is_active", true))
    .fetch();
  if (enrollments.length === 0) return [];
  const childIds = enrollments.map((e) => e.childId);
  const [children, stats, allEnrollments] = await Promise.all([
    d
      .get<ChildModel>("children")
      .query(Q.where("id", Q.oneOf(childIds)))
      .fetch(),
    d
      .get<ChildStatsModel>("child_stats")
      .query(Q.where("child_id", Q.oneOf(childIds)))
      .fetch(),
    d
      .get<EnrollmentModel>("enrollments")
      .query(Q.where("class_id", classId), Q.where("is_active", true))
      .fetch(),
  ]);
  const statsByChild = new Map(stats.map((s) => [s.childId, s]));
  const enrollmentByChild = new Map(allEnrollments.map((e) => [e.childId, e]));
  return children
    .map((child) => ({
      child,
      stats: statsByChild.get(child.id),
      enrollment: enrollmentByChild.get(child.id),
    }))
    .sort((a, b) => byName(a.child, b.child));
}

export interface ChildClassInfo {
  classId: string;
  className: string;
}

export async function getChildClasses(
  childId: string,
  db?: Database,
): Promise<ChildClassInfo[]> {
  const d = dbOr(db);
  const enrollments = await d
    .get<EnrollmentModel>("enrollments")
    .query(Q.where("child_id", childId), Q.where("is_active", true))
    .fetch();
  if (enrollments.length === 0) return [];
  const classes = await d
    .get<ClassModel>("classes")
    .query(Q.where("id", Q.oneOf(enrollments.map((e) => e.classId))))
    .fetch();
  return classes
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ classId: c.id, className: c.name }));
}

export async function getChild(
  childId: string,
  db?: Database,
): Promise<ChildModel | null> {
  try {
    return await dbOr(db).get<ChildModel>("children").find(childId);
  } catch {
    return null;
  }
}

export async function getHousehold(
  householdId: string,
  db?: Database,
): Promise<HouseholdModel | null> {
  try {
    return await dbOr(db).get<HouseholdModel>("households").find(householdId);
  } catch {
    return null;
  }
}

export async function getBuilding(
  buildingId: string,
  db?: Database,
): Promise<BuildingModel | null> {
  try {
    return await dbOr(db).get<BuildingModel>("buildings").find(buildingId);
  } catch {
    return null;
  }
}

export async function getChildStats(
  childId: string,
  db?: Database,
): Promise<ChildStatsModel | null> {
  const rows = await dbOr(db)
    .get<ChildStatsModel>("child_stats")
    .query(Q.where("child_id", childId))
    .fetch();
  return rows[0] ?? null;
}

export async function listGuardians(
  householdId: string,
  db?: Database,
): Promise<GuardianModel[]> {
  const rows = await dbOr(db)
    .get<GuardianModel>("guardians")
    .query(Q.where("household_id", householdId))
    .fetch();
  return rows.sort(
    (a, b) =>
      Number(b.isPrimary) - Number(a.isPrimary) ||
      a.fullName.localeCompare(b.fullName, "ar"),
  );
}

export async function listHouseholdChildren(
  householdId: string,
  db?: Database,
): Promise<ChildModel[]> {
  const rows = await dbOr(db)
    .get<ChildModel>("children")
    .query(Q.where("household_id", householdId))
    .fetch();
  return rows.sort(byName);
}

export async function listAllChildren(
  db?: Database,
): Promise<ChildWithStats[]> {
  const d = dbOr(db);
  const [children, stats] = await Promise.all([
    d.get<ChildModel>("children").query().fetch(),
    d.get<ChildStatsModel>("child_stats").query().fetch(),
  ]);
  const statsByChild = new Map(stats.map((s) => [s.childId, s]));
  return children
    .map((child) => ({ child, stats: statsByChild.get(child.id) }))
    .sort((a, b) => byName(a.child, b.child));
}

export interface ChildBundle {
  child: ChildModel;
  stats?: ChildStatsModel;
  household?: HouseholdModel;
  building?: BuildingModel;
  guardians: GuardianModel[];
  classes: ChildClassInfo[];
}

export async function getChildBundle(
  childId: string,
  db?: Database,
): Promise<ChildBundle | null> {
  const d = dbOr(db);
  const child = await getChild(childId, d);
  if (!child) return null;
  const [stats, household, classes] = await Promise.all([
    getChildStats(childId, d),
    getHousehold(child.householdId, d),
    getChildClasses(childId, d),
  ]);
  const building = household
    ? await getBuilding(household.buildingId, d)
    : null;
  const guardians = household ? await listGuardians(household.id, d) : [];
  return {
    child,
    stats: stats ?? undefined,
    household: household ?? undefined,
    building: building ?? undefined,
    guardians,
    classes,
  };
}

export interface RelativeEntry extends ChildWithStats {
  relationType: string;
  relationshipId: string;
  sameHousehold: boolean;
  classes: ChildClassInfo[];
}

/**
 * Family tab data: explicit relationships (from either side) plus siblings who live in the same
 * household (implicit Sibling link), deduplicated by child and enriched with class names.
 */
export async function getChildRelatives(
  childId: string,
  db?: Database,
): Promise<RelativeEntry[]> {
  const d = dbOr(db);
  const child = await getChild(childId, d);
  if (!child) return [];
  const [relationships, householdKids] = await Promise.all([
    d.get<RelationshipModel>("relationships").query().fetch(),
    listHouseholdChildren(child.householdId, d),
  ]);
  const relatedIds = new Set<string>();
  const relationByChild = new Map<
    string,
    { type: string; id: string; sameHousehold: boolean }
  >();

  for (const rel of relationships) {
    const other =
      rel.childId === childId
        ? rel.relatedChildId
        : rel.relatedChildId === childId
          ? rel.childId
          : null;
    if (!other || other === childId) continue;
    relatedIds.add(other);
    const existing = relationByChild.get(other);
    if (!existing || existing.id > rel.id)
      relationByChild.set(other, {
        type: rel.relationType,
        id: rel.id,
        sameHousehold: householdKids.some((k) => k.id === other),
      });
  }
  for (const sibling of householdKids) {
    if (sibling.id === childId) continue;
    relatedIds.add(sibling.id);
    if (!relationByChild.has(sibling.id))
      relationByChild.set(sibling.id, {
        type: "Sibling",
        id: "",
        sameHousehold: true,
      });
  }

  const ids = Array.from(relatedIds);
  if (ids.length === 0) return [];
  const [children, stats] = await Promise.all([
    d
      .get<ChildModel>("children")
      .query(Q.where("id", Q.oneOf(ids)))
      .fetch(),
    d
      .get<ChildStatsModel>("child_stats")
      .query(Q.where("child_id", Q.oneOf(ids)))
      .fetch(),
  ]);
  const statsByChild = new Map(stats.map((s) => [s.childId, s]));
  const entries = await Promise.all(
    children.map(async (other) => {
      const rel = relationByChild.get(other.id)!;
      const classes = await getChildClasses(other.id, d);
      return {
        child: other,
        stats: statsByChild.get(other.id),
        relationType:
          rel.sameHousehold && rel.type === "Sibling" ? "Sibling" : rel.type,
        relationshipId: rel.id,
        sameHousehold: rel.sameHousehold,
        classes,
      } satisfies RelativeEntry;
    }),
  );
  return entries.sort((a, b) => byName(a.child, b.child));
}

export interface ChildVisitEntry {
  visit: VisitModel;
  wasPresent: boolean;
  addedDuringVisit: boolean;
}

export async function getChildVisits(
  childId: string,
  db?: Database,
): Promise<ChildVisitEntry[]> {
  const d = dbOr(db);
  const links = await d
    .get<VisitChildModel>("visit_children")
    .query(Q.where("child_id", childId))
    .fetch();
  if (links.length === 0) return [];
  const visits = await d
    .get<VisitModel>("visits")
    .query(Q.where("id", Q.oneOf(links.map((l) => l.visitId))))
    .fetch();
  const linkByVisit = new Map(links.map((l) => [l.visitId, l]));
  return visits
    .map((visit) => {
      const link = linkByVisit.get(visit.id);
      return {
        visit,
        wasPresent: true,
        addedDuringVisit: !!link?.addedDuringVisit,
      };
    })
    .sort((a, b) => (b.visit.visitedAt ?? 0) - (a.visit.visitedAt ?? 0));
}

export async function getVisitLocal(
  id: string,
  db?: Database,
): Promise<VisitModel | null> {
  try {
    return await dbOr(db).get<VisitModel>("visits").find(id);
  } catch {
    return null;
  }
}

export interface AttendanceRow {
  record: AttendanceRecordModel;
  session?: AttendanceSessionModel;
}

export interface AttendanceSummary {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
  /** 0..1 over counted sessions. 1 when there is no history yet. */
  rate: number;
  consecutiveAbsences: number;
  lastSessionDate: string | null;
}

export function summarizeAttendance(rows: AttendanceRow[]): AttendanceSummary {
  const counted = rows
    .filter((r) => r.session?.isCounted !== false)
    .sort(
      (a, b) =>
        (b.session?.sessionDate ?? "").localeCompare(
          a.session?.sessionDate ?? "",
        ) || (b.record.markedAt ?? 0) - (a.record.markedAt ?? 0),
    );
  const counts = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
  for (const row of counted) {
    const status = row.record.status as keyof typeof counts;
    if (status in counts) counts[status] += 1;
  }
  const total = counted.length;
  const rate = total === 0 ? 1 : 1 - counts.Absent / total;
  let consecutiveAbsences = 0;
  for (const row of counted) {
    if (row.record.status === "Absent") consecutiveAbsences += 1;
    else break;
  }
  return {
    present: counts.Present,
    absent: counts.Absent,
    late: counts.Late,
    excused: counts.Excused,
    total,
    rate,
    consecutiveAbsences,
    lastSessionDate: counted[0]?.session?.sessionDate ?? null,
  };
}

export async function getChildAttendance(
  childId: string,
  db?: Database,
): Promise<{ rows: AttendanceRow[]; summary: AttendanceSummary }> {
  const d = dbOr(db);
  const records = await d
    .get<AttendanceRecordModel>("attendance_records")
    .query(Q.where("child_id", childId))
    .fetch();
  const sessionIds = Array.from(new Set(records.map((r) => r.sessionId)));
  const sessions = sessionIds.length
    ? await d
        .get<AttendanceSessionModel>("attendance_sessions")
        .query(Q.where("id", Q.oneOf(sessionIds)))
        .fetch()
    : [];
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const rows = records
    .map((record) => ({ record, session: sessionById.get(record.sessionId) }))
    .sort(
      (a, b) =>
        (b.session?.sessionDate ?? "").localeCompare(
          a.session?.sessionDate ?? "",
        ) || b.record.markedAt - a.record.markedAt,
    );
  return { rows, summary: summarizeAttendance(rows) };
}

export async function findSession(
  classId: string,
  sessionDate: string,
  type = "Regular",
  db?: Database,
): Promise<AttendanceSessionModel | null> {
  const rows = await dbOr(db)
    .get<AttendanceSessionModel>("attendance_sessions")
    .query(
      Q.where("class_id", classId),
      Q.where("session_date", sessionDate),
      Q.where("session_type", type),
    )
    .fetch();
  return rows[0] ?? null;
}

export async function listClassSessions(
  classId: string,
  db?: Database,
): Promise<AttendanceSessionModel[]> {
  const rows = await dbOr(db)
    .get<AttendanceSessionModel>("attendance_sessions")
    .query(Q.where("class_id", classId))
    .fetch();
  return rows.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
}

export interface SessionRecordEntry extends RosterEntry {
  record?: AttendanceRecordModel;
}

/** Attendance sheet: class roster + latest record per child for a session. */
export async function getSessionBundle(
  sessionId: string,
  db?: Database,
): Promise<{
  session: AttendanceSessionModel;
  entries: SessionRecordEntry[];
  summary: AttendanceSummary;
} | null> {
  const d = dbOr(db);
  let session: AttendanceSessionModel;
  try {
    session = await d
      .get<AttendanceSessionModel>("attendance_sessions")
      .find(sessionId);
  } catch {
    return null;
  }
  const [roster, records] = await Promise.all([
    getClassRoster(session.classId, d),
    d
      .get<AttendanceRecordModel>("attendance_records")
      .query(Q.where("session_id", sessionId))
      .fetch(),
  ]);
  const latestByChild = new Map<string, AttendanceRecordModel>();
  for (const rec of records) {
    const prev = latestByChild.get(rec.childId);
    if (!prev || rec.markedAt > prev.markedAt)
      latestByChild.set(rec.childId, rec);
  }
  const entries: SessionRecordEntry[] = roster.map((entry) => ({
    ...entry,
    record: latestByChild.get(entry.child.id),
  }));
  const total = entries.filter((e) => e.record).length;
  const count = (status: string) =>
    entries.filter((e) => e.record?.status === status).length;
  const summary: AttendanceSummary = {
    present: count("Present"),
    absent: count("Absent"),
    late: count("Late"),
    excused: count("Excused"),
    total,
    rate: total === 0 ? 1 : 1 - count("Absent") / total,
    consecutiveAbsences: 0,
    lastSessionDate: session.sessionDate,
  };
  return { session, entries, summary };
}

// ----- Iftiqad seasons local mirror ------------------------------------------

export async function listSeasons(
  includeClosed = true,
  db?: Database,
): Promise<IftiqadSeasonModel[]> {
  const rows = await dbOr(db).get<IftiqadSeasonModel>("iftiqad_seasons").query().fetch();
  return rows
    .filter((s) => includeClosed || !s.isClosed)
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.name.localeCompare(a.name, "ar"));
}

export function utcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function isSeasonActive(season: { startDate: string; endDate: string; isClosed: boolean }, today = utcDateString()): boolean {
  return !season.isClosed && season.startDate <= today && season.endDate >= today;
}

/** Children hidden from radar/map/remaining lists because they were visited with outcome "Visited" in an active season. */
export async function getActiveSeasonVisitedChildIds(db?: Database): Promise<Set<string>> {
  const d = dbOr(db);
  const today = utcDateString();
  const [seasons, visits, enrollments] = await Promise.all([
    d.get<IftiqadSeasonModel>("iftiqad_seasons").query().fetch(),
    d.get<IftiqadSeasonVisitModel>("iftiqad_season_visits").query().fetch(),
    d.get<EnrollmentModel>("enrollments").query(Q.where("is_active", true)).fetch(),
  ]);
  const active = seasons.filter((s) => isSeasonActive(s, today));
  if (active.length === 0) return new Set();
  const schoolWide = new Set(active.filter((s) => !s.classId).map((s) => s.id));
  const classBySeason = new Map(active.filter((s) => !!s.classId).map((s) => [s.id, s.classId as string]));
  const classesByChild = new Map<string, Set<string>>();
  for (const e of enrollments) {
    const set = classesByChild.get(e.childId) ?? new Set<string>();
    set.add(e.classId);
    classesByChild.set(e.childId, set);
  }
  const result = new Set<string>();
  for (const v of visits) {
    if (schoolWide.has(v.seasonId)) {
      result.add(v.childId);
      continue;
    }
    const classId = classBySeason.get(v.seasonId);
    if (classId && classesByChild.get(v.childId)?.has(classId)) result.add(v.childId);
  }
  return result;
}

export interface SeasonProgress {
  season: IftiqadSeasonModel;
  total: number;
  visited: number;
  remaining: number;
}

export async function listSeasonsWithProgress(
  includeClosed = true,
  db?: Database,
): Promise<SeasonProgress[]> {
  const d = dbOr(db);
  const [seasons, visits, children, enrollments] = await Promise.all([
    listSeasons(includeClosed, d),
    d.get<IftiqadSeasonVisitModel>("iftiqad_season_visits").query().fetch(),
    d.get<ChildModel>("children").query().fetch(),
    d.get<EnrollmentModel>("enrollments").query(Q.where("is_active", true)).fetch(),
  ]);
  return seasons.map((season) => {
    const inScope = children.filter(
      (c) =>
        !season.classId ||
        enrollments.some((e) => e.childId === c.id && e.classId === season.classId),
    );
    const scopeIds = new Set(inScope.map((c) => c.id));
    const visited = new Set(
      visits.filter((v) => v.seasonId === season.id && scopeIds.has(v.childId)).map((v) => v.childId),
    ).size;
    return { season, total: inScope.length, visited, remaining: Math.max(0, inScope.length - visited) };
  });
}

export type SeasonStatus = "active" | "upcoming" | "closed" | "ended";

export function seasonStatus(
  season: { startDate: string; endDate: string; isClosed: boolean },
  today = utcDateString(),
): SeasonStatus {
  if (season.isClosed) return "closed";
  if (season.startDate <= today && season.endDate >= today) return "active";
  if (season.startDate > today) return "upcoming";
  return "ended";
}

export interface LocalSeasonChildRow {
  childId: string;
  fullName: string;
  classId?: string | null;
  className?: string | null;
  visited: boolean;
  visitedAt?: number | null;
  visitId?: string | null;
}

export interface LocalSeasonDetail {
  season: IftiqadSeasonModel;
  status: SeasonStatus;
  children: LocalSeasonChildRow[];
  total: number;
  visitedCount: number;
  remainingCount: number;
}

export async function getSeasonLocal(
  id: string,
  db?: Database,
): Promise<IftiqadSeasonModel | null> {
  try {
    return await dbOr(db).get<IftiqadSeasonModel>("iftiqad_seasons").find(id);
  } catch {
    return null;
  }
}

/** Local mirror of GET /iftiqad-seasons/{id}: scope children plus their visited marking for this season. */
export async function getSeasonLocalDetail(
  id: string,
  db?: Database,
): Promise<LocalSeasonDetail | null> {
  const d = dbOr(db);
  const season = await getSeasonLocal(id, d);
  if (!season) return null;
  const [children, classes, enrollments, visits] = await Promise.all([
    d.get<ChildModel>("children").query().fetch(),
    d.get<ClassModel>("classes").query().fetch(),
    d.get<EnrollmentModel>("enrollments").query(Q.where("is_active", true)).fetch(),
    d.get<IftiqadSeasonVisitModel>("iftiqad_season_visits").query(Q.where("season_id", id)).fetch(),
  ]);
  const classById = new Map(classes.map((c) => [c.id, c.name]));
  const visitByChild = new Map<string, IftiqadSeasonVisitModel>();
  for (const v of visits) {
    const prev = visitByChild.get(v.childId);
    if (!prev || v.markedAt > prev.markedAt) visitByChild.set(v.childId, v);
  }
  const inScope = children.filter(
    (child) =>
      !season.classId ||
      enrollments.some((e) => e.childId === child.id && e.classId === season.classId),
  );
  const rows: LocalSeasonChildRow[] = inScope
    .map((child) => {
      const enrollment = enrollments.find(
        (e) => e.childId === child.id && (!season.classId || e.classId === season.classId),
      );
      const visit = visitByChild.get(child.id);
      return {
        childId: child.id,
        fullName: child.fullName,
        classId: enrollment?.classId ?? season.classId ?? null,
        className:
          (enrollment?.classId && classById.get(enrollment.classId)) ||
          (season.classId && classById.get(season.classId)) ||
          null,
        visited: !!visit,
        visitedAt: visit?.markedAt ?? null,
        visitId: visit?.visitId ?? null,
      };
    })
    .sort((a, b) => Number(a.visited) - Number(b.visited) || a.fullName.localeCompare(b.fullName, "ar"));
  const visitedCount = rows.filter((r) => r.visited).length;
  return {
    season,
    status: seasonStatus(season),
    children: rows,
    total: rows.length,
    visitedCount,
    remainingCount: Math.max(0, rows.length - visitedCount),
  };
}

// ----- buildings & radar ------------------------------------------------------

export interface HouseholdWithChildren {
  household: HouseholdModel;
  children: ChildWithStats[];
}

export async function listHouseholdsByBuilding(
  buildingId: string,
  db?: Database,
): Promise<HouseholdWithChildren[]> {
  const d = dbOr(db);
  const households = await d
    .get<HouseholdModel>("households")
    .query(Q.where("building_id", buildingId))
    .fetch();
  if (households.length === 0) return [];
  const children = await d
    .get<ChildModel>("children")
    .query(Q.where("household_id", Q.oneOf(households.map((h) => h.id))))
    .fetch();
  const stats = await d
    .get<ChildStatsModel>("child_stats")
    .query(Q.where("child_id", Q.oneOf(children.map((c) => c.id))))
    .fetch();
  const statsByChild = new Map(stats.map((s) => [s.childId, s]));
  return households
    .map((household) => ({
      household,
      children: children
        .filter((c) => c.householdId === household.id)
        .sort(byName)
        .map((child) => ({ child, stats: statsByChild.get(child.id) })),
    }))
    .filter((h) => h.children.length > 0)
    .sort((a, b) =>
      (a.household.familyName ?? "").localeCompare(
        b.household.familyName ?? "",
        "ar",
      ),
    );
}

export interface BuildingRadarEntry {
  building: BuildingModel;
  households: HouseholdWithChildren[];
  childrenCount: number;
  maxPriority: number;
  hasLocation: boolean;
}

/**
 * Radar/map building rows with active-season visited children removed. Buildings stay visible with zero
 * remaining children when `includeEmpty` is true (the chosen "hide visited child only" behavior).
 */
export async function getRadarBuildings(
  db?: Database,
  opts: { includeEmpty?: boolean } = {},
): Promise<BuildingRadarEntry[]> {
  const d = dbOr(db);
  const includeEmpty = opts.includeEmpty ?? true;
  const [buildings, visited] = await Promise.all([
    d.get<BuildingModel>("buildings").query().fetch(),
    getActiveSeasonVisitedChildIds(d),
  ]);
  const entries = await Promise.all(
    buildings.map(async (building) => {
      const rawHouseholds = await listHouseholdsByBuilding(building.id, d);
      if (rawHouseholds.length === 0) return null;
      const households = rawHouseholds
        .map((h) => ({
          ...h,
          children: h.children.filter((c) => !visited.has(c.child.id)),
        }))
        .filter((h) => h.children.length > 0);
      const children = households.flatMap((h) => h.children);
      return {
        building,
        households,
        childrenCount: children.length,
        maxPriority: children.reduce(
          (max, c) => Math.max(max, c.stats?.priorityScore ?? 0),
          0,
        ),
        hasLocation: isValidLatLng({
          lat: building.lat ?? NaN,
          lng: building.lng ?? NaN,
        }),
      } satisfies BuildingRadarEntry;
    }),
  );
  return entries.filter(
    (e): e is BuildingRadarEntry =>
      e !== null && (includeEmpty || e.childrenCount > 0),
  );
}

/** Buildings without a valid pin that still have remaining (non-season-visited) children. */
export async function listUnpinnedBuildings(
  db?: Database,
): Promise<BuildingRadarEntry[]> {
  const all = await getRadarBuildings(db, { includeEmpty: false });
  return all.filter((e) => !e.hasLocation);
}

export async function listPhotos(
  buildingId: string,
  db?: Database,
): Promise<LocationPhotoModel[]> {
  const rows = await dbOr(db)
    .get<LocationPhotoModel>("location_photos")
    .query(Q.where("building_id", buildingId))
    .fetch();
  return rows.sort(
    (a, b) => a.sortOrder - b.sortOrder || a.takenAt - b.takenAt,
  );
}

export async function listAllPhotos(
  db?: Database,
): Promise<LocationPhotoModel[]> {
  return dbOr(db).get<LocationPhotoModel>("location_photos").query().fetch();
}

// ----- follow-up dashboard ----------------------------------------------------

export interface FollowUpRow extends ChildWithStats {
  household?: HouseholdModel;
  building?: BuildingModel;
  classNames: string[];
}

export async function listFollowUp(db?: Database): Promise<{
  highRisk: FollowUpRow[];
  absences: FollowUpRow[];
  notVisited: FollowUpRow[];
}> {
  const d = dbOr(db);
  const [
    children,
    stats,
    households,
    buildings,
    classes,
    enrollments,
    suggestions,
  ] = await Promise.all([
    d.get<ChildModel>("children").query().fetch(),
    d.get<ChildStatsModel>("child_stats").query().fetch(),
    d.get<HouseholdModel>("households").query().fetch(),
    d.get<BuildingModel>("buildings").query().fetch(),
    d.get<ClassModel>("classes").query().fetch(),
    d
      .get<EnrollmentModel>("enrollments")
      .query(Q.where("is_active", true))
      .fetch(),
    d.get<FamilySuggestionModel>("family_suggestions").query().fetch(),
  ]);
  const statsByChild = new Map(stats.map((s) => [s.childId, s]));
  const householdById = new Map(households.map((h) => [h.id, h]));
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  const classById = new Map(classes.map((c) => [c.id, c]));
  const dismissed = new Set(
    suggestions
      .filter((s) => s.status === "Dismissed" || s.status === "Rejected")
      .map((s) => `${s.childId}:${s.suggestedChildId}`),
  );

  const rows: FollowUpRow[] = children.map((child) => {
    const household = householdById.get(child.householdId);
    const building = household
      ? buildingById.get(household.buildingId)
      : undefined;
    const classNames = enrollments
      .filter((e) => e.childId === child.id)
      .map((e) => classById.get(e.classId)?.name)
      .filter((n): n is string => !!n);
    return {
      child,
      stats: statsByChild.get(child.id),
      household,
      building,
      classNames,
    };
  });

  const now = Date.now();
  const highRisk = rows
    .filter((r) => r.stats?.highRisk)
    .sort(
      (a, b) => (b.stats?.priorityScore ?? 0) - (a.stats?.priorityScore ?? 0),
    );
  const absences = rows
    .filter((r) => (r.stats?.consecutiveAbsences ?? 0) > 0)
    .sort(
      (a, b) =>
        (b.stats?.consecutiveAbsences ?? 0) -
          (a.stats?.consecutiveAbsences ?? 0) ||
        (b.stats?.priorityScore ?? 0) - (a.stats?.priorityScore ?? 0),
    );
  const notVisited = rows
    .filter(
      (r) =>
        !r.stats?.lastVisitAt ||
        now - (r.stats?.lastVisitAt ?? 0) > 30 * 86_400_000,
    )
    .sort((a, b) => (a.stats?.lastVisitAt ?? 0) - (b.stats?.lastVisitAt ?? 0));
  // Suggestions are only meaningful while both children are visible locally.
  const childIds = new Set(children.map((c) => c.id));
  void dismissed;
  void childIds;
  return { highRisk, absences, notVisited };
}

/** Pending relative-link suggestions that reference two locally visible children (used by follow-up and child family tab). */
export async function listPendingSuggestions(db?: Database): Promise<
  Array<{
    id: string;
    childId: string;
    suggestedChildId: string;
    reason: string;
  }>
> {
  const d = dbOr(db);
  const [suggestions, children] = await Promise.all([
    d.get<FamilySuggestionModel>("family_suggestions").query().fetch(),
    d.get<ChildModel>("children").query().fetch(),
  ]);
  const ids = new Set(children.map((c) => c.id));
  return suggestions
    .filter(
      (s) =>
        s.status === "Pending" || s.status === "pending" || s.status === "",
    )
    .filter((s) => ids.has(s.childId) && ids.has(s.suggestedChildId))
    .map((s) => ({
      id: s.id,
      childId: s.childId,
      suggestedChildId: s.suggestedChildId,
      reason: s.reason,
    }));
}
