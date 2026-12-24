import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Ionicons } from "@expo/vector-icons";
import { canWrite, currentRole } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getBuilding,
  getChildClasses,
  getHousehold,
  listAllChildren,
  listHouseholdChildren,
} from "../../src/db/queries";
import {
  pinBuildingOffline,
  recordVisitOffline,
  type VisitOutcome,
} from "../../src/db/writes";
import { classifyPin, isValidLatLng } from "../../src/geo";
import { getCurrentLocation, type UserLocation } from "../../src/location";
import {
  SiblingInput,
  type SiblingMet,
} from "../../src/components/SiblingInput";
import {
  Avatar,
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  FormScaffold,
  Header,
  LoadingState,
  Screen,
  SectionTitle,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, fonts, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

const OUTCOMES: Array<{
  key: VisitOutcome;
  tKey: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  tone: string;
  bg: string;
}> = [
  {
    key: "Visited",
    tKey: "visit.visited",
    icon: "checkmark-circle-outline",
    tone: colors.present,
    bg: colors.presentSoft,
  },
  {
    key: "NotHome",
    tKey: "visit.notHome",
    icon: "home-outline",
    tone: "#B45309",
    bg: colors.amberSoft,
  },
  {
    key: "Phoned",
    tKey: "visit.phoned",
    icon: "call-outline",
    tone: colors.primary,
    bg: colors.primarySoft,
  },
  {
    key: "Refused",
    tKey: "visit.refused",
    icon: "close-circle-outline",
    tone: colors.absent,
    bg: colors.absentSoft,
  },
  {
    key: "MovedAway",
    tKey: "visit.movedAway",
    icon: "car-outline",
    tone: colors.slate,
    bg: colors.surfaceSubtle,
  },
];

interface VisitForm {
  notes: string;
}

export default function NewVisitScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{
    householdId: string;
    childId?: string;
  }>();
  const householdId = String(params.householdId ?? "");
  const writable = canWrite(currentRole());

  const [outcome, setOutcome] = useState<VisitOutcome>("Visited");
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [siblings, setSiblings] = useState<SiblingMet[]>([]);
  const [showSiblings, setShowSiblings] = useState(false);
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const initialized = useRef(false);

  const schema = useMemo(
    () =>
      z.object({
        notes: z.string().max(1000, t("errors.validation")),
      }),
    [t],
  );
  const { control, handleSubmit } = useForm<VisitForm>({
    resolver: zodResolver(schema),
    defaultValues: { notes: "" },
  });

  const { data, loading } = useLocalQuery(async () => {
    const household = await getHousehold(householdId);
    if (!household) return null;
    const [kids, building, all] = await Promise.all([
      listHouseholdChildren(householdId),
      getBuilding(household.buildingId),
      listAllChildren(),
    ]);
    const classNames = new Map<string, string>();
    // children list uses only what's local; class subtitle comes from active enrollments
    for (const entry of all) {
      const classes = await getChildClasses(entry.child.id);
      classNames.set(
        entry.child.id,
        classes.map((c) => c.className).join(" · "),
      );
    }
    return { household, kids, building, all, classNames };
  }, [
    ...TABLES.visits,
    "households",
    "buildings",
    "children",
    "enrollments",
    "classes",
  ]);

  useEffect(() => {
    if (!data || initialized.current) return;
    initialized.current = true;
    const initial: Record<string, boolean> = {};
    for (const kid of data.kids)
      initial[kid.id] = outcome === "Visited" || kid.id === params.childId;
    if (params.childId && data.kids.some((k) => k.id === params.childId))
      initial[params.childId] = true;
    setPresent(initial);
  }, [data, params.childId, outcome]);

  const kids = data?.kids ?? [];
  const household = data?.household;
  const building = data?.building;
  const candidates = useMemo(
    () =>
      (data?.all ?? [])
        .filter((entry) => entry.child.householdId !== householdId)
        .map((entry) => ({
          child: entry.child,
          subtitle: data?.classNames.get(entry.child.id) || undefined,
        })),
    [data, householdId],
  );

  const captureLocation = async () => {
    setLocating(true);
    const loc = await getCurrentLocation();
    setLocating(false);
    if (!loc) {
      showToast(t("pin.locationUnavailable"), "error");
      return;
    }
    setLocation(loc);
    showToast(t("visit.locationCaptured"), "success");
  };

  const openMaps = () => {
    if (!location) return;
    const url = Platform.select({
      ios: `maps:0,0?q=${location.lat},${location.lng}`,
      android: `geo:0,0?q=${location.lat},${location.lng}`,
      default: `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`,
    });
    if (url) Linking.openURL(url).catch(() => undefined);
  };

  const save = async (values: VisitForm) => {
    if (!household) return;
    const childIds = kids.filter((kid) => present[kid.id]).map((kid) => kid.id);
    if (outcome === "Visited" && childIds.length === 0) {
      showToast(t("visit.whoWasPresent"), "error");
      return;
    }
    setSaving(true);
    try {
      const visitedAt = Date.now();
      await recordVisitOffline({
        householdId,
        childIds,
        outcome,
        notes: values.notes?.trim() || null,
        lat: location?.lat ?? null,
        lng: location?.lng ?? null,
        accuracyM: location?.accuracyM ?? null,
        visitedAt,
        siblings: siblings.length > 0 ? siblings : undefined,
      });

      let needsForcePin: { lat: number; lng: number } | null = null;
      if (location && building) {
        const existing = isValidLatLng({
          lat: building.lat ?? NaN,
          lng: building.lng ?? NaN,
        })
          ? { lat: building.lat as number, lng: building.lng as number }
          : null;
        const check = classifyPin(existing, {
          lat: location.lat,
          lng: location.lng,
        });
        if (check.verdict === "same") {
          // First-time pin or same building: saved with the visit through the offline outbox (never forces).
          await pinBuildingOffline({
            buildingId: building.id,
            lat: location.lat,
            lng: location.lng,
            accuracyM: location.accuracyM,
            capturedAt: visitedAt,
          });
        } else {
          needsForcePin = { lat: location.lat, lng: location.lng };
        }
      }

      showToast(t("visit.visitSaved"), "success");
      if (needsForcePin && building) {
        router.replace({
          pathname: "/pin/confirm",
          params: {
            buildingId: building.id,
            lat: String(needsForcePin.lat),
            lng: String(needsForcePin.lng),
            ...(location?.accuracyM != null
              ? { accuracyM: String(location.accuracyM) }
              : {}),
          },
        });
      } else if (router.canGoBack()) {
        router.back();
      } else {
        nav.home();
      }
    } catch (error) {
      showToast(
        error instanceof Error && error.message === "forbidden"
          ? t("errors.forbidden")
          : t("errors.generic"),
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <Screen>
        <Header title={t("visit.newVisit")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data || !household) {
    return (
      <Screen>
        <Header title={t("visit.newVisit")} onBack={() => nav.back()} />
        <EmptyState icon="home-outline" title={t("visit.noHousehold")} />
      </Screen>
    );
  }

  if (!writable) {
    return (
      <Screen>
        <Header title={t("visit.newVisit")} onBack={() => nav.back()} />
        <Callout tone="info" icon="eye-outline">
          {t("common.readOnly")}
        </Callout>
      </Screen>
    );
  }

  const address = [building?.name, building?.addressLine, building?.area]
    .filter(Boolean)
    .join(" · ");
  const hasPin = building
    ? isValidLatLng({ lat: building.lat ?? NaN, lng: building.lng ?? NaN })
    : false;
  const showPresent =
    outcome === "Visited" || outcome === "NotHome" || outcome === "Phoned";

  return (
    <Screen scroll={false} padded={false}>
      <View style={{ flex: 1 }}>
        <FormScaffold
          footer={
            <View style={{ gap: spacing.xs }}>
              <Button
                label={t("visit.saveVisit")}
                icon="checkmark-done"
                loading={saving}
                onPress={handleSubmit(save)}
              />
            </View>
          }
        >
          <Header
            title={t("visit.newVisit")}
            subtitle={
              household.familyName ||
              household.unitLabel ||
              t("child.household")
            }
            onBack={() => nav.back()}
          />
          <SyncBar />

          <Card>
            <View style={[styles.row, { flexDirection: d.row }]}>
              <View style={styles.iconCircle}>
                <Ionicons
                  name="home-outline"
                  size={20}
                  color={colors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                  {household.familyName || t("child.household")}
                </Text>
                <Text
                  style={[txt.caption, { textAlign: d.textAlign }]}
                  numberOfLines={2}
                >
                  {[household.unitLabel, household.floor, address]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </Text>
              </View>
              {building ? (
                <Button
                  label={t("radar.openBuilding")}
                  variant="ghost"
                  compact
                  onPress={() => nav.building(building.id)}
                />
              ) : null}
            </View>
          </Card>

          <SectionTitle title={t("visit.outcome")} />
          <View style={[styles.outcomes, { flexDirection: d.row }]}>
            {OUTCOMES.map((opt) => {
              const selected = outcome === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setOutcome(opt.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.outcomeBtn,
                    {
                      backgroundColor: selected ? opt.bg : colors.surface,
                      borderColor: selected ? opt.tone : colors.border,
                    },
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={22}
                    color={selected ? opt.tone : colors.slate}
                  />
                  <Text
                    style={[
                      styles.outcomeText,
                      { color: selected ? opt.tone : colors.onSurface },
                    ]}
                    numberOfLines={1}
                  >
                    {t(opt.tKey)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {showPresent ? (
            <>
              <SectionTitle title={t("visit.whoWasPresent")} />
              <View style={{ gap: spacing.xs }}>
                {kids.length === 0 ? (
                  <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                    {t("building.noChildren")}
                  </Text>
                ) : (
                  kids.map((kid) => {
                    const checked = !!present[kid.id];
                    return (
                      <Pressable
                        key={kid.id}
                        onPress={() =>
                          setPresent((prev) => ({
                            ...prev,
                            [kid.id]: !prev[kid.id],
                          }))
                        }
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        style={({ pressed }) => [
                          styles.kidRow,
                          {
                            flexDirection: d.row,
                            borderColor: checked
                              ? colors.primary
                              : colors.border,
                            backgroundColor: checked
                              ? "#F0FDFA"
                              : colors.surface,
                          },
                          pressed && { opacity: 0.8 },
                        ]}
                      >
                        <Avatar
                          name={kid.fullName}
                          photoKey={kid.photoKey}
                          size={40}
                        />
                        <Text
                          style={[
                            txt.bodyStrong,
                            { flex: 1, textAlign: d.textAlign },
                          ]}
                          numberOfLines={1}
                        >
                          {kid.fullName}
                        </Text>
                        <Ionicons
                          name={checked ? "checkbox" : "square-outline"}
                          size={24}
                          color={checked ? colors.primary : colors.slate}
                        />
                      </Pressable>
                    );
                  })
                )}
              </View>
            </>
          ) : null}

          <SectionTitle title={t("visit.siblings")} />
          {siblings.length > 0 || showSiblings ? (
            <SiblingInput
              candidates={candidates}
              value={siblings}
              onChange={setSiblings}
            />
          ) : (
            <Button
              label={t("visit.addSibling")}
              variant="secondary"
              compact
              icon="person-add-outline"
              onPress={() => setShowSiblings(true)}
            />
          )}

          <SectionTitle title={t("visit.captureLocation")} />
          <Card>
            {location ? (
              <>
                <View style={[styles.row, { flexDirection: d.row }]}>
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={colors.present}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                      {t("visit.locationCaptured")}
                    </Text>
                    <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                      {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                      {location.accuracyM
                        ? ` · ${t("pin.accuracy", { m: Math.round(location.accuracyM) })}`
                        : ""}
                    </Text>
                  </View>
                </View>
                {building && !hasPin ? (
                  <Callout tone="success" icon="location-outline">
                    {t("radar.pinLocation")}: {t("visit.locationCaptured")}
                  </Callout>
                ) : null}
                {building && hasPin ? (
                  <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                    {classifyPin(
                      {
                        lat: building.lat as number,
                        lng: building.lng as number,
                      },
                      { lat: location.lat, lng: location.lng },
                    ).verdict === "same"
                      ? t("building.pinned")
                      : t("errors.locationDiffers")}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("visit.captureLocationHint")}
              </Text>
            )}
            <View style={[styles.row, { flexDirection: d.row }]}>
              <Button
                label={
                  location ? t("visit.locationCaptured") : t("pin.getLocation")
                }
                variant={location ? "secondary" : "primary"}
                icon={location ? "checkmark-circle-outline" : "locate-outline"}
                loading={locating}
                disabled={!!location}
                onPress={() => void captureLocation()}
                style={{ flex: 1 }}
              />
              {location ? (
                <Button
                  label={t("radar.openBuilding")}
                  variant="ghost"
                  compact
                  icon="map-outline"
                  onPress={openMaps}
                />
              ) : null}
            </View>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("pin.hint")}
            </Text>
          </Card>

          <SectionTitle title={t("visit.notes")} />
          <Controller
            control={control}
            name="notes"
            render={({ field: { value, onChange } }) => (
              <Field
                value={value}
                onChangeText={onChange}
                placeholder={t("visit.notesPlaceholder")}
                multiline
                textAlignVertical="top"
              />
            )}
          />

          {building ? (
            <Callout tone="info" icon="camera-outline">
              {t("visit.addPhotosNote")}
            </Callout>
          ) : null}
        </FormScaffold>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  outcomes: { flexWrap: "wrap", gap: spacing.xs },
  outcomeBtn: {
    width: "31.5%",
    minHeight: 76,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 6,
  },
  outcomeText: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  kidRow: {
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
