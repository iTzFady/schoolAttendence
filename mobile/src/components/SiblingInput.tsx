import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import type { ChildModel } from "../db/models";
import type { RelationType, VisitOutcome } from "../db/writes";
import { Avatar, Chip, SearchBar, txt, useDir } from "../ui";
import { colors, radius, spacing } from "../theme/tokens";

export interface SiblingMet {
  childId: string;
  sameHome: boolean;
  relation: RelationType;
}

export interface SiblingCandidate {
  child: ChildModel;
  subtitle?: string;
}

const RELATIONS: Array<{ key: RelationType; tKey: string }> = [
  { key: "Sibling", tKey: "relative.sibling" },
  { key: "HalfSibling", tKey: "relative.halfSibling" },
  { key: "Cousin", tKey: "relative.cousin" },
  { key: "Other", tKey: "relative.relative" },
];

/** "Met a relative at the door": pick children from any class, set relation and whether they share the home. */
export function SiblingInput({
  candidates,
  value,
  onChange,
  disabled = false,
}: {
  candidates: SiblingCandidate[];
  value: SiblingMet[];
  onChange: (next: SiblingMet[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const d = useDir();
  const [search, setSearch] = useState("");

  const selectedIds = useMemo(
    () => new Set(value.map((v) => v.childId)),
    [value],
  );
  const results = useMemo(() => {
    const q = search.trim();
    return candidates
      .filter((c) => !selectedIds.has(c.child.id))
      .filter(
        (c) =>
          !q || c.child.fullName.includes(q) || (c.subtitle ?? "").includes(q),
      )
      .slice(0, 6);
  }, [candidates, search, selectedIds]);

  const add = (childId: string) => {
    onChange([...value, { childId, sameHome: false, relation: "Sibling" }]);
    setSearch("");
  };
  const remove = (childId: string) =>
    onChange(value.filter((v) => v.childId !== childId));
  const patch = (childId: string, changes: Partial<SiblingMet>) =>
    onChange(
      value.map((v) => (v.childId === childId ? { ...v, ...changes } : v)),
    );
  const nameOf = (childId: string) =>
    candidates.find((c) => c.child.id === childId)?.child.fullName ?? "—";

  return (
    <View style={{ gap: spacing.sm }}>
      {value.map((item) => (
        <View key={item.childId} style={styles.selectedCard}>
          <View style={[styles.rowBetween, { flexDirection: d.row }]}>
            <Text
              style={[txt.bodyStrong, { flex: 1, textAlign: d.textAlign }]}
              numberOfLines={1}
            >
              {nameOf(item.childId)}
            </Text>
            {!disabled ? (
              <Pressable
                onPress={() => remove(item.childId)}
                accessibilityRole="button"
                accessibilityLabel={t("common.delete")}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={24} color={colors.slate} />
              </Pressable>
            ) : null}
          </View>
          <View style={[styles.chips, { flexDirection: d.row }]}>
            {RELATIONS.map((rel) => (
              <Chip
                key={rel.key}
                label={t(rel.tKey)}
                selected={item.relation === rel.key}
                onPress={() =>
                  !disabled && patch(item.childId, { relation: rel.key })
                }
              />
            ))}
          </View>
          <Pressable
            onPress={() =>
              !disabled && patch(item.childId, { sameHome: !item.sameHome })
            }
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.sameHome, disabled }}
            style={[styles.checkRow, { flexDirection: d.row }]}
          >
            <Ionicons
              name={item.sameHome ? "checkbox" : "square-outline"}
              size={22}
              color={item.sameHome ? colors.primary : colors.slate}
            />
            <Text style={[txt.caption, { textAlign: d.textAlign }]}>
              {t("visit.sameHome")}
            </Text>
          </Pressable>
        </View>
      ))}

      {!disabled ? (
        <>
          <SearchBar
            value={search}
            onChangeText={setSearch}
            placeholder={t("classes.searchChild")}
          />
          {results.length === 0 ? (
            search.trim() ? (
              <Text style={[txt.caption, { textAlign: d.textAlign }]}>
                {t("relative.noResults")}
              </Text>
            ) : null
          ) : (
            results.map(({ child, subtitle }) => (
              <Pressable
                key={child.id}
                onPress={() => add(child.id)}
                accessibilityRole="button"
                accessibilityLabel={child.fullName}
                style={[styles.resultRow, { flexDirection: d.row }]}
              >
                <Avatar
                  name={child.fullName}
                  photoKey={child.photoKey}
                  size={40}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={[txt.bodyStrong, { textAlign: d.textAlign }]}
                    numberOfLines={1}
                  >
                    {child.fullName}
                  </Text>
                  {subtitle ? (
                    <Text
                      style={[txt.caption, { textAlign: d.textAlign }]}
                      numberOfLines={1}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.addBtn}>
                  <Ionicons name="add" size={22} color={colors.primary} />
                </View>
              </Pressable>
            ))
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { alignItems: "center", gap: spacing.sm },
  selectedCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm + 2,
    gap: spacing.sm,
  },
  chips: { flexWrap: "wrap", gap: spacing.xs },
  checkRow: { alignItems: "center", gap: spacing.sm, minHeight: 44 },
  resultRow: {
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 56,
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
