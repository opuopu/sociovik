// Receives the events of Facebook Pages, Instagram accounts and WhatsApp numbers from Meta (ADR-008, ADR-013): answers the
// verification request, checks the signature, stores the events and answers 200. Nothing else:
// social-inbox handles the stored events. Deployed with verify_jwt = false.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { splitWebhook, verifyMetaSignature } from "../_shared/inbox_events.ts";
import { splitWhatsApp } from "../_shared/inbox_whatsapp.ts";
import { constantTimeEqual } from "../_shared/publisher.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAX_BODY_BYTES = 5_000_000;

const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

/** The body as it was sent, or null when it is too large. */
async function readBody(req: Request): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  return body;
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const expected = Deno.env.get("META_WEBHOOK_VERIFY_TOKEN") ?? "";
    const ok = !!expected && q.get("hub.mode") === "subscribe" && await constantTimeEqual(q.get("hub.verify_token") ?? "", expected);
    const challenge = q.get("hub.challenge") ?? "";
    return ok && /^[\w-]{1,200}$/.test(challenge) ? text(challenge) : text("Forbidden", 403);
  }
  if (req.method !== "POST") return text("Method not allowed", 405);

  const secret = Deno.env.get("FACEBOOK_APP_SECRET") ?? "";
  if (!secret) {
    console.error("[meta-webhook] FACEBOOK_APP_SECRET is not configured");
    return text("Not configured", 500);
  }
  const body = await readBody(req);
  if (!body) return text("Too large", 413);
  if (!(await verifyMetaSignature(body, req.headers.get("x-hub-signature-256"), secret))) return text("Invalid signature", 401);

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return text("Invalid JSON", 400);
  }
  try {
    const events = [...await splitWebhook(parsed), ...splitWhatsApp(parsed)];
    if (events.length) {
      const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
      const { error } = await db.rpc("store_inbox_events", { p_events: events });
      if (error) throw new Error(error.message);
    }
    return text("OK");
  } catch (e) {
    // Not stored: Meta sends it again.
    console.error("[meta-webhook] could not store events:", e instanceof Error ? e.message : "unknown error");
    return text("Try again", 500);
  }
});
