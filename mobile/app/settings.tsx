import React, { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { apiBaseUrl, saveApiBaseUrl } from "../src/config";
import { database, clearSyncedTables } from "../src/db";
import { retryPhotoQueue } from "../src/db/writes";
import { readQueueCounts, retryFailedOps, setMeta } from "../src/db/sync";
import { useLocalQuery } from "../src/db/hooks";
import { clearMediaCache } from "../src/media";
import { usePreferences, type ThemeMode } from "../src/preferences/store";
import type { Language } from "../src/i18n";
import { syncNow, useSyncStore } from "../src/sync/store";
import { useAuth } from "../src/auth/store";
import {
  Button,
  Callout,
  Card,
  ConfirmModal,
  Field,
  Header,
  ListRow,
  Screen,
  SectionTitle,
  Segmented,
  SyncBar,
  txt,
  useDir,
} from "../src/ui";
import { showToast } from "../src/ui/toast";
import { colors, spacing } from "../src/theme/tokens";
import { nav } from "../src/navigation";

export default function SettingsScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const language = usePreferences((s) => s.language);
  const setLanguage = usePreferences((s) => s.setLanguage);
  const themeMode = usePreferences((s) => s.themeMode);
  const setThemeMode = usePreferences((s) => s.setThemeMode);
  const status = useSyncStore((s) => s.status);
  const online = useSyncStore((s) => s.online);
  const lastError = useSyncStore((s) => s.lastError);
  const signOut = useAuth((s) => s.signOut);
  const user = useAuth((s) => s.user);

  const [url, setUrl] = useState(apiBaseUrl());
  const [urlError, setUrlError] = useState<string | null>(null);
  const [savingUrl, setSavingUrl] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const { data: counts } = useLocalQuery(
    () => readQueueCounts(),
    ["pending_ops", "photo_queue"],
  );
  const hasPending = useMemo(
    () =>
      counts
        ? counts.pendingOps + counts.queuedPhotos + counts.conflicts > 0
        : false,
    [counts],
  );

  const saveUrl = async () => {
    const clean = url.trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s]+$/i.test(clean)) {
      setUrlError(t("errors.validation"));
      return;
    }
    setUrlError(null);
    setSavingUrl(true);
    try {
      await saveApiBaseUrl(clean);
      setUrl(clean);
      showToast(t("more.serverUrlSaved"), "success");
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setSavingUrl(false);
    }
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      await syncNow();
    } finally {
      setSyncing(false);
    }
  };

  const retryFailed = async () => {
    setRetrying(true);
    try {
      await retryFailedOps();
      await retryPhotoQueue();
      await syncNow();
      showToast(t("more.retryFailed"), "info");
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setRetrying(false);
    }
  };

  const clearLocal = async () => {
    setClearing(true);
    try {
      await clearSyncedTables();
      await setMeta(database, "sync_timestamp", "0");
      clearMediaCache();
      setConfirmClear(false);
      showToast(t("more.dataCleared"), "success");
      await syncNow();
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setClearing(false);
    }
  };

  const logout = async () => {
    setLeaving(true);
    try {
      await signOut();
      setConfirmLogout(false);
      router.replace("/(auth)/login");
    } finally {
      setLeaving(false);
    }
  };

  const syncLabel =
    status === "syncing"
      ? t("common.syncing")
      : !online
        ? t("common.offline")
        : hasPending
          ? t("common.pending")
          : t("more.noPending");

  return (
    <Screen refreshable>
      <Header
        title={t("more.settings")}
        subtitle={user?.email}
        onBack={() => nav.back()}
      />
      <SyncBar />

      <SectionTitle title={t("more.language")} />
      <Segmented<Language>
        options={[
          { key: "ar", label: t("more.arabic") },
          { key: "en", label: t("more.english") },
        ]}
        value={language}
        onChange={(next) => {
          void setLanguage(next);
        }}
      />

      <SectionTitle title={t("more.appearance")} />
      <Segmented<ThemeMode>
        options={[
          { key: "system", label: t("more.themeSystem"), icon: "phone-portrait-outline" },
          { key: "light", label: t("more.themeLight"), icon: "sunny-outline" },
          { key: "dark", label: t("more.themeDark"), icon: "moon-outline" },
        ]}
        value={themeMode}
        onChange={(next) => {
          void setThemeMode(next);
        }}
      />

      <SectionTitle title={t("more.account")} />
      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon="key-outline"
          iconBackground={colors.primarySoft}
          title={t("more.changePassword")}
          onPress={() => nav.changePassword()}
        />
        <Divider />
        <ListRow
          icon="school-outline"
          iconBackground={colors.surfaceSubtle}
          iconColor={colors.navy}
          title={t("more.replayOnboarding")}
          onPress={() => nav.replayOnboarding()}
        />
      </Card>

      <SectionTitle title={t("more.syncStatus")} />
      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon={
            !online
              ? "cloud-offline-outline"
              : status === "syncing"
                ? "sync"
                : "cloud-done-outline"
          }
          iconBackground={
            !online
              ? colors.surfaceSubtle
              : status === "syncing"
                ? colors.amberSoft
                : colors.presentSoft
          }
          iconColor={
            !online
              ? colors.slate
              : status === "syncing"
                ? "#B45309"
                : colors.present
          }
          title={syncLabel}
          subtitle={lastError ? lastError : t("more.storage")}
          showChevron={false}
        />
        <Divider />
        <ListRow
          icon="cloud-upload-outline"
          title={t("more.pendingOps", { count: counts?.pendingOps ?? 0 })}
          trailing={
            (counts?.pendingOps ?? 0) > 0 ? undefined : (
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={colors.present}
              />
            )
          }
          showChevron={false}
        />
        <Divider />
        <ListRow
          icon="images-outline"
          title={t("more.queuedPhotos", { count: counts?.queuedPhotos ?? 0 })}
          trailing={
            (counts?.queuedPhotos ?? 0) > 0 ? undefined : (
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={colors.present}
              />
            )
          }
          showChevron={false}
        />
        {(counts?.conflicts ?? 0) > 0 ? (
          <>
            <Divider />
            <ListRow
              icon="alert-circle-outline"
              iconBackground={colors.absentSoft}
              iconColor={colors.absent}
              title={t("errors.conflict")}
              trailing={
                <Text
                  style={{ fontFamily: "Cairo_700Bold", color: colors.absent }}
                >
                  {counts?.conflicts}
                </Text>
              }
              showChevron={false}
            />
          </>
        ) : null}
      </Card>
      <View style={[styles.btnRow, { flexDirection: d.row }]}>
        <Button
          label={t("more.syncNow")}
          icon="sync-outline"
          loading={syncing}
          onPress={() => void runSync()}
          style={{ flex: 1 }}
        />
        <Button
          label={t("more.retryFailed")}
          variant="secondary"
          icon="refresh-outline"
          loading={retrying}
          onPress={() => void retryFailed()}
          style={{ flex: 1 }}
        />
      </View>

      <SectionTitle title={t("more.server")} />
      <Card>
        <Field
          value={url}
          onChangeText={setUrl}
          placeholder="http://localhost:5080/api/v1"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          error={urlError}
          hint={t("more.serverHint", { url: apiBaseUrl() })}
        />
        <Button
          label={t("more.saveServer")}
          variant="secondary"
          icon="save-outline"
          loading={savingUrl}
          onPress={() => void saveUrl()}
        />
      </Card>

      <SectionTitle title={t("more.privacy")} />
      <Callout tone="info" icon="shield-checkmark-outline">
        {t("more.privacyNote")}
      </Callout>

      <SectionTitle title={t("more.storage")} />
      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon="trash-outline"
          iconBackground={colors.amberSoft}
          iconColor="#B45309"
          title={t("more.clearData")}
          subtitle={t("more.clearDataWarning")}
          onPress={() => setConfirmClear(true)}
          showChevron={false}
        />
      </Card>

      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon="log-out-outline"
          iconBackground={colors.absentSoft}
          iconColor={colors.absent}
          title={t("auth.logout")}
          titleColor={colors.absent}
          onPress={() => setConfirmLogout(true)}
          showChevron={false}
        />
      </Card>

      <Text style={[txt.caption, { textAlign: "center" }]}>
        {t("more.privacy")} · {t("more.about")}
      </Text>

      <ConfirmModal
        visible={confirmLogout}
        title={t("auth.logout")}
        message={t("auth.logoutWarning")}
        confirmLabel={t("auth.logout")}
        cancelLabel={t("common.cancel")}
        destructive
        loading={leaving}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => void logout()}
      />

      <ConfirmModal
        visible={confirmClear}
        title={t("more.clearData")}
        message={t("more.clearDataWarning")}
        confirmLabel={t("more.clearData")}
        cancelLabel={t("common.cancel")}
        destructive
        loading={clearing}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => void clearLocal()}
      />
    </Screen>
  );
}

function Divider() {
  return (
    <View style={[styles.divider, { backgroundColor: colors.border }]} />
  );
}

const styles = StyleSheet.create({
  divider: { height: 1, backgroundColor: colors.border },
  btnRow: { gap: spacing.sm, alignItems: "center" },
});
