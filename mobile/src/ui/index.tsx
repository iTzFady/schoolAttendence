import React, {
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useTranslation } from "react-i18next";
import { usePreferences } from "../preferences/store";
import { colors, fonts, isThemeDark, minTap, radius, spacing, txt } from "../theme/tokens";
import { formatRelative, initials } from "../format";
import { useSignedUrl } from "../media";
import { syncNow, useSyncStore } from "../sync/store";
import { useToastStore } from "./toast";

export type IconName = ComponentProps<typeof Ionicons>["name"];
export { BrandMark } from "./BrandMark";

// ----- direction helpers ------------------------------------------------------

export interface Direction {
  rtl: boolean;
  language: string;
  row: "row" | "row-reverse";
  textAlign: "left" | "right";
  writingDirection: "ltr" | "rtl";
}

export function useDir(): Direction {
  const language = usePreferences((s) => s.language);
  // Subscribe to theme changes so every screen using useDir re-renders with the live palette.
  usePreferences((s) => s.dark);
  return useMemo(() => {
    const rtl = language === "ar";
    return {
      rtl,
      language,
      row: rtl ? "row-reverse" : "row",
      textAlign: rtl ? "right" : "left",
      writingDirection: rtl ? "rtl" : "ltr",
    } as Direction;
  }, [language]);
}

export { txt };

export const layout = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  gapSm: { gap: spacing.sm },
  gapMd: { gap: spacing.md },
  gapLg: { gap: spacing.lg },
  pagePad: { paddingHorizontal: spacing.page },
});

// ----- Screen / Header --------------------------------------------------------

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  refreshable?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: Array<"top" | "bottom" | "left" | "right">;
  padded?: boolean;
}

export function Screen({
  children,
  scroll = true,
  refreshable = false,
  contentStyle,
  edges = ["top", "left", "right"],
  padded = true,
}: ScreenProps) {
  const syncing = useSyncStore((s) => s.status === "syncing");
  const body = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.scrollContent,
        padded && styles.pagePad,
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        refreshable ? (
          <RefreshControl
            refreshing={syncing}
            onRefresh={() => void syncNow()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, padded && styles.pagePad, contentStyle]}>
      {children}
    </View>
  );
  return (
    <SafeAreaView
      edges={edges}
      style={[styles.safe, { backgroundColor: colors.background }]}
    >
      {body}
    </SafeAreaView>
  );
}

export interface HeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
}

export function Header({ title, subtitle, onBack, right }: HeaderProps) {
  const d = useDir();
  const { t } = useTranslation();
  return (
    <View style={[styles.header, { flexDirection: d.row }]}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          hitSlop={8}
          style={({ pressed }) => [
            styles.headerBack,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name={d.rtl ? "chevron-forward" : "chevron-back"}
            size={24}
            color={colors.onBackground}
          />
        </Pressable>
      ) : null}
      <View style={styles.flex}>
        <Text
          style={[
            txt.h1,
            { textAlign: d.textAlign, writingDirection: d.writingDirection },
          ]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[
              txt.caption,
              {
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
                marginTop: 2,
              },
            ]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

// ----- Surfaces ---------------------------------------------------------------

export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
          style,
          pressed && { backgroundColor: colors.surfaceSubtle },
        ]}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={[
        styles.divider,
        { backgroundColor: colors.border },
        style,
      ]}
    />
  );
}

export function SectionTitle({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const d = useDir();
  return (
    <View style={[styles.sectionTitle, { flexDirection: d.row }]}>
      <Text
        style={[
          txt.h2,
          {
            textAlign: d.textAlign,
            writingDirection: d.writingDirection,
            flex: 1,
          },
        ]}
      >
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={8}
          accessibilityRole="button"
          style={({ pressed }) => [
            pressed && styles.pressed,
            { minHeight: 40, justifyContent: "center" },
          ]}
        >
          <Text style={[txt.label, { color: colors.primary }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function StatCard({
  label,
  value,
  icon,
  tone = "teal",
  onPress,
}: {
  label: string;
  value: string | number;
  icon?: IconName;
  tone?: "teal" | "amber" | "red" | "navy";
  onPress?: () => void;
}) {
  const d = useDir();
  const palette = {
    teal: {
      bg: colors.primarySoft,
      fg: colors.onPrimarySoft,
      icon: colors.primary,
    },
    amber: { bg: colors.amberSoft, fg: colors.onBackground, icon: colors.amber },
    red: {
      bg: colors.absentSoft,
      fg: isThemeDark() ? "#FEE2E2" : "#7F1D1D",
      icon: colors.absent,
    },
    navy: { bg: colors.surfaceSubtle, fg: colors.navy, icon: colors.navy },
  }[tone];
  return (
    <Card onPress={onPress} style={styles.statCard}>
      <View
        style={{ flexDirection: d.row, alignItems: "center", gap: spacing.sm }}
      >
        {icon ? (
          <View style={[styles.statIcon, { backgroundColor: palette.bg }]}>
            <Ionicons name={icon} size={20} color={palette.icon} />
          </View>
        ) : null}
        <View style={styles.flex}>
          <Text
            style={[
              {
                fontFamily: fonts.bold,
                fontSize: 24,
                lineHeight: 32,
                color: palette.fg,
                textAlign: d.textAlign,
              },
            ]}
          >
            {value}
          </Text>
          <Text
            style={[
              txt.caption,
              { textAlign: d.textAlign, writingDirection: d.writingDirection },
            ]}
            numberOfLines={2}
          >
            {label}
          </Text>
        </View>
      </View>
    </Card>
  );
}

// ----- Buttons ----------------------------------------------------------------

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  loading = false,
  disabled = false,
  style,
  compact = false,
}: ButtonProps) {
  const d = useDir();
  const isDisabled = disabled || loading;
  const palette = {
    primary: {
      bg: colors.primary,
      fg: colors.onPrimary,
      border: colors.primary,
    },
    secondary: {
      bg: colors.surface,
      fg: colors.primary,
      border: colors.primary,
    },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
    danger: { bg: colors.absent, fg: colors.onAbsent, border: colors.absent },
  }[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          flexDirection: d.row,
        },
        isDisabled && { opacity: 0.5 },
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} size="small" />
      ) : icon ? (
        <Ionicons name={icon} size={20} color={palette.fg} />
      ) : null}
      <Text
        style={[
          txt.label,
          { color: palette.fg, flexShrink: 1, textAlign: "center" },
        ]}
        numberOfLines={2}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  tone = "plain",
  size = 48,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  tone?: "plain" | "primary" | "danger" | "surface";
  size?: number;
}) {
  const palette = {
    plain: { bg: "transparent", fg: colors.onBackground },
    primary: { bg: colors.primary, fg: colors.onPrimary },
    danger: { bg: colors.absentSoft, fg: colors.absent },
    surface: { bg: colors.surface, fg: colors.onSurface },
  }[tone];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.bg,
        },
        tone === "surface" && { borderWidth: 1, borderColor: colors.border },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={22} color={palette.fg} />
    </Pressable>
  );
}

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  const d = useDir();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          flexDirection: d.row,
          backgroundColor: selected ? colors.primary : colors.surface,
          borderColor: selected ? colors.primary : colors.outline,
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={16}
          color={selected ? colors.onPrimary : colors.onSurface}
        />
      ) : null}
      <Text
        style={[
          txt.caption,
          {
            color: selected ? colors.onPrimary : colors.onSurface,
            fontFamily: fonts.semibold,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
  icon?: IconName;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  dark = false,
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (key: T) => void;
  dark?: boolean;
}) {
  const d = useDir();
  return (
    <View
      style={[
        styles.segmented,
        {
          flexDirection: d.row,
          backgroundColor: dark ? colors.radarSurface : colors.surfaceSubtle,
        },
      ]}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            onPress={() => onChange(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.segment,
              { flexDirection: d.row },
              active && {
                backgroundColor: dark ? colors.radarBg : colors.surface,
                borderColor: dark ? colors.radarRing : colors.border,
                borderWidth: 1,
              },
              pressed && styles.pressed,
            ]}
          >
            {opt.icon ? (
              <Ionicons
                name={opt.icon}
                size={18}
                color={
                  active
                    ? dark
                      ? colors.radarCyan
                      : colors.primary
                    : dark
                      ? colors.radarMuted
                      : colors.slate
                }
              />
            ) : null}
            <Text
              style={[
                txt.caption,
                {
                  fontFamily: fonts.semibold,
                  color: active
                    ? dark
                      ? colors.radarText
                      : colors.primary
                    : dark
                      ? colors.radarMuted
                      : colors.slate,
                },
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ----- Inputs -----------------------------------------------------------------

export interface FieldProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  right?: ReactNode;
}

export function Field({
  label,
  error,
  hint,
  right,
  secureTextEntry,
  style,
  multiline,
  ...rest
}: FieldProps) {
  const d = useDir();
  const [hidden, setHidden] = useState(true);
  const isPassword = !!secureTextEntry;
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text
          style={[
            txt.label,
            { textAlign: d.textAlign, writingDirection: d.writingDirection },
          ]}
        >
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            flexDirection: d.row,
            backgroundColor: colors.surface,
            borderColor: error ? colors.absent : colors.outline,
          },
          multiline && { alignItems: "flex-start" },
        ]}
      >
        <TextInput
          {...rest}
          secureTextEntry={isPassword ? hidden : false}
          multiline={multiline}
          placeholderTextColor={colors.slate}
          selectionColor={colors.primary}
          style={[
            styles.input,
            {
              color: colors.onSurface,
              textAlign: d.textAlign,
              writingDirection: d.writingDirection,
            },
            multiline && {
              minHeight: 104,
              paddingTop: 12,
              textAlignVertical: "top",
            },
            style,
          ]}
        />
        {isPassword ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            hitSlop={10}
            accessibilityRole="button"
            style={styles.inputRight}
          >
            <Ionicons
              name={hidden ? "eye-outline" : "eye-off-outline"}
              size={22}
              color={colors.slate}
            />
          </Pressable>
        ) : right ? (
          <View style={styles.inputRight}>{right}</View>
        ) : null}
      </View>
      {error ? (
        <Text
          style={[
            txt.caption,
            { color: colors.absent, textAlign: d.textAlign },
          ]}
        >
          {error}
        </Text>
      ) : null}
      {!error && hint ? (
        <Text style={[txt.caption, { textAlign: d.textAlign }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function SearchBar({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
}) {
  const d = useDir();
  return (
    <View
      style={[
        styles.searchBar,
        {
          flexDirection: d.row,
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <Ionicons name="search" size={20} color={colors.slate} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.slate}
        style={[
          styles.searchInput,
          {
            color: colors.onSurface,
            textAlign: d.textAlign,
            writingDirection: d.writingDirection,
          },
        ]}
        selectionColor={colors.primary}
        returnKeyType="search"
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText("")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="clear"
        >
          <Ionicons name="close-circle" size={20} color={colors.slate} />
        </Pressable>
      ) : null}
    </View>
  );
}

// ----- Data display -----------------------------------------------------------

export type Tone = "teal" | "green" | "red" | "amber" | "navy" | "slate";

export function Pill({
  label,
  tone = "slate",
  icon,
}: {
  label: string;
  tone?: Tone;
  icon?: IconName;
}) {
  const dark = isThemeDark();
  const palette: Record<Tone, { bg: string; fg: string }> = {
    teal: { bg: colors.primarySoft, fg: colors.onPrimarySoft },
    green: { bg: colors.presentSoft, fg: dark ? "#DCFCE7" : "#14532D" },
    red: { bg: colors.absentSoft, fg: dark ? "#FEE2E2" : "#7F1D1D" },
    amber: { bg: colors.amberSoft, fg: dark ? "#FEF3C7" : "#78350F" },
    navy: { bg: colors.surfaceSubtle, fg: colors.navy },
    slate: { bg: colors.surfaceSubtle, fg: colors.slate },
  };
  const p = palette[tone];
  return (
    <View style={[styles.pill, { backgroundColor: p.bg }]}>
      {icon ? <Ionicons name={icon} size={14} color={p.fg} /> : null}
      <Text style={[styles.pillText, { color: p.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Avatar({
  name,
  photoKey,
  uri,
  size = 48,
}: {
  name: string;
  photoKey?: string | null;
  uri?: string | null;
  size?: number;
}) {
  const signed = useSignedUrl(uri ? null : photoKey);
  const source = uri ?? signed;
  if (source) {
    return (
      <Image
        source={{ uri: source }}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.primarySoft,
        }}
        contentFit="cover"
        transition={150}
        accessibilityLabel={name}
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.primarySoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          fontFamily: fonts.bold,
          fontSize: Math.max(14, size * 0.36),
          color: colors.onPrimarySoft,
        }}
      >
        {initials(name)}
      </Text>
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconBackground?: string;
  iconColor?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  showChevron?: boolean;
  style?: StyleProp<ViewStyle>;
  titleColor?: string;
}

export function ListRow({
  title,
  subtitle,
  icon,
  iconBackground = colors.primarySoft,
  iconColor = colors.primary,
  leading,
  trailing,
  onPress,
  showChevron,
  style,
  titleColor,
}: ListRowProps) {
  const d = useDir();
  const inner = (
    <>
      {leading ??
        (icon ? (
          <View style={[styles.rowIcon, { backgroundColor: iconBackground }]}>
            <Ionicons name={icon} size={20} color={iconColor} />
          </View>
        ) : null)}
      <View style={styles.flex}>
        <Text
          style={[
            txt.bodyStrong,
            {
              textAlign: d.textAlign,
              writingDirection: d.writingDirection,
              color: titleColor ?? colors.onSurface,
            },
          ]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[
              txt.caption,
              {
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
                marginTop: 2,
              },
            ]}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {onPress && showChevron !== false ? (
        <Ionicons
          name={d.rtl ? "chevron-back" : "chevron-forward"}
          size={20}
          color={colors.outline}
        />
      ) : null}
    </>
  );
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={({ pressed }) => [
          styles.listRow,
          { flexDirection: d.row },
          style,
          pressed && styles.pressed,
        ]}
      >
        {inner}
      </Pressable>
    );
  }
  return (
    <View style={[styles.listRow, { flexDirection: d.row }, style]}>
      {inner}
    </View>
  );
}

export function EmptyState({
  icon = "file-tray-outline",
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  const d = useDir();
  return (
    <View style={styles.empty}>
      <View
        style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}
      >
        <Ionicons name={icon} size={36} color={colors.primary} />
      </View>
      <Text
        style={[
          txt.title,
          { textAlign: "center", writingDirection: d.writingDirection },
        ]}
      >
        {title}
      </Text>
      {text ? (
        <Text
          style={[
            txt.muted,
            { textAlign: "center", writingDirection: d.writingDirection },
          ]}
        >
          {text}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: spacing.md, alignSelf: "stretch" }}>
          {action}
        </View>
      ) : null}
    </View>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={txt.muted}>{label ?? t("common.loading")}</Text>
    </View>
  );
}

export function ErrorNotice({
  message,
  onRetry,
  retryLabel,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const d = useDir();
  const { t } = useTranslation();
  return (
    <View
      style={[
        styles.errorNotice,
        { flexDirection: d.row, backgroundColor: colors.absentSoft },
      ]}
    >
      <Ionicons name="alert-circle" size={22} color={colors.absent} />
      <View style={styles.flex}>
        <Text
          style={[
            txt.body,
            {
              color: isThemeDark() ? "#FEE2E2" : "#7F1D1D",
              textAlign: d.textAlign,
              writingDirection: d.writingDirection,
            },
          ]}
        >
          {message}
        </Text>
        {onRetry ? (
          <Pressable
            onPress={onRetry}
            hitSlop={8}
            accessibilityRole="button"
            style={{
              marginTop: 6,
              alignSelf: d.rtl ? "flex-end" : "flex-start",
            }}
          >
            <Text style={[txt.label, { color: colors.absent }]}>
              {retryLabel ?? t("common.retry")}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function Callout({
  tone = "info",
  icon,
  children,
}: {
  tone?: "info" | "warn" | "danger" | "success";
  icon?: IconName;
  children: ReactNode;
}) {
  const d = useDir();
  const palette = {
    info: {
      bg: colors.primarySoft,
      fg: colors.onPrimarySoft,
      icon: colors.primary,
      defaultIcon: "information-circle" as IconName,
    },
    warn: {
      bg: colors.amberSoft,
      fg: isThemeDark() ? "#FEF3C7" : "#78350F",
      icon: colors.amber,
      defaultIcon: "warning" as IconName,
    },
    danger: {
      bg: colors.absentSoft,
      fg: isThemeDark() ? "#FEE2E2" : "#7F1D1D",
      icon: colors.absent,
      defaultIcon: "alert-circle" as IconName,
    },
    success: {
      bg: colors.presentSoft,
      fg: isThemeDark() ? "#DCFCE7" : "#14532D",
      icon: colors.present,
      defaultIcon: "checkmark-circle" as IconName,
    },
  }[tone];
  return (
    <View
      style={[
        styles.callout,
        { backgroundColor: palette.bg, flexDirection: d.row },
      ]}
    >
      <Ionicons
        name={icon ?? palette.defaultIcon}
        size={20}
        color={palette.icon}
        style={{ marginTop: 2 }}
      />
      <View style={styles.flex}>
        {typeof children === "string" ? (
          <Text
            style={[
              txt.caption,
              {
                color: palette.fg,
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
              },
            ]}
          >
            {children}
          </Text>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

export function ProgressBar({
  value,
  color = colors.primary,
  height = 8,
}: {
  value: number;
  color?: string;
  height?: number;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <View
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: colors.surfaceSubtle,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          width: `${pct * 100}%`,
          height,
          backgroundColor: color,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
}

// ----- Sync status ------------------------------------------------------------

export function SyncBar({
  dark = false,
  onDarkSurface = false,
}: {
  dark?: boolean;
  onDarkSurface?: boolean;
}) {
  const d = useDir();
  const { t } = useTranslation();
  const status = useSyncStore((s) => s.status);
  const online = useSyncStore((s) => s.online);
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const pendingOps = useSyncStore((s) => s.pendingOps);
  const queuedPhotos = useSyncStore((s) => s.queuedPhotos);
  const conflicts = useSyncStore((s) => s.conflicts);

  const syncing = status === "syncing";
  const offline = !online || status === "offline";
  const tone = syncing
    ? colors.amber
    : offline
      ? dark
        ? colors.radarMuted
        : colors.slate
      : conflicts > 0 || status === "error"
        ? dark
          ? "#FCA5A5"
          : colors.absent
        : dark
          ? colors.radarCyan
          : colors.primary;
  const icon: IconName = syncing
    ? "sync"
    : offline
      ? "cloud-offline-outline"
      : conflicts > 0 || status === "error"
        ? "alert-circle-outline"
        : "cloud-done-outline";
  const pendingTotal = pendingOps + queuedPhotos;
  const label = syncing
    ? t("common.syncing")
    : offline
      ? t("common.offline")
      : pendingTotal > 0
        ? d.rtl
          ? `${pendingTotal} ${t("common.pending")}`
          : `${pendingTotal} ${t("common.pending").toLowerCase()}`
        : `${t("common.lastSync")}: ${formatRelative(lastSyncAt, t, d.language)}`;

  const background = dark
    ? colors.radarSurface
    : onDarkSurface
      ? "rgba(255,255,255,0.14)"
      : colors.surface;
  const border = dark
    ? colors.radarRing
    : onDarkSurface
      ? "rgba(255,255,255,0.18)"
      : colors.border;
  const textColor = dark
    ? colors.radarText
    : onDarkSurface
      ? colors.white
      : colors.onSurface;

  return (
    <Pressable
      onPress={() => void syncNow()}
      accessibilityRole="button"
      accessibilityLabel={`${label} — ${t("more.syncNow")}`}
      style={({ pressed }) => [
        styles.syncBar,
        {
          flexDirection: d.row,
          backgroundColor: background,
          borderColor: border,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={tone} />
      <Text
        style={[styles.syncText, { color: textColor, textAlign: d.textAlign }]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {pendingTotal > 0 && !offline ? (
        <View style={[styles.syncBadge, { backgroundColor: colors.amber }]}>
          <Text style={styles.syncBadgeText}>{pendingTotal}</Text>
        </View>
      ) : null}
      {offline ? (
        <Ionicons name="cloud-offline-outline" size={16} color={tone} />
      ) : null}
    </Pressable>
  );
}

// ----- Feedback ---------------------------------------------------------------

export function ToastHost() {
  const d = useDir();
  const items = useToastStore((s) => s.items);
  if (items.length === 0) return null;
  return (
    <View pointerEvents="none" style={styles.toastHost}>
      {items.map((item) => (
        <View
          key={item.id}
          style={[
            styles.toast,
            {
              backgroundColor:
                item.tone === "error"
                  ? colors.absent
                  : item.tone === "success"
                    ? "#166534"
                    : colors.navy,
              flexDirection: d.row,
            },
          ]}
        >
          <Ionicons
            name={
              item.tone === "error"
                ? "alert-circle"
                : item.tone === "success"
                  ? "checkmark-circle"
                  : "information-circle"
            }
            size={20}
            color={colors.white}
          />
          <Text
            style={[
              txt.body,
              {
                color: colors.white,
                flex: 1,
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
              },
            ]}
          >
            {item.message}
          </Text>
        </View>
      ))}
    </View>
  );
}

export interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  const d = useDir();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}>
        <View
          style={[
            styles.modalCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text
            style={[
              txt.h2,
              { textAlign: d.textAlign, writingDirection: d.writingDirection },
            ]}
          >
            {title}
          </Text>
          <Text
            style={[
              txt.body,
              {
                color: colors.slate,
                textAlign: d.textAlign,
                writingDirection: d.writingDirection,
                marginTop: spacing.sm,
              },
            ]}
          >
            {message}
          </Text>
          <View
            style={{
              flexDirection: d.row,
              gap: spacing.sm,
              marginTop: spacing.lg,
            }}
          >
            <Button
              label={cancelLabel}
              variant="secondary"
              onPress={onCancel}
              style={styles.flex}
            />
            <Button
              label={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              loading={loading}
              onPress={onConfirm}
              style={styles.flex}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function FormScaffold({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: spacing.page,
          paddingBottom: 120,
          gap: spacing.md,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={[
            styles.formFooter,
            {
              backgroundColor: colors.background,
              borderTopColor: colors.border,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  scrollContent: { paddingBottom: 56, gap: spacing.md },
  pagePad: { paddingHorizontal: spacing.page },
  header: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  headerBack: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginStart: -8,
  },
  headerRight: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pressed: { opacity: 0.7 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardPressed: { backgroundColor: colors.surfaceSubtle },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
  },
  sectionTitle: {
    alignItems: "center",
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  statCard: { flex: 1, minWidth: 140 },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  button: {
    minHeight: minTap,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  buttonCompact: { minHeight: 44, paddingHorizontal: spacing.sm },
  iconButton: { alignItems: "center", justifyContent: "center" },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmented: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  inputWrap: {
    minHeight: minTap,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 6,
  },
  input: {
    flex: 1,
    minHeight: minTap,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.onSurface,
    paddingVertical: 10,
  },
  inputRight: { padding: 4 },
  searchBar: {
    minHeight: minTap,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: minTap,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.onSurface,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  pillText: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  listRow: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    minHeight: 56,
  },
  listRowInner: { alignItems: "center", gap: spacing.sm, flex: 1 },
  empty: {
    alignItems: "center",
    paddingVertical: spacing.section,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  emptyIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingVertical: spacing.section,
  },
  errorNotice: {
    backgroundColor: colors.absentSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  callout: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  syncBar: {
    minHeight: 44,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 8,
  },
  syncText: { flex: 1, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  syncBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  syncBadgeText: { fontFamily: fonts.bold, fontSize: 14, color: colors.navy },
  toastHost: {
    position: "absolute",
    left: spacing.page,
    right: spacing.page,
    bottom: 96,
    gap: spacing.sm,
    zIndex: 100,
  },
  toast: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    alignItems: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    alignSelf: "stretch",
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    maxWidth: 480,
  },
  formFooter: {
    padding: spacing.page,
    paddingTop: spacing.md,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
