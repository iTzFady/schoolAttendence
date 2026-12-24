import React, { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../src/api/client";
import { api } from "../../src/api/endpoints";
import {
  Button,
  Callout,
  Card,
  Field,
  Header,
  Screen,
} from "../../src/ui";
import { spacing } from "../../src/theme/tokens";

function validPassword(value: string): boolean {
  return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);
}

export default function ResetPasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState(String(params.token ?? ""));
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    token?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const next: typeof errors = {};
    if (!token.trim()) next.token = t("auth.tokenMissing");
    if (!validPassword(password)) next.password = t("auth.passwordWeak");
    if (password !== confirm) next.confirm = t("auth.passwordMismatch");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setFormError(null);
    setBusy(true);
    try {
      await api.resetPassword(token.trim(), password);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isNetwork) setFormError(t("errors.network"));
        else if (err.code === "invalid_token") setFormError(t("auth.invalidToken"));
        else if (err.code === "weak_password") setFormError(t("auth.passwordWeak"));
        else setFormError(t("errors.generic"));
      } else setFormError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={t("auth.resetTitle")}
        subtitle={t("auth.resetSubtitle")}
        onBack={() => router.replace("/(auth)/login")}
      />
      <Card>
        {done ? (
          <>
            <Callout tone="success" icon="checkmark-circle-outline">
              {t("auth.resetDone")}
            </Callout>
            <Button
              label={t("auth.backToLogin")}
              icon="log-in-outline"
              onPress={() => router.replace("/(auth)/login")}
            />
          </>
        ) : (
          <View style={{ gap: spacing.md }}>
            {formError ? <Callout tone="danger">{formError}</Callout> : null}
            <Field
              label={t("auth.resetToken")}
              value={token}
              onChangeText={(value) => {
                setToken(value);
                if (errors.token) setErrors((e) => ({ ...e, token: undefined }));
              }}
              autoCapitalize="none"
              autoCorrect={false}
              error={errors.token}
            />
            <Field
              label={t("auth.newPassword")}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (errors.password)
                  setErrors((e) => ({ ...e, password: undefined }));
              }}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
              hint={t("auth.passwordRule")}
              error={errors.password}
            />
            <Field
              label={t("auth.confirmPassword")}
              value={confirm}
              onChangeText={(value) => {
                setConfirm(value);
                if (errors.confirm)
                  setErrors((e) => ({ ...e, confirm: undefined }));
              }}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              autoComplete="new-password"
              error={errors.confirm}
            />
            <Button
              label={t("auth.resetPassword")}
              icon="key-outline"
              loading={busy}
              onPress={() => void submit()}
            />
          </View>
        )}
      </Card>
    </Screen>
  );
}
