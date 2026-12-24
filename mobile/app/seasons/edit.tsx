import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../src/api/client";
import { api, type SeasonInput } from "../../src/api/endpoints";
import { useAuth } from "../../src/auth/store";
import { listClasses, getSeasonLocal } from "../../src/db/queries";
import { localDateString } from "../../src/ids";
import { syncNow, useSyncStore } from "../../src/sync/store";
import {
  Button,
  Callout,
  Card,
  Chip,
  Field,
  Header,
  LoadingState,
  Screen,
  SectionTitle,
  Segmented,
  txt,
  useDir,
} from "../../src/ui";
import { showToast } from "../../src/ui/toast";
import { spacing } from "../../src/theme/tokens";
import { nav } from "../../src/navigation";

interface ClassOption {
  id: string;
  name: string;
}

function isoDateValid(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime());
}

export default function SeasonEditScreen() {
  const { t } = useTranslation();
  const d = useDir();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const editId = params.id ? String(params.id) : null;
  const online = useSyncStore((s) => s.online);
  const memberships = useAuth((s) => s.memberships);
  const selectedSchoolId = useAuth((s) => s.selectedSchoolId);
  const role =
    memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;
  const isAdmin = role === "SchoolAdmin" || role === "OrgAdmin";

  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [name, setName] = useState("");
  const [schoolWide, setSchoolWide] = useState(isAdmin);
  const [classId, setClassId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(localDateString());
  const [endDate, setEndDate] = useState(() => {
    const future = new Date();
    future.setDate(future.getDate() + 30);
    return localDateString(future);
  });
  const [errors, setErrors] = useState<{
    name?: string;
    classId?: string;
    startDate?: string;
    endDate?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const rows = await listClasses();
      const options = rows.map((c) => ({ id: c.id, name: c.name }));
      if (!active) return;
      setClasses(options);
      if (editId) {
        const season = await getSeasonLocal(editId);
        if (!active) return;
        if (season) {
          setName(season.name);
          setStartDate(season.startDate);
          setEndDate(season.endDate);
          setSchoolWide(!season.classId);
          setClassId(season.classId ?? null);
        }
      } else if (!isAdmin && options.length > 0) {
        setClassId(options[0].id);
        setSchoolWide(false);
      }
      if (active) setLoading(false);
    })().catch(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [editId, isAdmin]);

  const submit = async () => {
    const next: typeof errors = {};
    if (!name.trim()) next.name = t("seasons.nameRequired");
    if (!isoDateValid(startDate)) next.startDate = t("seasons.startInvalid");
    if (!isoDateValid(endDate)) next.endDate = t("seasons.endInvalid");
    if (
      isoDateValid(startDate) &&
      isoDateValid(endDate) &&
      endDate < startDate
    )
      next.endDate = t("seasons.endInvalid");
    if (!schoolWide && !classId) next.classId = t("seasons.selectClass");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (!online) {
      setFormError(t("seasons.offlineManage"));
      return;
    }
    setFormError(null);
    setBusy(true);
    const body: SeasonInput = {
      name: name.trim(),
      classId: schoolWide ? null : classId,
      startDate,
      endDate,
    };
    try {
      if (editId) {
        await api.updateSeason(editId, body);
        await syncNow();
        showToast(t("seasons.updated"), "success");
        router.back();
      } else {
        const created = await api.createSeason(body);
        await syncNow();
        showToast(t("seasons.created"), "success");
        router.replace({
          pathname: "/seasons/[id]",
          params: { id: created.id },
        });
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.isNetwork) setFormError(t("errors.network"));
        else if (error.code === "season_overlap")
          setFormError(t("seasons.overlap"));
        else if (error.status === 403)
          setFormError(t("errors.forbidden"));
        else if (error.status === 400)
          setFormError(t("errors.validation"));
        else setFormError(t("errors.generic"));
      } else setFormError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header
        title={editId ? t("seasons.editTitle") : t("seasons.newTitle")}
        subtitle={t("seasons.subtitle")}
        onBack={() => nav.back()}
      />

      {loading ? (
        <LoadingState />
      ) : (
        <Card>
          <View style={{ gap: spacing.md }}>
            {formError ? <Callout tone="danger">{formError}</Callout> : null}
            {!online ? (
              <Callout tone="warn" icon="cloud-offline-outline">
                {t("seasons.offlineManage")}
              </Callout>
            ) : null}

            <Field
              label={t("seasons.name")}
              placeholder={t("seasons.namePlaceholder")}
              value={name}
              onChangeText={(value) => {
                setName(value);
                if (errors.name) setErrors((e) => ({ ...e, name: undefined }));
              }}
              maxLength={120}
              error={errors.name}
            />

            {isAdmin ? (
              <>
                <SectionTitle title={t("seasons.classLabel")} />
                <Segmented<"school" | "class">
                  options={[
                    {
                      key: "school",
                      label: t("seasons.schoolWide"),
                      icon: "business-outline",
                    },
                    {
                      key: "class",
                      label: t("seasons.classWide"),
                      icon: "school-outline",
                    },
                  ]}
                  value={schoolWide ? "school" : "class"}
                  onChange={(key) => {
                    setSchoolWide(key === "school");
                    if (key === "class" && !classId && classes[0])
                      setClassId(classes[0].id);
                  }}
                />
              </>
            ) : null}

            {!schoolWide ? (
              <>
                <Text
                  style={[
                    txt.label,
                    {
                      textAlign: d.textAlign,
                      writingDirection: d.writingDirection,
                    },
                  ]}
                >
                  {t("seasons.classLabel")}
                </Text>
                {classes.length === 0 ? (
                  <Callout tone="warn">{t("classes.noClasses")}</Callout>
                ) : (
                  <View style={[styles.chips, { flexDirection: d.row }]}>
                    {classes.map((c) => (
                      <Chip
                        key={c.id}
                        label={c.name}
                        selected={classId === c.id}
                        onPress={() => {
                          setClassId(c.id);
                          if (errors.classId)
                            setErrors((e) => ({ ...e, classId: undefined }));
                        }}
                      />
                    ))}
                  </View>
                )}
                {errors.classId ? (
                  <Text
                    style={[
                      txt.caption,
                      { color: "#DC2626", textAlign: d.textAlign },
                    ]}
                  >
                    {errors.classId}
                  </Text>
                ) : null}
              </>
            ) : null}

            <Field
              label={t("seasons.startDate")}
              placeholder="YYYY-MM-DD"
              value={startDate}
              onChangeText={(value) => {
                setStartDate(value);
                if (errors.startDate)
                  setErrors((e) => ({ ...e, startDate: undefined }));
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              error={errors.startDate}
            />
            <Field
              label={t("seasons.endDate")}
              placeholder="YYYY-MM-DD"
              value={endDate}
              onChangeText={(value) => {
                setEndDate(value);
                if (errors.endDate)
                  setErrors((e) => ({ ...e, endDate: undefined }));
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              error={errors.endDate}
            />

            <Button
              label={editId ? t("seasons.save") : t("seasons.create")}
              icon="checkmark-outline"
              loading={busy}
              disabled={!online}
              onPress={() => void submit()}
            />
          </View>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexWrap: "wrap", gap: spacing.xs },
});
