import React from "react";
import { Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { usePreferences } from "../../src/preferences/store";
import { colors, fonts } from "../../src/theme/tokens";

export default function TabsLayout() {
  const { t } = useTranslation();
  const language = usePreferences((s) => s.language);
  const dark = usePreferences((s) => s.dark);
  const rtl = language === "ar";
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.slate,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 66,
          paddingTop: 6,
          paddingBottom: 8,
        },
        tabBarLabelStyle: {
          fontFamily: fonts.semibold,
          fontSize: 12,
          lineHeight: 16,
        },
        tabBarHideOnKeyboard: true,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveBackgroundColor: dark ? colors.primarySoft : "transparent",
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("tabs.home"),
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "home" : "home-outline"}
              size={size}
              color={String(color ?? colors.slate)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="classes"
        options={{
          title: t("tabs.classes"),
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "people" : "people-outline"}
              size={size}
              color={String(color ?? colors.slate)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="radar"
        options={{
          title: t("tabs.radar"),
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "radio" : "radio-outline"}
              size={size}
              color={String(color ?? colors.slate)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: t("tabs.map"),
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "map" : "map-outline"}
              size={size}
              color={String(color ?? colors.slate)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: t("tabs.more"),
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={
                focused
                  ? "ellipsis-horizontal-circle"
                  : "ellipsis-horizontal-circle-outline"
              }
              size={size}
              color={String(color ?? colors.slate)}
            />
          ),
        }}
      />
    </Tabs>
  );
}
