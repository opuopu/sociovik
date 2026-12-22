// "Design in Canva" (Canva Connect API) - OAuth skeleton. Secrets: CANVA_CLIENT_ID, CANVA_CLIENT_SECRET,
// CANVA_REDIRECT_URI (e.g. https://app.sociovik.com/canva/callback, must match the Canva integration exactly).
// POST with a user session:
//   { action: "start", code_challenge, state }      -> { url }  (PKCE S256, opens in a popup)
//   { action: "exchange", code, code_verifier }     -> { access_token, expires_in }
//   { action: "create_design", access_token, title, width, height } -> { design_id, edit_url }
//   { action: "export", access_token, design_id, format } -> { urls: string[] }  (then sent to media-import)
// The access token is held by the browser tab only (no refresh token is kept yet); see README.md.
// Deployed with verify_jwt = false; the session is checked in code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const API = "https://api.canva.com/rest/v1";
const SCOPES = "design:content:read design:content:write design:meta:read";
const FORMATS = ["png", "jpg", "mp4"];
const B64URL = /^[A-Za-z0-9_-]{43,128}$/;

async function canva(path: string, token: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const clientId = Deno.env.get("CANVA_CLIENT_ID");
    const secret = Deno.env.get("CANVA_CLIENT_SECRET");
    const redirect = Deno.env.get("CANVA_REDIRECT_URI");
    if (!clientId || !secret || !redirect) return json({ error: "Canva is not set up." }, 503);
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json({ error: "Unauthorized" }, 401);
    const { data: { user } } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } } }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return json({ error: "Bad request" }, 400);

    if (body.action === "start") {
      if (typeof body.code_challenge !== "string" || !B64URL.test(body.code_challenge) || typeof body.state !== "string" || body.state.length < 16 || body.state.length > 200) return json({ error: "Bad request" }, 400);
      const q = new URLSearchParams({
        code_challenge: body.code_challenge, code_challenge_method: "s256", scope: SCOPES,
        response_type: "code", client_id: clientId, state: body.state, redirect_uri: redirect,
      });
      return json({ url: `https://www.canva.com/api/oauth/authorize?${q}` });
    }
    if (body.action === "exchange") {
      if (typeof body.code !== "string" || typeof body.code_verifier !== "string" || !B64URL.test(body.code_verifier)) return json({ error: "Bad request" }, 400);
      const res = await fetch(`${API}/oauth/token`, {
        method: "POST",
        headers: { Authorization: `Basic ${btoa(`${clientId}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: body.code, code_verifier: body.code_verifier, redirect_uri: redirect }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) return json({ error: "Canva did not accept the sign-in. Try again." }, 400);
      return json({ access_token: data.access_token, expires_in: Number(data.expires_in) || 14400 });
    }

    const token = typeof body.access_token === "string" ? body.access_token : "";
    if (!token || token.length > 4096) return json({ error: "Connect Canva first." }, 401);
    if (body.action === "create_design") {
      const title = String(body.title ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 255) || "SocioVik design";
      const w = Math.round(Number(body.width)); const h = Math.round(Number(body.height));
      if (!(w >= 40 && w <= 8000 && h >= 40 && h <= 8000)) return json({ error: "Bad size" }, 400);
      const r = await canva("/designs", token, { method: "POST", body: JSON.stringify({ design_type: { type: "custom", width: w, height: h }, title }) });
      if (r.status === 401) return json({ error: "Connect Canva again." }, 401);
      if (!r.ok || !r.data?.design?.urls?.edit_url) return json({ error: "Canva could not create the design." }, 502);
      return json({ design_id: r.data.design.id, edit_url: r.data.design.urls.edit_url });
    }
    if (body.action === "export") {
      const format = String(body.format ?? "png");
      if (!FORMATS.includes(format) || typeof body.design_id !== "string" || !/^[\w-]{5,64}$/.test(body.design_id)) return json({ error: "Bad request" }, 400);
      const start = await canva("/exports", token, { method: "POST", body: JSON.stringify({ design_id: body.design_id, format: { type: format } }) });
      if (start.status === 401) return json({ error: "Connect Canva again." }, 401);
      const id = start.data?.job?.id;
      if (!start.ok || !id) return json({ error: "Canva could not start the export." }, 502);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const job = await canva(`/exports/${encodeURIComponent(id)}`, token);
        const status = job.data?.job?.status;
        if (status === "success") return json({ urls: (job.data.job.urls ?? []).filter((u: unknown) => typeof u === "string") });
        if (status === "failed" || !job.ok) return json({ error: "Canva could not export the design." }, 502);
      }
      return json({ error: "The export is taking too long. Try again." }, 504);
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("[canva-auth]", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
