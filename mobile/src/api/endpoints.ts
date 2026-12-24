import type { components } from "./schema";
import { request, uploadToSignedUrl } from "./client";

type S = components["schemas"];
export type AuthResponse = S["AuthResponse"];
export type UserDto = S["UserDto"];
export type MembershipDto = S["MembershipDto"];
export type PullResponse = S["PullResponse"];
export type PushRequest = S["PushRequest"];
export type PushResponse = S["PushResponse"];
export type NotificationDto = S["NotificationDto"];
export type RelativeCard = S["RelativeCard"];
export type PhotoUploadInfo = S["PhotoUploadInfo"];
export type PhotoKind = S["PhotoKind"];
export type VisitOutcome = S["VisitOutcome"];
export type SessionType = S["SessionType"];
export type ContactChannel = S["ContactChannel"];
export type RelationType = S["RelationType"];
export type SuggestionDto = S["SuggestionDto"];
export type SchoolDto = S["SchoolDto"];

export interface SeasonDto {
  id: string;
  name: string;
  classId?: string | null;
  className?: string | null;
  scope: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  isClosed: boolean;
  closedAt?: string | null;
  createdByUserId: string;
  createdByName?: string | null;
  totalChildren: number;
  visitedCount: number;
  remainingCount: number;
  createdAt: string;
}

export interface SeasonChildDto {
  childId: string;
  fullName: string;
  classId?: string | null;
  className?: string | null;
  visited: boolean;
  visitedAt?: string | null;
  visitId?: string | null;
}

export interface SeasonDetailDto {
  season: SeasonDto;
  children: SeasonChildDto[];
}

export interface TimelineItemDto {
  id: string;
  kind: string;
  at: string;
  title: string;
  detail?: string | null;
  actorName?: string | null;
  refId?: string | null;
}

export interface SeasonInput {
  name: string;
  classId?: string | null;
  startDate: string;
  endDate: string;
}

export const api = {
  // ----- session (auth endpoints are anonymous) -----
  login: (email: string, password: string, deviceId: string) =>
    request<AuthResponse>("/auth/login", {
      method: "POST",
      body: { email, password, deviceId },
      auth: false,
    }),
  logout: (refreshToken: string) =>
    request<void>("/auth/logout", {
      method: "POST",
      body: { refreshToken },
      auth: false,
      retry: false,
    }),
  me: () => request<UserDto>("/me"),
  updateMe: (body: S["UpdateMeDto"]) =>
    request<UserDto>("/me", { method: "PATCH", body }),
  registerDevice: (platform: string, pushToken: string) =>
    request<void>("/me/devices", {
      method: "POST",
      body: { platform, pushToken },
    }),
  forgotPassword: (email: string) =>
    request<{ sent: boolean }>("/auth/forgot-password", {
      method: "POST",
      body: { email },
      auth: false,
    }),
  resetPassword: (token: string, newPassword: string) =>
    request<void>("/auth/reset-password", {
      method: "POST",
      body: { token, newPassword },
      auth: false,
    }),
  acceptInvite: (token: string, newPassword: string, fullName?: string) =>
    request<AuthResponse>("/auth/accept-invite", {
      method: "POST",
      body: { token, newPassword, fullName },
      auth: false,
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>("/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword },
    }),
  // ----- Iftiqad seasons -----
  seasons: (opts: { classId?: string; includeEnded?: boolean; activeOnly?: boolean } = {}) => {
    const q = new URLSearchParams();
    if (opts.classId) q.set("classId", opts.classId);
    if (opts.includeEnded) q.set("includeEnded", "true");
    if (opts.activeOnly) q.set("activeOnly", "true");
    const qs = q.toString();
    return request<SeasonDto[]>(`/iftiqad-seasons${qs ? `?${qs}` : ""}`);
  },
  season: (id: string) =>
    request<SeasonDetailDto>(`/iftiqad-seasons/${id}`),
  createSeason: (body: SeasonInput) =>
    request<SeasonDto>("/iftiqad-seasons", { method: "POST", body }),
  updateSeason: (id: string, body: SeasonInput) =>
    request<SeasonDto>(`/iftiqad-seasons/${id}`, { method: "PUT", body }),
  closeSeason: (id: string) =>
    request<SeasonDto>(`/iftiqad-seasons/${id}/close`, { method: "POST" }),
  reopenSeason: (id: string) =>
    request<SeasonDto>(`/iftiqad-seasons/${id}/reopen`, { method: "POST" }),
  unmarkSeasonChild: (id: string, childId: string) =>
    request<void>(`/iftiqad-seasons/${id}/children/${childId}/visited`, {
      method: "DELETE",
    }),

  // ----- offline sync (ONLY called from src/db/sync.ts) -----
  syncPull: (sinceMs: number) =>
    request<PullResponse>(
      `/sync/pull?since=${encodeURIComponent(String(sinceMs))}`,
    ),
  syncPush: (body: PushRequest) =>
    request<PushResponse>("/sync/push", { method: "POST", body }),

  // ----- online-only detail reads -----
  family: (childId: string) =>
    request<RelativeCard[]>(`/children/${childId}/family`),
  timeline: (childId: string) =>
    request<TimelineItemDto[]>(`/children/${childId}/timeline`),
  suggestions: (childId: string) =>
    request<SuggestionDto[]>(`/children/${childId}/suggestions`),
  acceptSuggestion: (id: string) =>
    request<S["LinkResult"]>(`/suggestions/${id}/accept`, { method: "POST" }),
  dismissSuggestion: (id: string) =>
    request<void>(`/suggestions/${id}/dismiss`, { method: "POST" }),
  school: () => request<SchoolDto>("/school"),
  dashboard: () => request<unknown>("/dashboard"),

  // ----- notifications -----
  notifications: () => request<NotificationDto[]>("/notifications"),
  unreadCount: () => request<{ count: number }>("/notifications/unread-count"),
  markNotificationRead: (id: string) =>
    request<void>(`/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () =>
    request<void>("/notifications/read-all", { method: "POST" }),

  // ----- photos & signed URLs -----
  signMedia: (key: string) =>
    request<{ url: string }>(`/media/sign?key=${encodeURIComponent(key)}`),
  requestBuildingPhoto: (
    buildingId: string,
    body: {
      id: string;
      kind: PhotoKind;
      caption?: string | null;
      householdId?: string | null;
      lat?: number | null;
      lng?: number | null;
      takenAt?: string;
      contentType: string;
    },
  ) =>
    request<PhotoUploadInfo>(`/buildings/${buildingId}/photos`, {
      method: "POST",
      body,
    }),
  confirmPhoto: (photoId: string) =>
    request<void>(`/photos/${photoId}/confirm`, { method: "POST" }),
  /** Forced pin update after the user confirms a >100 m move. The sync push path never forces pins. */
  pinBuilding: (
    buildingId: string,
    body: {
      lat: number;
      lng: number;
      accuracyM?: number | null;
      capturedAt?: string;
      force: boolean;
    },
  ) =>
    request<unknown>(`/buildings/${buildingId}/location`, {
      method: "PUT",
      body,
    }),
  uploadPhoto: uploadToSignedUrl,
  requestVisitPhoto: (visitId: string, contentType: string) =>
    request<{ uploadUrl: string; photoKey: string }>(
      `/visits/${visitId}/photo?contentType=${encodeURIComponent(contentType)}`,
      { method: "POST" },
    ),
};
