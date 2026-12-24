import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, canWrite } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  listSeasonsWithProgress,
  type SeasonProgress,
} from "../../src/db/queries";
import { useSyncStore } from "../../src/sync/store";
import {
  Button,
  Callout,
  Card,
  EmptyState,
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
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

type Filter = "active" | "all";

function statusLabelKey(season: SeasonProgress["season"]): "seasons.active" | "seasons.upcoming" | "seasons.closed" | "seasons.ended" {
  if (season.isClosed) return "seasons.closed";
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  const iso = `${y}-${m}-${d}`;
  if (season.startDate <= iso && season.endDate >= iso) return "seasons.active";
  if (season.startDate > iso) return "seasons.upcoming";
  return "seasons.ended";
}

export default function SeasonsScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const [filter, setFilter] = useState<Filter>("all");
  const memberships = useAuth((s) => s.memberships);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const role =
    memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;
  const canManage =
    canWrite(role) && (role === "ClassLeader" || role === "SchoolAdmin" || role === "OrgAdmin");
  const online = useSyncStore((s) => s.online);

  const { data, loading, error } = useLocalQuery(
    () => listSeasonsWithProgress(true),
    [...TABLES.seasons],
  );

  const seasons = data ?? [];
  const visible =
    filter === "active"
      ? seasons.filter((s) => !s.season.isClosed && s.season.endDate >= new Date().toISOString().slice(0, 10))
      : seasons;

  return (
    <Screen refreshable>
      <Header
        title={t("seasons.title")}
        subtitle={t("seasons.subtitle")}
        onBack={() => nav.back()}
        right={
          canManage ? (
            <Button
              label={t("common.add")}
              icon="add"
              compact
              onPress={() => nav.seasonNew()}
            />
          ) : undefined
        }
      />
      <SyncBar />

      {!canManage ? (
        <Callout tone="info" icon="lock-closed-outline">
          {t("seasons.cannotManage")}
        </Callout>
      ) : null}
      {canManage && !online ? (
        <Callout tone="warn" icon="cloud-offline-outline">
          {t("seasons.offlineManage")}
        </Callout>
      ) : null}

      <Segmented<Filter>
        options={[
          { key: "all", label: t("seasons.filterAll"), icon: "albums-outline" },
          { key: "active", label: t("seasons.filterActive"), icon: "radio-outline" },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {loading && !data ? (
        <LoadingState />
      ) : error ? (
        <Callout tone="danger">{t("errors.generic")}</Callout>
      ) : visible.length === 0 ? (
        <EmptyState
          icon="flag-outline"
          title={t("seasons.noSeasons")}
          text={t("seasons.noSeasonsHint")}
          action={
            canManage ? (
              <Button
                label={t("seasons.create")}
                icon="add"
                onPress={() => nav.seasonNew()}
              />
            ) : undefined
          }
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {visible.map((item) => {
            const { season } = item;
            const statusKey = statusLabelKey(season);
            const tone =
              statusKey === "seasons.active"
                ? "green"
                : statusKey === "seasons.upcoming"
                  ? "teal"
                  : statusKey === "seasons.closed"
                    ? "slate"
                    : "amber";
            const ratio = item.total > 0 ? item.visited / item.total : 0;
            return (
              <Card
                key={season.id}
                onPress={() => nav.season(season.id)}
                accessibilityLabel={season.name}
              >
                <View style={[styles.row, { flexDirection: d.row }]}>
                  <View
                    style={[
                      styles.icon,
                      { backgroundColor: colors.primarySoft },
                    ]}
                  >
                    <Ionicons
                      name="flag-outline"
                      size={22}
                      color={colors.primary}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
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
                      {season.name}
                    </Text>
                    <Text
                      style={[
                        txt.caption,
                        {
                          textAlign: d.textAlign,
                          writingDirection: d.writingDirection,
                        },
                      ]}
                    >
                      {season.startDate} → {season.endDate}
                    </Text>
                    <View
                      style={[
                        styles.pills,
                        { flexDirection: d.row },
                      ]}
                    >
                      <Pill
                        label={
                          season.classId
                            ? t("seasons.classWide")
                            : t("seasons.schoolWide")
                        }
                        tone="navy"
                      />
                      <Pill label={t(statusKey)} tone={tone} />
                    </View>
                  </View>
                  <Ionicons
                    name={d.rtl ? "chevron-back" : "chevron-forward"}
                    size={20}
                    color={colors.outline}
                  />
                </View>
                <ProgressBar
                  value={ratio}
                  color={
                    season.isClosed ? colors.slate : colors.primary
                  }
                />
                <View style={[styles.counts, { flexDirection: d.row }]}>
                  <Text style={txt.caption}>
                    {t("seasons.visitedCount", { count: item.visited })}
                  </Text>
                  <Text style={txt.caption}>
                    {t("seasons.remainingCount", { count: item.remaining })}
                  </Text>
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pills: { flexWrap: "wrap", gap: spacing.xs, marginTop: 2 },
  counts: { justifyContent: "space-between", alignItems: "center" },
});
