import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLocalQuery, TABLES } from "../src/db/hooks";
import { getRadarBuildings } from "../src/db/queries";
import { BuildingCard } from "../src/components/BuildingCard";
import {
  EmptyState,
  Header,
  LoadingState,
  Screen,
  SyncBar,
  txt,
} from "../src/ui";
import { spacing } from "../src/theme/tokens";
import { nav } from "../src/navigation";

/** Buildings that already have a valid pin, ordered by follow-up priority. */
export default function PinnedScreen() {
  const { t } = useTranslation();
  const { data, loading } = useLocalQuery(async () => {
    const all = await getRadarBuildings();
    return all
      .filter((entry) => entry.hasLocation)
      .sort((a, b) => b.maxPriority - a.maxPriority);
  }, [...TABLES.radar]);

  return (
    <Screen refreshable>
      <Header
        title={t("radar.allPinnedList")}
        subtitle={data ? String(data.length) : undefined}
        onBack={() => nav.back()}
      />
      <SyncBar />
      {loading && !data ? (
        <LoadingState />
      ) : !data || data.length === 0 ? (
        <EmptyState icon="location-outline" title={t("radar.noBuildings")} />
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
        </View>
      )}
    </Screen>
  );
}
