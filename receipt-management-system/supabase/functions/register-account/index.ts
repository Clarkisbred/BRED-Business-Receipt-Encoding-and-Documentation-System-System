import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { passwordValidationError } from "../_shared/password.ts";
import { trustedClientIp } from "../_shared/trusted_client_ip.ts";

type Registration = {
  full_name: string;
  email: string;
  password: string;
  role: "admin" | "encoder";
  company_id?: string;
  company_name?: string;
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function parseRegistration(value: unknown): Registration {
  if (!value || typeof value !== "object") {
    throw new HttpError(400, "A valid JSON request body is required.");
  }
  const body = value as Record<string, unknown>;
  if (typeof body.full_name !== "string" || !body.full_name.trim()) {
    throw new HttpError(400, "Full name is required.");
  }
  if (body.full_name.trim().length > 200) throw new HttpError(400, "Full name is too long.");
  if (typeof body.email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email.trim())
    || body.email.trim().length > 254) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  if (typeof body.password !== "string") {
    throw new HttpError(400, "Password must be between 8 and 128 characters.");
  }
  const passwordError = passwordValidationError(body.password);
  if (passwordError) throw new HttpError(400, passwordError);
  const role = body.role === undefined ? "encoder" : body.role;
  if (role !== "admin" && role !== "encoder") {
    throw new HttpError(400, "Choose Encoder or Admin registration.");
  }
  const registration: Registration = {
    full_name: body.full_name.trim(),
    email: body.email.trim().toLowerCase(),
    password: body.password,
    role,
  };
  if (role === "admin") {
    if (typeof body.company_name !== "string" || !body.company_name.trim()
      || body.company_name.trim().length > 200) {
      throw new HttpError(400, "Enter a company name (up to 200 characters).");
    }
    registration.company_name = body.company_name.trim();
  } else {
    if (typeof body.company_id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.company_id)) {
      throw new HttpError(400, "Choose an available company.");
    }
    registration.company_id = body.company_id;
  }
  return registration;
}

async function hashRateLimitKey(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function consumeRegistrationRateLimit(
  service: SupabaseClient,
  value: string,
  maxRequests: number,
  secret: string,
): Promise<boolean> {
  const { data, error } = await service.rpc("consume_edge_function_rate_limit", {
    p_key_hash: await hashRateLimitKey(value, secret),
    p_max_requests: maxRequests,
    p_window_seconds: 3600,
  });
  if (error) {
    console.error("Registration rate limiting failed:", error);
    throw new HttpError(503, "Registration is temporarily unavailable.");
  }
  return data === true;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new HttpError(500, "Server configuration is incomplete.");
    const service = createClient(url, serviceKey);

    if (request.method === "GET" && new URL(request.url).searchParams.get("mode") === "companies") {
      const { data, error } = await service.from("companies")
        .select("id,name")
        .eq("is_active", true)
        .order("name", { ascending: true });
      if (error) {
        console.error("Could not load active companies:", error);
        throw new HttpError(500, "Available companies could not be loaded.");
      }
      return json(data ?? []);
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    let registration: Registration;
    try {
      registration = parseRegistration(await request.json());
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "A valid JSON request body is required.");
    }

    const clientIp = trustedClientIp(
      request.headers,
      Deno.env.get("TRUSTED_PROXY_IPS"),
    );
    if (clientIp
      && !await consumeRegistrationRateLimit(service, `ip:${clientIp}`, 10, serviceKey)) {
      throw new HttpError(429, "Too many registration attempts. Please wait and try again.");
    }
    if (!await consumeRegistrationRateLimit(service, `email:${registration.email}`, 3, serviceKey)) {
      throw new HttpError(429, "Too many registration attempts for this email.");
    }

    const { data: created, error: createError } = await service.auth.admin.createUser({
      email: registration.email,
      password: registration.password,
      email_confirm: true,
    });
    if (createError) {
      const createMessage = createError.message.toLowerCase();
      if (createError.status === 422 || createMessage.includes("already registered")
        || createMessage.includes("already exists") || createMessage.includes("duplicate")) {
        throw new HttpError(409, "An account with that email already exists.");
      }
      console.error("Failed to create registration auth user:", createError);
      throw new HttpError(400, "Supabase Auth could not create the account.");
    }
    if (!created.user) throw new HttpError(500, "Supabase Auth did not return the created account.");

    const { error: profileError } = registration.role === "admin"
      ? await service.rpc("register_company_admin_profile", {
        p_id: created.user.id,
        p_full_name: registration.full_name,
        p_email: registration.email,
        p_company_name: registration.company_name,
      })
      : await service.rpc("register_account_profile", {
        p_id: created.user.id,
        p_full_name: registration.full_name,
        p_email: registration.email,
        p_company_id: registration.company_id,
      });
    if (profileError) {
      console.error("Failed to create pending account profile:", profileError);
      const { error: rollbackError } = await service.auth.admin.deleteUser(created.user.id);
      if (rollbackError) {
        console.error("Failed to roll back registration auth user:", rollbackError);
        throw new HttpError(500, "Registration could not be completed and account cleanup failed. Contact an administrator.");
      }
      if (profileError.code === "23505" || /duplicate key/i.test(profileError.message)) {
        throw new HttpError(409, "An account with that email already exists.");
      }
      throw new HttpError(500, "Could not save your registration. Please try again.");
    }

    return json({
      message: registration.role === "admin"
        ? "Your company and administrator account are ready. You can now sign in."
        : "Your registration has been submitted successfully. Please wait for an administrator to approve your account.",
    }, 201);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("Unhandled register-account error:", error);
    return json({ error: "Registration could not be submitted due to a server error." }, 500);
  }
});
