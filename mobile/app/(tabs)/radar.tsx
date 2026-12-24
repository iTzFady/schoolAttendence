import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { StatusBar } from "expo-status-bar";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getRadarBuildings,
  type BuildingRadarEntry,
} from "../../src/db/queries";
import { getCurrentLocation, type UserLocation } from "../../src/location";
import {
  formatDistance,
  isValidLatLng,
  radarPoint,
  sortByDistance,
} from "../../src/geo";
import { priorityBand } from "../../src/priority";
import { BuildingCard } from "../../src/components/BuildingCard";
import {
  Button,
  Callout,
  Card,
  Chip,
  EmptyState,
  IconButton,
  LoadingState,
  Pill,
  Segmented,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { colors, fonts, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

const RADIUS_M = 1500;
const CANVAS = 300;
const R = 124;
const C = CANVAS / 2;

const blipColor = (score: number): string => {
  const band = priorityBand(score);
  return band === "high"
    ? "#F87171"
    : band === "medium"
      ? colors.amber
      : colors.radarLime;
};

export default function RadarScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const [user, setUser] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [mode, setMode] = useState<"radar" | "list">("radar");
  const [sort, setSort] = useState<"distance" | "priority">("distance");
  const spin = useRef(new Animated.Value(0)).current;

  const { data, loading } = useLocalQuery(async () => {
    const all = await getRadarBuildings();
    return {
      all,
      pinned: all.filter((b) => b.hasLocation),
      unpinned: all.filter((b) => !b.hasLocation && b.childrenCount > 0),
    };
  }, [...TABLES.radar]);

  const locate = useCallback(async () => {
    setLocating(true);
    try {
      const location = await getCurrentLocation();
      setUser(location);
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    void locate();
  }, [locate]);

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 6000,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [spin]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });
  const origin = useMemo(
    () => (user ? { lat: user.lat, lng: user.lng } : null),
    [user],
  );

  const ranked = useMemo(() => {
    const pinned = data?.pinned ?? [];
    if (origin) {
      const withDistance = sortByDistance(origin, pinned, (b) => ({
        lat: b.building.lat as number,
        lng: b.building.lng as number,
      }));
      return sort === "priority"
        ? [...withDistance].sort(
            (a, b) => b.maxPriority - a.maxPriority || a.meters - b.meters,
          )
        : withDistance;
    }
    return pinned
      .map((b) => ({ ...b, meters: Number.POSITIVE_INFINITY }))
      .sort((a, b) => b.maxPriority - a.maxPriority);
  }, [data, origin, sort]);

  const blips = useMemo(() => {
    if (!origin) return [];
    return ranked
      .map((entry) => {
        const lat = entry.building.lat as number;
        const lng = entry.building.lng as number;
        if (!isValidLatLng({ lat, lng })) return null;
        return { entry, point: radarPoint(origin, { lat, lng }, RADIUS_M, R) };
      })
      .filter(
        (
          b,
        ): b is {
          entry: (typeof ranked)[number];
          point: ReturnType<typeof radarPoint>;
        } => b !== null,
      )
      .sort((a, b) => b.point.meters - a.point.meters);
  }, [origin, ranked]);

  const unpinned = data?.unpinned ?? [];
  const visibleList = mode === "radar" ? ranked.slice(0, 4) : ranked;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.titleRow, { flexDirection: d.row }]}>
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.h1,
                {
                  textAlign: d.textAlign,
                  writingDirection: d.writingDirection,
                },
              ]}
            >
              {t("radar.title")}
            </Text>
            <Text
              style={[
                styles.subtitle,
                {
                  textAlign: d.textAlign,
                  writingDirection: d.writingDirection,
                },
              ]}
            >
              {t("radar.radius", {
                m: new Intl.NumberFormat(d.rtl ? "ar-EG" : "en-GB").format(
                  RADIUS_M,
                ),
              })}
            </Text>
          </View>
          <IconButton
            icon="refresh"
            label={t("map.locateMe")}
            tone="surface"
            onPress={() => void locate()}
          />
        </View>

        <SyncBar dark />

        <Segmented
          dark
          options={[
            { key: "radar", label: t("radar.radar"), icon: "radio-outline" },
            { key: "list", label: t("radar.list"), icon: "list-outline" },
          ]}
          value={mode}
          onChange={setMode}
        />

        {mode === "radar" ? (
          <View style={styles.radarCard}>
            <View style={styles.canvasWrap}>
              <Svg width={CANVAS} height={CANVAS}>
                <Circle
                  cx={C}
                  cy={C}
                  r={R}
                  stroke={colors.radarRing}
                  strokeWidth={2}
                  fill="none"
                />
                <Circle
                  cx={C}
                  cy={C}
                  r={(R * 2) / 3}
                  stroke={colors.radarRing}
                  strokeWidth={1.5}
                  fill="none"
                />
                <Circle
                  cx={C}
                  cy={C}
                  r={R / 3}
                  stroke={colors.radarRing}
                  strokeWidth={1}
                  fill="none"
                />
                <Line
                  x1={C - R}
                  y1={C}
                  x2={C + R}
                  y2={C}
                  stroke={colors.radarRing}
                  strokeWidth={1}
                />
                <Line
                  x1={C}
                  y1={C - R}
                  x2={C}
                  y2={C + R}
                  stroke={colors.radarRing}
                  strokeWidth={1}
                />
                <Circle
                  cx={C}
                  cy={C}
                  r={8}
                  fill={colors.radarCyan}
                  opacity={0.25}
                />
                <Circle cx={C} cy={C} r={4} fill={colors.radarCyan} />
                {origin
                  ? blips.map(({ entry, point }) => (
                      <G
                        key={entry.building.id}
                        onPress={() => nav.building(entry.building.id)}
                      >
                        <Circle
                          cx={C + point.x}
                          cy={C + point.y}
                          r={16}
                          fill={blipColor(entry.maxPriority)}
                          opacity={0.18}
                        />
                        <Circle
                          cx={C + point.x}
                          cy={C + point.y}
                          r={9}
                          fill={blipColor(entry.maxPriority)}
                          stroke={colors.radarBg}
                          strokeWidth={2}
                        />
                        <SvgText
                          x={C + point.x}
                          y={C + point.y + 4}
                          fill={colors.radarBg}
                          fontSize={11}
                          fontWeight="700"
                          textAnchor="middle"
                        >
                          {String(entry.childrenCount)}
                        </SvgText>
                      </G>
                    ))
                  : null}
                <SvgText
                  x={C}
                  y={C + 22}
                  fill={colors.radarMuted}
                  fontSize={11}
                  textAnchor="middle"
                >
                  {origin ? t("radar.youAreHere") : "—"}
                </SvgText>
                <SvgText
                  x={C}
                  y={CANVAS - 4}
                  fill={colors.radarMuted}
                  fontSize={11}
                  textAnchor="middle"
                >
                  {formatDistance(RADIUS_M, d.language)}
                </SvgText>
              </Svg>
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  styles.sweepWrap,
                  { transform: [{ rotate }] },
                ]}
              >
                <View style={styles.sweepLine} />
              </Animated.View>
              {!origin && !locating ? (
                <View style={styles.radarOverlay}>
                  <Ionicons
                    name="location-outline"
                    size={32}
                    color={colors.radarMuted}
                  />
                  <Text style={[styles.overlayText, { textAlign: "center" }]}>
                    {t("radar.locationNeeded")}
                  </Text>
                  <Button
                    label={t("map.locateMe")}
                    icon="locate-outline"
                    compact
                    onPress={() => void locate()}
                  />
                </View>
              ) : null}
              {locating ? (
                <View style={styles.radarOverlay}>
                  <ActivityIndicator color={colors.radarCyan} />
                </View>
              ) : null}
            </View>
            <View style={[styles.legend, { flexDirection: d.row }]}>
              <LegendDot color={colors.radarLime} label={t("child.normal")} />
              <LegendDot
                color={colors.amber}
                label={`${t("child.priority")} ${t("child.highRisk")}`}
              />
              <LegendDot color="#F87171" label={t("child.highRisk")} />
            </View>
          </View>
        ) : null}

        {unpinned.length > 0 ? (
          <Card onPress={() => nav.unpinned()} style={styles.unpinnedCard}>
            <View style={[styles.unpinnedRow, { flexDirection: d.row }]}>
              <View style={styles.unpinnedIcon}>
                <Ionicons name="location-outline" size={22} color="#78350F" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[txt.title, { textAlign: d.textAlign }]}>
                  {t("radar.needsPinning")}
                </Text>
                <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                  {t("radar.childrenCount", {
                    count: unpinned.reduce((s, b) => s + b.childrenCount, 0),
                  })}
                </Text>
              </View>
              <Pill label={String(unpinned.length)} tone="amber" />
              <Ionicons
                name={d.rtl ? "chevron-back" : "chevron-forward"}
                size={20}
                color={colors.outline}
              />
            </View>
          </Card>
        ) : (
          <Card onPress={() => nav.pinned()} style={styles.unpinnedCard}>
            <View style={[styles.unpinnedRow, { flexDirection: d.row }]}>
              <Ionicons
                name="checkmark-done-circle"
                size={24}
                color={colors.present}
              />
              <Text
                style={[txt.bodyStrong, { flex: 1, textAlign: d.textAlign }]}
              >
                {t("radar.allPinned")}
              </Text>
              <Text style={[txt.caption, { color: colors.primary }]}>
                {t("radar.allPinnedList")}
              </Text>
            </View>
          </Card>
        )}

        {mode === "list" ? (
          <View style={[styles.sortRow, { flexDirection: d.row }]}>
            <Chip
              label={t("radar.sortDistance")}
              icon="navigate-outline"
              selected={sort === "distance"}
              onPress={() => setSort("distance")}
            />
            <Chip
              label={t("radar.sortPriority")}
              icon="flame-outline"
              selected={sort === "priority"}
              onPress={() => setSort("priority")}
            />
            {ranked.length > 0 ? (
              <Text style={styles.countText}>{String(ranked.length)}</Text>
            ) : null}
          </View>
        ) : null}

        {loading && !data ? (
          <LoadingState />
        ) : ranked.length === 0 ? (
          <EmptyState icon="radio-outline" title={t("radar.noBuildings")} />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {visibleList.map((entry) => (
              <BuildingCard
                key={entry.building.id}
                entry={entry}
                meters={
                  origin && Number.isFinite(entry.meters) ? entry.meters : null
                }
                onPress={() => nav.building(entry.building.id)}
              />
            ))}
            {mode === "radar" && ranked.length > 4 ? (
              <Button
                label={t("common.viewAll")}
                variant="ghost"
                onPress={() => setMode("list")}
              />
            ) : null}
          </View>
        )}

        {origin ? (
          <Text style={styles.accuracy}>
            {user?.accuracyM
              ? t("pin.accuracy", { m: Math.round(user.accuracyM) })
              : ""}
          </Text>
        ) : null}

        {unpinned.length > 0 ? (
          <Callout tone="warn" icon="information-circle-outline">
            {t("radar.unpinnedSubtitle")}
          </Callout>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.radarBg },
  scroll: {
    paddingHorizontal: spacing.page,
    paddingBottom: 56,
    gap: spacing.md,
  },
  titleRow: { alignItems: "center", gap: spacing.sm, paddingTop: spacing.sm },
  h1: {
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 32,
    color: colors.radarText,
  },
  subtitle: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.radarMuted,
  },
  radarCard: {
    backgroundColor: colors.radarSurface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.radarRing,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  canvasWrap: {
    width: CANVAS,
    height: CANVAS,
    alignItems: "center",
    justifyContent: "center",
  },
  sweepWrap: { alignItems: "center" },
  sweepLine: {
    width: 2,
    height: R,
    backgroundColor: colors.radarCyan,
    opacity: 0.45,
    marginTop: C - R,
  },
  radarOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  overlayText: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 24,
    color: colors.radarText,
  },
  legend: {
    flexWrap: "wrap",
    gap: spacing.md,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.radarMuted,
  },
  unpinnedCard: { borderColor: "#FDE68A", backgroundColor: colors.amberSoft },
  unpinnedRow: { alignItems: "center", gap: spacing.sm },
  unpinnedIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FDE68A",
    alignItems: "center",
    justifyContent: "center",
  },
  sortRow: { alignItems: "center", gap: spacing.sm },
  countText: {
    flex: 1,
    textAlign: "right",
    fontFamily: fonts.medium,
    color: colors.radarMuted,
    fontSize: 14,
  },
  accuracy: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.radarMuted,
    textAlign: "center",
  },
});
