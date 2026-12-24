import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLocalQuery, TABLES } from "../src/db/hooks";
import { listUnpinnedBuildings } from "../src/db/queries";
import { BuildingCard } from "../src/components/BuildingCard";
import {
  Callout,
  EmptyState,
  Header,
  LoadingState,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../src/ui";
import { spacing } from "../src/theme/tokens";
import { nav } from "../src/navigation";

/** "Needs pinning": every building with children that has no valid Location yet. */
export default function UnpinnedScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const { data, loading } = useLocalQuery(
    () => listUnpinnedBuildings(),
    [...TABLES.radar],
  );

  const totalChildren = (data ?? []).reduce(
    (sum, entry) => sum + entry.childrenCount,
    0,
  );

  return (
    <Screen refreshable>
      <Header
        title={t("radar.unpinnedTitle")}
        subtitle={
          data
            ? `${t("radar.childrenCount", { count: totalChildren })} · ${data.length}`
            : undefined
        }
        onBack={() => nav.back()}
      />
      <SyncBar />
      <Callout tone="warn" icon="information-circle-outline">
        {t("radar.unpinnedSubtitle")}
      </Callout>

      {loading && !data ? (
        <LoadingState />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon="checkmark-done-circle-outline"
          title={t("radar.allPinned")}
          text={t("radar.allPinnedSubtitle")}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {data.map((entry) => (
            <BuildingCard
              key={entry.building.id}
              entry={entry}
              meters={null}
              onPress={() => nav.building(entry.building.id)}
            />
          ))}
          <Text style={[txt.caption, { textAlign: d.textAlign }]}>
            {t("radar.unpinnedSubtitle")}
          </Text>
        </View>
      )}
    </Screen>
  );
}
