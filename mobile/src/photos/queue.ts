import { Database, Q } from "@nozbe/watermelondb";
import { api } from "../api/endpoints";
import type { components } from "../api/schema";
import { database } from "../db";
import { LocationPhotoModel, PhotoQueueModel } from "../db/models";

type PhotoKind = components["schemas"]["PhotoKind"];

export interface PhotoQueueResult {
  uploaded: number;
  failed: number;
}

/** Reads a local file URI (camera / image picker) or blob URI into a Blob for upload. */
async function uriToBlob(uri: string): Promise<Blob> {
  if (uri.startsWith("data:")) {
    // Decode inline data URIs directly: some fetch polyfills (native, tests) do not support data: URLs.
    const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(uri);
    if (match && typeof atob === "function") {
      const mime = match[1] || "application/octet-stream";
      const bytes = match[2]
        ? Uint8Array.from(atob(match[3]), (c) => c.charCodeAt(0))
        : new TextEncoder().encode(decodeURIComponent(match[3]));
      return new Blob([bytes], { type: mime });
    }
  }
  if (uri.startsWith("blob:") || uri.startsWith("http")) {
    const res = await fetch(uri);
    if (!res.ok) throw new Error("read_failed");
    return res.blob();
  }
  return new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", uri);
    xhr.responseType = "blob";
    xhr.onload = () => resolve(xhr.response as Blob);
    xhr.onerror = () => reject(new Error("read_failed"));
    xhr.send();
  });
}

type QueueClient = Pick<
  typeof api,
  "requestBuildingPhoto" | "uploadPhoto" | "confirmPhoto" | "signMedia"
>;

/**
 * Uploads queued address photos with retries. Each attempt asks the API for a fresh signed upload URL,
 * PUTs the bytes, confirms the photo, then swaps the local row to the signed remote URL. Failures stay
 * in the queue as `error` (up to 5 attempts, retried by the sync timer and manually from Settings).
 */
export async function processPhotoQueue(
  db: Database = database,
  client: QueueClient = api,
): Promise<PhotoQueueResult> {
  const items = await db
    .get<PhotoQueueModel>("photo_queue")
    .query(
      Q.where("status", Q.oneOf(["pending", "error"])),
      Q.sortBy("created_at", Q.asc),
    )
    .fetch();
  let uploaded = 0;
  let failed = 0;

  for (const item of items) {
    if ((item.attempts ?? 0) >= 5) continue;
    try {
      if (item.kind !== "building" || !item.buildingId) {
        await db.write(async () => {
          await item.destroyPermanently();
        });
        continue;
      }
      const blob = await uriToBlob(item.localUri);
      const contentType = item.contentType || blob.type || "image/jpeg";
      const info = await client.requestBuildingPhoto(item.buildingId, {
        id: item.entityId,
        kind: (item.photoKind || "BuildingFront") as PhotoKind,
        caption: item.caption || null,
        lat: item.lat ?? null,
        lng: item.lng ?? null,
        contentType,
      });
      await client.uploadPhoto(info.uploadUrl, blob, contentType);
      await client.confirmPhoto(info.photoId);
      let remoteUrl = "";
      try {
        remoteUrl = (await client.signMedia(info.photoKey)).url;
      } catch {
        /* the photo is confirmed; a URL will be resolved lazily when the photo is displayed */
      }
      await db.write(async () => {
        try {
          const photo = await db
            .get<LocationPhotoModel>("location_photos")
            .find(item.entityId);
          await photo.update((rec) => {
            rec.photoKey = info.photoKey;
            rec.pending = false;
            if (remoteUrl) rec.remoteUrl = remoteUrl;
          });
        } catch {
          /* pull will bring the confirmed photo row on the next sync */
        }
        await item.destroyPermanently();
      });
      uploaded += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      await db.write(async () => {
        await item.update((rec) => {
          rec.status = "error";
          rec.attempts = (rec.attempts ?? 0) + 1;
          rec.error = message.slice(0, 300);
        });
      });
    }
  }
  return { uploaded, failed };
}
