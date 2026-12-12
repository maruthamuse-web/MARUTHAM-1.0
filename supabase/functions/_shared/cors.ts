// Shared strict origin-validated CORS helper for MARUTHAM Supabase Edge Functions.
function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "").toLowerCase();
}

const DEFAULT_TRUSTED_ORIGINS = [
  "https://marutham-eee58.web.app",
  "https://marutham-eee58.firebaseapp.com",
  "https://ais-dev-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "https://ais-pre-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function resolveAllowedOrigins(): Set<string> {
  const configured = [
    Deno.env.get("ALLOWED_FRONTEND_ORIGINS") || "",
    Deno.env.get("APP_URL") || "",
  ]
    .join(",")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);

  return new Set([...DEFAULT_TRUSTED_ORIGINS, ...configured]);
}

export function buildValidatedCorsHeaders(
  req: Request,
  methods = "GET, POST, OPTIONS"
): { allowed: boolean; headers: Record<string, string> } {
  const originHeader = req.headers.get("Origin");
  const allowedSet = resolveAllowedOrigins();

  const baseHeaders: Record<string, string> = {
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-aal2-token, x-admin-master-token",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };

  if (!originHeader) {
    return { allowed: true, headers: baseHeaders };
  }

  const normalized = normalizeOrigin(originHeader);
  if (!allowedSet.has(normalized)) {
    return { allowed: false, headers: baseHeaders };
  }

  return {
    allowed: true,
    headers: {
      ...baseHeaders,
      "Access-Control-Allow-Origin": originHeader,
      "Access-Control-Allow-Credentials": "true",
    },
  };
}
