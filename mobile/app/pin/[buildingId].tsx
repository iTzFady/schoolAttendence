import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { canWrite, currentRole } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { getBuilding } from "../../src/db/queries";
import { pinBuildingOffline } from "../../src/db/writes";
import { classifyPin, formatDistance, isValidLatLng } from "../../src/geo";
import { getCurrentLocation, type UserLocation } from "../../src/location";
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Header,
  LoadingState,
  Pill,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, fonts, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function PinScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{ buildingId: string }>();
  const buildingId = String(params.buildingId);
  const writable = canWrite(currentRole());

  const [location, setLocation] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: building, loading } = useLocalQuery(
    () => getBuilding(buildingId),
    ["buildings", "households", "children"],
  );

  if (loading && building === undefined) {
    return (
      <Screen>
        <Header title={t("pin.title")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!building) {
    return (
      <Screen>
        <Header title={t("pin.title")} onBack={() => nav.back()} />
        <EmptyState icon="business-outline" title={t("errors.notFound")} />
      </Screen>
    );
  }

  const existing = isValidLatLng({
    lat: building.lat ?? NaN,
    lng: building.lng ?? NaN,
  })
    ? { lat: building.lat as number, lng: building.lng as number }
    : null;
  const check = location
    ? classifyPin(existing, { lat: location.lat, lng: location.lng })
    : null;
  const differs = check?.verdict === "differs";

  const capture = async () => {
    setLocating(true);
    const loc = await getCurrentLocation();
    setLocating(false);
    if (!loc) {
      showToast(t("pin.locationUnavailable"), "error");
      return;
    }
    setLocation(loc);
  };

  const saveOffline = async () => {
    if (!location) return;
    setSaving(true);
    try {
      await pinBuildingOffline({
        buildingId,
        lat: location.lat,
        lng: location.lng,
        accuracyM: location.accuracyM,
      });
      showToast(t("pin.pinSaved"), "success");
      if (router.canGoBack()) router.back();
      else nav.home();
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setSaving(false);
    }
  };

  const goConfirm = () => {
    if (!location) return;
    router.replace({
      pathname: "/pin/confirm",
      params: {
        buildingId,
        lat: String(location.lat),
        lng: String(location.lng),
        ...(location.accuracyM != null
          ? { accuracyM: String(location.accuracyM) }
          : {}),
      },
    });
  };

  return (
    <Screen>
      <Header
        title={t("pin.title")}
        subtitle={[building.name, building.addressLine, building.area]
          .filter(Boolean)
          .join(" · ")}
        onBack={() => nav.back()}
      />
      <SyncBar />

      {!writable ? (
        <Callout tone="info" icon="eye-outline">
          {t("common.readOnly")}
        </Callout>
      ) : null}

      <Card>
        <View style={[styles.row, { flexDirection: d.row }]}>
          <View
            style={[
              styles.iconCircle,
              {
                backgroundColor: existing
                  ? colors.presentSoft
                  : colors.amberSoft,
              },
            ]}
          >
            <Ionicons
              name="location"
              size={22}
              color={existing ? colors.present : "#B45309"}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
              {existing ? t("pin.oldPin") : t("building.unpinned")}
            </Text>
            {existing ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {existing.lat.toFixed(5)}, {existing.lng.toFixed(5)}
              </Text>
            ) : (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("radar.locationMissing")}
              </Text>
            )}
          </View>
          {existing ? (
            <Pill label={t("building.pinned")} tone="green" />
          ) : (
            <Pill label={t("building.unpinned")} tone="amber" />
          )}
        </View>
      </Card>

      <Callout tone="info" icon="information-circle-outline">
        {t("pin.hint")}
      </Callout>

      <Button
        label={location ? t("pin.getLocation") : t("pin.getLocation")}
        icon="locate-outline"
        loading={locating}
        disabled={!writable || !!location}
        onPress={() => void capture()}
      />

      {location ? (
        <Card>
          <View style={[styles.row, { flexDirection: d.row }]}>
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: colors.primarySoft },
              ]}
            >
              <Ionicons name="navigate" size={22} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                {t("pin.newLocation")}
              </Text>
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                {location.accuracyM
                  ? ` · ${t("pin.accuracy", { m: Math.round(location.accuracyM) })}`
                  : ""}
              </Text>
            </View>
            {check ? (
              <Pill
                label={
                  existing
                    ? formatDistance(check.meters, d.language)
                    : t("building.unpinned")
                }
                tone={differs ? "red" : "green"}
                icon={differs ? "warning-outline" : "checkmark-circle-outline"}
              />
            ) : null}
          </View>

          {differs && check ? (
            <Callout tone="warn" icon="warning-outline">
              {t("pin.distanceWarning", {
                distance: formatDistance(check.meters, d.language),
              })}
            </Callout>
          ) : null}

          {differs ? (
            <Button
              label={t("pin.confirmUpdate")}
              icon="shield-checkmark-outline"
              onPress={goConfirm}
              disabled={!writable}
            />
          ) : (
            <Button
              label={t("common.save")}
              icon="checkmark-done"
              loading={saving}
              onPress={() => void saveOffline()}
              disabled={!writable}
            />
          )}
          <Text style={[txt.caption, { textAlign: "center", fontSize: 13 }]}>
            {existing
              ? differs
                ? t("pin.confirmOnlineHint")
                : t("pin.hint")
              : t("pin.hint")}
          </Text>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
