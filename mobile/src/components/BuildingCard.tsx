import { View, Text, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import type { BuildingRadarEntry } from "../db/queries";
import { Card, Pill, txt, useDir } from "../ui";
import { colors, fonts, spacing } from "../theme/tokens";
import { formatDistance } from "../geo";
import { priorityBand } from "../priority";

export interface BuildingCardProps {
  entry: BuildingRadarEntry;
  /** Distance from the user in metres, when a location fix is available. */
  meters?: number | null;
  onPress: () => void;
}

/** Shared radar/list/map row for a building with its households and follow-up priority. */
export function BuildingCard({ entry, meters, onPress }: BuildingCardProps) {
  const d = useDir();
  const { t } = useTranslation();
  const { building, households, childrenCount, maxPriority, hasLocation } =
    entry;
  const band = priorityBand(maxPriority);
  const priorityTone =
    band === "high" ? "red" : band === "medium" ? "amber" : "teal";
  const address =
    [building.name, building.addressLine, building.area]
      .filter(Boolean)
      .join(" · ") ||
    building.addressLine ||
    t("child.unknown");

  return (
    <Card onPress={onPress} accessibilityLabel={building.name ?? address}>
      <View style={[styles.titleRow, { flexDirection: d.row }]}>
        <Text
          style={[
            txt.title,
            {
              flex: 1,
              textAlign: d.textAlign,
              writingDirection: d.writingDirection,
            },
          ]}
          numberOfLines={2}
        >
          {building.name || building.addressLine || t("child.unknown")}
        </Text>
        {meters !== null && meters !== undefined && Number.isFinite(meters) ? (
          <Pill
            label={formatDistance(meters, d.language)}
            tone="teal"
            icon="navigate-outline"
          />
        ) : null}
      </View>
      {building.name && building.addressLine ? (
        <Text
          style={[
            txt.caption,
            { textAlign: d.textAlign, writingDirection: d.writingDirection },
          ]}
          numberOfLines={2}
        >
          {[building.addressLine, building.area].filter(Boolean).join(" · ")}
        </Text>
      ) : null}
      <View style={[styles.pills, { flexDirection: d.row }]}>
        <Pill
          label={t("radar.childrenCount", { count: childrenCount })}
          tone="navy"
          icon="people-outline"
        />
        {!hasLocation ? (
          <Pill
            label={t("radar.locationMissing")}
            tone="amber"
            icon="location-outline"
          />
        ) : null}
        {maxPriority > 0 ? (
          <Pill
            label={`${t("child.priority")} ${Math.round(maxPriority)}`}
            tone={priorityTone}
            icon="flame-outline"
          />
        ) : null}
      </View>
      {households.slice(0, 2).map((h) => (
        <Text
          key={h.household.id}
          style={[
            styles.familyLine,
            { textAlign: d.textAlign, writingDirection: d.writingDirection },
          ]}
          numberOfLines={1}
        >
          <Text style={{ fontFamily: fonts.semibold }}>
            {h.household.familyName ||
              h.household.unitLabel ||
              t("child.household")}
          </Text>
          {" · "}
          {h.children.map((c) => c.child.fullName).join("، ")}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  titleRow: { alignItems: "flex-start", gap: spacing.sm },
  pills: { flexWrap: "wrap", gap: spacing.xs },
  familyLine: { ...txt.caption, color: colors.onSurface },
});
