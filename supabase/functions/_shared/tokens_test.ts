import { assert, assertEquals, assertFalse, assertRejects } from "jsr:@std/assert@1";
import {
  expiresAtFromSeconds,
  getValidAccessToken,
  needsRefresh,
  ReconnectRequiredError,
  refreshStrategy,
  type SocialAccountRow,
} from "./tokens.ts";
import { encryptToken } from "./crypto.ts";

const now = new Date("2026-12-09T12:00:00.000Z");
const plus = (ms: number) => new Date(now.getTime() + ms).toISOString();

Deno.test("needsRefresh: null or invalid expiry never refreshes", () => {
  assertFalse(needsRefresh(null, now));
  assertFalse(needsRefresh(undefined, now));
  assertFalse(needsRefresh("not-a-date", now));
});

Deno.test("needsRefresh: refreshes inside the 5 minute window or when expired", () => {
  assert(needsRefresh(plus(-60_000), now));
  assert(needsRefresh(plus(0), now));
  assert(needsRefresh(plus(4 * 60_000), now));
  assert(needsRefresh(plus(5 * 60_000), now));
  assertFalse(needsRefresh(plus(5 * 60_000 + 1000), now));
  assertFalse(needsRefresh(plus(60 * 60_000), now));
});

Deno.test("refreshStrategy per platform", () => {
  for (const p of ["youtube", "twitter", "tiktok", "pinterest"]) assertEquals(refreshStrategy(p), "refresh_token");
  assertEquals(refreshStrategy("threads"), "threads");
  assertEquals(refreshStrategy("linkedin"), "reconnect");
  assertEquals(refreshStrategy("whatsapp"), "reconnect");
});

Deno.test("expiresAtFromSeconds", () => {
  assertEquals(expiresAtFromSeconds(3600, now), plus(3600_000));
  assertEquals(expiresAtFromSeconds(undefined, now), null);
  assertEquals(expiresAtFromSeconds(0, now), null);
});

// Minimal fake admin client recording updates; no network involved on these paths.
function fakeAdmin() {
  const updates: Record<string, unknown>[] = [];
  const admin = {
    from: () => ({
      update: (v: Record<string, unknown>) => {
        updates.push(v);
        return { eq: () => Promise.resolve({ error: null }) };
      },
    }),
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, updates };
}

Deno.test("getValidAccessToken: linkedin near expiry marks expired and throws ReconnectRequiredError", async () => {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", "0".repeat(64));
  const { admin, updates } = fakeAdmin();
  const account: SocialAccountRow = {
    id: "a1", platform: "linkedin", connection_status: "connected",
    access_token_encrypted: await encryptToken("tok"), token_expires_at: new Date(Date.now() + 60_000).toISOString(),
  };
  await assertRejects(() => getValidAccessToken(admin, account), ReconnectRequiredError);
  assertEquals(updates[0]?.connection_status, "expired");
});

Deno.test("getValidAccessToken: valid token returned; facebook uses page token from extra", async () => {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", "0".repeat(64));
  const { admin, updates } = fakeAdmin();
  const account: SocialAccountRow = {
    id: "a2", platform: "facebook", connection_status: "connected", token_expires_at: null,
    access_token_encrypted: await encryptToken("user-tok"),
    extra_data_encrypted: await encryptToken(JSON.stringify({ page_access_token: "page-tok" })),
  };
  const r = await getValidAccessToken(admin, account);
  assertEquals(r.token, "page-tok");
  assertEquals(updates.length, 0);
});

Deno.test("getValidAccessToken: refresh-token platform without refresh token needs reconnect", async () => {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", "0".repeat(64));
  const { admin, updates } = fakeAdmin();
  const account: SocialAccountRow = {
    id: "a3", platform: "youtube", connection_status: "connected", refresh_token_encrypted: "",
    access_token_encrypted: await encryptToken("tok"), token_expires_at: new Date(Date.now() - 1000).toISOString(),
  };
  await assertRejects(() => getValidAccessToken(admin, account), ReconnectRequiredError);
  assertEquals(updates[0]?.connection_status, "expired");
});
