import React, { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/store";
import {
  BrandMark,
  Button,
  Callout,
  Card,
  Field,
  txt,
  useDir,
} from "../../src/ui";
import { colors, spacing } from "../../src/theme/tokens";

interface LoginForm {
  email: string;
  password: string;
}

export default function LoginScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const signIn = useAuth((s) => s.signIn);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const schema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .trim()
          .min(1, t("validation.emailRequired"))
          .email(t("validation.emailInvalid")),
        password: z.string().min(1, t("validation.passwordRequired")),
      }),
    [t],
  );

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginForm) => {
    setFormError(null);
    setSubmitting(true);
    try {
      const next = await signIn(values.email, values.password);
      if (next === "choose-school") router.replace("/(auth)/choose-school");
      else router.replace("/(tabs)");
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.code === "invalid_credentials")
          setFormError(t("auth.invalidCredentials"));
        else if (error.isNetwork) setFormError(t("errors.network"));
        else setFormError(t("errors.generic"));
      } else {
        setFormError(t("errors.generic"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.background }]}
      edges={["top", "bottom", "left", "right"]}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.container}>
            <View style={styles.brand}>
              <BrandMark size={96} />
              <View style={styles.wordmark}>
                <Text
                  style={[
                    txt.display,
                    {
                      textAlign: d.textAlign,
                      writingDirection: d.writingDirection,
                    },
                  ]}
                >
                  {t("common.appName")}
                </Text>
                <Text
                  style={[
                    txt.caption,
                    {
                      color: colors.primary,
                      fontSize: 15,
                      lineHeight: 22,
                      textAlign: d.textAlign,
                      writingDirection: d.writingDirection,
                      letterSpacing: d.rtl ? 4 : 0,
                    },
                  ]}
                >
                  {t("common.appNameSecondary")}
                </Text>
              </View>
              <Text
                style={[
                  txt.muted,
                  {
                    textAlign: d.textAlign,
                    writingDirection: d.writingDirection,
                  },
                ]}
              >
                {t("auth.loginSubtitle")}
              </Text>
            </View>

            <Card style={styles.card}>
              <Text
                style={[
                  txt.h2,
                  {
                    textAlign: d.textAlign,
                    writingDirection: d.writingDirection,
                  },
                ]}
              >
                {t("auth.login")}
              </Text>

              {formError ? <Callout tone="danger">{formError}</Callout> : null}

              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <Field
                    label={t("auth.email")}
                    placeholder={t("auth.emailPlaceholder")}
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    textContentType="emailAddress"
                    autoComplete="email"
                    returnKeyType="next"
                    error={errors.email?.message}
                  />
                )}
              />
              <Controller
                control={control}
                name="password"
                render={({ field: { onChange, onBlur, value } }) => (
                  <Field
                    label={t("auth.password")}
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="password"
                    autoComplete="password"
                    returnKeyType="go"
                    onSubmitEditing={() => void handleSubmit(onSubmit)()}
                    error={errors.password?.message}
                  />
                )}
              />

              <Button
                label={t("auth.signIn")}
                icon="log-in-outline"
                onPress={() => void handleSubmit(onSubmit)()}
                loading={submitting}
                style={{ marginTop: spacing.sm }}
              />

              <View
                style={[
                  styles.forgotRow,
                  { justifyContent: d.rtl ? "flex-start" : "flex-end" },
                ]}
              >
                <Pressable
                  onPress={() => router.push("/(auth)/forgot-password")}
                  accessibilityRole="button"
                  hitSlop={10}
                >
                  <Text style={[txt.caption, { color: colors.primary }]}>
                    {t("auth.forgotPassword")}
                  </Text>
                </Pressable>
              </View>
            </Card>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: spacing.page },
  container: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    gap: spacing.lg,
  },
  brand: { alignItems: "center", gap: spacing.sm },
  wordmark: {
    alignItems: "center",
    gap: 0,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  wordmarkSecondary: { color: colors.primary, fontSize: 15, lineHeight: 22 },
  card: { gap: spacing.md, padding: spacing.lg },
  forgotRow: { flexDirection: "row" },
});
