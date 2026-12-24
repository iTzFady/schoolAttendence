import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { canWrite, currentRole } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { getClass, getSessionBundle } from "../../src/db/queries";
import { formatDate, formatTime } from "../../src/format";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Header,
  LoadingState,
  Pill,
  ProgressBar,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { statusTone } from "../../src/components/StatusPicker";
import { colors, fonts, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function AttendanceSheetScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const sessionId = String(params.id);
  const writable = canWrite(currentRole());

  const { data, loading } = useLocalQuery(async () => {
    const bundle = await getSessionBundle(sessionId);
    if (!bundle) return null;
    const cls = await getClass(bundle.session.classId);
    return { ...bundle, className: cls?.name ?? "" };
  }, [...TABLES.attendance]);

  if (loading && !data) {
    return (
      <Screen>
        <Header
          title={t("classes.attendanceSheet")}
          onBack={() => nav.back()}
        />
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <Header
          title={t("classes.attendanceSheet")}
          onBack={() => nav.back()}
        />
        <EmptyState icon="calendar-clear-outline" title={t("common.noData")} />
      </Screen>
    );
  }

  const { session, entries, summary, className } = data;
  const statusLabel = (status: string): string => {
    const map: Record<string, string> = {
      Present: t("classes.present"),
      Absent: t("classes.absent"),
      Late: t("classes.late"),
      Excused: t("classes.excused"),
    };
    return map[status] ?? status;
  };
  const recorded = entries.filter((e) => e.record);

  return (
    <Screen refreshable>
      <Header
        title={t("classes.attendanceSheet")}
        subtitle={[className, formatDate(session.sessionDate, d.language)]
          .filter(Boolean)
          .join(" · ")}
        onBack={() => nav.back()}
        right={
          writable && !session.closedAt ? (
            <Button
              label={t("common.edit")}
              variant="secondary"
              compact
              icon="create-outline"
              onPress={() => nav.classDetail(session.classId)}
            />
          ) : undefined
        }
      />
      <SyncBar />

      {session.closedAt ? (
        <Text
          style={[
            txt.caption,
            { color: colors.absent, textAlign: d.textAlign },
          ]}
        >
          {t("classes.sessionClosed")}
        </Text>
      ) : null}

      <Card>
        <View style={[styles.row, { flexDirection: d.row }]}>
          <Text style={[txt.title, { flex: 1, textAlign: d.textAlign }]}>
            {t("classes.attendanceSummary")}
          </Text>
          {session.pending ? (
            <Pill
              label={t("common.pending")}
              tone="amber"
              icon="cloud-upload-outline"
            />
          ) : null}
        </View>
        <View style={[styles.summaryRow, { flexDirection: d.row }]}>
          <SummaryCell
            label={t("classes.present")}
            value={summary.present}
            color={colors.present}
          />
          <SummaryCell
            label={t("classes.absent")}
            value={summary.absent}
            color={colors.absent}
          />
          <SummaryCell
            label={t("classes.late")}
            value={summary.late}
            color="#D97706"
          />
          <SummaryCell
            label={t("classes.excused")}
            value={summary.excused}
            color={colors.slate}
          />
        </View>
        <ProgressBar
          value={
            entries.length
              ? (summary.present + summary.late) / entries.length
              : 0
          }
          color={colors.present}
        />
        <Text style={[txt.caption, { textAlign: d.textAlign }]}>
          {t("classes.presentCount", { count: summary.present + summary.late })}{" "}
          · {t("classes.absentCount", { count: summary.absent })}
        </Text>
      </Card>

      {recorded.length === 0 ? (
        <EmptyState
          icon="calendar-clear-outline"
          title={t("child.noAttendance")}
        />
      ) : (
        <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
          {entries.map((entry, index) => {
            const rec = entry.record;
            return (
              <View key={entry.child.id}>
                {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                <View style={[styles.childRow, { flexDirection: d.row }]}>
                  <Avatar
                    name={entry.child.fullName}
                    photoKey={entry.child.photoKey}
                    size={44}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
                      {entry.child.fullName}
                    </Text>
                    {rec ? (
                      <Text
                        style={[txt.caption, { textAlign: d.textAlign }]}
                        numberOfLines={1}
                      >
                        {rec.reason
                          ? `${t("classes.absentReason")}: ${rec.reason}`
                          : rec.note
                            ? rec.note
                            : formatTime(rec.markedAt, d.language)}
                      </Text>
                    ) : (
                      <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                        {t("classes.present")}
                      </Text>
                    )}
                  </View>
                  <Pill
                    label={statusLabel(rec?.status ?? "Present")}
                    tone={statusTone(rec?.status ?? "Present")}
                  />
                </View>
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

function SummaryCell({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <View style={[styles.summaryCell, { backgroundColor: colors.surfaceSubtle }]}>
      <Text style={[styles.summaryValue, { color }]}>{value}</Text>
      <Text style={[txt.caption, { textAlign: "center" }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  summaryRow: { gap: spacing.xs },
  summaryCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 12,
  },
  summaryValue: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 30 },
  divider: { height: 1, backgroundColor: colors.border },
  childRow: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    minHeight: 60,
  },
});
