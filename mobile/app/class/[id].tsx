import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Q } from "@nozbe/watermelondb";
import { Ionicons } from "@expo/vector-icons";
import { canWrite, currentRole } from "../../src/auth/store";
import { database } from "../../src/db";
import { AttendanceRecordModel } from "../../src/db/models";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  findSession,
  getClass,
  getClassRoster,
  listClassSessions,
  type AttendanceSummary,
} from "../../src/db/queries";
import { saveAttendance, type AttendanceStatus } from "../../src/db/writes";
import { localDateString } from "../../src/ids";
import {
  STATUS_OPTIONS,
  StatusPicker,
} from "../../src/components/StatusPicker";
import { formatDate } from "../../src/format";
import {
  Avatar,
  Button,
  Callout,
  Card,
  EmptyState,
  Header,
  LoadingState,
  Pill,
  ProgressBar,
  Screen,
  SearchBar,
  SectionTitle,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, fonts, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

interface SessionRecordSnapshot {
  status: AttendanceStatus;
  reason: string;
  note: string;
  markedAt: number;
}

export default function ClassDetailScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const classId = String(params.id);
  const today = localDateString();
  const writable = canWrite(currentRole());

  const [statuses, setStatuses] = useState<Record<string, AttendanceStatus>>(
    {},
  );
  const [initKey, setInitKey] = useState("");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);

  const { data, loading } = useLocalQuery(async () => {
    const cls = await getClass(classId);
    const roster = await getClassRoster(classId);
    const session = await findSession(classId, today);
    const records: Record<string, SessionRecordSnapshot> = {};
    if (session) {
      const rows = await database
        .get<AttendanceRecordModel>("attendance_records")
        .query(Q.where("session_id", session.id))
        .fetch();
      for (const rec of rows) {
        const prev = records[rec.childId];
        if (!prev || rec.markedAt > prev.markedAt) {
          records[rec.childId] = {
            status: rec.status as AttendanceStatus,
            reason: rec.reason ?? "",
            note: rec.note ?? "",
            markedAt: rec.markedAt,
          };
        }
      }
    }
    const sessions = (await listClassSessions(classId)).slice(0, 8);
    return { cls, roster, session, records, sessions };
  }, [...TABLES.attendance]);

  const roster = data?.roster ?? [];
  const session = data?.session ?? null;
  const records = data?.records ?? {};

  // Initialise the editor from the latest local marks whenever the roster/session identity changes.
  useEffect(() => {
    if (!data) return;
    const key = `${data.session?.id ?? "new"}:${today}:${data.roster.map((r) => r.child.id).join(",")}`;
    if (key === initKey) return;
    const next: Record<string, AttendanceStatus> = {};
    for (const entry of data.roster) {
      next[entry.child.id] = (data.records[entry.child.id]?.status ??
        "Present") as AttendanceStatus;
    }
    setStatuses(next);
    setInitKey(key);
  }, [data, initKey, today]);

  const canEdit = writable && !session?.closedAt;
  const editingNow = canEdit && (!session || editing);

  const summary = useMemo<AttendanceSummary>(() => {
    const counts = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
    for (const entry of roster) {
      const status = (records[entry.child.id]?.status ??
        "Present") as keyof typeof counts;
      if (status in counts) counts[status] += 1;
    }
    const total = roster.length;
    return {
      present: counts.Present,
      absent: counts.Absent,
      late: counts.Late,
      excused: counts.Excused,
      total,
      rate: total === 0 ? 1 : 1 - counts.Absent / total,
      consecutiveAbsences: 0,
      lastSessionDate: session?.sessionDate ?? today,
    };
  }, [roster, records, session, today]);

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return roster;
    return roster.filter(
      (r) =>
        r.child.fullName.includes(q) || (r.child.nickname ?? "").includes(q),
    );
  }, [roster, search]);

  const setAll = (status: AttendanceStatus) => {
    const next: Record<string, AttendanceStatus> = {};
    for (const entry of roster) next[entry.child.id] = status;
    setStatuses(next);
  };

  const onSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const markedAt = Date.now();
      const sessionId = await saveAttendance({
        classId,
        date: today,
        records: roster.map((entry) => ({
          childId: entry.child.id,
          status: statuses[entry.child.id] ?? "Present",
          markedAt,
        })),
      });
      showToast(t("classes.attendanceSaved"), "success");
      setEditing(false);
      nav.attendance(sessionId);
    } catch (error) {
      showToast(
        error instanceof Error && error.message === "session_closed"
          ? t("classes.sessionClosed")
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
        <Header title={t("classes.roster")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data?.cls) {
    return (
      <Screen>
        <Header title={t("classes.roster")} onBack={() => nav.back()} />
        <EmptyState icon="people-outline" title={t("classes.noClasses")} />
      </Screen>
    );
  }

  return (
    <Screen scroll={false} padded={false}>
      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Header
            title={data.cls.name}
            subtitle={`${t("classes.childrenCount", { count: roster.length })} · ${formatDate(today, d.language)}`}
            onBack={() => nav.back()}
          />
          <SyncBar />

          {!writable ? (
            <Callout tone="info" icon="eye-outline">
              {t("common.readOnly")}
            </Callout>
          ) : null}
          {session?.closedAt ? (
            <Callout tone="warn">{t("classes.sessionClosed")}</Callout>
          ) : null}

          {session && !editingNow ? (
            <>
              <Card>
                <View style={[styles.rowBetween, { flexDirection: d.row }]}>
                  <Text style={[txt.title, { textAlign: d.textAlign }]}>
                    {t("classes.attendanceSummary")}
                  </Text>
                  <Pill
                    label={t("home.attendanceDone")}
                    tone="green"
                    icon="checkmark-circle-outline"
                  />
                </View>
                <View style={[styles.summaryRow, { flexDirection: d.row }]}>
                  <SummaryCell
                    label={t("classes.present")}
                    value={summary.present}
                    tone="green"
                  />
                  <SummaryCell
                    label={t("classes.absent")}
                    value={summary.absent}
                    tone="red"
                  />
                  <SummaryCell
                    label={t("classes.late")}
                    value={summary.late}
                    tone="amber"
                  />
                  <SummaryCell
                    label={t("classes.excused")}
                    value={summary.excused}
                    tone="slate"
                  />
                </View>
                <ProgressBar
                  value={
                    roster.length
                      ? (summary.present + summary.late) / roster.length
                      : 0
                  }
                  color={colors.present}
                />
                <View style={[styles.rowBetween, { flexDirection: d.row }]}>
                  <Button
                    label={t("classes.attendanceSheet")}
                    compact
                    icon="list-outline"
                    onPress={() => nav.attendance(session.id)}
                    style={{ flex: 1 }}
                  />
                  {canEdit ? (
                    <Button
                      label={t("common.edit")}
                      compact
                      variant="secondary"
                      icon="create-outline"
                      onPress={() => setEditing(true)}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                </View>
              </Card>
            </>
          ) : null}

          {editingNow ? (
            <>
              {session ? (
                <Card>
                  <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                    {t("classes.attendanceFor", {
                      date: formatDate(today, d.language),
                    })}
                  </Text>
                  <View style={[styles.summaryRow, { flexDirection: d.row }]}>
                    {STATUS_OPTIONS.map((opt) => {
                      const count = roster.filter(
                        (entry) =>
                          (statuses[entry.child.id] ?? "Present") === opt.key,
                      ).length;
                      return (
                        <SummaryCell
                          key={opt.key}
                          label={t(`classes.${opt.tKey}`)}
                          value={count}
                          tone={opt.tone}
                        />
                      );
                    })}
                  </View>
                </Card>
              ) : null}
              <SearchBar
                value={search}
                onChangeText={setSearch}
                placeholder={t("classes.searchChild")}
              />
              <View style={[styles.rowBetween, { flexDirection: d.row }]}>
                <Button
                  label={t("classes.markAllPresent")}
                  variant="secondary"
                  compact
                  icon="checkmark-done-outline"
                  onPress={() => setAll("Present")}
                  style={{ flex: 1 }}
                />
              </View>
              {filtered.length === 0 ? (
                <EmptyState
                  icon="person-outline"
                  title={
                    roster.length === 0
                      ? t("classes.noChildren")
                      : t("relative.noResults")
                  }
                />
              ) : (
                <View style={{ gap: spacing.sm }}>
                  {filtered.map((entry) => (
                    <Card key={entry.child.id} style={styles.childCard}>
                      <Pressable
                        onPress={() => nav.child(entry.child.id)}
                        accessibilityRole="button"
                        style={[styles.childTop, { flexDirection: d.row }]}
                      >
                        <Avatar
                          name={entry.child.fullName}
                          photoKey={entry.child.photoKey}
                          size={44}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              txt.bodyStrong,
                              {
                                textAlign: d.textAlign,
                                writingDirection: d.writingDirection,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {entry.child.fullName}
                          </Text>
                          {entry.child.nickname ? (
                            <Text
                              style={[txt.caption, { textAlign: d.textAlign }]}
                            >
                              {entry.child.nickname}
                            </Text>
                          ) : null}
                        </View>
                        {entry.stats?.highRisk ? (
                          <Pill label={t("child.highRisk")} tone="red" />
                        ) : null}
                      </Pressable>
                      <StatusPicker
                        value={statuses[entry.child.id] ?? "Present"}
                        onChange={(status) =>
                          setStatuses((prev) => ({
                            ...prev,
                            [entry.child.id]: status,
                          }))
                        }
                        disabled={!canEdit}
                      />
                    </Card>
                  ))}
                </View>
              )}
            </>
          ) : null}

          {data.sessions.length > 0 && !editingNow ? (
            <>
              <SectionTitle title={t("classes.attendanceSummary")} />
              <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
                {data.sessions.map((s, index) => (
                  <View key={s.id}>
                    {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                    <Pressable
                      onPress={() => nav.attendance(s.id)}
                      accessibilityRole="button"
                      style={[styles.sessionRow, { flexDirection: d.row }]}
                    >
                      <View style={[styles.sessionIcon, { backgroundColor: colors.primarySoft }]}>
                        <Ionicons
                          name="calendar-outline"
                          size={18}
                          color={colors.primary}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                        >
                          {formatDate(s.sessionDate, d.language)}
                        </Text>
                        {s.title ? (
                          <Text
                            style={[txt.caption, { textAlign: d.textAlign }]}
                          >
                            {s.title}
                          </Text>
                        ) : null}
                      </View>
                      {s.sessionDate === today ? (
                        <Pill label={t("common.today")} tone="teal" />
                      ) : null}
                      {s.pending ? (
                        <Pill label={t("common.pending")} tone="amber" />
                      ) : null}
                      <Ionicons
                        name={d.rtl ? "chevron-back" : "chevron-forward"}
                        size={18}
                        color={colors.outline}
                      />
                    </Pressable>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </ScrollView>

        {editingNow ? (
          <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <Button
              label={t("classes.saveAttendance")}
              icon="checkmark-done"
              loading={saving}
              onPress={() => void onSave()}
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

function SummaryCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "green" | "red" | "amber" | "slate";
}) {
  const palette = {
    green: colors.present,
    red: colors.absent,
    amber: "#D97706",
    slate: colors.slate,
  }[tone];
  return (
    <View style={[styles.summaryCell, { backgroundColor: colors.surfaceSubtle }]}>
      <Text style={[styles.summaryValue, { color: palette }]}>{value}</Text>
      <Text style={[txt.caption, { textAlign: "center" }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: spacing.page,
    paddingBottom: 120,
    gap: spacing.md,
  },
  rowBetween: { alignItems: "center", gap: spacing.sm },
  summaryRow: { gap: spacing.xs },
  summaryCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
  },
  summaryValue: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 30 },
  childCard: { padding: spacing.sm + 2, gap: spacing.sm },
  childTop: { alignItems: "center", gap: spacing.sm },
  divider: { height: 1, backgroundColor: colors.border },
  sessionRow: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    minHeight: 56,
  },
  sessionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    padding: spacing.page,
    paddingTop: spacing.md,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
