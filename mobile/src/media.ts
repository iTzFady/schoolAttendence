import { useQuery } from "@tanstack/react-query";
import { api } from "./api/endpoints";

/**
 * Photos are stored privately; the app only ever sees short-lived signed URLs. Keys come from local
 * WatermelonDB rows (child.photoKey, photo.photoKey) and are exchanged for a URL via /media/sign,
 * cached in memory for a few minutes. Offline, callers fall back to initials or a local file URI.
 */
const TTL_MS = 8 * 60 * 1000;
const cache = new Map<string, { url: string; fetchedAt: number }>();

export async function getSignedUrl(key: string): Promise<string> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.fetchedAt < TTL_MS) return hit.url;
  const res = await api.signMedia(key);
  cache.set(key, { url: res.url, fetchedAt: Date.now() });
  return res.url;
}

export function useSignedUrl(key: string | null | undefined): string | null {
  const query = useQuery({
    queryKey: ["signed-url", key],
    queryFn: () => getSignedUrl(key as string),
    enabled: !!key,
    staleTime: TTL_MS,
    retry: 0,
  });
  if (!key) return null;
  return query.data ?? cache.get(key)?.url ?? null;
}

export function clearMediaCache(): void {
  cache.clear();
}
