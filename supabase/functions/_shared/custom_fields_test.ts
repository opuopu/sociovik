import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { fillPlaceholders, hasPlaceholder, withCustomFields } from "./custom_fields.ts";

const map = (o: Record<string, string | null>) => new Map(Object.entries(o));

Deno.test("fills a value and ignores case and spaces in the braces", () => {
  const r = fillPlaceholders("Call {{phone}} or {{ Phone }}", map({ phone: "555" }));
  assertEquals(r, { text: "Call 555 or 555", missing: [] });
});

Deno.test("a defined key without value becomes empty and is reported once", () => {
  const r = fillPlaceholders("a {{phone}} b {{phone}} c {{mail}}", map({ phone: null, mail: "" }));
  assertEquals(r, { text: "a  b  c ", missing: ["phone", "mail"] });
});

Deno.test("an undefined key stays as written", () => {
  assertEquals(fillPlaceholders("Hi {{name}} {{ 1x }}", map({ phone: "1" })), { text: "Hi {{name}} {{ 1x }}", missing: [] });
});

Deno.test("values are not filled again and $ is literal", () => {
  assertEquals(fillPlaceholders("{{a}}", map({ a: "$& {{a}}" })).text, "$& {{a}}");
});

Deno.test("hasPlaceholder", () => {
  assertEquals([hasPlaceholder("x {{a}}"), hasPlaceholder("x {a}"), hasPlaceholder(null)], [true, false, false]);
});

function fake(fields: unknown[], values: unknown[], fail = false) {
  return {
    from(table: string) {
      const rows = table === "custom_fields" ? fields : values;
      const q = { select: () => q, eq: () => q, then: (res: (v: unknown) => void) => res(fail ? { data: null, error: { message: "down" } } : { data: rows, error: null }) };
      return q;
    },
  };
}

Deno.test("withCustomFields fills content and first comment for the account", async () => {
  const post = { id: "p", workspace_id: "w", content: "Call {{phone}}", first_comment: "{{phone}}!" };
  const out = await withCustomFields(fake([{ id: "f1", key: "phone" }], [{ field_id: "f1", value: "123" }]), post, "a1");
  assertEquals([out.content, out.first_comment], ["Call 123", "123!"]);
});

Deno.test("withCustomFields: missing value gives empty text", async () => {
  const post = { id: "p", workspace_id: "w", content: "Call {{phone}}." };
  const out = await withCustomFields(fake([{ id: "f1", key: "phone" }], []), post, "a1");
  assertEquals(out.content, "Call .");
});

Deno.test("withCustomFields: no placeholder means no read; a read error throws so the post is retried", async () => {
  const plain = { id: "p", workspace_id: "w", content: "hello" };
  assertEquals(await withCustomFields(fake([], [], true), plain, "a1"), plain);
  const hasOne = { id: "p", workspace_id: "w", content: "x {{a}}" };
  await assertRejects(() => withCustomFields(fake([], [], true), hasOne, "a1"), Error, "down");
});
