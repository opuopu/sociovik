import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, X-Signature, X-Timestamp",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// ── Trusted domains for n8n webhook URLs (SSRF prevention) ────
const TRUSTED_N8N_DOMAINS = [
  "n8n.io",
  "n8n.cloud",
  "webhook.n8n.io",
  "api.n8n.io",
];

// ── Validate n8n webhook URL (SSRF prevention) ─────────────────
function isValidN8nWebhookUrl(urlStr: string): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    // Must be HTTPS
    if (parsed.protocol !== "https:") return false;
    // Must be a trusted domain or a subdomain of a trusted domain
    const hostname = parsed.hostname;
    return TRUSTED_N8N_DOMAINS.some((domain) =>
      hostname === domain || hostname.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

// ── Rate limiting helper ──────────────────────────────────────
async function checkRateLimit(supabase: any, identifier: string, fnName: string, max: number = 20, window: number = 60): Promise<boolean> {
  const { data } = await supabase.rpc("check_rate_limit", {
    p_identifier: identifier,
    p_function_name: fnName,
    p_max_requests: max,
    p_window_seconds: window,
  });
  return data?.allowed ?? true;
}

// ── Get client IP ─────────────────────────────────────────────
function getClientIP(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
         req.headers.get("x-real-ip") ??
         "unknown";
}

// ── HMAC secret for n8n callback verification ──────────────────
// The N8N_WEBHOOK_SECRET must be set as an edge function secret.
// n8n must use the same secret to sign callback payloads.
const N8N_WEBHOOK_SECRET = Deno.env.get("N8N_WEBHOOK_SECRET") ?? "";

// Maximum allowed clock skew for timestamp validation (5 minutes)
const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

// ── HMAC SHA256 verification ───────────────────────────────────
async function verifyHmacSignature(
  body: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
): Promise<{ valid: boolean; error?: string; status?: number }> {
  if (!N8N_WEBHOOK_SECRET) {
    return { valid: false, error: "N8N_WEBHOOK_SECRET not configured", status: 500 };
  }
  if (!signatureHeader || !timestampHeader) {
    return { valid: false, error: "Missing X-Signature or X-Timestamp header", status: 401 };
  }

  // Validate timestamp to prevent replay attacks
  const timestamp = parseInt(timestampHeader, 10);
  if (isNaN(timestamp)) {
    return { valid: false, error: "Invalid timestamp format", status: 400 };
  }
  const now = Date.now();
  if (Math.abs(now - timestamp) > MAX_TIMESTAMP_SKEW_MS) {
    return { valid: false, error: "Timestamp outside allowed window", status: 401 };
  }

  // Compute expected HMAC: HMAC-SHA256(secret, timestamp + "." + body)
  const signedPayload = `${timestamp}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(N8N_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signedPayload));
  const expectedSig = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Constant-time comparison
  if (expectedSig.length !== signatureHeader.length) {
    return { valid: false, error: "Invalid signature", status: 401 };
  }
  let diff = 0;
  for (let i = 0; i < expectedSig.length; i++) {
    diff |= expectedSig.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  }
  if (diff !== 0) {
    return { valid: false, error: "Invalid signature", status: 401 };
  }

  return { valid: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/n8n-webhook\/?/, "");

    // ── POST /trigger — trigger n8n workflow for a post ──────
    if (req.method === "POST" && path === "trigger") {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      }

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      }).auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      }

      const body = await req.json();
      const { postId, platform, accountId, webhookUrl } = body;

      if (!postId || !platform) {
        return new Response(JSON.stringify({ error: "postId and platform required" }), { status: 400, headers: corsHeaders });
      }

      // Load post details
      const { data: post } = await db
        .from("publishing_posts")
        .select("*")
        .eq("id", postId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!post) {
        return new Response(JSON.stringify({ error: "Post not found" }), { status: 404, headers: corsHeaders });
      }

      // Load social account
      const { data: account } = await db
        .from("social_accounts")
        .select("account_username, account_display_name, platform, followers_count")
        .eq("id", accountId)
        .eq("user_id", user.id)
        .maybeSingle();

      // Get n8n webhook URL — from user profile or body
      let targetWebhook = webhookUrl;
      if (!targetWebhook) {
        const { data: profile } = await db
          .from("users_profile")
          .select("n8n_webhook_url")
          .eq("id", user.id)
          .maybeSingle();
        targetWebhook = profile?.n8n_webhook_url;
      }

      if (!targetWebhook) {
        return new Response(JSON.stringify({ error: "No n8n webhook URL configured" }), { status: 400, headers: corsHeaders });
      }

      // ── Validate webhook URL (SSRF prevention) ──────────────
      if (!isValidN8nWebhookUrl(targetWebhook)) {
        return new Response(JSON.stringify({ error: "Webhook URL must be a trusted n8n domain (https://*.n8n.io or https://*.n8n.cloud)" }), { status: 400, headers: corsHeaders });
      }

      // ── Rate limiting ────────────────────────────────────────
      const clientIP = getClientIP(req);
      const allowed = await checkRateLimit(db, `user:${user.id}`, "n8n-webhook", 20, 60);
      if (!allowed) return new Response(JSON.stringify({ error: "Rate limit exceeded" }), { status: 429, headers: corsHeaders });

      const payload = {
        event: "publish_post",
        postId,
        platform,
        content: post.content,
        mediaUrls: post.media_urls ?? [],
        linkUrl: post.link_url ?? "",
        hashtags: post.hashtags ?? [],
        scheduledAt: post.scheduled_at,
        account: account ?? null,
        userId: user.id,
        timestamp: new Date().toISOString(),
      };

      const start = Date.now();
      const n8nRes = await fetch(targetWebhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const latency = Date.now() - start;
      const n8nData = await n8nRes.json().catch(() => ({}));
      const executionId = n8nData?.executionId ?? n8nData?.data?.id ?? "";

      // Log the trigger
      await db.from("publishing_logs").insert({
        user_id: user.id,
        post_id: postId,
        social_account_id: accountId ?? null,
        platform,
        status: n8nRes.ok ? "triggered" : "failed",
        request_payload: payload,
        response_payload: n8nData,
        n8n_triggered: true,
        n8n_execution_id: executionId,
        latency_ms: latency,
      });

      if (!n8nRes.ok) {
        return new Response(JSON.stringify({ error: "n8n webhook failed", details: n8nData }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true, executionId, latency }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── POST /callback — n8n posts back results (HMAC verified) ─
    if (req.method === "POST" && path === "callback") {
      const rawBody = await req.text();

      const signatureHeader = req.headers.get("X-Signature");
      const timestampHeader = req.headers.get("X-Timestamp");

      const verification = await verifyHmacSignature(rawBody, signatureHeader, timestampHeader);
      if (!verification.valid) {
        return new Response(
          JSON.stringify({ error: verification.error }),
          { status: verification.status ?? 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const body = JSON.parse(rawBody);
      const { postId, status, externalPostId, permalink, errorMessage } = body;

      if (!postId) {
        return new Response(JSON.stringify({ error: "postId required" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

      const updateData: any = {
        status: status === "published" ? "published" : status === "failed" ? "failed" : "queued",
        error_message: errorMessage ?? "",
      };
      if (status === "published") {
        updateData.published_at = new Date().toISOString();
        updateData.external_post_id = externalPostId ?? "";
        updateData.external_permalink = permalink ?? "";
      }

      await db.from("publishing_posts").update(updateData).eq("id", postId);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── GET /status/:postId — check post status ───────────────
    if (req.method === "GET" && path.startsWith("status/")) {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      }

      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      }).auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      }

      const postId = path.replace("status/", "");
      const { data: post } = await db
        .from("publishing_posts")
        .select("id, status, published_at, external_permalink, error_message, retry_count")
        .eq("id", postId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (!post) {
        return new Response(JSON.stringify({ error: "Post not found" }), { status: 404, headers: corsHeaders });
      }

      return new Response(JSON.stringify(post), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
