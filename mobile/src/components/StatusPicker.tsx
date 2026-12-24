import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import type { AttendanceStatus } from "../db/writes";
import { useDir } from "../ui";
import { colors, fonts } from "../theme/tokens";

export type StatusTone = "green" | "red" | "amber" | "slate";

export const STATUS_OPTIONS: Array<{
  key: AttendanceStatus;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  tone: StatusTone;
  tKey: string;
}> = [
  { key: "Present", icon: "checkmark-circle", tone: "green", tKey: "present" },
  { key: "Absent", icon: "close-circle", tone: "red", tKey: "absent" },
  { key: "Late", icon: "time", tone: "amber", tKey: "late" },
  { key: "Excused", icon: "document-text", tone: "slate", tKey: "excused" },
];

export function statusTone(status: string): StatusTone {
  return STATUS_OPTIONS.find((o) => o.key === status)?.tone ?? "slate";
}

/** Four-way attendance selector used by the class roster editor (48px-friendly tap targets, 3-4 per row). */
export function StatusPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: AttendanceStatus;
  onChange: (status: AttendanceStatus) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const d = useDir();
  return (
    <View style={[styles.statusRow, { flexDirection: d.row }]}>
      {STATUS_OPTIONS.map((opt) => {
        const selected = opt.key === value;
        const bg = selected
          ? {
              green: colors.present,
              red: colors.absent,
              amber: colors.amber,
              slate: colors.slate,
            }[opt.tone]
          : colors.surface;
        const fg = selected
          ? opt.tone === "amber"
            ? colors.navy
            : colors.white
          : colors.slate;
        return (
          <Pressable
            key={opt.key}
            disabled={disabled}
            onPress={() => onChange(opt.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            style={({ pressed }) => [
              styles.statusBtn,
              {
                backgroundColor: bg,
                borderColor: selected ? bg : colors.border,
              },
              pressed && { opacity: 0.75 },
              disabled && { opacity: 0.6 },
            ]}
          >
            <Ionicons name={opt.icon} size={18} color={fg} />
            <Text style={[styles.statusLabel, { color: fg }]} numberOfLines={1}>
              {t(`classes.${opt.tKey}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: { gap: 6 },
  statusBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 2,
    paddingVertical: 4,
  },
  statusLabel: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
});
