import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Tiny key/value store. Native uses the encrypted keychain/keystore (tokens, preferences);
 * web falls back to localStorage so Expo web and the headless verification build work.
 */
const memory = new Map<string, string>();

function webStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage)
      return window.localStorage;
  } catch {
    /* private mode */
  }
  return null;
}

export async function kvGet(key: string): Promise<string | null> {
  if (Platform.OS === "web")
    return webStorage()?.getItem(key) ?? memory.get(key) ?? null;
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export async function kvSet(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.setItem(key, value);
    memory.set(key, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    memory.set(key, value);
  }
}

export async function kvDelete(key: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.removeItem(key);
    memory.delete(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    memory.delete(key);
  }
}
