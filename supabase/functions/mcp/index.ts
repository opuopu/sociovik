import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleOAuth, type OAuthAnswer, type OAuthConfig, oauthRoute, resourceMetadataUrl } from "./oauth.ts";
import { type DbAnswer, handleMcp } from "./protocol.ts";

// The server key may run only mcp_call and the mcp_oauth_* functions here. mcp_call checks the access
// key or app token and then runs the tool as its owner, so the rights of that person apply
// (ADR-007, ADR-032, ADR-035).
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const trim = (u: string) => u.replace(/\/+$/, "");
const config: OAuthConfig = {
  // The public address of this function, as Settings > AI Tools shows it.
  resource: trim(Deno.env.get("MCP_PUBLIC_URL") ?? `${trim(Deno.env.get("SUPABASE_URL")!)}/functions/v1/mcp`),
  // The app, where people sign in and say yes. Must be the same value the app uses (MCP_OAUTH_ISSUER).
  issuer: trim(Deno.env.get("MCP_OAUTH_ISSUER") ?? "https://www.sociovik.com"),
};

async function db(fn: string, args: Record<string, unknown>): Promise<OAuthAnswer> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn} failed`);
  return (data ?? {}) as OAuthAnswer;
}

Deno.serve((req: Request) => {
  const route = oauthRoute(new URL(req.url).pathname);
  if (route) {
    return handleOAuth(route, req, {
      register: (a) => db("mcp_oauth_register", { p_name: a.name, p_redirect_uris: a.redirectUris, p_client_uri: a.clientUri, p_caller: a.caller }),
      exchange: (a) =>
        db("mcp_oauth_exchange_code", {
          p_code_hash: a.codeHash, p_client_id: a.clientId, p_redirect_uri: a.redirectUri, p_challenge: a.challenge,
          p_resource: a.resource, p_access_hash: a.accessHash, p_refresh_hash: a.refreshHash, p_caller: a.caller,
        }),
      refresh: (a) =>
        db("mcp_oauth_refresh", {
          p_refresh_hash: a.refreshHash, p_client_id: a.clientId, p_scopes: a.scopes, p_access_hash: a.accessHash,
          p_new_refresh_hash: a.newRefreshHash, p_caller: a.caller,
        }),
      revoke: async (a) => {
        await db("mcp_oauth_revoke_token", { p_token_hash: a.tokenHash, p_client_id: a.clientId });
      },
    }, config);
  }
  return handleMcp(req, {
    call: async (keyHash, tool, args) => {
      const { data, error } = await admin.rpc("mcp_call", { p_token_hash: keyHash, p_tool: tool, p_args: args });
      if (error) throw new Error("mcp_call failed");
      return (data ?? { error: "Could not do this. Try again.", code: "failed" }) as DbAnswer;
    },
  }, { resourceMetadata: resourceMetadataUrl(config) });
});
