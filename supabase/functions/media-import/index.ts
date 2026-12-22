// Copies a file from Unsplash, Google Drive, Dropbox or Canva into our storage and the
// workspace media library. POST { workspace_id, url, source, name?, bearer_token? } with a user session.
// https only, public hosts only (same guard as rss-fetch), 50 MB, JPEG/PNG/WebP/GIF/MP4/MOV by content.
// Deployed with verify_jwt = false; the session is checked in code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { FeedError } from "../_shared/rss.ts";
import { downloadMedia, validateImportRequest } from "../_shared/media_import.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const BUCKET = "post-media";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return json({ error: "Unauthorized" }, 401);
    const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Bad request" }, 400);

    let request;
    try {
      request = validateImportRequest(body as Record<string, unknown>);
    } catch (e) {
      if (e instanceof FeedError) return json({ error: e.message }, 400);
      throw e;
    }
    // Rights come from the database as this user; the insert below is checked by row security too.
    const { data: member } = await asUser.rpc("is_workspace_member", { workspace_uuid: request.workspaceId });
    if (!member) return json({ error: "You cannot add media to this workspace." }, 403);

    const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const { data: rate } = await db.rpc("check_rate_limit", {
      p_identifier: `user:${user.id}`, p_function_name: "media-import", p_max_requests: 30, p_window_seconds: 60,
    });
    if (rate && !rate.allowed) return json({ error: "Too many imports. Wait a minute." }, 429);

    let file;
    try {
      file = await downloadMedia(request.url.href, { bearerToken: request.bearerToken });
    } catch (e) {
      if (e instanceof FeedError) return json({ error: e.message }, 422);
      throw e;
    }
    const path = `${user.id}/${crypto.randomUUID()}.${file.ext}`;
    const { error: upErr } = await db.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.mime, upsert: false });
    if (upErr) throw new Error(upErr.message);

    const { data, error } = await asUser.from("media_library").insert({
      workspace_id: request.workspaceId,
      name: request.name,
      file_url: db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl,
      file_type: file.mime.startsWith("video/") ? "video" : "image",
      mime_type: file.mime,
      file_size_bytes: file.bytes.byteLength,
      uploaded_by: user.id,
    }).select("id, name, file_url").single();
    if (error || !data) {
      await db.storage.from(BUCKET).remove([path]); // no file left that nobody can see
      return json({ error: "The file could not be saved to the library." }, 500);
    }
    return json(data);
  } catch (e) {
    console.error("[media-import]", e instanceof Error ? e.message : "unknown error");
    return json({ error: "Something went wrong. Try again." }, 500);
  }
});
