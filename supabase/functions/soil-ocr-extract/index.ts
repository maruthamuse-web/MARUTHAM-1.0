// Supabase Edge Function: soil-ocr-extract
// Server-side Soil Health Card extraction interface — never fabricates unreadable values.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildValidatedCorsHeaders } from "../_shared/cors.ts";

Deno.serve(async (req: Request) => {
  const cors = buildValidatedCorsHeaders(req, "POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: cors.allowed ? 200 : 403, headers: cors.headers });
  }
  if (!cors.allowed) {
    return new Response(JSON.stringify({ error: "Origin not permitted" }), { status: 403, headers: cors.headers });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Authentication required" }), {
        status: 401,
        headers: cors.headers,
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
    if (!supabaseUrl || !serviceRoleKey || !geminiApiKey) {
      return new Response(
        JSON.stringify({ error: "Required server secrets (SUPABASE_* / GEMINI_API_KEY) not configured." }),
        { status: 503, headers: cors.headers }
      );
    }

    const client = createClient(supabaseUrl, serviceRoleKey);
    const { data: userData, error: authErr } = await client.auth.getUser(authHeader.replace("Bearer ", ""));
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Invalid session token" }), {
        status: 401,
        headers: cors.headers,
      });
    }

    const { imageBase64, mimeType } = await req.json();
    if (!imageBase64 || !mimeType) {
      return new Response(JSON.stringify({ error: "imageBase64 and mimeType are required" }), {
        status: 400,
        headers: cors.headers,
      });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: "POST",
        signal: AbortSignal.timeout(25000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType, data: imageBase64 } },
                {
                  text: "Extract values from this Indian Soil Health Card image into JSON keys: nitrogenKgHa, phosphorusKgHa, potassiumKgHa, ph, organicCarbonPct, ecDsM, sulphurPpm, zincPpm, boronPpm, testDate, labName, unreadableFields. Set any missing or illegible value strictly to null. Do not guess.",
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );

    if (!geminiRes.ok) {
      return new Response(JSON.stringify({ error: "OCR service returned an error" }), {
        status: 502,
        headers: cors.headers,
      });
    }

    const payload = await geminiRes.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const extracted = JSON.parse(rawText);

    return new Response(JSON.stringify({ extracted, requiresFarmerVerification: true }), {
      status: 200,
      headers: cors.headers,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "OCR failed" }),
      { status: 500, headers: cors.headers }
    );
  }
});
