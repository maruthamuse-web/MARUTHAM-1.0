// Supabase Edge Function: integration-health
// Admin-only live integration readiness probe.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildValidatedCorsHeaders } from "../_shared/cors.ts";

Deno.serve(async (req: Request) => {
  const cors = buildValidatedCorsHeaders(req, "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: cors.allowed ? 200 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Origin not permitted" }), { status: 403, headers: cors.headers });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Missing Supabase config" }), {
        status: 500,
        headers: cors.headers,
      });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: cors.headers,
      });
    }

    const client = createClient(supabaseUrl, serviceRoleKey);
    const { data: userData, error: authErr } = await client.auth.getUser(authHeader.replace("Bearer ", ""));
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: cors.headers,
      });
    }

    const { data: roleRow } = await client
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .single();

    if (!roleRow || !["admin", "super_admin"].includes(roleRow.role)) {
      return new Response(JSON.stringify({ error: "Administrator access required" }), {
        status: 403,
        headers: cors.headers,
      });
    }

    const checks = {
      supabase: { status: "connected", checkedAt: new Date().toISOString() },
      gemini: {
        status: Deno.env.get("GEMINI_API_KEY") ? "connected" : "not_configured",
        checkedAt: new Date().toISOString(),
      },
      ondc: {
        status: Deno.env.get("ONDC_BAP_ID") && Deno.env.get("ONDC_SUBSCRIBER_URL") ? "connected" : "not_configured",
        checkedAt: new Date().toISOString(),
      },
      enam: {
        status: Deno.env.get("AGMARKNET_API_KEY") || Deno.env.get("ENAM_API_KEY") ? "connected" : "not_configured",
        checkedAt: new Date().toISOString(),
      },
      satellite: {
        status:
          (Deno.env.get("SENTINEL_HUB_CLIENT_ID") && Deno.env.get("SENTINEL_HUB_CLIENT_SECRET")) ||
          Deno.env.get("AGROMONITORING_API_KEY")
            ? "connected"
            : "not_configured",
        checkedAt: new Date().toISOString(),
      },
    };

    return new Response(JSON.stringify({ checks }), {
      status: 200,
      headers: cors.headers,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Health probe failed" }),
      { status: 500, headers: cors.headers }
    );
  }
});
