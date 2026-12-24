import React, { useMemo, useRef, useState } from "react";
import {
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { BrandMark, Button, txt, useDir, type IconName } from "../src/ui";
import { usePreferences } from "../src/preferences/store";
import { useAuth } from "../src/auth/store";
import type { Language } from "../src/i18n";
import { colors, fonts, radius, spacing } from "../src/theme/tokens";

interface Slide {
  key: string;
  icon: IconName;
  title: string;
  body: string;
}

export default function OnboardingScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{ replay?: string }>();
  const replay = params.replay === "1";
  const language = usePreferences((s) => s.language);
  const setLanguage = usePreferences((s) => s.setLanguage);
  const completeOnboarding = usePreferences((s) => s.completeOnboarding);
  const token = useAuth((s) => s.accessToken);
  const schoolId = useAuth((s) => s.selectedSchoolId);
  const [index, setIndex] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const width = Dimensions.get("window").width;

  const slides = useMemo<Slide[]>(
    () => [
      {
        key: "care",
        icon: "heart-outline",
        title: t("onboarding.title1"),
        body: t("onboarding.body1"),
      },
      {
        key: "follow",
        icon: "list-outline",
        title: t("onboarding.title2"),
        body: t("onboarding.body2"),
      },
      {
        key: "radar",
        icon: "radio-outline",
        title: t("onboarding.title3"),
        body: t("onboarding.body3"),
      },
      {
        key: "season",
        icon: "flag-outline",
        title: t("onboarding.title4"),
        body: t("onboarding.body4"),
      },
    ],
    [t],
  );

  const last = index === slides.length - 1;

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      await completeOnboarding();
      if (replay) {
        if (router.canGoBack()) router.back();
        else router.replace(token && schoolId ? "/(tabs)" : "/(auth)/login");
      } else {
        router.replace(token && schoolId ? "/(tabs)" : "/(auth)/login");
      }
    } finally {
      setFinishing(false);
    }
  };

  const next = () => {
    if (last) {
      void finish();
      return;
    }
    const to = index + 1;
    setIndex(to);
    scrollRef.current?.scrollTo({ x: to * width, animated: true });
  };

  const toggleLanguage = () => {
    const nextLang: Language = language === "ar" ? "en" : "ar";
    void setLanguage(nextLang);
  };

  return (
    <SafeAreaView
      edges={["top", "bottom", "left", "right"]}
      style={[styles.safe, { backgroundColor: colors.background }]}
    >
      <View style={[styles.topRow, { flexDirection: d.row }]}>
        <Pressable
          onPress={toggleLanguage}
          accessibilityRole="button"
          style={[styles.langPill, { borderColor: colors.border }]}
        >
          <Ionicons name="language-outline" size={16} color={colors.slate} />
          <Text style={[txt.caption, { color: colors.onBackground }]}>
            {language === "ar" ? "English" : "العربية"}
          </Text>
        </Pressable>
        {!last || replay ? (
          <Pressable
            onPress={() => void finish()}
            accessibilityRole="button"
            hitSlop={10}
          >
            <Text style={[txt.label, { color: colors.primary }]}>
              {replay ? t("common.close") : t("onboarding.skip")}
            </Text>
          </Pressable>
        ) : (
          <View />
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => {
          const page = Math.round(e.nativeEvent.contentOffset.x / width);
          setIndex(Math.max(0, Math.min(slides.length - 1, page)));
        }}
      >
        {slides.map((slide, i) => (
          <View
            key={slide.key}
            style={[
              styles.slide,
              { width, paddingHorizontal: spacing.page },
            ]}
          >
            <View
              style={[
                styles.art,
                {
                  backgroundColor: i % 2 === 0 ? colors.primarySoft : colors.navy,
                },
              ]}
            >
              <View
                style={[
                  styles.artRing,
                  {
                    borderColor:
                      i % 2 === 0
                        ? colors.primaryMuted
                        : "rgba(255,255,255,0.28)",
                  },
                ]}
              />
              <View
                style={[
                  styles.artIcon,
                  {
                    backgroundColor:
                      i % 2 === 0 ? colors.primary : colors.radarSurface,
                  },
                ]}
              >
                <Ionicons name={slide.icon} size={54} color={colors.white} />
              </View>
              {i === 0 ? <BrandMark size={56} /> : null}
            </View>

            <Text
              style={[
                txt.h1,
                {
                  textAlign: "center",
                  writingDirection: d.writingDirection,
                  marginTop: spacing.xl,
                },
              ]}
            >
              {slide.title}
            </Text>
            <Text
              style={[
                txt.body,
                {
                  color: colors.slate,
                  textAlign: "center",
                  writingDirection: d.writingDirection,
                  marginTop: spacing.sm,
                },
              ]}
            >
              {slide.body}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dots}>
          {slides.map((slide, i) => (
            <View
              key={slide.key}
              style={[
                styles.dot,
                {
                  backgroundColor:
                    i === index ? colors.primary : colors.outline,
                  width: i === index ? 26 : 8,
                },
              ]}
            />
          ))}
        </View>
        <Text style={[txt.caption, { textAlign: "center" }]}>
          {t("onboarding.stepOf", {
            current: index + 1,
            total: slides.length,
          })}
        </Text>
        <Button
          label={last ? t("onboarding.start") : t("onboarding.next")}
          icon={last ? "checkmark-circle-outline" : d.rtl ? "arrow-back" : "arrow-forward"}
          loading={finishing}
          onPress={next}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topRow: {
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.page,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    minHeight: 52,
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 12,
    minHeight: 40,
  },
  slide: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: spacing.lg,
  },
  art: {
    width: 240,
    height: 240,
    borderRadius: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  artRing: {
    position: "absolute",
    width: 290,
    height: 290,
    borderRadius: 145,
    borderWidth: 1.5,
    opacity: 0.7,
  },
  artIcon: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    paddingHorizontal: spacing.page,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  dots: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  dot: { height: 8, borderRadius: 4 },
});
