import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { ApiError } from "../../src/api/client";
import { api } from "../../src/api/endpoints";
import { canWrite, useAuth } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getSeasonLocalDetail,
  type LocalSeasonChildRow,
} from "../../src/db/queries";
import { syncNow, useSyncStore } from "../../src/sync/store";
import { formatDate } from "../../src/format";
import {
  Button,
  Callout,
  Card,
  ConfirmModal,
  EmptyState,
  Header,
  ListRow,
  LoadingState,
  Pill,
  ProgressBar,
  Screen,
  Segmented,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

type Filter = "all" | "remaining" | "visited";

export default function SeasonDetailScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const id = String(params.id ?? "");
  const memberships = useAuth((s) => s.memberships);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const role =
    memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;
  const canManage =
    canWrite(role) &&
    (role === "ClassLeader" || role === "SchoolAdmin" || role === "OrgAdmin");
  const online = useSyncStore((s) => s.online);

  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [undoChild, setUndoChild] = useState<LocalSeasonChildRow | null>(null);
  const [confirmReopen, setConfirmReopen] = useState(false);

  const { data, loading } = useLocalQuery(
    () => getSeasonLocalDetail(id),
    [...TABLES.seasons, ...TABLES.child, ...TABLES.visits],
    [id],
  );

  useEffect(() => {
    void syncNow();
  }, [id]);

  const children = useMemo(() => {
    const rows = data?.children ?? [];
    if (filter === "visited") return rows.filter((c) => c.visited);
    if (filter === "remaining") return rows.filter((c) => !c.visited);
    return rows;
  }, [data, filter]);

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.isNetwork) showToast(t("errors.network"), "error");
      else if (error.status === 403) showToast(t("errors.forbidden"), "error");
      else if (error.code === "season_overlap")
        showToast(t("errors.validation"), "error");
      else showToast(t("errors.generic"), "error");
    } else showToast(t("errors.generic"), "error");
  };

  const runAction = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      await syncNow();
      showToast(success, "success");
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
      setConfirmClose(false);
      setConfirmReopen(false);
      setUndoChild(null);
    }
  };

  if (loading && !data) {
    return (
      <Screen>
        <Header title={t("seasons.details")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <Header title={t("seasons.details")} onBack={() => nav.back()} />
        <EmptyState
          icon="flag-outline"
          title={t("errors.notFound")}
          text={t("seasons.noSeasonsHint")}
        />
      </Screen>
    );
  }

  const { season, children: allChildren, total, visitedCount, remainingCount } =
    data;
  const ratio = total > 0 ? visitedCount / total : 0;
  const isActive =
    !season.isClosed &&
    season.startDate <= new Date().toISOString().slice(0, 10) &&
    season.endDate >= new Date().toISOString().slice(0, 10);

  return (
    <Screen refreshable>
      <Header
        title={season.name}
        subtitle={
          season.classId ? t("seasons.classWide") : t("seasons.schoolWide")
        }
        onBack={() => nav.back()}
        right={
          canManage && !season.isClosed && online ? (
            <Button
              label={t("common.edit")}
              icon="create-outline"
              variant="secondary"
              compact
              onPress={() => nav.seasonEdit(id)}
            />
          ) : undefined
        }
      />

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

      <Card>
        <View style={[styles.headerRow, { flexDirection: d.row }]}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              style={[
                txt.caption,
                { textAlign: d.textAlign, writingDirection: d.writingDirection },
              ]}
            >
              {season.startDate} → {season.endDate}
            </Text>
            <View style={[styles.pills, { flexDirection: d.row }]}>
              <Pill
                label={
                  season.classId
                    ? t("seasons.classWide")
                    : t("seasons.schoolWide")
                }
                tone="navy"
              />
              <Pill
                label={
                  season.isClosed
                    ? t("seasons.closed")
                    : isActive
                      ? t("seasons.active")
                      : t("seasons.ended")
                }
                tone={
                  season.isClosed
                    ? "slate"
                    : isActive
                      ? "green"
                      : "amber"
                }
              />
            </View>
          </View>
          <View style={styles.bigStat}>
            <Text
              style={{
                fontFamily: "Cairo_700Bold",
                fontSize: 28,
                color: colors.primary,
              }}
            >
              {visitedCount}/{total}
            </Text>
            <Text style={[txt.caption, { textAlign: "center" }]}>
              {t("seasons.visited")}
            </Text>
          </View>
        </View>
        <ProgressBar value={ratio} color={season.isClosed ? colors.slate : colors.primary} />
        <View style={[styles.counts, { flexDirection: d.row }]}>
          <Text style={txt.caption}>
            {t("seasons.visitedCount", { count: visitedCount })}
          </Text>
          <Text style={txt.caption}>
            {t("seasons.remainingCount", { count: remainingCount })}
          </Text>
        </View>
        {canManage ? (
          <View style={[styles.actions, { flexDirection: d.row }]}>
            {season.isClosed ? (
              <Button
                label={t("seasons.reopen")}
                icon="refresh-outline"
                variant="secondary"
                loading={busy}
                disabled={!online}
                onPress={() => setConfirmReopen(true)}
                style={{ flex: 1 }}
              />
            ) : (
              <Button
                label={t("seasons.close")}
                icon="lock-closed-outline"
                variant="secondary"
                loading={busy}
                disabled={!online}
                onPress={() => setConfirmClose(true)}
                style={{ flex: 1 }}
              />
            )}
          </View>
        ) : null}
      </Card>

      <Segmented<Filter>
        options={[
          { key: "all", label: t("seasons.allChildren") },
          {
            key: "remaining",
            label: `${t("seasons.remaining")} (${remainingCount})`,
          },
          {
            key: "visited",
            label: `${t("seasons.visited")} (${visitedCount})`,
          },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {allChildren.length === 0 ? (
        <EmptyState icon="people-outline" title={t("seasons.noChildren")} />
      ) : children.length === 0 ? (
        <EmptyState
          icon={filter === "visited" ? "checkmark-done-outline" : "sparkles-outline"}
          title={filter === "visited" ? t("seasons.noVisitedYet") : t("seasons.allVisited")}
        />
      ) : (
        <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
          {children.map((child, i) => (
            <React.Fragment key={child.childId}>
              {i > 0 ? <Divider /> : null}
              <ListRow
                icon={child.visited ? "checkmark-circle" : "ellipse-outline"}
                iconBackground={
                  child.visited ? colors.presentSoft : colors.surfaceSubtle
                }
                iconColor={child.visited ? colors.present : colors.slate}
                title={child.fullName}
                subtitle={
                  child.visited && child.visitedAt
                    ? t("seasons.childMarkedOn", {
                        date: formatDate(child.visitedAt, d.language),
                      })
                    : child.className ?? undefined
                }
                trailing={
                  child.visited && canManage && isActive ? (
                    <Button
                      label={t("seasons.undo")}
                      variant="ghost"
                      compact
                      disabled={!online}
                      onPress={() => setUndoChild(child)}
                    />
                  ) : (
                    <Pill
                      label={
                        child.visited
                          ? t("seasons.visited")
                          : t("seasons.remaining")
                      }
                      tone={child.visited ? "green" : "slate"}
                    />
                  )
                }
                onPress={() => nav.child(child.childId)}
              />
            </React.Fragment>
          ))}
        </Card>
      )}

      <ConfirmModal
        visible={confirmClose}
        title={t("seasons.closeConfirm")}
        message={t("seasons.closeWarning")}
        confirmLabel={t("seasons.close")}
        cancelLabel={t("common.cancel")}
        loading={busy}
        onCancel={() => setConfirmClose(false)}
        onConfirm={() =>
          void runAction(() => api.closeSeason(id), t("seasons.closedToast"))
        }
      />
      <ConfirmModal
        visible={confirmReopen}
        title={t("seasons.reopenConfirm")}
        message={t("seasons.closeWarning")}
        confirmLabel={t("seasons.reopen")}
        cancelLabel={t("common.cancel")}
        loading={busy}
        onCancel={() => setConfirmReopen(false)}
        onConfirm={() =>
          void runAction(() => api.reopenSeason(id), t("seasons.reopenedToast"))
        }
      />
      <ConfirmModal
        visible={!!undoChild}
        title={t("seasons.undoConfirm")}
        message={t("seasons.undoWarning")}
        confirmLabel={t("seasons.undo")}
        cancelLabel={t("common.cancel")}
        destructive
        loading={busy}
        onCancel={() => setUndoChild(null)}
        onConfirm={() => {
          if (!undoChild) return;
          const childId = undoChild.childId;
          void runAction(
            () => api.unmarkSeasonChild(id, childId),
            t("seasons.undoneToast"),
          );
        }}
      />
    </Screen>
  );
}

function Divider() {
  return (
    <View
      style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }}
    />
  );
}

const styles = StyleSheet.create({
  headerRow: { alignItems: "center", gap: spacing.md },
  pills: { flexWrap: "wrap", gap: spacing.xs, marginTop: 2 },
  bigStat: { alignItems: "center" },
  counts: { justifyContent: "space-between", alignItems: "center" },
  actions: { gap: spacing.sm, marginTop: spacing.xs },
});
