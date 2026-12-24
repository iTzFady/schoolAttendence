import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { getRadarBuildings } from "../../src/db/queries";
import { getCurrentLocation, type UserLocation } from "../../src/location";
import { sortByDistance } from "../../src/geo";
import MapViewNative from "../../src/components/MapViewNative";
import { BuildingCard } from "../../src/components/BuildingCard";
import {
  Button,
  Header,
  LoadingState,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function MapScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const [user, setUser] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);

  const { data, loading } = useLocalQuery(async () => {
    const all = await getRadarBuildings();
    return all.filter((b) => b.hasLocation);
  }, [...TABLES.radar]);

  const locate = useCallback(async () => {
    setLocating(true);
    try {
      setUser(await getCurrentLocation());
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    void locate();
  }, [locate]);

  const ranked = useMemo(() => {
    const list = data ?? [];
    if (!user)
      return list.map((b) => ({ ...b, meters: Number.POSITIVE_INFINITY }));
    return sortByDistance(user, list, (b) => ({
      lat: b.building.lat as number,
      lng: b.building.lng as number,
    }));
  }, [data, user]);

  return (
    <Screen refreshable>
      <Header
        title={t("map.title")}
        subtitle={data ? t("map.buildings") + ` · ${data.length}` : undefined}
        right={
          <Button
            label={t("map.locateMe")}
            variant="secondary"
            compact
            icon="locate-outline"
            loading={locating}
            onPress={() => void locate()}
          />
        }
      />
      <SyncBar />
      {!user && !locating && data && data.length > 0 ? (
        <Text style={[txt.caption, { textAlign: d.textAlign }]}>
          {t("radar.locationNeeded")}
        </Text>
      ) : null}
      {loading && !data ? (
        <LoadingState />
      ) : (
        <>
          <View style={Platform.OS === "web" ? undefined : { height: 320 }}>
            <MapViewNative
              buildings={data ?? []}
              user={user}
              onOpen={(id) => nav.building(id)}
            />
          </View>
          <View style={{ gap: spacing.sm }}>
            {ranked.map((entry) => (
              <BuildingCard
                key={entry.building.id}
                entry={entry}
                meters={
                  user && Number.isFinite(entry.meters) ? entry.meters : null
                }
                onPress={() => nav.building(entry.building.id)}
              />
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}
