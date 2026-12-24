import React, { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ApiError } from "../src/api/client";
import { api } from "../src/api/endpoints";
import { useAuth } from "../src/auth/store";
import {
  Button,
  Callout,
  Card,
  Field,
  Header,
  Screen,
} from "../src/ui";
import { showToast } from "../src/ui/toast";
import { nav } from "../src/navigation";
import { spacing } from "../src/theme/tokens";

function validPassword(value: string): boolean {
  return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);
}

export default function ChangePasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const signOut = useAuth((s) => s.signOut);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    current?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const next: typeof errors = {};
    if (!current) next.current = t("auth.currentPasswordRequired");
    if (!validPassword(password)) next.password = t("auth.passwordWeak");
    if (password !== confirm) next.confirm = t("auth.passwordMismatch");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setFormError(null);
    setBusy(true);
    try {
      await api.changePassword(current, password);
      // The server revokes all refresh tokens on a password change; sign out cleanly.
      await signOut();
      showToast(t("auth.passwordChanged"), "success");
      router.replace("/(auth)/login");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isNetwork) setFormError(t("errors.network"));
        else if (err.code === "invalid")
          setErrors((e) => ({ ...e, current: t("auth.currentIncorrect") }));
        else if (err.code === "weak_password")
          setErrors((e) => ({ ...e, password: t("auth.passwordWeak") }));
        else setFormError(t("errors.generic"));
      } else setFormError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={t("auth.changePasswordTitle")}
        subtitle={t("auth.changePasswordSubtitle")}
        onBack={() => nav.back()}
      />
      <Card>
        <View style={{ gap: spacing.md }}>
          {formError ? <Callout tone="danger">{formError}</Callout> : null}
          <Callout tone="info" icon="information-circle-outline">
            {t("auth.passwordRule")}
          </Callout>
          <Field
            label={t("auth.currentPassword")}
            value={current}
            onChangeText={(value) => {
              setCurrent(value);
              if (errors.current)
                setErrors((e) => ({ ...e, current: undefined }));
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            autoComplete="password"
            error={errors.current}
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
            label={t("auth.changePassword")}
            icon="key-outline"
            loading={busy}
            onPress={() => void submit()}
          />
        </View>
      </Card>
    </Screen>
  );
}
