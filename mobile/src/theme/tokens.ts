/**
 * Riyada design tokens (from design/stitch/DESIGN.md).
 * Arabic-first, 16px minimum readable text, 48px tap targets, 20px page margins,
 * crisp bordered cards instead of heavy shadows.
 *
 * `colors` is a live palette proxied to the active light/dark theme so shared components and
 * text styles update as soon as the theme changes; `txt` uses getters for the same reason.
 */
import { StyleSheet, type TextStyle } from "react-native";

export const lightColors = {
  primary: "#0F766E",
  onPrimary: "#FFFFFF",
  primarySoft: "#E8F3F0",
  onPrimarySoft: "#003733",
  primaryTint: "#CCFBF1",
  primaryMuted: "#64BAB0",
  navy: "#0B2A4A",
  onNavy: "#FFFFFF",
  amber: "#F59E0B",
  onAmber: "#0B2A4A",
  amberSoft: "#FEF3C7",
  present: "#16A34A",
  presentSoft: "#DCFCE7",
  absent: "#DC2626",
  onAbsent: "#FFFFFF",
  absentSoft: "#FEE2E2",
  slate: "#64748B",
  background: "#F7FAFC",
  onBackground: "#0B2A4A",
  surface: "#FFFFFF",
  onSurface: "#0B2A4A",
  surfaceSubtle: "#F1F5F9",
  border: "#E2E8F0",
  outline: "#CBD5E1",
  radarBg: "#0B1220",
  radarSurface: "#111A2E",
  radarRing: "#1E293B",
  radarCyan: "#22D3EE",
  radarLime: "#A3E635",
  radarText: "#F8FAFC",
  radarMuted: "#94A3B8",
  white: "#FFFFFF",
  black: "#000000",
  overlay: "rgba(11, 42, 74, 0.45)",
} as const;

export type ThemeColors = { [K in keyof typeof lightColors]: string };

export const darkColors: ThemeColors = {
  primary: "#2DD4BF",
  onPrimary: "#042F2E",
  primarySoft: "#123B38",
  onPrimarySoft: "#CCFBF1",
  primaryTint: "#134E4A",
  primaryMuted: "#5EEAD4",
  navy: "#E2E8F0",
  onNavy: "#0B1220",
  amber: "#FBBF24",
  onAmber: "#0B2A4A",
  amberSoft: "#3B2F16",
  present: "#4ADE80",
  presentSoft: "#123B24",
  absent: "#F87171",
  onAbsent: "#450A0A",
  absentSoft: "#451A1A",
  slate: "#94A3B8",
  background: "#08111F",
  onBackground: "#F1F5F9",
  surface: "#101C2C",
  onSurface: "#F1F5F9",
  surfaceSubtle: "#17263A",
  border: "#23364D",
  outline: "#354B66",
  radarBg: "#050B13",
  radarSurface: "#0E1A2B",
  radarRing: "#1E293B",
  radarCyan: "#22D3EE",
  radarLime: "#A3E635",
  radarText: "#F8FAFC",
  radarMuted: "#94A3B8",
  white: "#FFFFFF",
  black: "#000000",
  overlay: "rgba(0, 0, 0, 0.65)",
};

let darkActive = false;

/** Called by the preferences store before React re-renders on a theme change. */
export function setThemeDark(dark: boolean): void {
  darkActive = dark;
}

export function isThemeDark(): boolean {
  return darkActive;
}

export const colors: ThemeColors = new Proxy({} as ThemeColors, {
  get: (_target, prop: string) =>
    (darkActive ? darkColors : lightColors)[prop as keyof ThemeColors],
});

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  section: 48,
  page: 20,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const fonts = {
  regular: "Cairo_400Regular",
  medium: "Cairo_500Medium",
  semibold: "Cairo_600SemiBold",
  bold: "Cairo_700Bold",
} as const;

export const type = {
  display: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 36 },
  h1: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 32 },
  h2: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 28 },
  title: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 26 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 26 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 26 },
  label: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 24 },
  caption: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
} as const;

export const shadow = {
  // Deliberately minimal: the system uses borders, not shadows.
  card: {
    shadowColor: "transparent",
    shadowOpacity: 0,
    elevation: 0,
  },
} as const;

export const minTap = 48;

/**
 * Shared text styles used directly by screens alongside useDir().textAlign.
 * Getter properties are evaluated on every render so dark mode swaps the colours immediately.
 */
export const txt: Record<
  "display" | "h1" | "h2" | "title" | "body" | "bodyStrong" | "label" | "caption" | "muted" | "white",
  TextStyle
> = {
  get display() {
    return { ...type.display, color: colors.onBackground };
  },
  get h1() {
    return { ...type.h1, color: colors.onBackground };
  },
  get h2() {
    return { ...type.h2, color: colors.onBackground };
  },
  get title() {
    return { ...type.title, color: colors.onBackground };
  },
  get body() {
    return { ...type.body, color: colors.onBackground };
  },
  get bodyStrong() {
    return { ...type.bodyStrong, color: colors.onBackground };
  },
  get label() {
    return { ...type.label, color: colors.onBackground };
  },
  get caption() {
    return { ...type.caption, color: colors.slate };
  },
  get muted() {
    return { ...type.body, color: colors.slate };
  },
  get white() {
    return { ...type.body, color: colors.white };
  },
};

export const layout = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  gapSm: { gap: spacing.sm },
  gapMd: { gap: spacing.md },
  gapLg: { gap: spacing.lg },
  pagePad: { paddingHorizontal: spacing.page },
});
