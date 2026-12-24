import React, { useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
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
  txt,
  useDir,
} from "../../src/ui";
import { spacing } from "../../src/theme/tokens";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const clean = email.trim().toLowerCase();
    if (!clean) {
      setError(t("validation.emailRequired"));
      return;
    }
    if (!EMAIL_RE.test(clean)) {
      setError(t("validation.emailInvalid"));
      return;
    }
    setError(null);
    setFormError(null);
    setBusy(true);
    try {
      await api.forgotPassword(clean);
      setSent(true);
    } catch (err) {
      setFormError(
        err instanceof ApiError && err.isNetwork
          ? t("errors.network")
          : t("errors.generic"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={t("auth.forgotTitle")}
        subtitle={t("auth.forgotSubtitle")}
        onBack={() => router.replace("/(auth)/login")}
      />
      <Card>
        {sent ? (
          <>
            <Callout tone="success" icon="mail-outline">
              {t("auth.resetSent")}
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
              label={t("auth.email")}
              placeholder={t("auth.emailPlaceholder")}
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (error) setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
              error={error}
            />
            <Button
              label={t("auth.sendReset")}
              icon="mail-outline"
              loading={busy}
              onPress={() => void submit()}
            />
            <Text
              style={[
                txt.caption,
                {
                  textAlign: d.textAlign,
                  writingDirection: d.writingDirection,
                },
              ]}
            >
              {t("auth.passwordRule")}
            </Text>
          </View>
        )}
      </Card>
    </Screen>
  );
}
