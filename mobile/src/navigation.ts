import { router } from "expo-router";

/** Central route map so screens never hand-build dynamic paths. */
export const nav = {
  home: () => router.replace("/"),
  classes: () => router.replace("/classes"),
  radar: () => router.replace("/radar"),
  map: () => router.replace("/map"),
  more: () => router.replace("/more"),
  child: (id: string) =>
    router.push({ pathname: "/child/[id]", params: { id } }),
  building: (id: string) =>
    router.push({ pathname: "/building/[id]", params: { id } }),
  classDetail: (id: string) =>
    router.push({ pathname: "/class/[id]", params: { id } }),
  attendance: (id: string) =>
    router.push({ pathname: "/attendance/[id]", params: { id } }),
  visitNew: (householdId: string, childId?: string) =>
    router.push({
      pathname: "/visit/new",
      params: childId ? { householdId, childId } : { householdId },
    }),
  visitEdit: (id: string, childId?: string) =>
    router.push({
      pathname: "/visit/edit",
      params: childId ? { id, childId } : { id },
    }),
  pin: (buildingId: string) =>
    router.push({ pathname: "/pin/[buildingId]", params: { buildingId } }),
  pinConfirm: (params: {
    buildingId: string;
    lat: string;
    lng: string;
    accuracyM?: string;
  }) => router.push({ pathname: "/pin/confirm", params }),
  photoCamera: (params: { buildingId: string; householdId?: string }) =>
    router.push({ pathname: "/photo/camera", params }),
  photoReview: (params: {
    uri: string;
    buildingId: string;
    householdId?: string;
    contentType?: string;
  }) => router.push({ pathname: "/photo/review", params }),
  relativeAdd: (childId: string) =>
    router.push({ pathname: "/relative/add", params: { childId } }),
  unpinned: () => router.push("/unpinned"),
  pinned: () => router.push("/pinned"),
  followUp: () => router.push("/follow-up"),
  notifications: () => router.push("/notifications"),
  settings: () => router.push("/settings"),
  seasons: () => router.push("/seasons"),
  season: (id: string) =>
    router.push({ pathname: "/seasons/[id]", params: { id } }),
  seasonNew: () => router.push("/seasons/edit"),
  seasonEdit: (id: string) =>
    router.push({ pathname: "/seasons/edit", params: { id } }),
  changePassword: () => router.push("/change-password"),
  replayOnboarding: () =>
    router.push({ pathname: "/onboarding", params: { replay: "1" } }),
  replaceBuilding: (id: string) =>
    router.replace({ pathname: "/building/[id]", params: { id } }),
  back: () => {
    if (router.canGoBack()) router.back();
  },
};
