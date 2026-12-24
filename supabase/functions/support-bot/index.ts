import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { chatComplete, readLlmConfig } from "../_shared/llm.ts";
import { countWith } from "../_shared/public_request.ts";
import { ALLOWED_ORIGINS, handleBot, planFacts } from "./bot.ts";

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY);

// Extra sites that may show the chat, as full origins separated by commas (for example a staging site).
const extraOrigins = (Deno.env.get("SUPPORT_BOT_ORIGINS") ?? "").split(",").map((o) => o.trim().replace(/\/+$/, ""))
  .filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)).slice(0, 5);

// The plans change rarely, so they are read at most once in ten minutes.
let cached: { at: number; lines: string[] | null } | null = null;
async function plans(): Promise<string[] | null> {
  if (cached && Date.now() - cached.at < 600_000) return cached.lines;
  const { data, error } = await admin.from("plan_limits")
    .select("display_name, monthly_price_paise, yearly_price_paise, social_accounts, team_members, workspaces, monthly_ai_tokens, storage_gb")
    .order("sort_order");
  const lines = error ? null : planFacts(data);
  // A failed read is tried again after a minute.
  cached = { at: lines ? Date.now() : Date.now() - 540_000, lines };
  return lines;
}

Deno.serve((req: Request) =>
  handleBot(req, {
    secret: SERVICE_KEY,
    count: countWith(admin),
    plans,
    origins: [...ALLOWED_ORIGINS, ...extraOrigins],
    complete: async (system, prompt) => {
      const cfg = readLlmConfig((name) => Deno.env.get(name));
      if (!cfg) return null;
      return (await chatComplete(cfg, system, prompt, { timeoutMs: 25_000, maxTokens: 400 })).text;
    },
  })
);
