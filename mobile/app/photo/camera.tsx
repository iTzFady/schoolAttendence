import React, { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Callout, Header, Screen, txt, useDir } from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

/** Native camera capture; on web (and when permission is denied) falls back to the gallery picker. */
export default function PhotoCameraScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{
    buildingId: string;
    householdId?: string;
  }>();
  const buildingId = String(params.buildingId ?? "");
  const householdId = params.householdId
    ? String(params.householdId)
    : undefined;
  const isWeb = Platform.OS === "web";

  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const goReview = (uri: string, contentType?: string) => {
    router.push({
      pathname: "/photo/review",
      params: {
        uri,
        buildingId,
        ...(householdId ? { householdId } : {}),
        ...(contentType ? { contentType } : {}),
      },
    });
  };

  const takePicture = async () => {
    if (!cameraRef.current || busy) return;
    setBusy(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.7 });
      if (photo?.uri) goReview(photo.uri, "image/jpeg");
    } catch {
      showToast(t("building.cameraUnavailable"), "error");
    } finally {
      setBusy(false);
    }
  };

  const pickFromGallery = async () => {
    setBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        const asset = result.assets[0];
        goReview(asset.uri, asset.mimeType ?? undefined);
      }
    } catch {
      showToast(t("building.cameraUnavailable"), "error");
    } finally {
      setBusy(false);
    }
  };

  if (isWeb) {
    return (
      <Screen>
        <Header title={t("visit.photo")} onBack={() => nav.back()} />
        <Callout tone="info" icon="camera-outline">
          {t("building.cameraUnavailable")}
        </Callout>
        <Button
          label={t("photo.chooseGallery")}
          icon="images-outline"
          loading={busy}
          onPress={() => void pickFromGallery()}
        />
      </Screen>
    );
  }

  if (!permission) {
    return (
      <Screen>
        <Header title={t("visit.photo")} onBack={() => nav.back()} />
      </Screen>
    );
  }

  if (!permission.granted) {
    return (
      <Screen>
        <Header title={t("visit.photo")} onBack={() => nav.back()} />
        <Callout tone="warn" icon="camera-outline">
          {t("building.cameraUnavailable")}
        </Callout>
        <Button
          label={t("photo.allowCamera")}
          icon="camera-outline"
          onPress={() => {
            void requestPermission();
          }}
        />
        <Button
          label={t("photo.chooseGallery")}
          variant="secondary"
          icon="images-outline"
          loading={busy}
          onPress={() => void pickFromGallery()}
        />
      </Screen>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        onCameraReady={() => setReady(true)}
      />
      <SafeAreaView
        style={styles.overlay}
        edges={["top", "left", "right", "bottom"]}
      >
        <View style={[styles.topBar, { flexDirection: d.row }]}>
          <Pressable
            onPress={() => nav.back()}
            accessibilityRole="button"
            accessibilityLabel={t("common.back")}
            hitSlop={8}
            style={styles.circleBtn}
          >
            <Ionicons
              name={d.rtl ? "chevron-forward" : "chevron-back"}
              size={26}
              color={colors.white}
            />
          </Pressable>
          <Text style={[styles.title, { textAlign: d.textAlign }]}>
            {t("visit.photo")}
          </Text>
          <View style={{ width: 48 }} />
        </View>

        <View style={styles.bottomBar}>
          <Text style={styles.hint}>{t("building.captionPlaceholder")}</Text>
          <View style={[styles.controls, { flexDirection: d.row }]}>
            <Pressable
              onPress={() => void pickFromGallery()}
              accessibilityRole="button"
              accessibilityLabel={t("photo.chooseGallery")}
              style={styles.sideBtn}
            >
              <Ionicons name="images-outline" size={26} color={colors.white} />
            </Pressable>
            <Pressable
              onPress={() => void takePicture()}
              disabled={!ready || busy}
              accessibilityRole="button"
              accessibilityLabel={t("visit.takePhoto")}
              style={({ pressed }) => [
                styles.shutterOuter,
                (!ready || busy) && { opacity: 0.5 },
                pressed && { opacity: 0.8 },
              ]}
            >
              <View style={styles.shutterInner} />
            </Pressable>
            <View style={{ width: 52 }} />
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  overlay: { flex: 1, justifyContent: "space-between" },
  topBar: {
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.page,
    paddingVertical: spacing.sm,
  },
  circleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    color: colors.white,
    fontFamily: "Cairo_700Bold",
    fontSize: 20,
    lineHeight: 28,
  },
  bottomBar: {
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.page,
    paddingBottom: spacing.lg,
  },
  hint: {
    color: colors.white,
    fontFamily: "Cairo_500Medium",
    fontSize: 15,
    textAlign: "center",
    backgroundColor: "rgba(0,0,0,0.4)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radius.full,
    overflow: "hidden",
  },
  controls: { alignItems: "center", gap: spacing.lg },
  sideBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.white,
  },
});
