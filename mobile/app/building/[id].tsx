import React from "react";
import { Image as RNImage } from "react-native";
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { canWrite, currentRole } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getBuilding,
  listHouseholdsByBuilding,
  listPhotos,
} from "../../src/db/queries";
import type { LocationPhotoModel } from "../../src/db/models";
import { useSignedUrl } from "../../src/media";
import { formatDate, formatRelative, formatTime } from "../../src/format";
import { isValidLatLng, formatDistance } from "../../src/geo";
import {
  Avatar,
  Button,
  Callout,
  Card,
  EmptyState,
  Header,
  LoadingState,
  Pill,
  Screen,
  SectionTitle,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { colors, fonts, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function BuildingScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const buildingId = String(params.id);
  const writable = canWrite(currentRole());

  const { data, loading } = useLocalQuery(async () => {
    const building = await getBuilding(buildingId);
    if (!building) return null;
    const [households, photos] = await Promise.all([
      listHouseholdsByBuilding(buildingId),
      listPhotos(buildingId),
    ]);
    return { building, households, photos };
  }, [...TABLES.radar, ...TABLES.photos]);

  if (loading && !data) {
    return (
      <Screen>
        <Header title={t("building.details")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <Header title={t("building.details")} onBack={() => nav.back()} />
        <EmptyState icon="business-outline" title={t("errors.notFound")} />
      </Screen>
    );
  }

  const { building, households, photos } = data;
  const hasPin = isValidLatLng({
    lat: building.lat ?? NaN,
    lng: building.lng ?? NaN,
  });
  const openMaps = () => {
    if (!hasPin) return;
    const lat = building.lat as number;
    const lng = building.lng as number;
    const url = Platform.select({
      ios: `maps:0,0?q=${lat},${lng}`,
      android: `geo:0,0?q=${lat},${lng}`,
      default: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    });
    if (url) Linking.openURL(url).catch(() => undefined);
  };
  const title = building.name || building.addressLine || t("building.details");

  return (
    <Screen refreshable>
      <Header
        title={title}
        subtitle={[building.addressLine, building.area, building.city]
          .filter(Boolean)
          .join(" · ")}
        onBack={() => nav.back()}
      />
      <SyncBar />

      {!hasPin ? (
        <Callout tone="warn" icon="location-outline">
          {t("radar.unpinnedSubtitle")}
        </Callout>
      ) : null}

      <Card>
        <View style={[styles.rowBetween, { flexDirection: d.row }]}>
          <View style={[styles.row, { flexDirection: d.row, flex: 1 }]}>
            <View
              style={[
                styles.iconCircle,
                {
                  backgroundColor: hasPin
                    ? colors.presentSoft
                    : colors.amberSoft,
                },
              ]}
            >
              <Ionicons
                name="location"
                size={20}
                color={hasPin ? colors.present : "#B45309"}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                {hasPin ? t("building.pinned") : t("building.unpinned")}
              </Text>
              {hasPin ? (
                <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                  {building.lat?.toFixed(5)}, {building.lng?.toFixed(5)}
                </Text>
              ) : null}
              {hasPin && building.locationCapturedAt ? (
                <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                  {t("pin.capturedAt")}:{" "}
                  {formatRelative(building.locationCapturedAt, t, d.language)}
                </Text>
              ) : null}
            </View>
          </View>
          {hasPin ? (
            <Pill
              label={
                building.locationSource === "VisitCaptured"
                  ? t("visit.visited")
                  : building.locationSource
              }
              tone="teal"
            />
          ) : null}
        </View>
        {hasPin ? (
          <Button
            label={t("pin.updatePin")}
            variant="secondary"
            icon="locate-outline"
            onPress={() => nav.pin(building.id)}
            disabled={!writable}
          />
        ) : (
          <Button
            label={t("radar.pinLocation")}
            icon="locate-outline"
            onPress={() => nav.pin(building.id)}
            disabled={!writable}
          />
        )}
        {hasPin ? (
          <Button
            label={t("building.openMap")}
            variant="ghost"
            icon="map-outline"
            onPress={openMaps}
          />
        ) : null}
        {!writable ? (
          <Callout tone="info" icon="eye-outline">
            {t("common.readOnly")}
          </Callout>
        ) : null}
      </Card>

      {building.entranceNotes ? (
        <Callout
          tone="info"
          icon="information-circle-outline"
        >{`${t("building.entranceNotes")}: ${building.entranceNotes}`}</Callout>
      ) : null}

      <SectionTitle
        title={t("building.photos")}
        actionLabel={writable ? t("building.addPhoto") : undefined}
        onAction={
          writable
            ? () =>
                nav.photoCamera({
                  buildingId: building.id,
                  householdId: households[0]?.household.id,
                })
            : undefined
        }
      />
      {photos.length === 0 ? (
        <Card>
          <Text style={[txt.caption, { textAlign: d.textAlign }]}>
            {t("building.noPhotos")}
          </Text>
          {writable ? (
            <Button
              label={t("building.addPhoto")}
              icon="camera-outline"
              variant="secondary"
              onPress={() =>
                nav.photoCamera({
                  buildingId: building.id,
                  householdId: households[0]?.household.id,
                })
              }
            />
          ) : null}
        </Card>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.sm, paddingVertical: 4 }}
        >
          {photos.map((photo) => (
            <PhotoThumb key={photo.id} photo={photo} />
          ))}
          {writable ? (
            <Pressable
              onPress={() =>
                nav.photoCamera({
                  buildingId: building.id,
                  householdId: households[0]?.household.id,
                })
              }
              accessibilityRole="button"
              accessibilityLabel={t("building.addPhoto")}
              style={[
                styles.addPhoto,
                {
                  borderColor: colors.primary,
                  backgroundColor: colors.primarySoft,
                },
              ]}
            >
              <Ionicons
                name="camera-outline"
                size={26}
                color={colors.primary}
              />
              <Text
                style={[
                  txt.caption,
                  { color: colors.primary, textAlign: "center" },
                ]}
              >
                {t("building.addPhoto")}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      )}

      <SectionTitle title={t("building.children")} />
      {households.length === 0 ? (
        <EmptyState icon="people-outline" title={t("building.noChildren")} />
      ) : (
        households.map(({ household, children }) => (
          <Card key={household.id}>
            <View style={[styles.rowBetween, { flexDirection: d.row }]}>
              <View style={{ flex: 1 }}>
                <Text style={[txt.title, { textAlign: d.textAlign }]}>
                  {household.familyName || t("building.household")}
                </Text>
                <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                  {[
                    household.unitLabel,
                    household.floor,
                    household.primaryPhone,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </Text>
              </View>
              {writable ? (
                <Button
                  label={t("child.visit")}
                  compact
                  icon="walk-outline"
                  onPress={() =>
                    nav.visitNew(household.id, children[0]?.child.id)
                  }
                />
              ) : null}
            </View>
            <View style={{ gap: 2 }}>
              {children.map(({ child, stats }) => (
                <Pressable
                  key={child.id}
                  onPress={() => nav.child(child.id)}
                  accessibilityRole="button"
                  accessibilityLabel={child.fullName}
                  style={[styles.childRow, { flexDirection: d.row }]}
                >
                  <Avatar
                    name={child.fullName}
                    photoKey={child.photoKey}
                    size={40}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                      {child.fullName}
                    </Text>
                    {stats?.highRisk ? (
                      <Text
                        style={[
                          txt.caption,
                          { color: colors.absent, textAlign: d.textAlign },
                        ]}
                      >
                        {t("child.highRisk")}
                      </Text>
                    ) : null}
                  </View>
                  {stats && stats.priorityScore > 0 ? (
                    <Pill
                      label={String(Math.round(stats.priorityScore))}
                      tone={stats.highRisk ? "red" : "teal"}
                    />
                  ) : null}
                  <Ionicons
                    name={d.rtl ? "chevron-back" : "chevron-forward"}
                    size={18}
                    color={colors.outline}
                  />
                </Pressable>
              ))}
            </View>
          </Card>
        ))
      )}
    </Screen>
  );
}

function PhotoThumb({ photo }: { photo: LocationPhotoModel }) {
  const { t } = useTranslation();
  const d = useDir();
  const signed = useSignedUrl(
    photo.localUri ? null : photo.remoteUrl ? null : photo.photoKey || null,
  );
  const uri = photo.localUri || photo.remoteUrl || signed || null;
  return (
    <View style={styles.photoWrap}>
      {uri ? (
        <RNImage
          source={{ uri }}
          style={[styles.photo, { backgroundColor: colors.surfaceSubtle }]}
          resizeMode="cover"
          accessibilityLabel={photo.caption || t("building.photos")}
        />
      ) : (
        <View style={[
            styles.photo,
            styles.photoPlaceholder,
            { backgroundColor: colors.surfaceSubtle },
          ]}>
          <Ionicons name="image-outline" size={26} color={colors.slate} />
        </View>
      )}
      {photo.caption ? (
        <View style={styles.captionBar}>
          <Text
            style={[
              txt.caption,
              { color: colors.white, textAlign: d.textAlign },
            ]}
            numberOfLines={1}
          >
            {photo.caption}
          </Text>
        </View>
      ) : null}
      {photo.pending ? (
        <View style={styles.pendingBadge}>
          <Ionicons name="cloud-upload-outline" size={12} color={colors.navy} />
          <Text style={[styles.pendingText, { color: colors.onAmber }]}>{t("common.pending")}</Text>
        </View>
      ) : null}
      <Text
        style={[txt.caption, { textAlign: d.textAlign, fontSize: 13 }]}
        numberOfLines={1}
      >
        {formatDate(photo.takenAt, d.language)} ·{" "}
        {formatTime(photo.takenAt, d.language)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  rowBetween: { alignItems: "center", gap: spacing.sm },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  photoWrap: { width: 168, gap: 4 },
  photo: {
    width: 168,
    height: 120,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSubtle,
  },
  photoPlaceholder: { alignItems: "center", justifyContent: "center" },
  captionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 84,
    backgroundColor: "rgba(11,42,74,0.55)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
  },
  pendingBadge: {
    position: "absolute",
    top: 6,
    start: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.amber,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pendingText: { fontFamily: fonts.bold, fontSize: 11, color: colors.navy },
  addPhoto: {
    width: 140,
    height: 120,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  childRow: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 8,
    minHeight: 56,
  },
});
