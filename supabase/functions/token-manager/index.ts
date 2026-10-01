import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  try {
    const db = createClient(SUPABASE_URL, SERVICE_KEY);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/token-manager\/?/, "");

    // ── Auth ────────────────────────────────────────────────────
    async function getUser() {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) return null;
      const { data: { user } } = await createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      }).auth.getUser();
      return user;
    }

    // ════════════════════════════════════════════════════════════
    // GET /balance — Get current token balance and usage
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path === "balance") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: profile, error } = await db.from("users_profile")
        .select("token_bank, tokens_used_today, tokens_used_this_month, plan, last_daily_reset, last_monthly_reset")
        .eq("id", user.id)
        .maybeSingle();

      if (error || !profile) {
        return new Response(JSON.stringify({ error: "Profile not found" }), { status: 404, headers: corsHeaders });
      }

      return new Response(JSON.stringify({
        tokenBank: profile.token_bank,
        tokensUsedToday: profile.tokens_used_today,
        tokensUsedThisMonth: profile.tokens_used_this_month,
        plan: profile.plan,
        lastDailyReset: profile.last_daily_reset,
        lastMonthlyReset: profile.last_monthly_reset,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ════════════════════════════════════════════════════════════
    // POST /allocate — Allocate tokens (called after payment)
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "allocate") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { plan, subscriptionId } = await req.json();

      const { data: result, error } = await db.rpc("allocate_tokens_on_payment", {
        p_user_id: user.id,
        p_plan: plan,
        p_subscription_id: subscriptionId ?? null,
      });

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // POST /monthly-reset — Trigger monthly token reset
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "monthly-reset") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: result, error } = await db.rpc("monthly_token_reset", {
        p_user_id: user.id,
      });

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // POST /rollover — Calculate and apply token rollover
    // ════════════════════════════════════════════════════════════
    if (req.method === "POST" && path === "rollover") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { newPlan } = await req.json();

      const { data: result, error } = await db.rpc("token_rollover", {
        p_user_id: user.id,
        p_new_plan: newPlan,
      });

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // GET /ledger — Get token transaction history
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path === "ledger") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: ledger, error } = await db.from("token_ledger")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ ledger }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ════════════════════════════════════════════════════════════
    // GET /invoices — Get user's invoices
    // ════════════════════════════════════════════════════════════
    if (req.method === "GET" && path === "invoices") {
      const user = await getUser();
      if (!user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: invoices, error } = await db.from("invoices")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ invoices }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
