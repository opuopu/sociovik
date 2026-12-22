import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { checkImportUrl, detectMime, downloadMedia, validateImportRequest } from "./media_import.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const pub = () => Promise.resolve(["93.184.216.34"]);
const ok = (bytes: Uint8Array, headers: Record<string, string> = {}) => () => Promise.resolve(new Response(bytes as unknown as BodyInit, { status: 200, headers }));

Deno.test("only https addresses on public hosts pass", () => {
  checkImportUrl("https://images.unsplash.com/photo-1?w=1080");
  for (const bad of ["http://example.com/a.png", "ftp://example.com/a.png", "https://localhost/a.png", "https://127.0.0.1/a.png",
    "https://169.254.169.254/latest", "https://[::1]/a.png", "https://user:pw@example.com/a.png", "https://example.com:8443/a.png", "nonsense"]) {
    assertThrows(() => checkImportUrl(bad), Error, undefined, bad);
  }
});

Deno.test("request validation: workspace, source, name, token host", () => {
  const base = { workspace_id: WS, source: "unsplash", url: "https://example.com/a.png" };
  assertEquals(validateImportRequest({ ...base, name: "  <b>x</b> " }).name, "bx/b");
  assertThrows(() => validateImportRequest({ ...base, workspace_id: "x" }));
  assertThrows(() => validateImportRequest({ ...base, source: "ftp" }));
  assertThrows(() => validateImportRequest({ ...base, bearer_token: "abc" }), Error, "cannot be imported");
  validateImportRequest({ ...base, source: "google_drive", url: "https://www.googleapis.com/drive/v3/files/1?alt=media", bearer_token: "abc" });
  assertEquals(validateImportRequest(base).name, "Imported file");
});

Deno.test("file type comes from the content", () => {
  assertEquals(detectMime(PNG), "image/png");
  assertEquals(detectMime(new TextEncoder().encode("<html>hi</html>")), null);
  assertEquals(detectMime(new TextEncoder().encode("<svg xmlns='x'/>")), null);
});

Deno.test("download accepts a real image and rejects wrong content", async () => {
  const r = await downloadMedia("https://example.com/a.png", { resolve: pub, fetcher: ok(PNG, { "content-type": "text/html" }) });
  assertEquals([r.mime, r.ext], ["image/png", "png"]);
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: pub, fetcher: ok(new TextEncoder().encode("<html>")) }), Error, "not a supported");
});

Deno.test("download refuses private DNS answers, big files and redirects to private hosts", async () => {
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: () => Promise.resolve(["10.0.0.5"]), fetcher: ok(PNG) }), Error, "cannot be used");
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: pub, fetcher: ok(PNG, { "content-length": "999999999" }) }), Error, "larger than");
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: pub, maxBytes: 4, fetcher: ok(PNG) }), Error, "larger than");
  const redirect = () => Promise.resolve(new Response(null, { status: 302, headers: { location: "https://169.254.169.254/x" } }));
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: pub, fetcher: redirect }), Error, "cannot be used");
  const toHttp = () => Promise.resolve(new Response(null, { status: 302, headers: { location: "http://example.com/x" } }));
  await assertRejects(() => downloadMedia("https://example.com/a.png", { resolve: pub, fetcher: toHttp }), Error, "https");
});

Deno.test("bearer token is sent only to googleapis.com, not after a redirect elsewhere", async () => {
  const seen: Array<string | null> = [];
  const fetcher = ((url: string, init: RequestInit) => {
    seen.push(new Headers(init.headers).get("authorization"));
    return Promise.resolve(url.includes("googleapis")
      ? new Response(null, { status: 302, headers: { location: "https://cdn.example.com/f.png" } })
      : new Response(PNG as unknown as BodyInit));
  }) as unknown as typeof fetch;
  const r = await downloadMedia("https://www.googleapis.com/drive/v3/files/1?alt=media", { resolve: pub, fetcher, bearerToken: "tok" });
  assert(r.mime === "image/png");
  assertEquals(seen, ["Bearer tok", null]);
});
