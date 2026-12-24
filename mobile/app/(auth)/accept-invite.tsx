import React, { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/store";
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

export default function AcceptInviteScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const acceptInvite = useAuth((s) => s.acceptInvite);
  const [token, setToken] = useState(String(params.token ?? ""));
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    token?: string;
    password?: string;
    confirm?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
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
      const result = await acceptInvite(token.trim(), password, fullName);
      if (result === "choose-school")
        router.replace("/(auth)/choose-school");
      else router.replace("/(tabs)");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.isNetwork) setFormError(t("errors.network"));
        else if (err.code === "invalid_token")
          setFormError(t("auth.invalidToken"));
        else if (err.code === "weak_password")
          setFormError(t("auth.passwordWeak"));
        else setFormError(t("errors.generic"));
      } else setFormError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={t("auth.acceptInviteTitle")}
        subtitle={t("auth.acceptInviteSubtitle")}
        onBack={() => router.replace("/(auth)/login")}
      />
      <Card>
        <View style={{ gap: spacing.md }}>
          {formError ? <Callout tone="danger">{formError}</Callout> : null}
          <Field
            label={t("auth.inviteToken")}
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
            label={t("auth.fullName")}
            value={fullName}
            onChangeText={setFullName}
            autoCapitalize="words"
            textContentType="name"
            autoComplete="name"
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
            label={t("auth.acceptInvite")}
            icon="shield-checkmark-outline"
            loading={busy}
            onPress={() => void submit()}
          />
        </View>
      </Card>
    </Screen>
  );
}
