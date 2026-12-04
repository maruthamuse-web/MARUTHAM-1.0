// Supabase Edge Function: process-dataset
// Validates, parses, and queues uploaded datasets for downstream ML pipelines.
// Never pretends an AI model has been trained automatically on upload.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Server configuration missing" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: authErr } = await adminClient.auth.getUser(token);
    if (authErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: roleRow } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .single();

    if (!roleRow || !["admin", "super_admin"].includes(roleRow.role)) {
      return new Response(JSON.stringify({ error: "Administrator access required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { datasetId } = await req.json();
    if (!datasetId) {
      return new Response(JSON.stringify({ error: "datasetId is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: dataset, error: dsErr } = await adminClient
      .from("datasets")
      .select("*")
      .eq("id", datasetId)
      .single();

    if (dsErr || !dataset) {
      return new Response(JSON.stringify({ error: "Dataset not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: job } = await adminClient
      .from("dataset_processing_jobs")
      .insert({
        dataset_id: dataset.id,
        job_type: "ingest_and_validate",
        status: "running",
        started_at: new Date().toISOString(),
        created_by: userData.user.id,
      })
      .select()
      .single();

    const { data: fileBlob, error: downloadErr } = await adminClient.storage
      .from(dataset.storage_bucket)
      .download(dataset.storage_path);

    if (downloadErr || !fileBlob) {
      await adminClient
        .from("dataset_processing_jobs")
        .update({
          status: "failed",
          error_message: downloadErr?.message ?? "Failed to read file from storage",
          completed_at: new Date().toISOString(),
        })
        .eq("id", job.id);

      await adminClient
        .from("datasets")
        .update({ processing_status: "failed" })
        .eq("id", dataset.id);

      return new Response(JSON.stringify({ error: "Storage download failed" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let rowCount = 0;
    let detectedColumns: string[] = [];
    let previewRows: Record<string, unknown>[] = [];
    const ext = (dataset.file_type || "").toLowerCase();

    if (ext === "csv") {
      const text = await fileBlob.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length > 0) {
        detectedColumns = lines[0].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
        rowCount = Math.max(0, lines.length - 1);
        previewRows = lines.slice(1, 6).map((line) => {
          const vals = line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
          const obj: Record<string, unknown> = {};
          detectedColumns.forEach((col, i) => {
            obj[col] = vals[i] ?? "";
          });
          return obj;
        });
      }
    } else if (ext === "json") {
      const parsed = JSON.parse(await fileBlob.text());
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      rowCount = arr.length;
      if (arr.length > 0 && typeof arr[0] === "object" && arr[0] !== null) {
        detectedColumns = Object.keys(arr[0]);
      }
      previewRows = arr.slice(0, 5);
    } else {
      rowCount = 1;
      detectedColumns = ["binary_asset", "file_size_bytes"];
      previewRows = [{ binary_asset: dataset.file_name, file_size_bytes: dataset.file_size_bytes }];
    }

    await adminClient
      .from("datasets")
      .update({
        processing_status: "parsed_ready_for_ml",
        row_count: rowCount,
        schema_columns: detectedColumns,
        preview_rows: previewRows,
        updated_at: new Date().toISOString(),
      })
      .eq("id", dataset.id);

    await adminClient
      .from("dataset_processing_jobs")
      .update({
        status: "parsed_ready_for_ml",
        records_parsed: rowCount,
        detected_columns: detectedColumns,
        pipeline_notes:
          "Validated and indexed into MARUTHAM dataset catalog. Ready for authorized ML training pipeline (no model auto-retrained).",
        completed_at: new Date().toISOString(),
      })
      .eq("id", job.id);

    await adminClient.from("admin_activity_logs").insert({
      actor_id: userData.user.id,
      actor_email: userData.user.email ?? "",
      action: "dataset.processed",
      entity_type: "dataset",
      entity_id: dataset.id,
      details: { rowCount, detectedColumns },
    });

    return new Response(
      JSON.stringify({
        ok: true,
        datasetId: dataset.id,
        status: "parsed_ready_for_ml",
        rowCount,
        detectedColumns,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Processing failed" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
