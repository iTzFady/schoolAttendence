/**
 * Single home for every distance / bearing / radar projection used by the app.
 * Screens and the DB layer must import from here instead of re-implementing math.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

/** Server rule: a new pin further than this from the stored pin is a 409 LocationDiffers unless forced. */
export const PIN_CONFLICT_METERS = 100;

/** Mean Earth radius in metres (WGS84 mean radius). */
const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;
const toDeg = (rad: number): number => (rad * 180) / Math.PI;

export function isValidLatLng(
  p: Partial<LatLng> | null | undefined,
): p is LatLng {
  return (
    !!p &&
    typeof p.lat === "number" &&
    typeof p.lng === "number" &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

/** Great-circle distance in metres between two points (haversine). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function withinMeters(a: LatLng, b: LatLng, limitM: number): boolean {
  return haversineMeters(a, b) <= limitM;
}

/** Initial bearing in degrees (0 = north, clockwise) from `from` to `to`. */
export function bearingDegrees(from: LatLng, to: LatLng): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Point at `distanceM` metres from `origin` along `bearingDeg` (spherical Earth, accurate for city distances).
 * Used to place radar blips and unit-tested against the inverse haversine/bearing pair.
 */
export function destinationPoint(
  origin: LatLng,
  bearingDeg: number,
  distanceM: number,
): LatLng {
  const angular = distanceM / EARTH_RADIUS_M;
  const brng = toRad(bearingDeg);
  const lat1 = toRad(origin.lat);
  const lng1 = toRad(origin.lng);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) +
      Math.cos(lat1) * Math.sin(angular) * Math.cos(brng),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: toDeg(lat2), lng: ((toDeg(lng2) + 540) % 360) - 180 };
}

export type PinVerdict = "same" | "differs";

/** Mirrors the server pin rule: within 100 m of the stored pin is the same building, otherwise it needs confirmation. */
export function classifyPin(
  existing: LatLng | null | undefined,
  captured: LatLng,
): { verdict: PinVerdict; meters: number } {
  if (!isValidLatLng(existing)) return { verdict: "same", meters: 0 };
  const meters = haversineMeters(existing, captured);
  return { verdict: meters > PIN_CONFLICT_METERS ? "differs" : "same", meters };
}

export interface RadarPoint {
  /** SVG coordinates relative to the radar centre (x grows to the right, y grows downwards). */
  x: number;
  y: number;
  /** Real distance in metres from the user. */
  meters: number;
  /** Bearing from the user in degrees (0 = north). */
  bearing: number;
  /** True when the target is beyond the radar radius and was drawn on the outer ring. */
  clamped: boolean;
  /** Fraction of the radar radius (0..1). */
  ring: number;
}

/**
 * Projects a geo point onto the radar canvas: north is up, east is right.
 * Points beyond `radiusM` are clamped to the outer ring so their direction stays readable.
 */
export function radarPoint(
  origin: LatLng,
  target: LatLng,
  radiusM: number,
  canvasRadius: number,
): RadarPoint {
  const meters = haversineMeters(origin, target);
  const bearing = bearingDegrees(origin, target);
  const safeRadius = Math.max(1, radiusM);
  const clamped = meters > safeRadius;
  const ring = Math.min(1, meters / safeRadius);
  // Keep nearby (or co-located) buildings visible and tappable instead of hiding them under the centre marker.
  const r = Math.max(18, ring * canvasRadius);
  const angle = toRad(bearing);
  return {
    x: r * Math.sin(angle),
    y: -r * Math.cos(angle),
    meters,
    bearing,
    clamped,
    ring,
  };
}

/** Short, localized distance label: "٨٠ م" or "١٫٢ كم". */
export function formatDistance(
  meters: number,
  language: string = "ar",
): string {
  if (!Number.isFinite(meters) || meters < 0) return "";
  const locale = language.startsWith("ar") ? "ar-EG" : "en-GB";
  if (meters < 1000) {
    const rounded =
      meters < 100 ? Math.round(meters / 5) * 5 : Math.round(meters / 10) * 10;
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(rounded)} ${language.startsWith("ar") ? "م" : "m"}`;
  }
  const km = meters / 1000;
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: km < 10 ? 1 : 0,
  }).format(km);
  return `${formatted} ${language.startsWith("ar") ? "كم" : "km"}`;
}

/** Orders items nearest-first without mutating the input. */
export function sortByDistance<T>(
  origin: LatLng,
  items: T[],
  locate: (item: T) => Partial<LatLng> | null | undefined,
): Array<T & { meters: number }> {
  return items
    .map((item) => {
      const p = locate(item);
      return {
        item,
        meters: isValidLatLng(p)
          ? haversineMeters(origin, p)
          : Number.POSITIVE_INFINITY,
      };
    })
    .sort((a, b) => a.meters - b.meters)
    .map(({ item, meters }) => ({ ...item, meters }));
}
