/**
 * Client copy of the server follow-up priority formula (StatsUpdater.cs) so the radar and lists can be
 * rendered from local data and unit-tested. The server remains the source of truth for stored scores.
 *
 * score = 40 * min(consecutiveAbsences, 4) / 4
 *       + 30 * min(daysSinceLastVisit / 60, 1)
 *       + 20 * (1 - attendanceRate90d)
 *       + 10 when consecutiveAbsences >= 3 (high risk)
 */
export interface PriorityInput {
  consecutiveAbsences: number;
  /** Days since the last successful visit; the server uses 60 when the child was never visited. */
  daysSinceVisit: number;
  /** 0..1 attendance rate over the last 90 days. */
  attendanceRate90d: number;
}

export const HIGH_RISK_ABSENCES = 3;

export function isHighRisk(consecutiveAbsences: number): boolean {
  return consecutiveAbsences >= HIGH_RISK_ABSENCES;
}

export function computePriority(input: PriorityInput): number {
  const consecutive = Math.max(0, Math.floor(input.consecutiveAbsences));
  const days = Math.max(0, input.daysSinceVisit);
  const rate = Math.min(1, Math.max(0, input.attendanceRate90d));
  const highRisk = isHighRisk(consecutive);
  const score =
    40 * (Math.min(consecutive, 4) / 4) +
    30 * Math.min(days / 60, 1) +
    20 * (1 - rate) +
    (highRisk ? 10 : 0);
  return Math.round(score * 10) / 10;
}

export type PriorityBand = "high" | "medium" | "low";

export function priorityBand(score: number): PriorityBand {
  if (score >= 60) return "high";
  if (score >= 35) return "medium";
  return "low";
}

export function daysSince(
  iso: string | number | Date | null | undefined,
  now: Date = new Date(),
): number {
  if (iso === null || iso === undefined) return 60;
  const then = iso instanceof Date ? iso : new Date(iso);
  const ms = now.getTime() - then.getTime();
  if (!Number.isFinite(ms)) return 60;
  return Math.max(0, ms / 86_400_000);
}
