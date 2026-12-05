import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type CleanupCandidate = { name: string };
type CleanupStart = {
  run_id: string;
  dry_run: boolean;
  candidate_count: number;
  deleted_count: number;
  skipped_count: number;
  status: string;
  candidates?: CleanupCandidate[] | string[];
  failure_code?: string;
};

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, { status });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration is incomplete." }, 500);
  if (request.headers.get("Authorization") !== `Bearer ${serviceKey}`) {
    return json({ error: "Service authorization required." }, 401);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ error: "A JSON object is required." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "A valid JSON request body is required." }, 400);
  }

  const dryRun = body.dry_run ?? true;
  const graceDays = body.grace_days ?? 30;
  const batchLimit = body.batch_limit ?? 100;
  if (typeof dryRun !== "boolean"
    || !Number.isInteger(graceDays) || (graceDays as number) < 30 || (graceDays as number) > 3650
    || !Number.isInteger(batchLimit) || (batchLimit as number) < 1 || (batchLimit as number) > 100) {
    return json({ error: "Use dry_run, grace_days (30-3650), and batch_limit (1-100)." }, 400);
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: started, error: startError } = await service.rpc(
    "begin_receipt_storage_cleanup",
    {
      p_grace_days: graceDays,
      p_batch_limit: batchLimit,
      p_dry_run: dryRun,
    },
  );
  if (startError || !started) {
    console.error("Could not start receipt Storage cleanup.");
    return json({ error: "Cleanup could not be started." }, 500);
  }

  const summary = started as CleanupStart;
  if (dryRun || summary.status === "failed" || !summary.candidates?.length) {
    return json({
      run_id: summary.run_id,
      dry_run: dryRun,
      status: summary.status,
      candidate_count: summary.candidate_count,
      deleted_count: summary.deleted_count,
      skipped_count: summary.skipped_count,
      ...(summary.failure_code ? { failure_code: summary.failure_code } : {}),
    });
  }

  const candidates = summary.candidates.map((candidate) =>
    typeof candidate === "string" ? candidate : candidate.name
  );
  const deletedPaths: string[] = [];
  const skippedPaths: string[] = [];

  for (const objectName of candidates) {
    try {
      const { data: mayDelete, error: recheckError } = await service.rpc(
        "recheck_receipt_storage_cleanup_candidate",
        { p_run_id: summary.run_id, p_object_name: objectName },
      );
      if (recheckError || mayDelete !== true) {
        skippedPaths.push(objectName);
        continue;
      }

      const { error: removeError } = await service.storage.from("receipts").remove([objectName]);
      if (removeError) {
        skippedPaths.push(objectName);
        try {
          const { error: auditError } = await service.rpc("record_receipt_storage_cleanup_result", {
            p_run_id: summary.run_id,
            p_object_name: objectName,
            p_deleted: false,
          });
          if (auditError) console.error("Could not record a skipped receipt object.");
        } catch {
          console.error("Could not record a skipped receipt object.");
        }
      } else {
        deletedPaths.push(objectName);
        try {
          const { error: auditError } = await service.rpc("record_receipt_storage_cleanup_result", {
            p_run_id: summary.run_id,
            p_object_name: objectName,
            p_deleted: true,
          });
          if (auditError) console.error("Could not record a deleted receipt object.");
        } catch {
          console.error("Could not record a deleted receipt object.");
        }
      }
    } catch {
      skippedPaths.push(objectName);
    }
  }

  const { data: finished, error: finishError } = await service.rpc(
    "finish_receipt_storage_cleanup",
    {
      p_run_id: summary.run_id,
      p_deleted_paths: deletedPaths,
      p_skipped_paths: skippedPaths,
    },
  );
  if (finishError || !finished) {
    console.error("Could not finalize receipt Storage cleanup.");
    return json({
      error: "Storage cleanup ran but its audit record could not be finalized.",
      run_id: summary.run_id,
    }, 500);
  }

  return json(finished as Record<string, unknown>);
});
