// Supabase Edge Function: admin-action
// Zero-Trust Server Proxy for Privileged Admin Mutations (Schemes, Pest Broadcasts, Account Suspensions)
// Security guarantees:
//   - SUPABASE_SERVICE_ROLE_KEY strictly isolated inside this Deno server runtime
//   - Strict CORS origin allowlist (NO wildcard "*")
//   - Verifies JWT signature, app_metadata.role IN ('admin','super_admin'), AND aal === 'aal2'
//   - Validates every mutation payload with Zod and writes immutable before/after audit diffs

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";

const AdminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify_scheme"),
    schemeId: z.string().min(1).max(160),
    verificationStatus: z.enum(["verified", "district_unverified", "archived"]),
    isActive: z.boolean().optional(),
    reason: z.string().min(3).max(500),
  }),
  z.object({
    action: z.literal("broadcast_pest_alert"),
    outbreakId: z.string().uuid().optional(),
    cropName: z.string().min(2).max(120),
    diseaseOrPestName: z.string().min(2).max(160),
    severity: z.enum(["Low", "Moderate", "High", "Critical"]),
    state: z.string().min(2).max(100),
    district: z.string().min(2).max(100),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
    moderationStatus: z.enum(["active", "verified", "dismissed"]).default("verified"),
    advisoryNote: z.string().min(5).max(800),
  }),
  z.object({
    action: z.literal("suspend_account"),
    targetUserId: z.string().uuid(),
    accountStatus: z.enum(["active", "disabled"]),
    reason: z.string().min(5).max(500),
  }),
]);

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "").toLowerCase();
}

const DEFAULT_ADMIN_TRUSTED_ORIGINS = [
  "https://marutham-eee58.web.app",
  "https://marutham-eee58.firebaseapp.com",
  "https://ais-dev-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "https://ais-pre-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

function resolveAllowedOrigins(): Set<string> {
  const rawList = [
    Deno.env.get("ALLOWED_FRONTEND_ORIGINS") || "",
    Deno.env.get("APP_URL") || "",
  ]
    .join(",")
    .split(",")
    .map((o) => normalizeOrigin(o))
    .filter(Boolean);

  return new Set([...DEFAULT_ADMIN_TRUSTED_ORIGINS, ...rawList]);
}

function buildStrictCorsHeaders(req: Request): {
  allowed: boolean;
  headers: Record<string, string>;
} {
  const originHeader = req.headers.get("Origin");
  const allowedSet = resolveAllowedOrigins();

  const baseHeaders: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-admin-aal2-token, x-admin-master-token",
    "Vary": "Origin",
    "Content-Type": "application/json",
  };

  // Server-to-server requests without an Origin header are permitted only with Bearer auth
  if (!originHeader) {
    return { allowed: true, headers: baseHeaders };
  }

  const normalized = normalizeOrigin(originHeader);
  if (allowedSet.size === 0 || !allowedSet.has(normalized)) {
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

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  try {
    const parts = jwt.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = atob(padded);
    return JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractClientIp(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const realIp = req.headers.get("x-real-ip")?.trim();
  return realIp || null;
}

Deno.serve(async (req: Request) => {
  const cors = buildStrictCorsHeaders(req);

  if (req.method === "OPTIONS") {
    if (!cors.allowed) {
      return new Response(JSON.stringify({ error: "Origin not allowed by CORS policy." }), {
        status: 403,
        headers: cors.headers,
      });
    }
    return new Response("ok", { status: 200, headers: cors.headers });
  }

  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Untrusted frontend origin rejected." }), {
      status: 403,
      headers: cors.headers,
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: cors.headers,
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Edge runtime Supabase secrets are missing." }), {
      status: 500,
      headers: cors.headers,
    });
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Missing Authorization Bearer JWT." }), {
      status: 401,
      headers: cors.headers,
    });
  }

  const jwt = authHeader.slice("Bearer ".length).trim();
  if (!jwt) {
    return new Response(JSON.stringify({ error: "Empty Bearer JWT." }), {
      status: 401,
      headers: cors.headers,
    });
  }

  // 1. Cryptographically verify JWT via Supabase Auth API scoped to caller's token
  const userScopedClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userResult, error: userErr } = await userScopedClient.auth.getUser(jwt);
  if (userErr || !userResult?.user) {
    return new Response(JSON.stringify({ error: "Invalid or expired administrator JWT." }), {
      status: 401,
      headers: cors.headers,
    });
  }

  const callerUser = userResult.user;
  const appMetaRole = String(callerUser.app_metadata?.role || "").toLowerCase();
  const jwtClaims = decodeJwtPayload(jwt);
  const jwtAal = String(jwtClaims?.aal || "").toLowerCase();

  // Double-check live Authenticator Assurance Level from Supabase Auth
  const { data: aalData } = await userScopedClient.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
  const verifiedAal = String(aalData?.currentLevel || jwtAal).toLowerCase();

  if (appMetaRole !== "admin" && appMetaRole !== "super_admin") {
    return new Response(
      JSON.stringify({
        error: "Forbidden: app_metadata.role must be admin or super_admin.",
      }),
      { status: 403, headers: cors.headers }
    );
  }

  if (jwtAal !== "aal2" || verifiedAal !== "aal2") {
    return new Response(
      JSON.stringify({
        error: "MFA Required: Admin session must be elevated to aal2 before privileged mutations.",
        requiredAal: "aal2",
        currentAal: verifiedAal || jwtAal || "aal1",
      }),
      { status: 403, headers: cors.headers }
    );
  }

  // 2. Validate incoming JSON payload with Zod
  let parsedBody: z.infer<typeof AdminActionSchema>;
  try {
    const rawJson = await req.json();
    const validation = AdminActionSchema.safeParse(rawJson);
    if (!validation.success) {
      return new Response(
        JSON.stringify({
          error: "Invalid request payload.",
          issues: validation.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        }),
        { status: 400, headers: cors.headers }
      );
    }
    parsedBody = validation.data;
  } catch {
    return new Response(JSON.stringify({ error: "Malformed JSON payload." }), {
      status: 400,
      headers: cors.headers,
    });
  }

  // 3. Execute mutation using isolated server-only service_role client
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ipAddress = extractClientIp(req);

  try {
    let targetTable = "";
    let targetId = "";
    let beforeState: unknown = null;
    let afterState: unknown = null;
    let reason = "";

    if (parsedBody.action === "verify_scheme") {
      targetTable = "schemes_catalog";
      targetId = parsedBody.schemeId;
      reason = parsedBody.reason;

      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from("schemes_catalog")
        .select("id, title, verification_status, is_active, updated_at")
        .eq("id", targetId)
        .single();

      if (fetchErr || !existing) {
        return new Response(JSON.stringify({ error: `Scheme ${targetId} not found.` }), {
          status: 404,
          headers: cors.headers,
        });
      }

      beforeState = existing;
      const nextIsActive =
        typeof parsedBody.isActive === "boolean"
          ? parsedBody.isActive
          : parsedBody.verificationStatus !== "archived";

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from("schemes_catalog")
        .update({
          verification_status: parsedBody.verificationStatus,
          is_active: nextIsActive,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetId)
        .select("id, title, verification_status, is_active, updated_at")
        .single();

      if (updateErr) throw updateErr;
      afterState = updated;
    } else if (parsedBody.action === "broadcast_pest_alert") {
      targetTable = "pest_outbreaks";
      reason = parsedBody.advisoryNote;

      if (parsedBody.outbreakId) {
        targetId = parsedBody.outbreakId;
        const { data: existing, error: fetchErr } = await supabaseAdmin
          .from("pest_outbreaks")
          .select("id, crop_name, disease_or_pest_name, severity, moderation_status, advisory_note")
          .eq("id", targetId)
          .single();

        if (fetchErr || !existing) {
          return new Response(JSON.stringify({ error: `Outbreak ${targetId} not found.` }), {
            status: 404,
            headers: cors.headers,
          });
        }
        beforeState = existing;

        const { data: updated, error: updateErr } = await supabaseAdmin
          .from("pest_outbreaks")
          .update({
            moderation_status: parsedBody.moderationStatus,
            advisory_note: parsedBody.advisoryNote,
            severity: parsedBody.severity,
            updated_at: new Date().toISOString(),
          })
          .eq("id", targetId)
          .select("id, crop_name, disease_or_pest_name, severity, moderation_status, advisory_note")
          .single();

        if (updateErr) throw updateErr;
        afterState = updated;
      } else {
        const lat = parsedBody.lat ?? 12.97;
        const lon = parsedBody.lon ?? 77.59;
        const pointWkt = `SRID=4326;POINT(${lon} ${lat})`;

        const { data: inserted, error: insertErr } = await supabaseAdmin
          .from("pest_outbreaks")
          .insert({
            reporter_uid: callerUser.id,
            crop_name: parsedBody.cropName,
            disease_or_pest_name: parsedBody.diseaseOrPestName,
            severity: parsedBody.severity,
            state: parsedBody.state,
            district: parsedBody.district,
            location_geom: pointWkt,
            moderation_status: parsedBody.moderationStatus,
            advisory_note: parsedBody.advisoryNote,
          })
          .select("id, crop_name, disease_or_pest_name, severity, state, district, moderation_status, advisory_note")
          .single();

        if (insertErr) throw insertErr;
        targetId = String(inserted.id);
        beforeState = null;
        afterState = inserted;
      }
    } else if (parsedBody.action === "suspend_account") {
      targetTable = "profiles";
      targetId = parsedBody.targetUserId;
      reason = parsedBody.reason;

      if (targetId === callerUser.id) {
        return new Response(
          JSON.stringify({ error: "Self-suspension is blocked by safety guard." }),
          { status: 400, headers: cors.headers }
        );
      }

      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from("profiles")
        .select("id, email, full_name, account_status, updated_at")
        .eq("id", targetId)
        .single();

      if (fetchErr || !existing) {
        return new Response(JSON.stringify({ error: `Account ${targetId} not found.` }), {
          status: 404,
          headers: cors.headers,
        });
      }
      beforeState = existing;

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from("profiles")
        .update({
          account_status: parsedBody.accountStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetId)
        .select("id, email, full_name, account_status, updated_at")
        .single();

      if (updateErr) throw updateErr;
      afterState = updated;

      // Also enforce ban/unban at Supabase Auth identity level
      await supabaseAdmin.auth.admin.updateUserById(targetId, {
        ban_duration: parsedBody.accountStatus === "disabled" ? "876000h" : "none",
      });
    }

    // 4. Write Immutable Audit Log Entry
    const { data: auditRow, error: auditErr } = await supabaseAdmin
      .from("admin_audit_logs")
      .insert({
        admin_id: callerUser.id,
        actor_uid: callerUser.id,
        actor_email: callerUser.email || "",
        action: parsedBody.action,
        entity_type: targetTable,
        entity_id: targetId,
        target_table: targetTable,
        target_id: targetId,
        payload_diff: {
          before: beforeState,
          after: afterState,
          reason,
        },
        details: {
          before: beforeState,
          after: afterState,
          reason,
        },
        ip_address: ipAddress,
      })
      .select("id, admin_id, action, target_table, target_id, payload_diff, ip_address, created_at")
      .single();

    if (auditErr) {
      throw new Error(`Audit persistence failed: ${auditErr.message}`);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        action: parsedBody.action,
        result: afterState,
        auditLog: auditRow,
      }),
      { status: 200, headers: cors.headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : "Privileged admin action failed.",
      }),
      { status: 500, headers: cors.headers }
    );
  }
});
