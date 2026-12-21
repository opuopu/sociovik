// Email through a mailbox (Gmail with an app password). Port 465: the function host blocks 25 and 587.
import nodemailer from "npm:nodemailer@10.6.4";
import type { EmailContent, SendOutcome } from "../send-email/email.ts";

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

/** Null: not set up. Google shows app passwords with spaces; they are not part of it. */
export function smtpConfig(env: (name: string) => string | undefined): SmtpConfig | null {
  const user = (env("SMTP_USER") ?? "").trim();
  const pass = (env("SMTP_PASSWORD") ?? "").replace(/\s/g, "");
  if (!user || !pass) return null;
  return { host: (env("SMTP_HOST") ?? "").trim() || "smtp.gmail.com", port: Number(env("SMTP_PORT")) || 465, user, pass };
}

export function smtpMessage(cfg: SmtpConfig, to: string, sendId: string, content: EmailContent, replyTo?: string) {
  return {
    from: { name: "SocioVik", address: cfg.user },
    to: { name: "", address: to },
    ...(replyTo ? { replyTo: { name: "", address: replyTo } } : {}),
    // The same id for a second try, so the mailbox can recognise a copy.
    messageId: `<${sendId}@sociovik.com>`,
    subject: content.subject,
    html: content.html,
    text: content.text,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

export async function sendWithSmtp(
  cfg: SmtpConfig, to: string, sendId: string, content: EmailContent, replyTo?: string,
): Promise<SendOutcome> {
  const transport = nodemailer.createTransport({
    host: cfg.host, port: cfg.port, secure: cfg.port === 465, requireTLS: true, auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    const info = await transport.sendMail(smtpMessage(cfg, to, sendId, content, replyTo));
    return { outcome: "sent", id: info.messageId };
  } catch (err) {
    const { code, responseCode } = err as { code?: string; responseCode?: number };
    // Only the codes: the server's text can contain the address.
    return { outcome: code === "EAUTH" ? "refused" : "failed", error: `smtp ${code ?? "error"} ${responseCode ?? ""}`.trim() };
  } finally {
    transport.close();
  }
}
