import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import Constants from "expo-constants";
import { useAuth } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { listUnpinnedBuildings } from "../../src/db/queries";
import {
  Avatar,
  Callout,
  Card,
  ConfirmModal,
  Header,
  ListRow,
  Pill,
  Screen,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

export default function MoreScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const memberships = useAuth((s) => s.memberships);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const signOut = useAuth((s) => s.signOut);
  const switchSchool = useAuth((s) => s.switchSchool);
  const membership = memberships.find((m) => m.schoolId === selectedSchoolId);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const { data: unpinnedCount } = useLocalQuery(
    async () => (await listUnpinnedBuildings()).length,
    [...TABLES.radar],
  );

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

  return (
    <Screen refreshable>
      <Header title={t("more.title")} />
      <SyncBar />

      <Card>
        <View style={[styles.account, { flexDirection: d.row }]}>
          <Avatar name={user?.fullName ?? ""} size={56} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[txt.title, { textAlign: d.textAlign }]}>
              {user?.fullName}
            </Text>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {user?.email}
            </Text>
            <View style={[styles.pills, { flexDirection: d.row }]}>
              {membership ? (
                <Pill
                  label={membership.schoolName}
                  tone="navy"
                  icon="business-outline"
                />
              ) : null}
              {membership ? (
                <Pill label={t(`roles.${membership.role}`)} tone="teal" />
              ) : null}
            </View>
          </View>
        </View>
      </Card>

      {memberships.length > 1 ? (
        <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
          <ListRow
            icon="swap-horizontal-outline"
            title={t("more.switchSchool")}
            onPress={() => {
              switchSchool();
              router.replace("/(auth)/choose-school");
            }}
          />
        </Card>
      ) : null}

      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon="stats-chart-outline"
          title={t("more.followUp")}
          onPress={() => nav.followUp()}
        />
        <Divider />
        <ListRow
          icon="flag-outline"
          iconBackground={colors.primarySoft}
          title={t("more.seasons")}
          onPress={() => nav.seasons()}
        />
        <Divider />
        <ListRow
          icon="location-outline"
          iconBackground={colors.amberSoft}
          iconColor="#B45309"
          title={t("more.unpinned")}
          trailing={
            unpinnedCount ? (
              <Pill label={String(unpinnedCount)} tone="amber" />
            ) : (
              <Pill label={t("radar.allPinned")} tone="green" />
            )
          }
          onPress={() => nav.unpinned()}
        />
        <Divider />
        <ListRow
          icon="checkmark-done-circle-outline"
          iconBackground={colors.presentSoft}
          iconColor={colors.present}
          title={t("radar.allPinnedList")}
          onPress={() => nav.pinned()}
        />
        <Divider />
        <ListRow
          icon="notifications-outline"
          iconBackground={colors.primarySoft}
          title={t("notifications.title")}
          onPress={() => nav.notifications()}
        />
        <Divider />
        <ListRow
          icon="settings-outline"
          iconBackground={colors.surfaceSubtle}
          iconColor={colors.navy}
          title={t("more.settings")}
          onPress={() => nav.settings()}
        />
      </Card>

      <Callout tone="info" icon="shield-checkmark-outline">
        {t("more.privacyNote")}
      </Callout>

      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <ListRow
          icon="log-out-outline"
          iconBackground={colors.absentSoft}
          iconColor={colors.absent}
          title={t("more.logout")}
          titleColor={colors.absent}
          onPress={() => setConfirmLogout(true)}
          showChevron={false}
        />
      </Card>

      <Text style={[txt.caption, { textAlign: "center" }]}>
        {t("common.appName")} · {t("more.version")}{" "}
        {Constants.expoConfig?.version ?? "1.0.0"}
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
    </Screen>
  );
}

function Divider() {
  return (
    <View style={[styles.divider, { backgroundColor: colors.border }]} />
  );
}

const styles = StyleSheet.create({
  account: { alignItems: "center", gap: spacing.md },
  pills: { flexWrap: "wrap", gap: spacing.xs, marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.border },
});
