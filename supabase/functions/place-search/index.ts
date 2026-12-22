// Place search for Compose (T-455): Instagram location and Facebook place tags.
// User JWT only. Body: { accountId, q }. The person must be allowed to post to the account.
// Uses the Pages Search API with the account's Meta token; returns only Pages that are places.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { decryptToken } from "../_shared/crypto.ts";
import { placesFromSearch } from "../_shared/post_options.ts";
import { redact } from "../_shared/publisher.ts";
import { decryptExtra, META_GRAPH_URL } from "../_shared/tokens.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const { data: rl } = await admin.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`,
      p_function_name: "place-search",
      p_max_requests: 30,
      p_window_seconds: 60,
    });
    if (rl && !rl.allowed) return json({ error: "Too many searches. Wait a minute and try again." }, 429);

    let body: { accountId?: unknown; q?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const accountId = typeof body.accountId === "string" && UUID_RE.test(body.accountId) ? body.accountId : "";
    const q = typeof body.q === "string" ? body.q.trim().slice(0, 100) : "";
    if (!accountId) return json({ error: "Choose an account" }, 400);
    if (q.length < 2) return json({ places: [] });

    // Same rule as posting (ADR-007): no answer means no.
    const { data: allowed, error: accessErr } = await admin.rpc("can_use_account", {
      p_user_id: user.id,
      p_account_id: accountId,
      p_action: "post",
    });
    if (accessErr || allowed !== true) return json({ error: "You cannot use this account" }, 403);

    const { data: account } = await admin.from("social_accounts")
      .select("id, platform, access_token_encrypted, extra_data, extra_data_encrypted, connection_status")
      .eq("id", accountId).maybeSingle();
    if (!account || !["facebook", "instagram"].includes(account.platform)) {
      return json({ error: "Place search works only for Facebook and Instagram accounts" }, 400);
    }
    if (account.connection_status && account.connection_status !== "connected") {
      return json({ error: "Reconnect this account first" }, 409);
    }

    // The Pages Search API takes a user token; the Page token is tried when that is missing or refused.
    const extra = { ...(account.extra_data ?? {}), ...(await decryptExtra(account.extra_data_encrypted)) };
    const tokens = [await decryptToken(account.access_token_encrypted ?? ""), String(extra.page_access_token ?? "")]
      .filter((t, i, all) => t && all.indexOf(t) === i);
    if (tokens.length === 0) return json({ error: "Reconnect this account first" }, 409);

    let lastError = "";
    for (const token of tokens) {
      const url = `${META_GRAPH_URL}/pages/search?q=${encodeURIComponent(q)}&fields=id,name,location&limit=25`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return json({ places: placesFromSearch(data) });
      lastError = String(data?.error?.message ?? `HTTP ${res.status}`);
    }
    return json({ error: redact(`Meta refused the place search: ${lastError}`) }, 502);
  } catch {
    return json({ error: "Place search failed. Try again." }, 500);
  }
});
