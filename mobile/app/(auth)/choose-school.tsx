import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../src/auth/store";
import {
  Button,
  Card,
  ConfirmModal,
  Header,
  Pill,
  Screen,
  txt,
  useDir,
} from "../../src/ui";
import { colors, spacing } from "../../src/theme/tokens";

export default function ChooseSchoolScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const memberships = useAuth((s) => s.memberships);
  const selectSchool = useAuth((s) => s.selectSchool);
  const signOut = useAuth((s) => s.signOut);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const choose = async (schoolId: string) => {
    await selectSchool(schoolId);
    router.replace("/(tabs)");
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

  return (
    <Screen>
      <Header
        title={t("auth.chooseSchool")}
        subtitle={t("auth.chooseSchoolSubtitle")}
      />
      <View style={{ gap: spacing.sm }}>
        {memberships.map((m) => (
          <Card
            key={m.schoolId}
            onPress={() => void choose(m.schoolId)}
            accessibilityLabel={m.schoolName}
          >
            <View style={[styles.row, { flexDirection: d.row }]}>
              <View style={styles.icon}>
                <Ionicons name="business" size={22} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <Text
                  style={[
                    txt.title,
                    {
                      textAlign: d.textAlign,
                      writingDirection: d.writingDirection,
                    },
                  ]}
                >
                  {m.schoolName}
                </Text>
                <Pill label={t(`roles.${m.role}`)} tone="teal" />
              </View>
              <Ionicons
                name={d.rtl ? "chevron-back" : "chevron-forward"}
                size={20}
                color={colors.outline}
              />
            </View>
          </Card>
        ))}
      </View>
      <Button
        label={t("auth.logout")}
        variant="ghost"
        icon="log-out-outline"
        onPress={() => setConfirmLogout(true)}
        style={{ marginTop: spacing.md }}
      />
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { alignItems: "center", gap: spacing.md },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
