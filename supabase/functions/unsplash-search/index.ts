// Unsplash proxy so the access key stays on the server (secret UNSPLASH_ACCESS_KEY).
//   { action: "search", query, page? }   -> photos with credit lines
//   { action: "download", download_location } -> pings Unsplash's download endpoint (required when a photo is used)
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
const UTM = "utm_source=sociovik&utm_medium=referral";

interface Photo {
  urls: { regular: string; small: string };
  id: string; alt_description: string | null; width: number; height: number;
  links: { html: string; download_location: string };
  user: { name: string; links: { html: string } };
}

/** Only Unsplash's own API address may be called, whatever the browser sends. */
export function isDownloadLocation(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === "api.unsplash.com" && /^\/photos\/[\w-]+\/download$/.test(u.pathname) && !u.username && !u.port;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const key = Deno.env.get("UNSPLASH_ACCESS_KEY");
    if (!key) return json({ error: "Unsplash is not set up." }, 503);
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const { data: { user } } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } } }).auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: rate } = await db.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`, p_function_name: "unsplash-search", p_max_requests: 30, p_window_seconds: 60,
    });
    if (rate && !rate.allowed) return json({ error: "Too many searches. Wait a minute." }, 429);

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const headers = { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" };
    if (body?.action === "download") {
      if (typeof body.download_location !== "string" || !isDownloadLocation(body.download_location)) return json({ error: "Bad request" }, 400);
      await fetch(body.download_location, { headers }).then((r) => r.body?.cancel()).catch(() => {});
      return json({ ok: true });
    }
    if (body?.action === "search") {
      const query = String(body.query ?? "").trim().slice(0, 100);
      if (!query) return json({ error: "Enter a search word." }, 400);
      const page = Math.min(50, Math.max(1, Math.floor(Number(body.page) || 1)));
      const res = await fetch(`https://api.unsplash.com/search/photos?${new URLSearchParams({ query, page: String(page), per_page: "24" })}`, { headers });
      if (res.status === 403 || res.status === 429) return json({ error: "Unsplash is busy. Try again in an hour." }, 429);
      if (!res.ok) return json({ error: "Unsplash could not be reached." }, 502);
      const data = await res.json() as { results: Photo[]; total_pages: number };
      return json({
        total_pages: data.total_pages,
        photos: data.results.map((p) => ({
          id: p.id, alt: p.alt_description ?? "", width: p.width, height: p.height,
          thumb_url: p.urls.small, image_url: p.urls.regular,
          download_location: p.links.download_location,
          photo_url: `${p.links.html}?${UTM}`,
          author_name: p.user.name, author_url: `${p.user.links.html}?${UTM}`,
        })),
      });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("[unsplash-search]", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
