import { assert, assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import { decryptToken, encryptToken } from "./crypto.ts";

// Throwaway test keys generated at runtime; never real secrets.
function randomHexKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}

function withKey(hex: string) {
  Deno.env.set("TOKEN_ENCRYPTION_KEY", hex);
}

Deno.test("round trip returns the original plaintext in v1 format", async () => {
  withKey(randomHexKey());
  const plain = "ya29.example-access-token-é✓";
  const stored = await encryptToken(plain);
  assert(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(stored));
  assertEquals(await decryptToken(stored), plain);
});

Deno.test("each encryption uses a fresh IV", async () => {
  withKey(randomHexKey());
  const a = await encryptToken("same");
  const b = await encryptToken("same");
  assertNotEquals(a, b);
  assertNotEquals(a.split(":")[1], b.split(":")[1]);
});

Deno.test("empty string stays empty", async () => {
  withKey(randomHexKey());
  assertEquals(await encryptToken(""), "");
  assertEquals(await decryptToken(""), "");
});

Deno.test("tampered ciphertext is rejected", async () => {
  withKey(randomHexKey());
  const stored = await encryptToken("secret-token");
  const [v, iv, ct] = stored.split(":");
  const bytes = Uint8Array.from(atob(ct), (c) => c.charCodeAt(0));
  bytes[0] ^= 0x01;
  const tampered = `${v}:${iv}:${btoa(String.fromCharCode(...bytes))}`;
  await assertRejects(() => decryptToken(tampered), Error, "decryption failed");
});

Deno.test("tampered IV is rejected", async () => {
  withKey(randomHexKey());
  const [v, iv, ct] = (await encryptToken("secret-token")).split(":");
  const ivBytes = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
  ivBytes[0] ^= 0x01;
  await assertRejects(() => decryptToken(`${v}:${btoa(String.fromCharCode(...ivBytes))}:${ct}`), Error);
});

Deno.test("wrong key is rejected", async () => {
  withKey(randomHexKey());
  const stored = await encryptToken("secret-token");
  withKey(randomHexKey());
  await assertRejects(() => decryptToken(stored), Error, "decryption failed");
});

Deno.test("malformed or legacy values are rejected", async () => {
  withKey(randomHexKey());
  await assertRejects(() => decryptToken("not-a-token"), Error);
  await assertRejects(() => decryptToken("v2:AAAA:BBBB"), Error);
});

Deno.test("invalid key length is rejected", async () => {
  withKey("abcd");
  await assertRejects(() => encryptToken("x"), Error, "64 hex");
});
