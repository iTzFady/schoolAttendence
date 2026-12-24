import "react-native-gesture-handler";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
} from "@expo-google-fonts/cairo";
import * as Sentry from "@sentry/react-native";
import { loadApiBaseUrl } from "../src/config";
import "../src/i18n";
import { usePreferences } from "../src/preferences/store";
import { useAuth } from "../src/auth/store";
import { startSyncTriggers } from "../src/sync/triggers";
import {
  configureNotificationHandler,
  registerForPush,
} from "../src/notifications";
import { ToastHost } from "../src/ui";
import { colors } from "../src/theme/tokens";

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
    enableAutoSessionTracking: true,
  });
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
          mutations: { retry: 0 },
        },
      }),
  );
  const [booted, setBooted] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Cairo_400Regular,
    Cairo_500Medium,
    Cairo_600SemiBold,
    Cairo_700Bold,
  });

  const token = useAuth((s) => s.accessToken);
  const schoolId = useAuth((s) => s.selectedSchoolId);
  const onboardingDone = usePreferences((s) => s.onboardingDone);
  const dark = usePreferences((s) => s.dark);
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    let active = true;
    (async () => {
      await loadApiBaseUrl();
      await usePreferences.getState().init();
      await useAuth.getState().hydrate();
      configureNotificationHandler();
      if (active) setBooted(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // We only need the fonts or an error; never block forever on a slow font on web.
  const ready = booted && (fontsLoaded || !!fontError);

  useEffect(() => {
    if (!ready) return;
    const seg = segments as string[];
    const inAuth = seg[0] === "(auth)";
    const onChoose = inAuth && seg[1] === "choose-school";
    const onOnboarding = seg[0] === "onboarding";
    if (!onboardingDone && !onOnboarding) {
      router.replace("/onboarding");
    } else if (onOnboarding) {
      // Onboarding is shown first on launch and can be replayed from settings.
      return;
    } else if (!token && !inAuth) {
      router.replace("/(auth)/login");
    } else if (token && !schoolId) {
      if (!onChoose) router.replace("/(auth)/choose-school");
    } else if (token && schoolId && inAuth) {
      router.replace("/(tabs)");
    }
  }, [ready, token, schoolId, onboardingDone, segments, router]);

  // Start sync triggers only while a school session is active; they stop on sign-out.
  useEffect(() => {
    if (!ready || !token || !schoolId) return undefined;
    const stop = startSyncTriggers();
    void registerForPush();
    return stop;
  }, [ready, token, schoolId]);

  // Drop cached online queries (notifications, limited family cards) when the session ends.
  useEffect(() => {
    if (!token) queryClient.clear();
  }, [token, queryClient]);

  if (!ready) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style={dark ? "light" : "dark"} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.background },
              animation: "slide_from_right",
            }}
          >
            <Stack.Screen
              name="onboarding"
              options={{ animation: "fade", gestureEnabled: false }}
            />
          </Stack>
          <ToastHost />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  boot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
});
