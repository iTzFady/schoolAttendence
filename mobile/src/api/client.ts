import { apiBaseUrl } from "../config";

/** RFC 7807 problem details returned by the API. */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: string;
  data?: unknown;
  traceId?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail?: string;
  readonly data?: unknown;

  constructor(status: number, code: string, detail?: string, data?: unknown) {
    super(detail ?? code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.data = data;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/** The session store plugs into the client so token refresh and sign-out stay in one place. */
export interface AuthBridge {
  getAccessToken(): string | null;
  getRefreshToken(): string | null;
  getSchoolId(): string | null;
  onTokensRefreshed(tokens: TokenPair): void;
  onSessionExpired(): void;
}

let bridge: AuthBridge | null = null;
export function setAuthBridge(next: AuthBridge | null): void {
  bridge = next;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  retry?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

let refreshInFlight: Promise<TokenPair | null> | null = null;

async function refreshTokens(refreshToken: string): Promise<TokenPair | null> {
  try {
    const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<TokenPair>;
    if (!data.accessToken || !data.refreshToken) return null;
    return { accessToken: data.accessToken, refreshToken: data.refreshToken };
  } catch {
    return null;
  }
}

/** Single-flight refresh: several screens may hit 401 at the same moment after a token expires. */
export async function refreshSession(): Promise<TokenPair | null> {
  const current = bridge?.getRefreshToken();
  if (!current) return null;
  if (!refreshInFlight) {
    refreshInFlight = refreshTokens(current)
      .then((tokens) => {
        if (tokens) bridge?.onTokensRefreshed(tokens);
        return tokens;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function toApiError(res: Response): Promise<ApiError> {
  let problem: ProblemDetails | null = null;
  try {
    const text = await res.text();
    if (text) problem = JSON.parse(text) as ProblemDetails;
  } catch {
    /* non-JSON failure (proxy, gateway) */
  }
  const code = problem?.code ?? problem?.title ?? `http_${res.status}`;
  return new ApiError(
    res.status,
    code,
    problem?.detail ?? res.statusText,
    problem?.data,
  );
}

/**
 * The one HTTP entry point for the app. Attaches the bearer token and the active school header,
 * refreshes an expired access token once, and converts failures to ApiError.
 */
export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = "GET", body, auth = true, headers = {}, signal } = options;
  const url = path.startsWith("http") ? path : `${apiBaseUrl()}${path}`;
  const finalHeaders: Record<string, string> = {
    Accept: "application/json",
    ...headers,
  };
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !isForm)
    finalHeaders["Content-Type"] = "application/json";

  if (auth && bridge) {
    const token = bridge.getAccessToken();
    const school = bridge.getSchoolId();
    if (token) finalHeaders.Authorization = `Bearer ${token}`;
    if (school) finalHeaders["X-School-Id"] = school;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body:
        body === undefined
          ? undefined
          : isForm
            ? (body as FormData)
            : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new ApiError(0, "network", "Network request failed");
  }

  if (
    res.status === 401 &&
    auth &&
    options.retry !== false &&
    bridge?.getRefreshToken()
  ) {
    const tokens = await refreshSession();
    if (tokens) return request<T>(path, { ...options, retry: false });
    bridge.onSessionExpired();
    throw await toApiError(res);
  }

  if (!res.ok) throw await toApiError(res);

  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("json")) return (await res.json()) as T;
  if (contentType.startsWith("image/") || contentType.includes("octet-stream"))
    return (await res.blob()) as T;
  return (await res.text()) as T;
}

/** PUT a local file to a short-lived signed URL (local storage provider or S3/MinIO). */
export async function uploadToSignedUrl(
  url: string,
  file: Blob,
  contentType: string,
): Promise<void> {
  const res = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!res.ok)
    throw new ApiError(
      res.status,
      "upload_failed",
      `Upload failed (${res.status})`,
    );
}
