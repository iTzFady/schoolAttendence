import {
  HIGH_RISK_ABSENCES,
  computePriority,
  daysSince,
  isHighRisk,
  priorityBand,
} from "../priority";

describe("priority formula (client mirror of StatsUpdater)", () => {
  it("returns 0 for a perfectly attending child visited today", () => {
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(0);
  });

  it("adds 10 points for each absence up to 4, plus the high-risk bonus from 3", () => {
    expect(
      computePriority({
        consecutiveAbsences: 1,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(10);
    expect(
      computePriority({
        consecutiveAbsences: 2,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(20);
    expect(
      computePriority({
        consecutiveAbsences: 3,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(40);
    expect(
      computePriority({
        consecutiveAbsences: 4,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(50);
    // capped at 4 absences
    expect(
      computePriority({
        consecutiveAbsences: 9,
        daysSinceVisit: 0,
        attendanceRate90d: 1,
      }),
    ).toBe(50);
  });

  it("caps the visit component at 60 days (30 points)", () => {
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 30,
        attendanceRate90d: 1,
      }),
    ).toBe(15);
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 60,
        attendanceRate90d: 1,
      }),
    ).toBe(30);
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 400,
        attendanceRate90d: 1,
      }),
    ).toBe(30);
  });

  it("adds up to 20 points for low attendance rate and clamps out-of-range inputs", () => {
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 0,
        attendanceRate90d: 0.5,
      }),
    ).toBe(10);
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 0,
        attendanceRate90d: 0,
      }),
    ).toBe(20);
    expect(
      computePriority({
        consecutiveAbsences: -5,
        daysSinceVisit: -3,
        attendanceRate90d: 3,
      }),
    ).toBe(0);
    expect(
      computePriority({
        consecutiveAbsences: 0,
        daysSinceVisit: 0,
        attendanceRate90d: -1,
      }),
    ).toBe(20);
  });

  it("computes a high-risk scenario consistently", () => {
    // 4 absences (40) + high risk (10) + never visited 60d (30) + 75% attendance (5) = 85
    expect(
      computePriority({
        consecutiveAbsences: 4,
        daysSinceVisit: 60,
        attendanceRate90d: 0.75,
      }),
    ).toBe(85);
  });

  it("bands scores into low / medium / high", () => {
    expect(priorityBand(0)).toBe("low");
    expect(priorityBand(34.9)).toBe("low");
    expect(priorityBand(35)).toBe("medium");
    expect(priorityBand(59.9)).toBe("medium");
    expect(priorityBand(60)).toBe("high");
    expect(priorityBand(100)).toBe("high");
  });

  it("isHighRisk starts at 3 consecutive absences", () => {
    expect(HIGH_RISK_ABSENCES).toBe(3);
    expect(isHighRisk(2)).toBe(false);
    expect(isHighRisk(3)).toBe(true);
  });

  it("daysSince defaults to 60 when never visited and never goes negative", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    expect(daysSince(null, now)).toBe(60);
    expect(daysSince(undefined, now)).toBe(60);
    expect(daysSince("2026-05-22T12:00:00Z", now)).toBeCloseTo(10, 5);
    expect(daysSince("2026-07-01T12:00:00Z", now)).toBe(0);
    expect(daysSince("not-a-date", now)).toBe(60);
  });
});
