import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { ApiError } from "../src/api/client";
import { api, type NotificationDto } from "../src/api/endpoints";
import { formatRelative } from "../src/format";
import {
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  Header,
  LoadingState,
  Pill,
  Screen,
  txt,
  useDir,
} from "../src/ui";
import { colors, isThemeDark, spacing } from "../src/theme/tokens";

const iconForType = (
  type: string,
): React.ComponentProps<typeof Ionicons>["name"] => {
  const key = type.toLowerCase();
  if (key.includes("visit")) return "walk-outline";
  if (key.includes("absence") || key.includes("attend"))
    return "calendar-clear-outline";
  if (
    key.includes("link") ||
    key.includes("family") ||
    key.includes("relative")
  )
    return "people-outline";
  if (key.includes("assign")) return "clipboard-outline";
  return "notifications-outline";
};

const toneForType = (type: string): "teal" | "amber" | "red" | "navy" => {
  const key = type.toLowerCase();
  if (key.includes("visit")) return "teal";
  if (key.includes("absence") || key.includes("attend")) return "red";
  if (
    key.includes("link") ||
    key.includes("family") ||
    key.includes("relative")
  )
    return "navy";
  return "amber";
};

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.notifications(),
    retry: 0,
  });

  const unread = (data ?? []).filter((n) => !n.readAt).length;

  const markRead = async (item: NotificationDto) => {
    if (item.readAt) return;
    setBusyId(item.id);
    try {
      await api.markNotificationRead(item.id);
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch {
      /* offline: the list stays as-is and can be refreshed later */
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    setBusyId("all");
    try {
      await api.markAllNotificationsRead();
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    } catch {
      /* ignore */
    } finally {
      setBusyId(null);
    }
  };

  const errorMessage =
    error instanceof ApiError
      ? error.isNetwork
        ? t("errors.network")
        : error.code
      : error
        ? t("errors.generic")
        : null;

  return (
    <Screen refreshable>
      <Header
        title={t("notifications.title")}
        subtitle={
          unread > 0 ? `${unread} ${t("notifications.unread")}` : undefined
        }
        onBack={() => {
          if (router.canGoBack()) router.back();
        }}
      />
      <View style={[styles.actions, { flexDirection: d.row }]}>
        <Button
          label={t("notifications.markAllRead")}
          variant="secondary"
          compact
          loading={busyId === "all"}
          disabled={unread === 0}
          onPress={() => void markAll()}
          style={styles.flex}
        />
        <Button
          label={t("common.refresh")}
          variant="ghost"
          compact
          icon="refresh"
          onPress={() => void refetch()}
        />
      </View>

      {isLoading ? (
        <LoadingState />
      ) : errorMessage ? (
        <ErrorNotice message={errorMessage} onRetry={() => void refetch()} />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon="notifications-off-outline"
          title={t("notifications.empty")}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          {data.map((item) => {
            const typeKey = item.type.toLowerCase();
            const category = typeKey.includes("visit")
              ? t("notifications.visit")
              : typeKey.includes("absence") || typeKey.includes("attend")
                ? t("notifications.absence")
                : typeKey.includes("link") ||
                    typeKey.includes("family") ||
                    typeKey.includes("relative")
                  ? t("notifications.link")
                  : typeKey.includes("assign")
                    ? t("notifications.assignment")
                    : t("notifications.info");
            return (
              <Card
                key={item.id}
                onPress={() => void markRead(item)}
                style={
                  !item.readAt
                    ? {
                        borderColor: colors.primary,
                        backgroundColor: isThemeDark()
                          ? colors.primarySoft
                          : "#F0FDFA",
                      }
                    : undefined
                }
              >
                <View style={[styles.row, { flexDirection: d.row }]}>
                  <View style={[styles.iconWrap, { backgroundColor: colors.primarySoft }]}>
                    <Ionicons
                      name={iconForType(item.type)}
                      size={20}
                      color={colors.primary}
                    />
                  </View>
                  <View style={styles.flex}>
                    <View style={[styles.row, { flexDirection: d.row }]}>
                      <Text
                        style={[
                          txt.bodyStrong,
                          { flex: 1, textAlign: d.textAlign },
                        ]}
                      >
                        {item.title}
                      </Text>
                      {!item.readAt ? <View style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
                    </View>
                    <Text
                      style={[
                        txt.body,
                        { color: colors.slate, textAlign: d.textAlign },
                      ]}
                    >
                      {item.body}
                    </Text>
                    <View style={[styles.metaRow, { flexDirection: d.row }]}>
                      <Pill label={category} tone={toneForType(item.type)} />
                      <Text
                        style={[
                          txt.caption,
                          { flex: 1, textAlign: d.textAlign },
                        ]}
                      >
                        {formatRelative(item.createdAt, t, d.language)}
                      </Text>
                    </View>
                  </View>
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
  flex: { flex: 1 },
  actions: { gap: spacing.sm, alignItems: "center" },
  row: { alignItems: "center", gap: spacing.sm },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadCard: { borderColor: colors.primary, backgroundColor: "#F0FDFA" },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  metaRow: { alignItems: "center", gap: spacing.sm, marginTop: 4 },
});
