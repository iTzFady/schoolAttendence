import { create } from "zustand";
import { Appearance } from "react-native";
import i18n, { changeLanguage, initLanguage, type Language } from "../i18n";
import { kvGet, kvSet } from "../storage/kv";
import { setThemeDark } from "../theme/tokens";

export type ThemeMode = "system" | "light" | "dark";

const THEME_KEY = "iftiqad_theme_mode";
const ONBOARDING_KEY = "iftiqad_onboarding_done";

function resolveDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return Appearance.getColorScheme() === "dark";
}

function applyTheme(mode: ThemeMode): boolean {
  const dark = resolveDark(mode);
  setThemeDark(dark);
  return dark;
}

export interface PreferencesState {
  ready: boolean;
  language: Language;
  themeMode: ThemeMode;
  dark: boolean;
  onboardingDone: boolean;
  init: () => Promise<void>;
  setLanguage: (language: Language) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  refreshSystemTheme: () => void;
  completeOnboarding: () => Promise<void>;
  resetOnboarding: () => Promise<void>;
}

export const usePreferences = create<PreferencesState>((set, get) => ({
  ready: false,
  language: "ar",
  themeMode: "system",
  dark: false,
  onboardingDone: false,
  init: async () => {
    const [language, storedTheme, storedOnboarding] = await Promise.all([
      initLanguage(),
      kvGet(THEME_KEY),
      kvGet(ONBOARDING_KEY),
    ]);
    const themeMode: ThemeMode =
      storedTheme === "light" || storedTheme === "dark" || storedTheme === "system"
        ? storedTheme
        : "system";
    const dark = applyTheme(themeMode);
    set({
      language,
      themeMode,
      dark,
      onboardingDone: storedOnboarding === "1",
      ready: true,
    });
    Appearance.addChangeListener(() => {
      if (get().themeMode === "system") get().refreshSystemTheme();
    });
  },
  setLanguage: async (language) => {
    await changeLanguage(language);
    set({ language, ready: true });
  },
  setThemeMode: async (themeMode) => {
    const dark = applyTheme(themeMode);
    set({ themeMode, dark });
    await kvSet(THEME_KEY, themeMode);
  },
  refreshSystemTheme: () => {
    const dark = applyTheme(get().themeMode);
    if (dark !== get().dark) set({ dark });
  },
  completeOnboarding: async () => {
    set({ onboardingDone: true });
    await kvSet(ONBOARDING_KEY, "1");
  },
  resetOnboarding: async () => {
    set({ onboardingDone: false });
    await kvSet(ONBOARDING_KEY, "0");
  },
}));

/** True when the active UI language is Arabic (right-to-left). */
export function useRTL(): boolean {
  const language = usePreferences((s) => s.language);
  return language === "ar" || i18n.language.startsWith("ar");
}
