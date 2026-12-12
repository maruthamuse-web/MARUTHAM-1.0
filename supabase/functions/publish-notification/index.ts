// Supabase Edge Function: publish-notification
// Admin-only endpoint to create real-time targeted or global farmer notifications
// and automatically fan out user_notifications rows.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";

const ALLOWED_CATEGORIES = [
  "general_announcement",
  "government_schemes",
  "weather_alerts",
  "crop_disease_alerts",
  "pest_weed_alerts",
  "marketplace_updates",
  "new_farming_resources",
  "crop_calendar_updates",
  "irrigation_alerts",
  "important_admin_messages",
] as const;

const PublishSchema = z.object({
  title: z.string().min(2).max(180),
  message: z.string().min(3).max(1200),
  category: z.enum(ALLOWED_CATEGORIES),
  targetScope: z.enum(["all", "targeted", "direct"]).default("all"),
  targetUid: z.string().uuid().optional().nullable(),
  targetState: z.string().max(100).default("All"),
  targetDistrict: z.string().max(100).default("All"),
  targetCrop: z.string().max(100).default("All"),
  targetFarmerCategory: z.string().max(100).default("All"),
  relatedContentType: z.string().max(80).default(""),
  relatedContentId: z.string().max(160).default(""),
  relatedUrl: z.string().max(240).default("/"),
  priority: z.enum(["normal", "high", "critical"]).default("normal"),
});

function buildCorsHeaders(req: Request): { allowed: boolean; headers: Record<string, string> } {
  const origin = req.headers.get("Origin");
  const allowedRaw = [
    Deno.env.get("ALLOWED_FRONTEND_ORIGINS") || "",
    Deno.env.get("APP_URL") || "",
  ]
    .join(",")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
    "Content-Type": "application/json",
  };

  if (!origin) return { allowed: true, headers };
  const normalized = origin.trim().replace(/\/+$/, "").toLowerCase();
  if (allowedRaw.length > 0 && !allowedRaw.includes(normalized)) {
    return { allowed: false, headers };
  }
  return {
    allowed: true,
    headers: {
      ...headers,
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
    },
  };
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: cors.allowed ? 200 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Origin rejected by CORS policy." }), {
      status: 403,
      headers: cors.headers,
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Supabase environment secrets not configured." }), {
      status: 500,
      headers: cors.headers,
    });
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Missing Bearer JWT." }), {
      status: 401,
      headers: cors.headers,
    });
  }
  const jwt = authHeader.slice("Bearer ".length).trim();

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: caller, error: authErr } = await userClient.auth.getUser(jwt);
  if (authErr || !caller?.user) {
    return new Response(JSON.stringify({ error: "Unauthorized JWT." }), {
      status: 401,
      headers: cors.headers,
    });
  }

  const role = String(caller.user.app_metadata?.role || "").toLowerCase();
  if (role !== "admin" && role !== "super_admin") {
    return new Response(JSON.stringify({ error: "Admin role required to publish notifications." }), {
      status: 403,
      headers: cors.headers,
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (req.method === "DELETE") {
    const url = new URL(req.url);
    const notificationId = url.searchParams.get("id");
    if (!notificationId) {
      return new Response(JSON.stringify({ error: "Notification id is required." }), {
        status: 400,
        headers: cors.headers,
      });
    }
    const { error: delErr } = await adminClient
      .from("notifications")
      .delete()
      .eq("id", notificationId);
    if (delErr) {
      return new Response(JSON.stringify({ error: delErr.message }), {
        status: 500,
        headers: cors.headers,
      });
    }
    return new Response(JSON.stringify({ ok: true, deletedId: notificationId }), {
      status: 200,
      headers: cors.headers,
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: cors.headers,
    });
  }

  try {
    const raw = await req.json();
    const parsed = PublishSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({
          error: "Invalid notification payload.",
          issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        }),
        { status: 400, headers: cors.headers }
      );
    }

    const input = parsed.data;
    const { data: inserted, error: insertErr } = await adminClient
      .from("notifications")
      .insert({
        title: input.title.trim(),
        message: input.message.trim(),
        category: input.category,
        target_scope: input.targetScope,
        target_uid: input.targetUid || null,
        target_state: input.targetState || "All",
        target_district: input.targetDistrict || "All",
        target_crop: input.targetCrop || "All",
        target_farmer_category: input.targetFarmerCategory || "All",
        related_content_type: input.relatedContentType || "",
        related_content_id: input.relatedContentId || "",
        related_url: input.relatedUrl || "/",
        priority: input.priority,
        created_by: caller.user.id,
        created_by_email: caller.user.email || "",
      })
      .select("*")
      .single();

    if (insertErr) throw insertErr;

    const { count: deliveredCount } = await adminClient
      .from("user_notifications")
      .select("id", { count: "exact", head: true })
      .eq("notification_id", inserted.id);

    return new Response(
      JSON.stringify({
        ok: true,
        notification: inserted,
        deliveredCount: deliveredCount || 0,
      }),
      { status: 201, headers: cors.headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Failed to publish notification." }),
      { status: 500, headers: cors.headers }
    );
  }
});
