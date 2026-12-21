import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { countWith } from "../_shared/public_request.ts";
import { sendWithSmtp, smtpConfig } from "../_shared/smtp.ts";
import { sendWithResend } from "../send-email/email.ts";
import { handleDemo, isTimezone } from "./demo.ts";

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY);
const zone = (Deno.env.get("DEMO_TIMEZONE") ?? "").trim();

Deno.serve((req: Request) =>
  handleDemo(req, {
    now: () => new Date(),
    secret: SERVICE_KEY,
    teamZone: zone && isTimezone(zone) ? zone : "Asia/Kolkata",
    count: countWith(admin),
    // The platform admins, unless DEMO_REQUEST_EMAIL names other addresses.
    recipients: async () => {
      const fixed = (Deno.env.get("DEMO_REQUEST_EMAIL") ?? "").split(",").map((e) => e.trim()).filter(Boolean);
      if (fixed.length) return fixed.slice(0, 5);
      const { data, error } = await admin.from("users_profile").select("email").eq("is_admin", true).limit(5);
      if (error) throw new Error("admins could not be read");
      return (data ?? []).map((row) => row.email).filter((e): e is string => !!e);
    },
    // Through the admin's mailbox when it is set up, else through Resend.
    send: (to, sendId, content, replyTo) => {
      const smtp = smtpConfig((name) => Deno.env.get(name));
      if (smtp) return sendWithSmtp(smtp, to, sendId, content, replyTo);
      return sendWithResend(
        (Deno.env.get("RESEND_API_KEY") ?? "").trim(),
        Deno.env.get("EMAIL_FROM") ?? "SocioVik <no-reply@sociovik.com>",
        to, sendId, content, undefined, replyTo,
      );
    },
  })
);
