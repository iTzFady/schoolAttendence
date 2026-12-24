import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import { getVisitLocal } from "../../src/db/queries";
import {
  deleteVisitOffline,
  editVisitOffline,
  type VisitOutcome,
} from "../../src/db/writes";
import { formatDate, formatTime } from "../../src/format";
import { syncNow } from "../../src/sync/store";
import {
  Button,
  Callout,
  Card,
  Chip,
  ConfirmModal,
  EmptyState,
  Field,
  Header,
  LoadingState,
  Screen,
  SyncBar,
  txt,
  useDir,
  type IconName,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

const OUTCOMES: Array<{
  key: VisitOutcome;
  labelKey: string;
  icon: IconName;
}> = [
  { key: "Visited", labelKey: "visit.visited", icon: "checkmark-circle-outline" },
  { key: "NotHome", labelKey: "visit.notHome", icon: "home-outline" },
  { key: "Phoned", labelKey: "visit.phoned", icon: "call-outline" },
  { key: "Refused", labelKey: "visit.refused", icon: "close-circle-outline" },
  { key: "MovedAway", labelKey: "visit.movedAway", icon: "car-outline" },
];

export default function EditVisitScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const params = useLocalSearchParams<{ id: string }>();
  const id = String(params.id ?? "");
  const { data, loading } = useLocalQuery(
    () => getVisitLocal(id),
    [...TABLES.visits],
    [id],
  );
  const [initialized, setInitialized] = useState(false);
  const [outcome, setOutcome] = useState<VisitOutcome>("Visited");
  const [notes, setNotes] = useState("");
  const [notesError, setNotesError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (data && !initialized) {
      setOutcome(data.outcome as VisitOutcome);
      setNotes(data.notes ?? "");
      setInitialized(true);
    }
  }, [data, initialized]);

  const save = async () => {
    if (notes.length > 1000) {
      setNotesError(t("errors.validation"));
      return;
    }
    setNotesError(null);
    setBusy(true);
    try {
      await editVisitOffline(id, { outcome, notes: notes.trim() || null });
      showToast(t("visit.editSaved"), "success");
      void syncNow();
      nav.back();
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteVisitOffline(id);
      showToast(t("visit.deleted"), "success");
      void syncNow();
      setConfirmDelete(false);
      nav.back();
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <Screen>
        <Header title={t("visit.editTitle")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen>
        <Header title={t("visit.editTitle")} onBack={() => nav.back()} />
        <EmptyState icon="walk-outline" title={t("errors.notFound")} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header
        title={t("visit.editTitle")}
        subtitle={t("visit.editSubtitle")}
        onBack={() => nav.back()}
      />
      <SyncBar />

      <Card>
        <View style={{ gap: spacing.md }}>
          <Callout tone="info" icon="time-outline">
            {formatDate(data.visitedAt, d.language)} ·{" "}
            {formatTime(data.visitedAt, d.language)}
          </Callout>

          <Text
            style={[
              txt.label,
              {
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
              },
            ]}
          >
            {t("visit.outcome")}
          </Text>
          <View style={[styles.chips, { flexDirection: d.row }]}>
            {OUTCOMES.map((item) => (
              <Chip
                key={item.key}
                label={t(item.labelKey)}
                icon={item.icon}
                selected={outcome === item.key}
                onPress={() => setOutcome(item.key)}
              />
            ))}
          </View>

          <Field
            label={t("visit.notes")}
            placeholder={t("visit.notesPlaceholder")}
            value={notes}
            onChangeText={(value) => {
              setNotes(value);
              if (notesError) setNotesError(null);
            }}
            multiline
            numberOfLines={4}
            maxLength={1000}
            error={notesError}
            style={styles.notesInput}
          />

          <Button
            label={t("common.save")}
            icon="checkmark-outline"
            loading={busy}
            onPress={() => void save()}
          />
          <Button
            label={t("visit.delete")}
            icon="trash-outline"
            variant="danger"
            loading={busy}
            onPress={() => setConfirmDelete(true)}
          />
        </View>
      </Card>

      <ConfirmModal
        visible={confirmDelete}
        title={t("visit.deleteConfirm")}
        message={t("visit.deleteWarning")}
        confirmLabel={t("visit.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        loading={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexWrap: "wrap", gap: spacing.xs },
  notesInput: { minHeight: 110, textAlignVertical: "top" },
});
