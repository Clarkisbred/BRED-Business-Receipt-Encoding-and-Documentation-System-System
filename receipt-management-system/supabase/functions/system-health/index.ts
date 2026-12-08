import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function json(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (request.method !== "GET") {
    return json({ status: "method_not_allowed" }, 405);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.error(JSON.stringify({
      event: "health_check_configuration_error",
      timestamp: new Date().toISOString(),
      missing_configuration: "supabase_environment",
    }));
    return json({ status: "degraded" }, 503);
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const [{ error: databaseError }, { error: storageError }] = await Promise.all([
      service.from("companies").select("id").limit(1),
      service.storage.listBuckets(),
    ]);
    if (databaseError || storageError) {
      console.error(JSON.stringify({
        event: "health_check_dependency_error",
        timestamp: new Date().toISOString(),
        database_available: !databaseError,
        storage_available: !storageError,
      }));
      return json({ status: "degraded" }, 503);
    }
    return json({ status: "ok" });
  } catch (error) {
    console.error(JSON.stringify({
      event: "health_check_exception",
      timestamp: new Date().toISOString(),
      category: "supabase_health",
    }));
    return json({ status: "degraded" }, 503);
  }
});
