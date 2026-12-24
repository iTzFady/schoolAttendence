import { kvGet, kvSet } from "./storage/kv";

const envUrl =
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:5080/api/v1";

let baseUrl = envUrl.replace(/\/+$/, "");

export function apiBaseUrl(): string {
  return baseUrl;
}

/** Called once at boot, before any request, so a server override from Settings survives restarts. */
export async function loadApiBaseUrl(): Promise<string> {
  const saved = await kvGet("api_base_url");
  if (saved && /^https?:\/\//.test(saved)) baseUrl = saved.replace(/\/+$/, "");
  return baseUrl;
}

export async function saveApiBaseUrl(url: string): Promise<void> {
  const clean = url.trim().replace(/\/+$/, "");
  baseUrl = clean;
  await kvSet("api_base_url", clean);
}

export const appScheme = "iftiqad";
