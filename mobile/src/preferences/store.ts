import { create } from "zustand";
import i18n, { changeLanguage, initLanguage, type Language } from "../i18n";

export interface PreferencesState {
  ready: boolean;
  language: Language;
  init: () => Promise<void>;
  setLanguage: (language: Language) => Promise<void>;
}

export const usePreferences = create<PreferencesState>((set) => ({
  ready: false,
  language: "ar",
  init: async () => {
    const language = await initLanguage();
    set({ language, ready: true });
  },
  setLanguage: async (language) => {
    await changeLanguage(language);
    set({ language, ready: true });
  },
}));

/** True when the active UI language is Arabic (right-to-left). */
export function useRTL(): boolean {
  const language = usePreferences((s) => s.language);
  return language === "ar" || i18n.language.startsWith("ar");
}
