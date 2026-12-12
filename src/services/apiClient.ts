// Unified API client holding auth Bearer token, AAL2 MFA token & Master Lock token strictly in memory (never localStorage)
let inMemoryToken: string | null = null;
let inMemoryAdminAal2Token: string | null = null;
let inMemoryAdminMasterToken: string | null = null;
const authTokenListeners = new Set<(token: string | null) => void>();

export function subscribeAuthTokenChange(listener: (token: string | null) => void): () => void {
  authTokenListeners.add(listener);
  return () => {
    authTokenListeners.delete(listener);
  };
}

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
  if (!token) {
    inMemoryAdminAal2Token = null;
    inMemoryAdminMasterToken = null;
  }
  for (const listener of authTokenListeners) {
    try {
      listener(token);
    } catch {
      // ignore listener error
    }
  }
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

export function setInMemoryAdminAal2Token(token: string | null) {
  inMemoryAdminAal2Token = token;
}

export function getInMemoryAdminAal2Token(): string | null {
  return inMemoryAdminAal2Token;
}

export function setInMemoryAdminMasterToken(token: string | null) {
  inMemoryAdminMasterToken = token;
}

export function getInMemoryAdminMasterToken(): string | null {
  return inMemoryAdminMasterToken;
}

export async function parseErrorResponse(res: Response, rawText: string): Promise<string> {
  try {
    const parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    if (parsed && typeof parsed === "object") {
      let candidate = parsed.error || parsed.message;
      if (typeof candidate === "string" && candidate.trim().startsWith("{")) {
        try {
          const nested = JSON.parse(candidate) as Record<string, unknown>;
          const nestedErr = nested.error as Record<string, unknown> | undefined;
          if (nestedErr && typeof nestedErr.message === "string") {
            candidate = nestedErr.message;
          } else if (typeof nested.message === "string") {
            candidate = nested.message;
          }
        } catch {
          // keep original candidate
        }
      } else if (candidate && typeof candidate === "object") {
        const obj = candidate as Record<string, unknown>;
        if (typeof obj.message === "string") {
          candidate = obj.message;
        }
      }

      if (typeof candidate === "string" && candidate.trim()) {
        const lower = candidate.toLowerCase();
        if (
          lower.includes("high demand") ||
          lower.includes("spikes in demand") ||
          lower.includes("unavailable") ||
          lower.includes("503")
        ) {
          return "The AI service is experiencing high demand. Please tap Submit again in a few moments.";
        }
        if (lower.includes("rate limit") || lower.includes("quota") || lower.includes("429")) {
          return "AI request limit temporarily reached. Please wait a few moments and try again.";
        }
        return candidate.trim();
      }
    }
  } catch {
    // Non-JSON response (e.g., proxy HTML error page)
  }

  const trimmed = rawText.trim();
  if (trimmed.startsWith("<")) {
    if (res.status === 403) {
      return "Access denied. Your account does not have administrator permissions for this action.";
    }
    if (res.status === 401) {
      return "Your session has expired. Please sign in again.";
    }
    return `Server returned an unexpected error (${res.status}). Please try again.`;
  }

  return trimmed || `Request failed (${res.status})`;
}

const configuredApiBase = (
  (import.meta as { env?: Record<string, string | undefined> })?.env?.VITE_API_BASE_URL || ""
)
  .trim()
  .replace(/\/+$/, "");

export function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/api/") && configuredApiBase) {
    return `${configuredApiBase}${url}`;
  }
  return url;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set("Authorization", `Bearer ${inMemoryToken}`);
  }
  if (inMemoryAdminAal2Token) {
    headers.set("X-Admin-AAL2-Token", inMemoryAdminAal2Token);
  }
  if (inMemoryAdminMasterToken) {
    headers.set("X-Admin-Master-Token", inMemoryAdminMasterToken);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type") && options.method && options.method !== "GET") {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(resolveApiUrl(url), {
    ...options,
    headers,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, text));
  }

  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Unexpected response format from server.");
  }
}

