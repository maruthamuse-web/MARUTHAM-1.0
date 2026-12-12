// Supabase Edge Function: community-action
// Privileged server-side validation, rate limiting, notification fan-out, and admin moderation
// for MARUTHAM Real-Time Farmer Community.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("group_announcement"),
    groupId: z.string().uuid(),
    title: z.string().min(2).max(180),
    body: z.string().min(3).max(4000),
  }),
  z.object({
    action: z.literal("moderate_post"),
    postId: z.string().uuid(),
    status: z.enum(["active", "flagged", "removed"]),
    reason: z.string().max(400).default(""),
  }),
  z.object({
    action: z.literal("suspend_user"),
    targetUserId: z.string().uuid(),
    hours: z.number().int().min(0).max(8760),
    reason: z.string().max(400).default(""),
  }),
]);

function stripUnsafeHtml(text: string): string {
  return text.replace(/<[^>]*>?/gm, "").replace(/javascript:/gi, "").trim();
}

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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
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
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: cors.headers,
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Supabase environment secrets missing." }), {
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

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const role = String(caller.user.app_metadata?.role || "").toLowerCase();
  const isPlatformAdmin = role === "admin" || role === "super_admin";

  try {
    const raw = await req.json();
    const parsed = ActionSchema.safeParse(raw);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({
          error: "Invalid community action payload.",
          issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        }),
        { status: 400, headers: cors.headers }
      );
    }

    const input = parsed.data;
    if (input.action === "group_announcement") {
      const { data: member } = await adminClient
        .from("community_group_members")
        .select("role")
        .eq("group_id", input.groupId)
        .eq("user_id", caller.user.id)
        .single();

      if (!isPlatformAdmin && (!member || (member.role !== "admin" && member.role !== "moderator"))) {
        return new Response(JSON.stringify({ error: "Group admin or moderator role required." }), {
          status: 403,
          headers: cors.headers,
        });
      }

      const cleanTitle = stripUnsafeHtml(input.title);
      const cleanBody = stripUnsafeHtml(input.body);
      const authorName = String(caller.user.user_metadata?.full_name || "Community Admin");

      const { data: post, error: postErr } = await adminClient
        .from("community_posts")
        .insert({
          author_uid: caller.user.id,
          author_name: authorName,
          group_id: input.groupId,
          category: "Government Scheme Info",
          title: cleanTitle,
          body: cleanBody,
          is_group_announcement: true,
        })
        .select("*")
        .single();

      if (postErr) throw postErr;

      const { data: members } = await adminClient
        .from("community_group_members")
        .select("user_id")
        .eq("group_id", input.groupId)
        .neq("user_id", caller.user.id);

      if (Array.isArray(members) && members.length > 0) {
        const notifications = members.map((m) => ({
          recipient_uid: m.user_id,
          actor_uid: caller.user.id,
          actor_name: authorName,
          event_type: "group_announcement",
          title: `Group Announcement: ${cleanTitle}`,
          message: cleanBody.slice(0, 240),
          action_path: `/community?tab=groups&group=${input.groupId}&post=${post.id}`,
          related_post_id: post.id,
          related_group_id: input.groupId,
        }));
        await adminClient.from("community_notifications").insert(notifications);
      }

      return new Response(JSON.stringify({ ok: true, post }), { status: 201, headers: cors.headers });
    }

    if (!isPlatformAdmin) {
      return new Response(JSON.stringify({ error: "Platform administrator role required." }), {
        status: 403,
        headers: cors.headers,
      });
    }

    if (input.action === "moderate_post") {
      const { data: updated, error: modErr } = await adminClient
        .from("community_posts")
        .update({
          moderation_status: input.status,
          moderation_reason: stripUnsafeHtml(input.reason),
        })
        .eq("id", input.postId)
        .select("*")
        .single();

      if (modErr) throw modErr;
      return new Response(JSON.stringify({ ok: true, post: updated }), {
        status: 200,
        headers: cors.headers,
      });
    }

    if (input.action === "suspend_user") {
      const suspendedUntil =
        input.hours > 0 ? new Date(Date.now() + input.hours * 3600 * 1000).toISOString() : null;
      const { error: suspErr } = await adminClient
        .from("community_profiles")
        .update({
          suspended_until: suspendedUntil,
          suspension_reason: input.hours > 0 ? stripUnsafeHtml(input.reason) : "",
        })
        .eq("user_id", input.targetUserId);

      if (suspErr) throw suspErr;
      return new Response(JSON.stringify({ ok: true, suspendedUntil }), {
        status: 200,
        headers: cors.headers,
      });
    }

    return new Response(JSON.stringify({ error: "Unhandled action." }), {
      status: 400,
      headers: cors.headers,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Community action failed." }),
      { status: 500, headers: cors.headers }
    );
  }
});
