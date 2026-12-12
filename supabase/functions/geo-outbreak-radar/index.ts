// Supabase Edge Function: geo-outbreak-radar
// Privacy-preserving 10 km geo-fenced pest & disease cluster query via PostGIS RPC.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildValidatedCorsHeaders } from "../_shared/cors.ts";

Deno.serve(async (req: Request) => {
  const cors = buildValidatedCorsHeaders(req, "GET, OPTIONS");
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: cors.allowed ? 200 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Origin not permitted" }), { status: 403, headers: cors.headers });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Supabase environment missing" }), {
        status: 500,
        headers: cors.headers,
      });
    }

    const url = new URL(req.url);
    const lat = Number(url.searchParams.get("lat"));
    const lon = Number(url.searchParams.get("lon"));
    const radiusMeters = Math.min(25000, Math.max(1000, Number(url.searchParams.get("radiusMeters")) || 10000));
    const daysBack = Math.min(90, Math.max(1, Number(url.searchParams.get("daysBack")) || 30));
    const crop = url.searchParams.get("crop") || null;

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return new Response(JSON.stringify({ error: "Valid lat and lon query params required" }), {
        status: 400,
        headers: cors.headers,
      });
    }

    const client = createClient(supabaseUrl, serviceRoleKey);
    const { data, error } = await client.rpc("get_anonymized_outbreak_clusters", {
      center_lat: lat,
      center_lon: lon,
      radius_meters: radiusMeters,
      days_back: daysBack,
      filter_crop: crop,
    });

    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: cors.headers,
      });
    }

    return new Response(JSON.stringify({ clusters: data ?? [], radiusKm: radiusMeters / 1000 }), {
      status: 200,
      headers: cors.headers,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Outbreak query failed" }),
      { status: 500, headers: cors.headers }
    );
  }
});
