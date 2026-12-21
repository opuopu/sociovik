import { assertEquals, assertFalse } from "jsr:@std/assert@1";
import { handleIdentity, type IdentityDeps, signEmail, type TokenUser } from "./identity.ts";

const user: TokenUser = { email: "ann@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { full_name: " Ann Lee " } };
const deps = (over: Partial<IdentityDeps> = {}): IdentityDeps => ({
  apiKey: "test-key",
  getUser: (token) => Promise.resolve(token === "good" ? user : null),
  ...over,
});
const post = (token?: string, body?: unknown) =>
  new Request("https://x.test/support-identity?email=other@example.com", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: body ? JSON.stringify(body) : undefined,
  });

Deno.test("signature is HMAC-SHA256 as hex (known test vector)", async () => {
  assertEquals(
    await signEmail("The quick brown fox jumps over the lazy dog", "key"),
    "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
  );
});

Deno.test("signs the email of the token and ignores the request", async () => {
  const res = await handleIdentity(post("good", { email: "other@example.com", userId: "x", name: "Other" }), deps());
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Cache-Control"), "no-store");
  assertEquals(await res.json(), { email: "ann@example.com", hash: await signEmail("ann@example.com", "test-key"), name: "Ann Lee" });
});

Deno.test("no token or a wrong token gets nothing", async () => {
  for (const token of [undefined, "bad"]) {
    const res = await handleIdentity(post(token), deps());
    assertEquals(res.status, 401);
    assertFalse("hash" in await res.json());
  }
});

Deno.test("an email that is not confirmed is not signed", async () => {
  const res = await handleIdentity(post("good"), deps({ getUser: () => Promise.resolve({ ...user, email_confirmed_at: null }) }));
  assertEquals(res.status, 403);
  assertFalse("hash" in await res.json());
});

Deno.test("missing key: clear answer, no signature", async () => {
  for (const apiKey of [undefined, "", "  "]) {
    const res = await handleIdentity(post("good"), deps({ apiKey }));
    assertEquals(res.status, 503);
    assertEquals(await res.json(), { error: "Support chat is not set up" });
  }
});

Deno.test("an unexpected error shows no details; GET is refused", async () => {
  const res = await handleIdentity(post("good"), deps({ getUser: () => Promise.reject(new Error("secret detail")) }));
  assertEquals(res.status, 500);
  assertFalse((await res.text()).includes("secret detail"));
  assertEquals((await handleIdentity(new Request("https://x.test/"), deps())).status, 405);
});
