import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  findSession,
  getClassRoster,
  listAllChildren,
  listClasses,
  listSeasonsWithProgress,
  listUnpinnedBuildings,
} from "../../src/db/queries";
import { localDateString } from "../../src/ids";
import { formatDate } from "../../src/format";
import {
  Avatar,
  Card,
  EmptyState,
  Header,
  ListRow,
  LoadingState,
  Pill,
  ProgressBar,
  Screen,
  SectionTitle,
  StatCard,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";
import { useRTL } from "../../src/preferences/store";

export default function HomeScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const user = useAuth((s) => s.user);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const memberships = useAuth((s) => s.memberships);
  const role =
    memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;

  const { data, loading } = useLocalQuery(async () => {
    const classes = await listClasses();
    const today = localDateString();
    const classData = await Promise.all(
      classes.map(async (cls) => {
        const roster = await getClassRoster(cls.id);
        const todaySession = await findSession(cls.id, today);
        return { cls, roster, todaySession };
      }),
    );
    const all = await listAllChildren();
    const highRisk = all
      .filter((c) => c.stats?.highRisk)
      .sort(
        (a, b) => (b.stats?.priorityScore ?? 0) - (a.stats?.priorityScore ?? 0),
      );
    const absences = all.filter(
      (c) => (c.stats?.consecutiveAbsences ?? 0) > 0,
    ).length;
    const unpinned = await listUnpinnedBuildings();
    const now = new Date().toISOString().slice(0, 10);
    const activeSeason =
      (await listSeasonsWithProgress(false)).find(
        (s) => s.season.startDate <= now && s.season.endDate >= now,
      ) ?? null;
    return {
      classData,
      totalChildren: all.length,
      highRisk,
      absences,
      unpinnedCount: unpinned.length,
      activeSeason,
    };
  }, [
    ...TABLES.classes,
    "attendance_sessions",
    "buildings",
    "households",
    "child_stats",
    "iftiqad_seasons",
    "iftiqad_season_visits",
  ]);

  const hour = new Date().getHours();
  const firstName = (user?.fullName ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = useMemo(
    () =>
      t(hour >= 5 && hour < 17 ? "home.morning" : "home.evening", {
        name: firstName,
      }),
    [t, hour, firstName],
  );

  return (
    <Screen refreshable>
      <Header
        title={greeting}
        subtitle={role ? t(`roles.${role}`) : undefined}
        right={<Avatar name={user?.fullName ?? ""} size={44} />}
      />
      <SyncBar />

      {loading && !data ? (
        <LoadingState />
      ) : data ? (
        <>
          <View style={[styles.statGrid, { flexDirection: d.row }]}>
            <StatCard
              label={t("home.myClasses")}
              value={data.classData.length}
              icon="people-outline"
              tone="teal"
              onPress={() => nav.classes()}
            />
            <StatCard
              label={t("home.absences")}
              value={data.absences}
              icon="calendar-clear-outline"
              tone={data.absences > 0 ? "amber" : "teal"}
              onPress={() => nav.followUp()}
            />
          </View>
          <View style={[styles.statGrid, { flexDirection: d.row }]}>
            <StatCard
              label={t("home.needsFollowUp")}
              value={data.highRisk.length}
              icon="alert-circle-outline"
              tone={data.highRisk.length > 0 ? "red" : "teal"}
              onPress={() => nav.followUp()}
            />
            <StatCard
              label={t("radar.needsPinning")}
              value={data.unpinnedCount}
              icon="location-outline"
              tone={data.unpinnedCount > 0 ? "amber" : "teal"}
              onPress={() => nav.unpinned()}
            />
          </View>

          {data.activeSeason ? (
            <Card
              onPress={() => nav.season(data.activeSeason!.season.id)}
              accessibilityLabel={data.activeSeason.season.name}
            >
              <View style={[styles.row, { flexDirection: d.row }]}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                    {t("seasons.currentSeason")}
                  </Text>
                  <Text
                    style={[
                      txt.title,
                      {
                        textAlign: d.textAlign,
                        writingDirection: d.writingDirection,
                      },
                    ]}
                    numberOfLines={2}
                  >
                    {data.activeSeason.season.name}
                  </Text>
                </View>
                <Pill
                  label={t("seasons.seasonProgress", {
                    visited: data.activeSeason.visited,
                    total: data.activeSeason.total,
                  })}
                  tone="teal"
                />
              </View>
              <ProgressBar
                value={
                  data.activeSeason.total > 0
                    ? data.activeSeason.visited / data.activeSeason.total
                    : 0
                }
              />
            </Card>
          ) : null}

          <SectionTitle
            title={t("home.needsFollowUp")}
            actionLabel={t("common.viewAll")}
            onAction={() => nav.followUp()}
          />
          {data.highRisk.length === 0 ? (
            <CalloutSuccess text={t("home.noFollowUp")} />
          ) : (
            <Card style={{ gap: 0, paddingVertical: spacing.xs }}>
              {data.highRisk.slice(0, 3).map((row, index) => (
                <View key={row.child.id}>
                  {index > 0 ? (
                    <View
                      style={[
                        styles.innerDivider,
                        { backgroundColor: colors.border },
                      ]}
                    />
                  ) : null}
                  <ListRow
                    leading={
                      <Avatar
                        name={row.child.fullName}
                        photoKey={row.child.photoKey}
                        size={44}
                      />
                    }
                    title={row.child.fullName}
                    subtitle={`${t("home.absencesCount", { count: row.stats?.consecutiveAbsences ?? 0 })} · ${t("child.priority")} ${Math.round(row.stats?.priorityScore ?? 0)}`}
                    trailing={<Pill label={t("child.highRisk")} tone="red" />}
                    onPress={() => nav.child(row.child.id)}
                  />
                </View>
              ))}
            </Card>
          )}

          <SectionTitle
            title={t("home.myClasses")}
            actionLabel={t("classes.title")}
            onAction={() => nav.classes()}
          />
          {data.classData.length === 0 ? (
            <EmptyState icon="people-outline" title={t("home.noClasses")} />
          ) : (
            data.classData.map(({ cls, roster, todaySession }) => (
              <Card
                key={cls.id}
                onPress={() => nav.classDetail(cls.id)}
                accessibilityLabel={cls.name}
              >
                <View style={{ gap: 6 }}>
                  <View style={[styles.row, { flexDirection: d.row }]}>
                    <Text
                      style={[
                        txt.title,
                        {
                          flex: 1,
                          textAlign: d.textAlign,
                          writingDirection: d.writingDirection,
                        },
                      ]}
                    >
                      {cls.name}
                    </Text>
                    {todaySession ? (
                      <Pill label={t("home.attendanceDone")} tone="green" />
                    ) : (
                      <Pill
                        label={t("home.takeAttendance")}
                        tone="teal"
                        icon="checkmark-done-outline"
                      />
                    )}
                  </View>
                  <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                    {t("classes.childrenCount", { count: roster.length })}
                  </Text>
                  {todaySession ? (
                    <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                      {t("classes.attendanceFor", {
                        date: formatDate(todaySession.sessionDate, d.language),
                      })}
                    </Text>
                  ) : null}
                </View>
              </Card>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}

function CalloutSuccess({ text }: { text: string }) {
  const d = useDir();
  return (
    <View style={[styles.success, { flexDirection: d.row }]}>
      <Text
        style={[
          txt.caption,
          { color: "#14532D", textAlign: d.textAlign, flex: 1 },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statGrid: { gap: spacing.sm },
  row: { alignItems: "center", gap: spacing.sm },
  innerDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  success: {
    backgroundColor: colors.presentSoft,
    borderRadius: 12,
    padding: spacing.md,
    alignItems: "center",
  },
});
