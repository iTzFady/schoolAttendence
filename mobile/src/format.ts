import type { TFunction } from "i18next";

const localeOf = (language: string): string =>
  language.startsWith("ar") ? "ar-EG" : "en-GB";

export function formatDate(
  value: string | number | Date | null | undefined,
  language: string,
): string {
  if (value === null || value === undefined || value === "") return "—";
  const date =
    value instanceof Date
      ? value
      : typeof value === "number"
        ? new Date(value)
        : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(localeOf(language), {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatTime(
  value: string | number | Date | null | undefined,
  language: string,
): string {
  if (value === null || value === undefined || value === "") return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(localeOf(language), {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

/** Human relative time using i18n keys (common.minutesAgo / hoursAgo / daysAgo / now). */
export function formatRelative(
  value: string | number | Date | null | undefined,
  t: TFunction,
  language: string,
): string {
  if (value === null || value === undefined || value === "")
    return t("common.never");
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return t("common.never");
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin < 1) return t("common.now");
  if (diffMin < 60) return t("common.minutesAgo", { count: diffMin });
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return t("common.hoursAgo", { count: diffH });
  const diffD = Math.floor(diffH / 24);
  if (diffD <= 14) return t("common.daysAgo", { count: diffD });
  return formatDate(date, language);
}

export function formatPercent(rate: number, language: string): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(rate) ? rate : 0));
  try {
    return new Intl.NumberFormat(localeOf(language), {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(clamped);
  } catch {
    return `${Math.round(clamped * 100)}%`;
  }
}

export function initials(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "؟";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[1][0]}`;
}

export function ageYears(
  dateOfBirth: number | null | undefined,
): number | null {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

export function householdLine(
  household:
    | { familyName?: string; unitLabel?: string; floor?: string }
    | null
    | undefined,
  fallback: string,
): string {
  if (!household) return fallback;
  const parts = [
    household.familyName,
    household.unitLabel,
    household.floor,
  ].filter((p): p is string => !!p && p.trim().length > 0);
  return parts.length > 0 ? parts.join(" · ") : fallback;
}

export const ATTENDANCE_TONES: Record<
  string,
  "green" | "red" | "amber" | "slate"
> = {
  Present: "green",
  Absent: "red",
  Late: "amber",
  Excused: "slate",
};

export function normalizePhone(phone: string | null | undefined): string {
  return (phone ?? "").replace(/[^\d+]/g, "");
}
