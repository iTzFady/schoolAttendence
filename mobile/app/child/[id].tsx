import React, { useCallback, useMemo, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ApiError } from "../../src/api/client";
import { api, type RelativeCard, type TimelineItemDto } from "../../src/api/endpoints";
import { canWrite, currentRole, useAuth } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getChildAttendance,
  getChildBundle,
  getChildRelatives,
  getChildVisits,
  listAllChildren,
  listPendingSuggestions,
} from "../../src/db/queries";
import { logContactOffline } from "../../src/db/writes";
import {
  ageYears,
  formatDate,
  formatPercent,
  formatRelative,
  formatTime,
  householdLine,
  normalizePhone,
} from "../../src/format";
import { priorityBand } from "../../src/priority";
import { syncNow } from "../../src/sync/store";
import {
  Avatar,
  Button,
  Callout,
  Card,
  EmptyState,
  ErrorNotice,
  Header,
  LoadingState,
  Pill,
  ProgressBar,
  Screen,
  Segmented,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, fonts, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

type Tab = "data" | "family" | "visits" | "attendance";

export default function ChildProfileScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const childId = String(params.id);
  const writable = canWrite(currentRole());
  const user = useAuth((s) => s.user);
  const memberships = useAuth((s) => s.memberships);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const role =
    memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;
  const isAdmin = role === "SchoolAdmin" || role === "OrgAdmin";

  const [tab, setTab] = useState<Tab>("data");
  const [timeline, setTimeline] = useState<TimelineItemDto[] | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [limited, setLimited] = useState<RelativeCard[] | null>(null);
  const [loadingFamily, setLoadingFamily] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState<string | null>(null);

  const { data, loading } = useLocalQuery(async () => {
    const bundle = await getChildBundle(childId);
    if (!bundle) return null;
    const [relatives, visits, attendance, suggestions, all] = await Promise.all(
      [
        getChildRelatives(childId),
        getChildVisits(childId),
        getChildAttendance(childId),
        listPendingSuggestions(),
        listAllChildren(),
      ],
    );
    const childNames = new Map(all.map((c) => [c.child.id, c.child.fullName]));
    return {
      ...bundle,
      relatives,
      visits,
      attendance,
      suggestions: suggestions.filter(
        (s) => s.childId === childId || s.suggestedChildId === childId,
      ),
      childNames,
    };
  }, [
    ...TABLES.child,
    ...TABLES.family,
    ...TABLES.visits,
    ...TABLES.attendance,
    "family_suggestions",
  ]);

  const loadTimeline = useCallback(async () => {
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      setTimeline(await api.timeline(childId));
    } catch (error) {
      setTimelineError(
        error instanceof ApiError && error.isNetwork
          ? t("errors.network")
          : t("errors.generic"),
      );
    } finally {
      setTimelineLoading(false);
    }
  }, [childId, t]);

  useFocusEffect(
    useCallback(() => {
      if (tab === "visits") void loadTimeline();
    }, [tab, loadTimeline]),
  );

  const timelineIcon = (kind: string): {
    icon: React.ComponentProps<typeof Ionicons>["name"];
    label: string;
  } => {
    switch (kind) {
      case "visit":
        return { icon: "walk-outline", label: t("visit.timelineVisit") };
      case "season_visited":
        return { icon: "flag-outline", label: t("visit.timelineSeason") };
      case "contact":
        return { icon: "call-outline", label: t("visit.timelineContact") };
      case "attendance":
        return { icon: "calendar-outline", label: t("visit.timelineAttendance") };
      default:
        return { icon: "ellipse-outline", label: kind };
    }
  };

  const timelineTitle = (item: TimelineItemDto): string => {
    if (item.kind === "visit") return outcomeLabel(item.title);
    if (item.kind === "attendance") return statusLabel(item.title);
    if (item.kind === "contact") {
      if (item.title === "Call") return t("child.call");
      if (item.title === "WhatsApp") return t("child.whatsapp");
    }
    return item.title;
  };

  const relationLabel = useMemo(() => {
    const map: Record<string, string> = {
      Sibling: t("relative.sibling"),
      HalfSibling: t("relative.halfSibling"),
      Cousin: t("relative.cousin"),
      Relative: t("relative.relative"),
      Other: t("relative.relative"),
    };
    return (type: string) => map[type] ?? t("relative.relative");
  }, [t]);

  const outcomeLabel = (outcome: string): string => {
    const map: Record<string, string> = {
      Visited: t("visit.visited"),
      NotHome: t("visit.notHome"),
      Phoned: t("visit.phoned"),
      Refused: t("visit.refused"),
      MovedAway: t("visit.movedAway"),
    };
    return map[outcome] ?? outcome;
  };
  const outcomeTone = (
    outcome: string,
  ): "green" | "teal" | "amber" | "red" | "slate" => {
    const map: Record<string, "green" | "teal" | "amber" | "red" | "slate"> = {
      Visited: "green",
      Phoned: "teal",
      NotHome: "amber",
      Refused: "red",
      MovedAway: "slate",
    };
    return map[outcome] ?? "slate";
  };
  const statusLabel = (status: string): string => {
    const map: Record<string, string> = {
      Present: t("classes.present"),
      Absent: t("classes.absent"),
      Late: t("classes.late"),
      Excused: t("classes.excused"),
    };
    return map[status] ?? status;
  };
  const statusTone = (status: string): "green" | "red" | "amber" | "slate" => {
    const map: Record<string, "green" | "red" | "amber" | "slate"> = {
      Present: "green",
      Absent: "red",
      Late: "amber",
      Excused: "slate",
    };
    return map[status] ?? "slate";
  };

  const loadFamily = async () => {
    setLoadingFamily(true);
    setFamilyError(null);
    try {
      setLimited(await api.family(childId));
    } catch (error) {
      setFamilyError(
        error instanceof ApiError && error.isNetwork
          ? t("errors.network")
          : t("errors.generic"),
      );
    } finally {
      setLoadingFamily(false);
    }
  };

  const decideSuggestion = async (id: string, accept: boolean) => {
    setSuggestionBusy(id);
    try {
      if (accept) await api.acceptSuggestion(id);
      else await api.dismissSuggestion(id);
      await syncNow();
    } catch (error) {
      showToast(
        error instanceof ApiError && error.isNetwork
          ? t("errors.network")
          : t("errors.generic"),
        "error",
      );
    } finally {
      setSuggestionBusy(null);
    }
  };

  if (loading && !data) {
    return (
      <Screen>
        <Header title={t("child.profile")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <Header title={t("child.profile")} onBack={() => nav.back()} />
        <EmptyState icon="person-outline" title={t("errors.notFound")} />
      </Screen>
    );
  }

  const {
    child,
    stats,
    household,
    building,
    guardians,
    classes,
    relatives,
    visits,
    attendance,
    suggestions,
    childNames,
  } = data;
  const age = ageYears(child.dateOfBirth);
  const primaryGuardian =
    guardians.find((g) => g.isPrimary && (g.phone || g.whatsapp)) ??
    guardians.find((g) => g.phone || g.whatsapp);
  const band = priorityBand(stats?.priorityScore ?? 0);
  const bandColor =
    band === "high"
      ? colors.absent
      : band === "medium"
        ? colors.amber
        : colors.primary;

  const call = async () => {
    const phone = normalizePhone(primaryGuardian?.phone);
    if (!phone) return;
    if (writable) {
      await logContactOffline({
        childId,
        guardianId: primaryGuardian?.id ?? null,
        channel: "Call",
        note: null,
      });
      showToast(t("child.contactLogged"), "success");
    }
    Linking.openURL(`tel:${phone}`).catch(() => undefined);
  };

  const whatsapp = async () => {
    const raw = primaryGuardian?.whatsapp || primaryGuardian?.phone;
    const phone = normalizePhone(raw);
    if (!phone) return;
    if (writable) {
      await logContactOffline({
        childId,
        guardianId: primaryGuardian?.id ?? null,
        channel: "WhatsApp",
        note: null,
      });
      showToast(t("child.contactLogged"), "success");
    }
    Linking.openURL(`https://wa.me/${phone.replace(/^\+/, "")}`).catch(
      () => undefined,
    );
  };

  const limitedOnly = (limited ?? []).filter((c) => c.isLimited);

  return (
    <Screen refreshable>
      <Header
        title={t("child.profile")}
        onBack={() => nav.back()}
        right={
          <Avatar name={child.fullName} photoKey={child.photoKey} size={44} />
        }
      />
      <SyncBar />

      <Card>
        <View style={[styles.hero, { flexDirection: d.row }]}>
          <Avatar name={child.fullName} photoKey={child.photoKey} size={72} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              style={[
                txt.h2,
                {
                  textAlign: d.textAlign,
                  writingDirection: d.writingDirection,
                },
              ]}
            >
              {child.fullName}
            </Text>
            <View style={[styles.pills, { flexDirection: d.row }]}>
              {classes.map((c) => (
                <Pill
                  key={c.classId}
                  label={c.className}
                  tone="teal"
                  icon="school-outline"
                />
              ))}
              {stats?.highRisk ? (
                <Pill
                  label={t("child.highRisk")}
                  tone="red"
                  icon="alert-circle-outline"
                />
              ) : (
                <Pill label={t("child.normal")} tone="green" />
              )}
            </View>
            {age !== null ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("child.years", { count: age })}
              </Text>
            ) : null}
          </View>
        </View>
        {writable ? (
          <View style={[styles.actions, { flexDirection: d.row }]}>
            <Button
              label={t("child.call")}
              icon="call-outline"
              variant="secondary"
              compact
              onPress={() => void call()}
              disabled={!primaryGuardian?.phone}
              style={styles.flex}
            />
            <Button
              label={t("child.whatsapp")}
              icon="logo-whatsapp"
              variant="secondary"
              compact
              onPress={() => void whatsapp()}
              disabled={!(primaryGuardian?.whatsapp || primaryGuardian?.phone)}
              style={styles.flex}
            />
            <Button
              label={t("child.visit")}
              icon="walk-outline"
              compact
              onPress={() => nav.visitNew(child.householdId, child.id)}
              style={styles.flex}
            />
          </View>
        ) : (
          <Callout tone="info" icon="eye-outline">
            {t("common.readOnly")}
          </Callout>
        )}
      </Card>

      <Segmented
        options={[
          { key: "data", label: t("child.data") },
          { key: "family", label: t("child.family") },
          { key: "visits", label: t("child.visits") },
          { key: "attendance", label: t("child.attendance") },
        ]}
        value={tab}
        onChange={(key) => setTab(key as Tab)}
      />

      {tab === "data" ? (
        <>
          <Card>
            <View style={[styles.rowBetween, { flexDirection: d.row }]}>
              <Text style={[txt.title, { textAlign: d.textAlign }]}>
                {t("child.stats")}
              </Text>
              <Pill
                label={`${t("child.priority")} ${Math.round(stats?.priorityScore ?? 0)}`}
                tone={
                  band === "high" ? "red" : band === "medium" ? "amber" : "teal"
                }
              />
            </View>
            <ProgressBar
              value={(stats?.priorityScore ?? 0) / 100}
              color={bandColor}
              height={10}
            />
            <View style={[styles.statRow, { flexDirection: d.row }]}>
              <MiniStat
                label={t("child.attendanceRate")}
                value={formatPercent(stats?.attendanceRate90d ?? 1, d.language)}
              />
              <MiniStat
                label={t("child.absences")}
                value={String(stats?.consecutiveAbsences ?? 0)}
                tone={
                  (stats?.consecutiveAbsences ?? 0) > 0
                    ? colors.absent
                    : colors.onBackground
                }
              />
              <MiniStat
                label={t("child.lastVisit")}
                value={formatRelative(stats?.lastVisitAt, t, d.language)}
              />
              <MiniStat
                label={t("child.lastContact")}
                value={formatRelative(stats?.lastContactAt, t, d.language)}
              />
            </View>
          </Card>

          <Card>
            <Text style={[txt.title, { textAlign: d.textAlign }]}>
              {t("child.guardians")}
            </Text>
            {guardians.length === 0 ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("child.noGuardians")}
              </Text>
            ) : (
              guardians.map((g, index) => (
                <View key={g.id}>
                  {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                  <View style={[styles.guardianRow, { flexDirection: d.row }]}>
                    <View style={[styles.guardianIcon, { backgroundColor: colors.primarySoft }]}>
                      <Ionicons
                        name="person-outline"
                        size={18}
                        color={colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                      >
                        {g.fullName}
                      </Text>
                      <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                        {g.relation}
                        {g.phone ? ` · ${g.phone}` : ""}
                      </Text>
                    </View>
                    {g.isPrimary ? (
                      <Pill label={t("child.guardians")} tone="teal" />
                    ) : null}
                    {g.phone ? (
                      <Button
                        label={t("child.call")}
                        icon="call-outline"
                        variant="ghost"
                        compact
                        onPress={() => {
                          Linking.openURL(
                            `tel:${normalizePhone(g.phone)}`,
                          ).catch(() => undefined);
                        }}
                      />
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </Card>

          <Card>
            <View style={[styles.rowBetween, { flexDirection: d.row }]}>
              <Text style={[txt.title, { textAlign: d.textAlign }]}>
                {t("child.address")}
              </Text>
              {building ? (
                <Button
                  label={t("radar.openBuilding")}
                  variant="ghost"
                  compact
                  icon="business-outline"
                  onPress={() => nav.building(building.id)}
                />
              ) : null}
            </View>
            <Text
              style={[
                txt.body,
                {
                  textAlign: d.textAlign,
                  writingDirection: d.writingDirection,
                },
              ]}
            >
              {householdLine(household, t("child.household"))}
            </Text>
            {building ? (
              <Text
                style={[
                  txt.caption,
                  {
                    textAlign: d.textAlign,
                    writingDirection: d.writingDirection,
                  },
                ]}
              >
                {[
                  building.name,
                  building.addressLine,
                  building.area,
                  building.city,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ) : null}
            {building ? (
              <Pill
                label={
                  building.lat != null && building.lng != null
                    ? t("building.pinned")
                    : t("building.unpinned")
                }
                tone={
                  building.lat != null && building.lng != null
                    ? "green"
                    : "amber"
                }
                icon="location-outline"
              />
            ) : null}
          </Card>

          {child.notes ? (
            <Card>
              <Text style={[txt.title, { textAlign: d.textAlign }]}>
                {t("child.notes")}
              </Text>
              <Text
                style={[
                  txt.body,
                  {
                    textAlign: d.textAlign,
                    writingDirection: d.writingDirection,
                    color: colors.slate,
                  },
                ]}
              >
                {child.notes}
              </Text>
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === "family" ? (
        <>
          {suggestions.length > 0 ? (
            <Card>
              <Text style={[txt.title, { textAlign: d.textAlign }]}>
                {t("child.suggestionsTitle")}
              </Text>
              {suggestions.map((s) => {
                const otherId =
                  s.childId === childId ? s.suggestedChildId : s.childId;
                const reasonKey =
                  s.reason === "SameGuardianPhone"
                    ? "reasonPhone"
                    : s.reason === "SameFamilyNameAndBuilding"
                      ? "reasonFamily"
                      : "reasonHousehold";
                return (
                  <View
                    key={s.id}
                    style={[styles.suggestionRow, { flexDirection: d.row }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                      >
                        {childNames.get(otherId) ?? "—"}
                      </Text>
                      <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                        {t(`followUp.${reasonKey}`)}
                      </Text>
                    </View>
                    {writable ? (
                      <>
                        <Button
                          label={t("followUp.accept")}
                          compact
                          loading={suggestionBusy === s.id}
                          onPress={() => void decideSuggestion(s.id, true)}
                        />
                        <Button
                          label={t("followUp.dismiss")}
                          compact
                          variant="ghost"
                          disabled={suggestionBusy === s.id}
                          onPress={() => void decideSuggestion(s.id, false)}
                        />
                      </>
                    ) : null}
                  </View>
                );
              })}
            </Card>
          ) : null}

          <Card>
            <View style={[styles.rowBetween, { flexDirection: d.row }]}>
              <Text style={[txt.title, { textAlign: d.textAlign }]}>
                {t("child.relatives")}
              </Text>
              {writable ? (
                <Button
                  label={t("child.addRelative")}
                  compact
                  variant="secondary"
                  icon="person-add-outline"
                  onPress={() => nav.relativeAdd(childId)}
                />
              ) : null}
            </View>
            {relatives.length === 0 ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("child.noRelatives")}
              </Text>
            ) : (
              relatives.map((rel, index) => (
                <View key={rel.child.id}>
                  {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                  <Pressable
                    onPress={() => nav.child(rel.child.id)}
                    accessibilityRole="button"
                    accessibilityLabel={rel.child.fullName}
                    style={[styles.relativeRow, { flexDirection: d.row }]}
                  >
                    <Avatar
                      name={rel.child.fullName}
                      photoKey={rel.child.photoKey}
                      size={44}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                      >
                        {rel.child.fullName}
                      </Text>
                      <Text
                        style={[txt.caption, { textAlign: d.textAlign }]}
                        numberOfLines={1}
                      >
                        {rel.classes.map((c) => c.className).join(" · ") ||
                          t("child.class")}
                      </Text>
                    </View>
                    <Pill
                      label={relationLabel(rel.relationType)}
                      tone={rel.sameHousehold ? "teal" : "navy"}
                    />
                    <Ionicons
                      name={d.rtl ? "chevron-back" : "chevron-forward"}
                      size={18}
                      color={colors.outline}
                    />
                  </Pressable>
                </View>
              ))
            )}
          </Card>

          <Card>
            <Text style={[txt.title, { textAlign: d.textAlign }]}>
              {t("child.viewFamilyOnline")}
            </Text>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("child.limitedNote")}
            </Text>
            {familyError ? (
              <ErrorNotice
                message={familyError}
                onRetry={() => void loadFamily()}
              />
            ) : null}
            {limited === null ? (
              <Button
                label={t("child.viewFamilyOnline")}
                variant="secondary"
                icon="globe-outline"
                loading={loadingFamily}
                onPress={() => void loadFamily()}
              />
            ) : limitedOnly.length === 0 ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("child.noRelatives")}
              </Text>
            ) : (
              limitedOnly.map((card) => (
                <View
                  key={card.childId}
                  style={[styles.limitedCard, { flexDirection: d.row }]}
                >
                  <Avatar
                    name={card.fullName}
                    photoKey={card.photoKey}
                    uri={card.photoUrl}
                    size={44}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                      {card.fullName}
                    </Text>
                    <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                      {[card.className, relationLabel(card.relation)]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    {card.classTeacherName ? (
                      <Text
                        style={[txt.caption, { textAlign: d.textAlign }]}
                      >{`${card.classTeacherName}${card.classTeacherPhone ? ` · ${card.classTeacherPhone}` : ""}`}</Text>
                    ) : null}
                    {(card.guardians ?? []).map((g, gi) => (
                      <Text
                        key={`${card.childId}-g-${gi}`}
                        style={[txt.caption, { textAlign: d.textAlign }]}
                      >
                        {[g.fullName, g.relation, g.phone]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    ))}
                  </View>
                  <Pill label={t("child.otherClass")} tone="amber" />
                </View>
              ))
            )}
          </Card>
        </>
      ) : null}

      {tab === "visits" ? (
        <>
          {writable ? (
            <Button
              label={t("visit.newVisit")}
              icon="walk-outline"
              onPress={() => nav.visitNew(child.householdId, child.id)}
            />
          ) : null}
          {visits.length === 0 ? (
            <EmptyState icon="walk-outline" title={t("child.noVisits")} />
          ) : (
            <View style={{ gap: spacing.sm }}>
              {visits.map(({ visit }) => (
                <Card key={visit.id}>
                  <View style={[styles.rowBetween, { flexDirection: d.row }]}>
                    <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                      {formatDate(visit.visitedAt, d.language)} ·{" "}
                      {formatTime(visit.visitedAt, d.language)}
                    </Text>
                    <View style={[styles.pills, { flexDirection: d.row }]}>
                      {visit.pending ? (
                        <Pill label={t("common.pending")} tone="amber" />
                      ) : null}
                      <Pill
                        label={outcomeLabel(visit.outcome)}
                        tone={outcomeTone(visit.outcome)}
                      />
                    </View>
                  </View>
                  {visit.notes ? (
                    <Text
                      style={[
                        txt.body,
                        { color: colors.slate, textAlign: d.textAlign },
                      ]}
                    >
                      {visit.notes}
                    </Text>
                  ) : null}
                  {writable &&
                  (isAdmin || visit.visitedBy === user?.id) ? (
                    <View
                      style={[
                        styles.visitActions,
                        { flexDirection: d.row },
                      ]}
                    >
                      <Button
                        label={t("visit.edit")}
                        icon="create-outline"
                        variant="ghost"
                        compact
                        onPress={() => nav.visitEdit(visit.id, childId)}
                      />
                    </View>
                  ) : null}
                </Card>
              ))}
            </View>
          )}

          <Card>
            <View style={[styles.rowBetween, { flexDirection: d.row }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[txt.title, { textAlign: d.textAlign }]}>
                  {t("visit.timeline")}
                </Text>
                <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                  {t("visit.timelineHint")}
                </Text>
              </View>
              <Button
                label={t("common.refresh")}
                icon="refresh-outline"
                variant="ghost"
                compact
                loading={timelineLoading}
                onPress={() => void loadTimeline()}
              />
            </View>
            {timelineError ? (
              <ErrorNotice
                message={timelineError}
                onRetry={() => void loadTimeline()}
              />
            ) : timeline === null ? (
              timelineLoading ? (
                <Text
                  style={[txt.caption, { textAlign: d.textAlign }]}
                >
                  {t("common.loading")}
                </Text>
              ) : (
                <Button
                  label={t("visit.timelineLoad")}
                  variant="secondary"
                  icon="time-outline"
                  loading={timelineLoading}
                  onPress={() => void loadTimeline()}
                />
              )
            ) : timeline.length === 0 ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("visit.timelineEmpty")}
              </Text>
            ) : (
              timeline.map((item, index) => {
                const meta = timelineIcon(item.kind);
                return (
                  <View key={`${item.kind}-${item.id}`}>
                    {index > 0 ? (
                      <View
                        style={[
                          styles.divider,
                          { backgroundColor: colors.border },
                        ]}
                      />
                    ) : null}
                    <View
                      style={[styles.timelineRow, { flexDirection: d.row }]}
                    >
                      <View
                        style={[
                          styles.timelineIcon,
                          { backgroundColor: colors.primarySoft },
                        ]}
                      >
                        <Ionicons
                          name={meta.icon}
                          size={18}
                          color={colors.primary}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={[
                            txt.bodyStrong,
                            {
                              textAlign: d.textAlign,
                              writingDirection: d.writingDirection,
                            },
                          ]}
                        >
                          {meta.label} · {timelineTitle(item)}
                        </Text>
                        {item.detail ? (
                          <Text
                            style={[txt.caption, { textAlign: d.textAlign }]}
                          >
                            {item.detail}
                          </Text>
                        ) : null}
                        <Text
                          style={[txt.caption, { textAlign: d.textAlign }]}
                        >
                          {formatDate(item.at, d.language)}
                          {item.kind !== "attendance"
                            ? ` · ${formatTime(item.at, d.language)}`
                            : ""}
                          {item.actorName ? ` · ${item.actorName}` : ""}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </Card>
        </>
      ) : null}

      {tab === "attendance" ? (
        <>
          <Card>
            <Text style={[txt.title, { textAlign: d.textAlign }]}>
              {t("child.attendance")}
            </Text>
            <View style={[styles.statRow, { flexDirection: d.row }]}>
              <MiniStat
                label={t("child.attendanceRate")}
                value={formatPercent(attendance.summary.rate, d.language)}
              />
              <MiniStat
                label={t("classes.present")}
                value={String(attendance.summary.present)}
                tone={colors.present}
              />
              <MiniStat
                label={t("classes.absent")}
                value={String(attendance.summary.absent)}
                tone={
                  attendance.summary.absent > 0
                    ? colors.absent
                    : colors.onBackground
                }
              />
              <MiniStat
                label={t("child.absences")}
                value={String(attendance.summary.consecutiveAbsences)}
              />
            </View>
            <ProgressBar
              value={attendance.summary.rate}
              color={colors.present}
            />
          </Card>
          {attendance.rows.length === 0 ? (
            <EmptyState
              icon="calendar-clear-outline"
              title={t("child.noAttendance")}
            />
          ) : (
            <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
              {attendance.rows
                .slice(0, 30)
                .map(({ record, session }, index) => (
                  <View key={record.id}>
                    {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                    <View
                      style={[styles.attendanceRow, { flexDirection: d.row }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                        >
                          {formatDate(
                            session?.sessionDate ?? record.markedAt,
                            d.language,
                          )}
                        </Text>
                        {record.reason || record.note ? (
                          <Text
                            style={[txt.caption, { textAlign: d.textAlign }]}
                            numberOfLines={1}
                          >
                            {record.reason || record.note}
                          </Text>
                        ) : null}
                      </View>
                      <Pill
                        label={statusLabel(record.status)}
                        tone={statusTone(record.status)}
                      />
                    </View>
                  </View>
                ))}
            </Card>
          )}
        </>
      ) : null}
    </Screen>
  );
}

function MiniStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  const d = useDir();
  return (
    <View style={[styles.miniStat, { backgroundColor: colors.surfaceSubtle }]}>
      <Text
        style={[styles.miniValue, { color: tone ?? colors.onBackground }]}
        numberOfLines={1}
      >
        {value}
      </Text>
      <Text style={[txt.caption, { textAlign: "center" }]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { alignItems: "center", gap: spacing.md },
  pills: { flexWrap: "wrap", gap: spacing.xs },
  actions: { gap: spacing.xs, marginTop: spacing.xs },
  rowBetween: { alignItems: "center", gap: spacing.sm },
  statRow: { gap: spacing.xs, flexWrap: "wrap" },
  miniStat: {
    flexGrow: 1,
    flexBasis: "47%",
    gap: 2,
    paddingVertical: 8,
    paddingHorizontal: 8,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
  },
  miniValue: {
    fontFamily: fonts.bold,
    fontSize: 17,
    lineHeight: 24,
    textAlign: "center",
  },
  divider: { height: 1, backgroundColor: colors.border },
  guardianRow: { alignItems: "center", gap: spacing.sm, paddingVertical: 8 },
  guardianIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  relativeRow: { alignItems: "center", gap: spacing.sm, paddingVertical: 8 },
  limitedCard: {
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: 10,
  },
  suggestionRow: { alignItems: "center", gap: spacing.xs, paddingVertical: 8 },
  attendanceRow: { alignItems: "center", gap: spacing.sm, paddingVertical: 10 },
  visitActions: { justifyContent: "flex-end", marginTop: 4 },
  timelineRow: { alignItems: "flex-start", gap: spacing.sm, paddingVertical: 8 },
  timelineIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
});
