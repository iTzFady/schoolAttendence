import { create } from "zustand";
import { Platform } from "react-native";
import { api, type AuthResponse, type UserDto } from "../api/endpoints";
import { setAuthBridge, type TokenPair } from "../api/client";
import { kvDelete, kvGet, kvSet } from "../storage/kv";

export type Role =
  | "OrgAdmin"
  | "SchoolAdmin"
  | "ClassLeader"
  | "Teacher"
  | "Viewer";

export interface Membership {
  schoolId: string;
  schoolName: string;
  role: Role;
}

interface PersistedSession {
  accessToken: string;
  refreshToken: string;
  user: UserDto;
  selectedSchoolId: string | null;
}

export interface AuthState {
  ready: boolean;
  accessToken: string | null;
  refreshToken: string | null;
  user: UserDto | null;
  memberships: Membership[];
  selectedSchoolId: string | null;
  hydrate: () => Promise<void>;
  signIn: (
    email: string,
    password: string,
  ) => Promise<"choose-school" | "done">;
  acceptInvite: (
    token: string,
    newPassword: string,
    fullName?: string,
  ) => Promise<"choose-school" | "done">;
  selectSchool: (schoolId: string) => Promise<void>;
  /** Clears the active school so the choose-school screen can be shown again (memberships stay signed in). */
  switchSchool: () => void;
  signOut: () => Promise<void>;
  sessionExpired: () => void;
}

const SESSION_KEY = "iftiqad_session";
const DEVICE_KEY = "iftiqad_device_id";

function membershipsOf(user: UserDto): Membership[] {
  return (user.memberships ?? []).map((m) => ({
    schoolId: m.schoolId,
    schoolName: m.schoolName,
    role: m.role as Role,
  }));
}

function persist(
  state: Pick<
    AuthState,
    "accessToken" | "refreshToken" | "user" | "selectedSchoolId"
  >,
): void {
  if (!state.accessToken || !state.refreshToken || !state.user) return;
  const payload: PersistedSession = {
    accessToken: state.accessToken,
    refreshToken: state.refreshToken,
    user: state.user,
    selectedSchoolId: state.selectedSchoolId,
  };
  void kvSet(SESSION_KEY, JSON.stringify(payload));
}

async function deviceId(): Promise<string> {
  let id = await kvGet(DEVICE_KEY);
  if (!id) {
    id = `iftiqad-${Platform.OS}-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    await kvSet(DEVICE_KEY, id);
  }
  return id;
}

export const useAuth = create<AuthState>((set, get) => ({
  ready: false,
  accessToken: null,
  refreshToken: null,
  user: null,
  memberships: [],
  selectedSchoolId: null,

  hydrate: async () => {
    try {
      const raw = await kvGet(SESSION_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as PersistedSession;
        set({
          accessToken: saved.accessToken,
          refreshToken: saved.refreshToken,
          user: saved.user,
          memberships: membershipsOf(saved.user),
          selectedSchoolId: saved.selectedSchoolId,
        });
      }
    } catch {
      await kvDelete(SESSION_KEY);
    } finally {
      set({ ready: true });
    }
  },

  signIn: async (email, password) => {
    const res: AuthResponse = await api.login(
      email.trim().toLowerCase(),
      password,
      await deviceId(),
    );
    const memberships = membershipsOf(res.user);
    const selectedSchoolId =
      memberships.length === 1 ? memberships[0].schoolId : null;
    set({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      user: res.user,
      memberships,
      selectedSchoolId,
    });
    persist(get());
    return memberships.length > 1 ? "choose-school" : "done";
  },

  acceptInvite: async (token, newPassword, fullName) => {
    const res: AuthResponse = await api.acceptInvite(
      token,
      newPassword,
      fullName?.trim() || undefined,
    );
    const memberships = membershipsOf(res.user);
    const selectedSchoolId =
      memberships.length === 1 ? memberships[0].schoolId : null;
    set({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      user: res.user,
      memberships,
      selectedSchoolId,
    });
    persist(get());
    return memberships.length > 1 ? "choose-school" : "done";
  },

  selectSchool: async (schoolId) => {
    set({ selectedSchoolId: schoolId });
    persist(get());
  },

  switchSchool: () => {
    set({ selectedSchoolId: null });
    persist(get());
  },

  signOut: async () => {
    const refresh = get().refreshToken;
    if (refresh) {
      try {
        await api.logout(refresh);
      } catch {
        /* best effort: the local session is wiped regardless */
      }
    }
    await wipeAfterSignOut();
  },

  sessionExpired: () => {
    void wipeAfterSignOut();
  },
}));

async function wipeAfterSignOut(): Promise<void> {
  useAuth.setState({
    accessToken: null,
    refreshToken: null,
    user: null,
    memberships: [],
    selectedSchoolId: null,
  });
  await kvDelete(SESSION_KEY);
  // Local child data is a privacy-sensitive cache: logging out always wipes it (after the warning shown in the UI).
  const { wipeLocalData } = await import("../db");
  await wipeLocalData();
}

setAuthBridge({
  getAccessToken: () => useAuth.getState().accessToken,
  getRefreshToken: () => useAuth.getState().refreshToken,
  getSchoolId: () => useAuth.getState().selectedSchoolId,
  onTokensRefreshed: (tokens: TokenPair) => {
    const state = useAuth.getState();
    // Only the tokens changed; keep the user and selected school. Re-read in case the session was cleared meanwhile.
    if (!state.accessToken) return;
    useAuth.setState({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
    persist(useAuth.getState());
  },
  onSessionExpired: () => useAuth.getState().sessionExpired(),
});

export function currentRole(): Role | null {
  const { memberships, selectedSchoolId } = useAuth.getState();
  return memberships.find((m) => m.schoolId === selectedSchoolId)?.role ?? null;
}

export function canWrite(role: Role | null): boolean {
  return role !== null && role !== "Viewer";
}

export function isAdmin(role: Role | null): boolean {
  return role === "SchoolAdmin" || role === "OrgAdmin";
}
