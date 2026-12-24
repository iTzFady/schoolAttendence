import React, { useMemo, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { canWrite, currentRole } from "../../src/auth/store";
import { enqueueBuildingPhoto, type PhotoKind } from "../../src/db/writes";
import {
  Button,
  Callout,
  Card,
  Chip,
  Field,
  FormScaffold,
  Header,
  Screen,
  SectionTitle,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

const KINDS: Array<{ key: PhotoKind; tKey: string }> = [
  { key: "BuildingFront", tKey: "building.kindBuildingFront" },
  { key: "Entrance", tKey: "building.kindEntrance" },
  { key: "Landmark", tKey: "building.kindLandmark" },
  { key: "DoorOrNameplate", tKey: "building.kindDoorOrNameplate" },
  { key: "Other", tKey: "building.kindOther" },
];

interface ReviewForm {
  caption: string;
}

function guessContentType(uri: string, explicit?: string): string {
  if (explicit && explicit.startsWith("image/")) return explicit;
  const lower = uri.toLowerCase().split("?")[0];
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".heic")) return "image/heic";
  return "image/jpeg";
}

/** Review a captured address photo, tag it, and queue it for offline upload from the building page. */
export default function PhotoReviewScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{
    uri: string;
    buildingId: string;
    householdId?: string;
    contentType?: string;
  }>();
  const uri = String(params.uri ?? "");
  const buildingId = String(params.buildingId ?? "");
  const householdId = params.householdId ? String(params.householdId) : null;
  const writable = canWrite(currentRole());

  const [kind, setKind] = useState<PhotoKind>("BuildingFront");
  const [saving, setSaving] = useState(false);

  const schema = useMemo(
    () =>
      z.object({
        caption: z.string().max(200, t("errors.validation")),
      }),
    [t],
  );
  const { control, handleSubmit } = useForm<ReviewForm>({
    resolver: zodResolver(schema),
    defaultValues: { caption: "" },
  });

  const save = async (values: ReviewForm) => {
    if (!writable || !uri || !buildingId) return;
    setSaving(true);
    try {
      await enqueueBuildingPhoto({
        buildingId,
        householdId,
        localUri: uri,
        contentType: guessContentType(
          uri,
          params.contentType ? String(params.contentType) : undefined,
        ),
        kind,
        caption: values.caption?.trim() || null,
      });
      showToast(t("building.photoQueued"), "success");
      // Pop camera + review back to the building page (which shows the local photo immediately with a pending badge).
      try {
        router.dismissTo({
          pathname: "/building/[id]",
          params: { id: buildingId },
        });
      } catch {
        if (router.canGoBack()) router.back();
        else nav.building(buildingId);
      }
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen padded={false} scroll={false}>
      <View style={{ flex: 1 }}>
        <FormScaffold
          footer={
            <Button
              label={t("photo.save")}
              icon="cloud-upload-outline"
              loading={saving}
              disabled={!writable || !uri}
              onPress={handleSubmit(save)}
            />
          }
        >
          <Header title={t("visit.reviewPhoto")} onBack={() => nav.back()} />

          {uri ? (
            <View
            style={[
              styles.previewWrap,
              { borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
            ]}
          >
              <Image
                source={{ uri }}
                style={styles.preview}
                resizeMode="cover"
                accessibilityLabel={t("visit.reviewPhoto")}
              />
            </View>
          ) : (
            <Callout tone="warn" icon="image-outline">
              {t("building.cameraUnavailable")}
            </Callout>
          )}

          {!writable ? (
            <Callout tone="info" icon="eye-outline">
              {t("common.readOnly")}
            </Callout>
          ) : null}

          <SectionTitle title={t("visit.photoKind")} />
          <View style={[styles.chips, { flexDirection: d.row }]}>
            {KINDS.map((item) => (
              <Chip
                key={item.key}
                label={t(item.tKey)}
                selected={kind === item.key}
                onPress={() => setKind(item.key)}
              />
            ))}
          </View>

          <SectionTitle title={t("visit.caption")} />
          <Controller
            control={control}
            name="caption"
            render={({ field: { value, onChange } }) => (
              <Field
                value={value}
                onChangeText={onChange}
                placeholder={t("building.captionPlaceholder")}
                maxLength={200}
              />
            )}
          />

          <Card>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("visit.uploadLater")}
            </Text>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("visit.addPhotosNote")}
            </Text>
          </Card>
        </FormScaffold>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  previewWrap: {
    borderRadius: radius.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  preview: { width: "100%", aspectRatio: 4 / 3 },
  chips: { flexWrap: "wrap", gap: spacing.xs },
});
