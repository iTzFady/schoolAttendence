import { View, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { Callout, txt, useDir } from "../ui";
import type { BuildingRadarEntry } from "../db/queries";
import type { UserLocation } from "../location";

export interface MapViewNativeProps {
  buildings: BuildingRadarEntry[];
  user: UserLocation | null;
  onOpen: (buildingId: string) => void;
}

/** Web fallback: react-native-maps has no web implementation, so we explain and show the address list. */
export default function MapViewNative({ buildings }: MapViewNativeProps) {
  const { t } = useTranslation();
  const d = useDir();
  return (
    <View style={{ gap: 12 }}>
      <Callout tone="info" icon="map-outline">
        {t("map.webFallback")}
      </Callout>
      {buildings.length === 0 ? (
        <Text style={[txt.muted, { textAlign: d.textAlign }]}>
          {t("radar.noBuildings")}
        </Text>
      ) : (
        buildings.slice(0, 3).map((entry) => (
          <Text
            key={entry.building.id}
            style={[txt.caption, { textAlign: d.textAlign }]}
            numberOfLines={1}
          >
            {entry.building.name} · {entry.building.area}
          </Text>
        ))
      )}
    </View>
  );
}
