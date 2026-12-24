import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { findSession, getClassRoster, listClasses } from "../../src/db/queries";
import { localDateString } from "../../src/ids";
import { formatDate } from "../../src/format";
import {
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
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function ClassesScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const { data, loading } = useLocalQuery(async () => {
    const classes = await listClasses();
    const today = localDateString();
    const entries = await Promise.all(
      classes.map(async (cls) => {
        const roster = await getClassRoster(cls.id);
        const todaySession = await findSession(cls.id, today);
        const highRisk = roster.filter((r) => r.stats?.highRisk).length;
        return { cls, roster, todaySession, highRisk };
      }),
    );
    return {
      entries,
      totalChildren: entries.reduce((sum, c) => sum + c.roster.length, 0),
    };
  }, [...TABLES.classes, "attendance_sessions"]);

  const entries = data?.entries ?? [];

  return (
    <Screen refreshable>
      <Header
        title={t("classes.title")}
        subtitle={
          data && entries.length > 0
            ? t("classes.childrenCount", { count: data.totalChildren })
            : undefined
        }
      />
      <SyncBar />
      {loading && !data ? (
        <LoadingState />
      ) : entries.length === 0 ? (
        <EmptyState icon="people-outline" title={t("classes.noClasses")} />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {entries.map(({ cls, roster, todaySession, highRisk }) => (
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
                    <Pill
                      label={t("home.attendanceDone")}
                      tone="green"
                      icon="checkmark-circle-outline"
                    />
                  ) : null}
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
                ) : (
                  <Text
                    style={[
                      txt.caption,
                      { textAlign: d.textAlign, color: colors.primary },
                    ]}
                  >
                    {t("home.takeAttendance")}
                  </Text>
                )}
                {highRisk > 0 ? (
                  <View style={[styles.pills, { flexDirection: d.row }]}>
                    <Pill
                      label={`${t("home.needsFollowUp")}: ${highRisk}`}
                      tone="red"
                      icon="alert-circle-outline"
                    />
                  </View>
                ) : null}
              </View>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  pills: { flexWrap: "wrap", gap: spacing.xs },
});
