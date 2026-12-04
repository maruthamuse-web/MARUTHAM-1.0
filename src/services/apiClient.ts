// Unified API client holding auth Bearer token strictly in memory (never localStorage)
let inMemoryToken: string | null = null;

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

export async function parseErrorResponse(res: Response, rawText: string): Promise<string> {
  try {
    const parsed = rawText ? (JSON.parse(rawText) as { error?: string; message?: string }) : {};
    if (parsed.error) return parsed.error;
    if (parsed.message) return parsed.message;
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

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set("Authorization", `Bearer ${inMemoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type") && options.method && options.method !== "GET") {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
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

