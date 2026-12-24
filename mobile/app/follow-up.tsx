import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ApiError } from "../src/api/client";
import { api } from "../src/api/endpoints";
import { canWrite, currentRole } from "../src/auth/store";
import { useLocalQuery, TABLES } from "../src/db/hooks";
import {
  listFollowUp,
  listPendingSuggestions,
  listAllChildren,
  getChildClasses,
} from "../src/db/queries";
import type { FollowUpRow } from "../src/db/queries";
import { formatRelative } from "../src/format";
import { syncNow } from "../src/sync/store";
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Header,
  LoadingState,
  Pill,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../src/ui";
import { showToast } from "../src/ui/toast";
import { colors, fonts, spacing } from "../src/theme/tokens";
import { nav } from "../src/navigation";

type Tab = "highRisk" | "absences" | "notVisited" | "suggestions";

export default function FollowUpScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const writable = canWrite(currentRole());
  const [tab, setTab] = useState<Tab>("highRisk");
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, loading } = useLocalQuery(async () => {
    const [followUp, suggestions, all] = await Promise.all([
      listFollowUp(),
      listPendingSuggestions(),
      listAllChildren(),
    ]);
    const names = new Map(all.map((c) => [c.child.id, c.child.fullName]));
    const classes = new Map<string, string>();
    for (const entry of all) {
      classes.set(
        entry.child.id,
        (await getChildClasses(entry.child.id))
          .map((c) => c.className)
          .join(" · "),
      );
    }
    return { ...followUp, suggestions, names, classes };
  }, [...TABLES.followUp]);

  const suggestions = data?.suggestions ?? [];
  const counts = useMemo<Record<Tab, number>>(
    () => ({
      highRisk: data?.highRisk.length ?? 0,
      absences: data?.absences.length ?? 0,
      notVisited: data?.notVisited.length ?? 0,
      suggestions: suggestions.length,
    }),
    [data, suggestions.length],
  );

  const decide = async (id: string, accept: boolean) => {
    setBusyId(id);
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
      setBusyId(null);
    }
  };

  const renderRow = (row: FollowUpRow, mode: Tab) => {
    const { child, stats } = row;
    const lastVisit = formatRelative(stats?.lastVisitAt, t, d.language);
    let detail = "";
    if (mode === "highRisk")
      detail = `${t("followUp.priorityScore")}: ${Math.round(stats?.priorityScore ?? 0)} · ${t("followUp.lastVisit")}: ${lastVisit}`;
    else if (mode === "absences")
      detail = `${t("followUp.absencesTimes", { count: stats?.consecutiveAbsences ?? 0 })} · ${t("followUp.priorityScore")}: ${Math.round(stats?.priorityScore ?? 0)}`;
    else
      detail = `${t("followUp.lastVisit")}: ${lastVisit}${row.household?.familyName ? ` · ${row.household.familyName}` : ""}`;

    return (
      <Card
        key={child.id}
        onPress={() => nav.child(child.id)}
        accessibilityLabel={child.fullName}
      >
        <View style={[styles.row, { flexDirection: d.row }]}>
          <Avatar name={child.fullName} photoKey={child.photoKey} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={[txt.bodyStrong, { textAlign: d.textAlign }]}
              numberOfLines={1}
            >
              {child.fullName}
            </Text>
            {row.classNames.length > 0 ? (
              <Text
                style={[txt.caption, { textAlign: d.textAlign }]}
                numberOfLines={1}
              >
                {row.classNames.join(" · ")}
              </Text>
            ) : null}
            <Text
              style={[txt.caption, { textAlign: d.textAlign }]}
              numberOfLines={2}
            >
              {detail}
            </Text>
          </View>
          <View style={{ alignItems: "center", gap: 6 }}>
            {mode === "absences" ? (
              <Pill
                label={String(stats?.consecutiveAbsences ?? 0)}
                tone="red"
                icon="calendar-clear-outline"
              />
            ) : mode === "highRisk" ? (
              <Pill
                label={String(Math.round(stats?.priorityScore ?? 0))}
                tone="red"
                icon="flame-outline"
              />
            ) : (
              <Pill
                label={t("followUp.lastVisit")}
                tone="amber"
                icon="time-outline"
              />
            )}
            <Ionicons
              name={d.rtl ? "chevron-back" : "chevron-forward"}
              size={18}
              color={colors.outline}
            />
          </View>
        </View>
      </Card>
    );
  };

  const rows =
    tab === "highRisk"
      ? data?.highRisk
      : tab === "absences"
        ? data?.absences
        : tab === "notVisited"
          ? data?.notVisited
          : undefined;
  const emptyTitle =
    tab === "highRisk"
      ? t("followUp.noHighRisk")
      : tab === "absences"
        ? t("home.noFollowUp")
        : tab === "notVisited"
          ? t("followUp.noHighRisk")
          : t("followUp.noSuggestions");

  return (
    <Screen refreshable>
      <Header
        title={t("followUp.title")}
        subtitle={`${t("followUp.highRisk")}: ${counts.highRisk}`}
        onBack={() => nav.back()}
      />
      <SyncBar />

      <View style={[styles.tabs, { flexDirection: d.row }]}>
        {(
          [
            ["highRisk", t("followUp.tabHighRisk"), counts.highRisk],
            ["absences", t("followUp.tabAbsences"), counts.absences],
            ["notVisited", t("followUp.tabNotVisited"), counts.notVisited],
            ["suggestions", t("followUp.tabSuggestions"), counts.suggestions],
          ] as const
        ).map(([key, label, count]) => (
          <Chip
            key={key}
            label={`${label} (${count})`}
            selected={tab === key}
            onPress={() => setTab(key)}
          />
        ))}
      </View>

      {loading && !data ? (
        <LoadingState />
      ) : tab === "suggestions" ? (
        suggestions.length === 0 ? (
          <EmptyState
            icon="git-network-outline"
            title={t("followUp.noSuggestions")}
          />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {suggestions.map((s) => {
              const reason =
                s.reason === "SameGuardianPhone"
                  ? t("followUp.reasonPhone")
                  : s.reason === "SameFamilyNameAndBuilding"
                    ? t("followUp.reasonFamily")
                    : t("followUp.reasonHousehold");
              const nameA = data?.names.get(s.childId) ?? "—";
              const nameB = data?.names.get(s.suggestedChildId) ?? "—";
              return (
                <Card key={s.id}>
                  <View style={[styles.row, { flexDirection: d.row }]}>
                    <View style={styles.linkIcon}>
                      <Ionicons
                        name="git-network-outline"
                        size={20}
                        color={colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                      >
                        {nameA} <Text style={{ color: colors.slate }}>↔</Text>{" "}
                        {nameB}
                      </Text>
                      <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                        {reason}
                      </Text>
                    </View>
                  </View>
                  {writable ? (
                    <View style={[styles.actions, { flexDirection: d.row }]}>
                      <Button
                        label={t("followUp.accept")}
                        compact
                        loading={busyId === s.id}
                        onPress={() => void decide(s.id, true)}
                        style={{ flex: 1 }}
                        icon="checkmark-outline"
                      />
                      <Button
                        label={t("followUp.dismiss")}
                        compact
                        variant="ghost"
                        disabled={busyId === s.id}
                        onPress={() => void decide(s.id, false)}
                        style={{ flex: 1 }}
                      />
                    </View>
                  ) : null}
                </Card>
              );
            })}
          </View>
        )
      ) : !rows || rows.length === 0 ? (
        <EmptyState icon="checkmark-done-circle-outline" title={emptyTitle} />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {rows.map((row) => renderRow(row, tab))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexWrap: "wrap", gap: spacing.xs },
  row: { alignItems: "center", gap: spacing.sm },
  linkIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { gap: spacing.sm, marginTop: spacing.xs },
});
