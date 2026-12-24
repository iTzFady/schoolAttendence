import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { getLocales } from "expo-localization";
import { Platform } from "react-native";
import { ar } from "./ar";
import { en } from "./en";
import { kvGet } from "../storage/kv";

export const supportedLanguages = ["ar", "en"] as const;
export type Language = (typeof supportedLanguages)[number];

function deviceLanguage(): Language {
  try {
    const code = getLocales()[0]?.languageCode;
    return code === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    ar: { translation: ar },
    en: { translation: en },
  },
  lng: deviceLanguage(),
  fallbackLng: "ar",
  supportedLngs: [...supportedLanguages],
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function applyDocumentDirection(language: string): void {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    document.documentElement.dir = language.startsWith("ar") ? "rtl" : "ltr";
    document.documentElement.lang = language;
  }
}

export async function initLanguage(): Promise<Language> {
  const saved = (await kvGet("language")) as Language | null;
  const language =
    saved && supportedLanguages.includes(saved) ? saved : deviceLanguage();
  await i18n.changeLanguage(language);
  applyDocumentDirection(language);
  return language;
}

export async function changeLanguage(language: Language): Promise<void> {
  await i18n.changeLanguage(language);
  applyDocumentDirection(language);
  const { kvSet } = await import("../storage/kv");
  await kvSet("language", language);
}

export function isRTL(language: string = i18n.language): boolean {
  return language.startsWith("ar");
}

export default i18n;
