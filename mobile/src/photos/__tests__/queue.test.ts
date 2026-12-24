import type { Database } from "@nozbe/watermelondb";
import { createDatabase } from "../../db/factory";
import { enqueueBuildingPhoto } from "../../db/writes";
import { LocationPhotoModel, PhotoQueueModel } from "../../db/models";
import { processPhotoQueue } from "../queue";

let counter = 0;
function freshDb(): Database {
  counter += 1;
  return createDatabase("loki", `iftiqad-photo-${counter}-${Date.now()}`);
}

// 1x1 transparent PNG
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function mockQueueClient(
  overrides: Partial<
    Record<
      "requestBuildingPhoto" | "uploadPhoto" | "confirmPhoto" | "signMedia",
      jest.Mock
    >
  > = {},
) {
  return {
    requestBuildingPhoto:
      overrides.requestBuildingPhoto ??
      jest.fn(async () => ({
        photoId: "srv-photo-1",
        photoKey: "school/b1/photo1.jpg",
        uploadUrl: "http://upload.local/put",
      })),
    uploadPhoto: overrides.uploadPhoto ?? jest.fn(async () => undefined),
    confirmPhoto: overrides.confirmPhoto ?? jest.fn(async () => undefined),
    signMedia:
      overrides.signMedia ??
      jest.fn(async () => ({
        url: "http://cdn.local/signed/photo1.jpg?exp=1",
      })),
  };
}

describe("photo upload queue", () => {
  it("shows a queued photo locally immediately", async () => {
    const db = freshDb();
    const id = await enqueueBuildingPhoto(
      {
        buildingId: "b1",
        localUri: PIXEL,
        kind: "Entrance",
        caption: "المدخل",
        contentType: "image/png",
      },
      db,
    );
    const photo = await db.get<LocationPhotoModel>("location_photos").find(id);
    expect(photo.localUri).toBe(PIXEL);
    expect(photo.pending).toBe(true);
    expect(photo.caption).toBe("المدخل");
    const queue = await db.get<PhotoQueueModel>("photo_queue").query().fetch();
    expect(queue).toHaveLength(1);
    expect(queue[0].photoKind).toBe("Entrance");
  });

  it("uploads, confirms, signs and swaps the remote URL, then removes the queue row", async () => {
    const db = freshDb();
    const id = await enqueueBuildingPhoto(
      { buildingId: "b1", localUri: PIXEL, contentType: "image/png" },
      db,
    );
    const client = mockQueueClient();
    const result = await processPhotoQueue(db, client);

    expect(result).toEqual({ uploaded: 1, failed: 0 });
    expect(client.requestBuildingPhoto).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({
        id,
        kind: "BuildingFront",
        contentType: "image/png",
      }),
    );
    expect(client.uploadPhoto).toHaveBeenCalledWith(
      "http://upload.local/put",
      expect.anything(),
      "image/png",
    );
    expect(client.confirmPhoto).toHaveBeenCalledWith("srv-photo-1");

    const photo = await db.get<LocationPhotoModel>("location_photos").find(id);
    expect(photo.pending).toBe(false);
    expect(photo.photoKey).toBe("school/b1/photo1.jpg");
    expect(photo.remoteUrl).toBe("http://cdn.local/signed/photo1.jpg?exp=1");
    expect(
      await db.get<PhotoQueueModel>("photo_queue").query().fetch(),
    ).toHaveLength(0);
  });

  it("keeps failures in the queue with an incremented attempt count and stops after 5", async () => {
    const db = freshDb();
    const id = await enqueueBuildingPhoto(
      { buildingId: "b1", localUri: PIXEL, contentType: "image/png" },
      db,
    );
    const failing = mockQueueClient({
      uploadPhoto: jest.fn(async () => {
        throw new Error("offline");
      }),
    });
    for (let i = 0; i < 5; i += 1) {
      const res = await processPhotoQueue(db, failing);
      expect(res.failed).toBe(1);
    }
    const queue = await db.get<PhotoQueueModel>("photo_queue").query().fetch();
    expect(queue).toHaveLength(1);
    expect(queue[0].status).toBe("error");
    expect(queue[0].attempts).toBe(5);
    expect(queue[0].error).toContain("offline");

    // Attempts exhausted: the processor skips it without touching the network.
    failing.uploadPhoto.mockClear();
    const after = await processPhotoQueue(db, failing);
    expect(after).toEqual({ uploaded: 0, failed: 0 });
    expect(failing.uploadPhoto).not.toHaveBeenCalled();

    // Local photo stays visible from its local URI
    const photo = await db.get<LocationPhotoModel>("location_photos").find(id);
    expect(photo.pending).toBe(true);
    expect(photo.localUri).toBe(PIXEL);
  });
});
