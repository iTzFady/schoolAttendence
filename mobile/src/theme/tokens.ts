/**
 * Riyada design tokens (from design/stitch/DESIGN.md).
 * Arabic-first, 16px minimum readable text, 48px tap targets, 20px page margins,
 * crisp bordered cards instead of heavy shadows.
 */

export const colors = {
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
