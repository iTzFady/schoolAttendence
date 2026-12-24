import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { canWrite, currentRole } from "../../src/auth/store";
import { useLocalQuery, TABLES } from "../../src/db/hooks";
import {
  getChild,
  getChildClasses,
  getChildRelatives,
  listAllChildren,
} from "../../src/db/queries";
import { linkRelativeOffline, type RelationType } from "../../src/db/writes";
import {
  Avatar,
  Button,
  Callout,
  Card,
  Chip,
  EmptyState,
  Header,
  LoadingState,
  Screen,
  SearchBar,
  SectionTitle,
  SyncBar,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { colors, radius, spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

const RELATIONS: Array<{ key: RelationType; tKey: string }> = [
  { key: "Sibling", tKey: "relative.sibling" },
  { key: "HalfSibling", tKey: "relative.halfSibling" },
  { key: "Cousin", tKey: "relative.cousin" },
  { key: "Other", tKey: "relative.relative" },
];

export default function AddRelativeScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{ childId: string }>();
  const childId = String(params.childId ?? "");
  const writable = canWrite(currentRole());

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [relation, setRelation] = useState<RelationType>("Sibling");
  const [saving, setSaving] = useState(false);

  const { data, loading } = useLocalQuery(async () => {
    const child = await getChild(childId);
    if (!child) return null;
    const [relatives, all] = await Promise.all([
      getChildRelatives(childId),
      listAllChildren(),
    ]);
    const existingIds = new Set(relatives.map((r) => r.child.id));
    const candidates = await Promise.all(
      all
        .filter((entry) => entry.child.id !== childId)
        .map(async (entry) => ({
          child: entry.child,
          subtitle: (await getChildClasses(entry.child.id))
            .map((c) => c.className)
            .join(" · "),
          alreadyRelated: existingIds.has(entry.child.id),
        })),
    );
    return { child, candidates };
  }, [...TABLES.family]);

  const filtered = useMemo(() => {
    const q = search.trim();
    const list = data?.candidates ?? [];
    if (!q) return list;
    return list.filter(
      (c) => c.child.fullName.includes(q) || c.subtitle.includes(q),
    );
  }, [data, search]);

  const submit = async () => {
    if (!selectedId) {
      showToast(t("validation.selectChild"), "error");
      return;
    }
    setSaving(true);
    try {
      await linkRelativeOffline({
        childId,
        relatedChildId: selectedId,
        type: relation,
      });
      showToast(t("relative.linked"), "success");
      if (router.canGoBack()) router.back();
    } catch {
      showToast(t("errors.generic"), "error");
    } finally {
      setSaving(false);
    }
  };

  if (data === undefined) {
    return (
      <Screen>
        <Header title={t("relative.title")} onBack={() => nav.back()} />
        <LoadingState />
      </Screen>
    );
  }

  if (data === null) {
    return (
      <Screen>
        <Header title={t("relative.title")} onBack={() => nav.back()} />
        <EmptyState icon="person-outline" title={t("errors.notFound")} />
      </Screen>
    );
  }

  const child = data.child;

  return (
    <Screen>
      <Header
        title={t("relative.title")}
        subtitle={t("relative.searchSchool")}
        onBack={() => nav.back()}
      />
      <SyncBar />

      {!writable ? (
        <Callout tone="info" icon="eye-outline">
          {t("common.readOnly")}
        </Callout>
      ) : null}

      <Card>
        <View style={[styles.row, { flexDirection: d.row }]}>
          <Avatar name={child.fullName} photoKey={child.photoKey} size={48} />
          <View style={{ flex: 1 }}>
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("relative.currentChild")}
            </Text>
            <Text style={[txt.bodyStrong, { textAlign: d.textAlign }]}>
              {child.fullName}
            </Text>
          </View>
        </View>
      </Card>

      <SectionTitle title={t("relative.chooseChild")} />
      <SearchBar
        value={search}
        onChangeText={setSearch}
        placeholder={t("relative.searchSchool")}
      />

      {filtered.length === 0 ? (
        <EmptyState icon="search-outline" title={t("relative.noResults")} />
      ) : (
        <View style={{ gap: spacing.xs }}>
          {filtered.map(({ child: candidate, subtitle, alreadyRelated }) => {
            const selected = selectedId === candidate.id;
            return (
              <Pressable
                key={candidate.id}
                onPress={() => setSelectedId(selected ? null : candidate.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.candidateRow,
                  {
                    flexDirection: d.row,
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? "#F0FDFA" : colors.surface,
                  },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Avatar
                  name={candidate.fullName}
                  photoKey={candidate.photoKey}
                  size={44}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                    numberOfLines={1}
                  >
                    {candidate.fullName}
                  </Text>
                  {subtitle ? (
                    <Text
                      style={[txt.caption, { textAlign: d.textAlign }]}
                      numberOfLines={1}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                  {alreadyRelated ? (
                    <Text
                      style={[
                        txt.caption,
                        { color: colors.primary, textAlign: d.textAlign },
                      ]}
                    >
                      {t("relative.alreadyLinked")}
                    </Text>
                  ) : null}
                </View>
                <Ionicons
                  name={selected ? "radio-button-on" : "radio-button-off"}
                  size={24}
                  color={selected ? colors.primary : colors.outline}
                />
              </Pressable>
            );
          })}
        </View>
      )}

      <SectionTitle title={t("relative.relationType")} />
      <View style={[styles.chips, { flexDirection: d.row }]}>
        {RELATIONS.map((rel) => (
          <Chip
            key={rel.key}
            label={t(rel.tKey)}
            selected={relation === rel.key}
            onPress={() => setRelation(rel.key)}
          />
        ))}
      </View>

      <Callout tone="info" icon="shield-checkmark-outline">
        {t("relative.linkNote")}
      </Callout>

      <Button
        label={t("relative.link")}
        icon="link-outline"
        loading={saving}
        disabled={!writable || !selectedId}
        onPress={() => void submit()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", gap: spacing.sm },
  chips: { flexWrap: "wrap", gap: spacing.xs },
  candidateRow: {
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 60,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
});
