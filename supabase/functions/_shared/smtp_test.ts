import assert from "node:assert/strict";
import { smtpConfig, smtpMessage } from "./smtp.ts";

const env = (values: Record<string, string>) => (name: string) => values[name];

Deno.test("smtp: needs a user and a password", () => {
  assert.equal(smtpConfig(env({})), null);
  assert.equal(smtpConfig(env({ SMTP_USER: "a@gmail.com", SMTP_PASSWORD: " " })), null);
});

Deno.test("smtp: Gmail by default, spaces in the app password are removed", () => {
  assert.deepEqual(smtpConfig(env({ SMTP_USER: " a@gmail.com ", SMTP_PASSWORD: "abcd efgh ijkl mnop\n" })), {
    host: "smtp.gmail.com", port: 465, user: "a@gmail.com", pass: "abcdefghijklmnop",
  });
});

Deno.test("smtp: sender is the mailbox, answers go to the visitor", () => {
  const cfg = smtpConfig(env({ SMTP_USER: "a@gmail.com", SMTP_PASSWORD: "x" }))!;
  const m = smtpMessage(cfg, "admin@x.co", "demo-1", { subject: "S", html: "<p>", text: "t" }, "visitor@x.co");
  assert.equal(m.from.address, "a@gmail.com");
  assert.equal(m.to.address, "admin@x.co");
  assert.equal(m.replyTo?.address, "visitor@x.co");
  assert.equal(m.messageId, "<demo-1@sociovik.com>");
});
