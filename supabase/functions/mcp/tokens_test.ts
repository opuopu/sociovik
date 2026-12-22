import { assertEquals, assertFalse } from "jsr:@std/assert@1";
import { hashKey, isKeyShape, readKey } from "./tokens.ts";

const KEY = "svk_" + "ab".repeat(32);

Deno.test("hashKey gives the hex SHA-256 the database stores", async () => {
  // encode(sha256(convert_to('abc', 'UTF8')), 'hex')
  assertEquals(await hashKey("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const h = await hashKey(KEY);
  assertEquals(h.length, 64);
  assertEquals(h, await hashKey(KEY));
  assertFalse(h === (await hashKey(KEY.slice(0, -1) + "c")));
  assertFalse(h.includes(KEY.slice(4, 20)));
});

Deno.test("only keys of the right shape count", () => {
  assertEquals(isKeyShape(KEY), true);
  assertFalse(isKeyShape(KEY.toUpperCase()));
  assertFalse(isKeyShape(KEY + "0"));
  assertFalse(isKeyShape("svk_" + "g".repeat(64)));
  assertFalse(isKeyShape("eyJhbGciOiJIUzI1NiJ9.e30.x"));
});

Deno.test("readKey takes a bearer header", () => {
  const req = new Request("https://x.test/mcp", { headers: { Authorization: `Bearer ${KEY}` } });
  assertEquals(readKey(req), KEY);
  assertEquals(readKey(new Request("https://x.test/mcp", { headers: { Authorization: `bearer  ${KEY} ` } })), KEY);
});

Deno.test("readKey takes the key from the end of a secret link", () => {
  assertEquals(readKey(new Request(`https://x.test/functions/v1/mcp/${KEY}`)), KEY);
  assertEquals(readKey(new Request(`https://x.test/mcp/${KEY}/`)), KEY);
});

Deno.test("readKey refuses a wrong header and does not fall back to the link", () => {
  const wrong = new Request(`https://x.test/mcp/${KEY}`, { headers: { Authorization: "Bearer something-else" } });
  assertEquals(readKey(wrong), null);
  assertEquals(readKey(new Request("https://x.test/mcp")), null);
  assertEquals(readKey(new Request(`https://x.test/mcp?key=${KEY}`)), null);
});
