import { StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT } from "react-native-maps";
import { Callout, EmptyState } from "../ui";
import type { BuildingRadarEntry } from "../db/queries";
import type { UserLocation } from "../location";
import { colors } from "../theme/tokens";
import { useTranslation } from "react-i18next";

export interface MapViewNativeProps {
  buildings: BuildingRadarEntry[];
  user: UserLocation | null;
  onOpen: (buildingId: string) => void;
}

/** Native interactive map (react-native-maps). Web uses MapViewNative.web.tsx instead. */
export default function MapViewNative({
  buildings,
  user,
  onOpen,
}: MapViewNativeProps) {
  const { t } = useTranslation();
  if (buildings.length === 0) {
    return <EmptyState icon="map-outline" title={t("radar.noBuildings")} />;
  }
  const center = user ?? {
    lat: buildings[0].building.lat ?? 0,
    lng: buildings[0].building.lng ?? 0,
  };
  return (
    <View style={styles.container}>
      <MapView
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={{
          latitude: center.lat,
          longitude: center.lng,
          latitudeDelta: 0.06,
          longitudeDelta: 0.06,
        }}
        showsUserLocation={!!user}
      >
        {user ? (
          <Marker
            coordinate={{ latitude: user.lat, longitude: user.lng }}
            title={t("map.myLocation")}
            pinColor={colors.primary}
          />
        ) : null}
        {buildings.map((entry) => (
          <Marker
            key={entry.building.id}
            coordinate={{
              latitude: entry.building.lat as number,
              longitude: entry.building.lng as number,
            }}
            title={entry.building.name ?? entry.building.addressLine ?? ""}
            description={[
              entry.building.area,
              t("radar.childrenCount", { count: entry.childrenCount }),
            ]
              .filter(Boolean)
              .join(" · ")}
            pinColor={entry.maxPriority >= 60 ? colors.absent : colors.primary}
            onCalloutPress={() => onOpen(entry.building.id)}
          />
        ))}
      </MapView>
      <View style={styles.hint}>
        <Callout tone="info">{t("map.tapHint")}</Callout>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: colors.surfaceSubtle,
  },
  hint: { position: "absolute", left: 12, right: 12, bottom: 12 },
});
