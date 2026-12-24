import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ApiError } from "../../src/api/client";
import { api } from "../../src/api/endpoints";
import { useLocalQuery } from "../../src/db/hooks";
import { getBuilding } from "../../src/db/queries";
import { haversineMeters, formatDistance, isValidLatLng } from "../../src/geo";
import { syncNow } from "../../src/sync/store";
import {
  Button,
  Callout,
  Card,
  EmptyState,
  ErrorNotice,
  Header,
  LoadingState,
  Screen,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

/**
 * Explicit confirmation for moving a pin more than 100 m from the stored one. The offline outbox never
 * forces pins (the server would reject it as LocationDiffers), so this single write is online-only and
 * requires network + a clear confirmation, after which the server copy is pulled back via sync.
 */
export default function PinConfirmScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{
    buildingId: string;
    lat: string;
    lng: string;
    accuracyM?: string;
  }>();
  const buildingId = String(params.buildingId);
  const lat = Number(params.lat);
  const lng = Number(params.lng);
  const accuracyM = params.accuracyM ? Number(params.accuracyM) : null;
  const valid = isValidLatLng({ lat, lng });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: building } = useLocalQuery(
    () => getBuilding(buildingId),
    ["buildings"],
  );

  if (!valid) {
    return (
      <Screen>
        <Header title={t("pin.confirmUpdate")} onBack={() => nav.back()} />
        <EmptyState icon="location-outline" title={t("errors.validation")} />
      </Screen>
    );
  }

  if (building === undefined) {
    return (
      <Screen>
        <Header title={t("pin.confirmUpdate")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!building) {
    return (
      <Screen>
        <Header title={t("pin.confirmUpdate")} onBack={() => nav.back()} />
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
  const meters = existing ? haversineMeters(existing, { lat, lng }) : 0;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.pinBuilding(buildingId, {
        lat,
        lng,
        accuracyM,
        capturedAt: new Date().toISOString(),
        force: true,
      });
      showToast(t("pin.pinSaved"), "success");
      await syncNow();
      if (router.canGoBack()) router.back();
      else nav.home();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.isNetwork) setError(t("errors.network"));
        else if (e.code === "LocationDiffers")
          setError(t("errors.locationDiffers"));
        else if (e.status === 403) setError(t("errors.forbidden"));
        else if (e.code === "stale_version" || e.code === "concurrency")
          setError(t("errors.staleVersion"));
        else setError(t("errors.generic"));
      } else {
        setError(t("errors.generic"));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={t("pin.confirmUpdate")}
        subtitle={building.name || building.addressLine}
        onBack={() => nav.back()}
      />

      <Callout tone="warn" icon="warning-outline">
        {t("pin.distanceWarning", {
          distance: formatDistance(meters, d.language),
        })}
      </Callout>

      <Card>
        <View style={[styles.row, { flexDirection: d.row }]}>
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: colors.surfaceSubtle },
            ]}
          >
            <Ionicons name="location-outline" size={22} color={colors.slate} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
              {t("pin.oldPin")}
            </Text>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {existing
                ? `${existing.lat.toFixed(5)}, ${existing.lng.toFixed(5)}`
                : t("building.unpinned")}
            </Text>
          </View>
        </View>
        <View style={[styles.row, { flexDirection: d.row }]}>
          <View
            style={[styles.iconCircle, { backgroundColor: colors.primarySoft }]}
          >
            <Ionicons name="location" size={22} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
              {t("pin.newPin")}
            </Text>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {lat.toFixed(5)}, {lng.toFixed(5)}
              {accuracyM
                ? ` · ${t("pin.accuracy", { m: Math.round(accuracyM) })}`
                : ""}
            </Text>
          </View>
        </View>
      </Card>

      <Callout tone="info" icon="cloud-upload-outline">
        {t("pin.confirmOnlineHint")}
      </Callout>

      {error ? (
        <ErrorNotice message={error} onRetry={() => void confirm()} />
      ) : null}

      <Button
        label={t("pin.forcePin")}
        icon="shield-checkmark-outline"
        loading={busy}
        onPress={() => void confirm()}
      />
      <Button
        label={t("common.cancel")}
        variant="ghost"
        disabled={busy}
        onPress={() => nav.back()}
      />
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
