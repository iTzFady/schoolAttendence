import {
  PIN_CONFLICT_METERS,
  bearingDegrees,
  classifyPin,
  destinationPoint,
  formatDistance,
  haversineMeters,
  isValidLatLng,
  radarPoint,
  sortByDistance,
  withinMeters,
} from "../geo";

const ALEX = { lat: 31.2035, lng: 29.918 };
const ALEX_NORTH_100 = { lat: 31.2035 + 100 / 111_195, lng: 29.918 };
const ALEX_NORTH_99 = { lat: 31.2035 + 99 / 111_195, lng: 29.918 };

describe("geo helpers", () => {
  it("validates lat/lng including NaN and out-of-range values", () => {
    expect(isValidLatLng(ALEX)).toBe(true);
    expect(isValidLatLng({ lat: 31, lng: 29 })).toBe(true);
    expect(isValidLatLng(null)).toBe(false);
    expect(isValidLatLng(undefined)).toBe(false);
    expect(isValidLatLng({ lat: NaN, lng: 29 })).toBe(false);
    expect(isValidLatLng({ lat: 91, lng: 29 })).toBe(false);
    expect(isValidLatLng({ lat: 31, lng: 181 })).toBe(false);
    expect(isValidLatLng({ lat: 31 })).toBe(false);
  });

  it("computes haversine distance accurately for short and long spans", () => {
    expect(haversineMeters(ALEX, ALEX)).toBe(0);
    const d = haversineMeters(ALEX, ALEX_NORTH_100);
    expect(d).toBeGreaterThan(99);
    expect(d).toBeLessThan(101);
    // Cairo (30.0444, 31.2357) to Alexandria is ~180 km
    const cairo = { lat: 30.0444, lng: 31.2357 };
    const cairoAlex = haversineMeters(ALEX, cairo);
    expect(cairoAlex).toBeGreaterThan(175_000);
    expect(cairoAlex).toBeLessThan(185_000);
    expect(haversineMeters(ALEX, cairo)).toBeCloseTo(cairoAlex, 6);
  });

  it("withinMeters uses the inclusive boundary", () => {
    expect(withinMeters(ALEX, ALEX_NORTH_100, 150)).toBe(true);
    expect(withinMeters(ALEX, ALEX_NORTH_100, 50)).toBe(false);
  });

  it("bearing and destinationPoint are inverses", () => {
    expect(bearingDegrees(ALEX, ALEX_NORTH_100)).toBeCloseTo(0, 1);
    const east = destinationPoint(ALEX, 90, 200);
    expect(bearingDegrees(ALEX, east)).toBeCloseTo(90, 1);
    expect(haversineMeters(ALEX, east)).toBeCloseTo(200, 1);
    const southWest = destinationPoint(ALEX, 225, 1500);
    expect(bearingDegrees(ALEX, southWest)).toBeCloseTo(225, 1);
    expect(haversineMeters(ALEX, southWest)).toBeCloseTo(1500, 1);
    // bearing wraps into [0, 360)
    expect(
      bearingDegrees(ALEX, destinationPoint(ALEX, 359, 100)),
    ).toBeGreaterThan(358);
    expect(
      bearingDegrees(ALEX, destinationPoint(ALEX, 359, 100)),
    ).toBeLessThanOrEqual(360);
  });

  it("classifyPin mirrors the server 100 m rule", () => {
    expect(classifyPin(null, ALEX)).toEqual({ verdict: "same", meters: 0 });
    expect(classifyPin(undefined, ALEX).verdict).toBe("same");
    expect(classifyPin(ALEX, ALEX_NORTH_99).verdict).toBe("same");
    const atLimit = destinationPoint(ALEX, 10, PIN_CONFLICT_METERS - 0.01);
    expect(classifyPin(ALEX, atLimit).verdict).toBe("same");
    const beyond = destinationPoint(ALEX, 10, PIN_CONFLICT_METERS + 1);
    const verdict = classifyPin(ALEX, beyond);
    expect(verdict.verdict).toBe("differs");
    expect(verdict.meters).toBeGreaterThan(PIN_CONFLICT_METERS);
  });

  it("radarPoint puts north up, east right and clamps far targets to the outer ring", () => {
    const here = radarPoint(ALEX, ALEX, 1500, 120);
    expect(here.ring).toBe(0);
    expect(here.clamped).toBe(false);
    expect(here.y).toBe(-18);
    expect(here.x).toBeCloseTo(0, 5);
    const close = radarPoint(ALEX, destinationPoint(ALEX, 90, 5), 1500, 120);
    expect(close.x).toBeCloseTo(18, 1);
    expect(close.x).toBeLessThan(120);

    const north = radarPoint(ALEX, destinationPoint(ALEX, 0, 750), 1500, 120);
    expect(north.x).toBeCloseTo(0, 5);
    expect(north.y).toBeCloseTo(-60, 3);
    expect(north.ring).toBeCloseTo(0.5, 2);
    expect(north.clamped).toBe(false);

    const east = radarPoint(ALEX, destinationPoint(ALEX, 90, 1500), 1500, 120);
    expect(east.x).toBeCloseTo(120, 1);
    expect(east.y).toBeCloseTo(0, 1);

    const far = radarPoint(ALEX, destinationPoint(ALEX, 180, 5000), 1500, 120);
    expect(far.clamped).toBe(true);
    expect(far.ring).toBe(1);
    expect(far.x).toBeCloseTo(0, 5);
    expect(far.y).toBeCloseTo(120, 1);
    expect(far.meters).toBeGreaterThan(1500);
  });

  it("sortByDistance orders nearest-first without mutating the input", () => {
    const items = [
      { id: "far", pos: destinationPoint(ALEX, 0, 900) },
      { id: "near", pos: destinationPoint(ALEX, 90, 100) },
      { id: "mid", pos: destinationPoint(ALEX, 180, 400) },
      { id: "none", pos: null },
    ];
    const snapshot = items.map((i) => i.id);
    const sorted = sortByDistance(ALEX, items, (i) => i.pos);
    expect(sorted.map((s) => s.id)).toEqual(["near", "mid", "far", "none"]);
    expect(sorted[1].meters).toBeCloseTo(400, 0);
    expect(sorted[3].meters).toBe(Number.POSITIVE_INFINITY);
    expect(items.map((i) => i.id)).toEqual(snapshot);
  });

  it("formatDistance renders metres and kilometres in the requested language", () => {
    expect(formatDistance(80, "en")).toBe("80 m");
    expect(formatDistance(1234, "en")).toBe("1.2 km");
    expect(formatDistance(12500, "en")).toBe("13 km");
    expect(formatDistance(1500, "ar")).toContain("كم");
    expect(formatDistance(Number.NaN, "en")).toBe("");
  });
});
