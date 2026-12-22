// Sign-in for apps (ADR-035): OAuth 2.1 as the MCP authorization spec of 2025-11-25 asks.
// This file holds the parts the edge function serves: where to sign in (RFC 9728 and RFC 8414), apps
// registering themselves (RFC 7591), swapping a code or a refresh token for tokens, and ending a token
// (RFC 7009). The person says yes on /oauth/authorize in the app. Apps are public clients: no secret,
// PKCE with S256 instead. Tokens are made here and only their SHA-256 goes to the database.
import { hashKey } from "./tokens.ts";

export const OAUTH_SCOPES = ["read", "write_drafts", "schedule"];

export interface OAuthConfig {
  /** The address of the MCP server, the "resource" every token is for. No slash at the end. */
  resource: string;
  /** The app's address, where people sign in and say yes. No slash at the end. */
  issuer: string;
}

/** What the database functions answer: the result, or {error, message}. */
export type OAuthAnswer = { error?: string; message?: string } & Record<string, unknown>;

export interface OAuthDeps {
  register(a: { name: string; redirectUris: string[]; clientUri: string | null; caller: string }): Promise<OAuthAnswer>;
  exchange(a: {
    codeHash: string; clientId: string; redirectUri: string | null; challenge: string; resource: string;
    accessHash: string; refreshHash: string; caller: string;
  }): Promise<OAuthAnswer>;
  refresh(a: {
    refreshHash: string; clientId: string; scopes: string[] | null; accessHash: string; newRefreshHash: string; caller: string;
  }): Promise<OAuthAnswer>;
  revoke(a: { tokenHash: string; clientId: string }): Promise<void>;
}

export type OAuthRoute = "resource-metadata" | "server-metadata" | "register" | "token" | "revoke";

/** Which sign-in address a request is for, or null when it is for the MCP server itself. */
export function oauthRoute(pathname: string): OAuthRoute | null {
  const path = pathname.replace(/\/+$/, "");
  if (path.endsWith("/.well-known/oauth-protected-resource")) return "resource-metadata";
  if (path.endsWith("/.well-known/oauth-authorization-server")) return "server-metadata";
  if (path.endsWith("/oauth/register")) return "register";
  if (path.endsWith("/oauth/token")) return "token";
  if (path.endsWith("/oauth/revoke")) return "revoke";
  return null;
}

export const resourceMetadataUrl = (cfg: OAuthConfig) => `${cfg.resource}/.well-known/oauth-protected-resource`;

export function resourceMetadata(cfg: OAuthConfig) {
  return {
    resource: cfg.resource,
    authorization_servers: [cfg.issuer],
    scopes_supported: OAUTH_SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "SocioVik",
  };
}

/** The same document the app serves at <issuer>/.well-known/oauth-authorization-server. Keep both alike. */
export function serverMetadata(cfg: OAuthConfig) {
  return {
    issuer: cfg.issuer,
    authorization_endpoint: `${cfg.issuer}/oauth/authorize`,
    token_endpoint: `${cfg.resource}/oauth/token`,
    registration_endpoint: `${cfg.resource}/oauth/register`,
    revocation_endpoint: `${cfg.resource}/oauth/revoke`,
    scopes_supported: OAUTH_SCOPES,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
  };
}

// ── PKCE (RFC 7636), S256 only ───────────────────────────────

const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/;
export const isVerifier = (v: unknown): v is string => typeof v === "string" && VERIFIER_RE.test(v);

/** BASE64URL(SHA-256(verifier)) without padding: what the app sent as code_challenge. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ── Return addresses ─────────────────────────────────────────
// The same rule as mcp_oauth_redirect_ok in the database. The database also decides, at sign-in, whether
// an address is one the app registered (mcp_oauth_redirect_matches).

const TAIL = String.raw`([/?][^\s#\\]*)?$`;
const HTTPS_RE = new RegExp(String.raw`^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?` + TAIL);
const LOOPBACK_RE = new RegExp(String.raw`^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?` + TAIL);
const DESKTOP_RE = new RegExp(String.raw`^(cursor|vscode|vscode-insiders)://[A-Za-z0-9._-]+` + TAIL);

/** Why an app may not register this return address, or null when it may. */
export function redirectProblem(uri: unknown): string | null {
  if (typeof uri !== "string" || uri === "") return "A return address is missing";
  if (uri.length > 500) return "A return address is too long";
  if (HTTPS_RE.test(uri) || LOOPBACK_RE.test(uri) || DESKTOP_RE.test(uri)) return null;
  return "Return addresses must be https, or http on localhost, with no # part";
}

// ── Access levels ────────────────────────────────────────────

/** The access levels in a scope text. Null when one is unknown; an empty list when none are given. */
export function parseScope(scope: string | null | undefined): string[] | null {
  const asked = (scope ?? "").split(" ").filter(Boolean);
  return asked.every((s) => OAUTH_SCOPES.includes(s)) ? Array.from(new Set(asked)) : null;
}

// ── Tokens ───────────────────────────────────────────────────

const CODE_RE = /^svc_[0-9a-f]{64}$/;
const REFRESH_RE = /^svr_[0-9a-f]{64}$/;
const ANY_TOKEN_RE = /^sv[or]_[0-9a-f]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A new token: the prefix and 32 random bytes as hex. */
export function newToken(prefix: "svo_" | "svr_"): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True when `given` names this server. Capital letters in the scheme and host, and a last slash, are fine. */
export function sameResource(own: string, given: string): boolean {
  const norm = (u: string) => {
    try {
      const url = new URL(u);
      if (url.hash || url.search || url.username || url.password) return null;
      return url.origin + url.pathname.replace(/\/+$/, "");
    } catch {
      return null;
    }
  };
  const a = norm(own);
  return a !== null && a === norm(given);
}

// ── HTTP ─────────────────────────────────────────────────────

const MAX_BODY = 16 * 1024;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", Pragma: "no-cache", ...extra },
  });
}
const fail = (error: string, description: string, status = 400, extra: Record<string, string> = {}) =>
  json({ error, error_description: description }, status, extra);

async function readText(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) return null;
  const text = await req.text();
  return new TextEncoder().encode(text).length > MAX_BODY ? null : text;
}

/** The form of a token request. Null when it is no form, too large, or names a field twice. */
async function readForm(req: Request): Promise<Map<string, string> | null> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) return null;
  const text = await readText(req);
  if (text === null) return null;
  const form = new Map<string, string>();
  for (const [k, v] of new URLSearchParams(text)) {
    if (form.has(k)) return null;
    form.set(k, v);
  }
  return form;
}

/** A short stand-in for the caller's address, to count tries. The address itself is not kept. */
async function callerOf(req: Request): Promise<string> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  return (await hashKey("mcp-oauth-caller:" + ip)).slice(0, 32);
}

function dbFailure(a: OAuthAnswer): Response | null {
  if (!a.error) return null;
  const text = a.message ?? "Could not do this.";
  if (a.error === "rate") return fail("temporarily_unavailable", text, 429, { "Retry-After": "60" });
  const known = ["invalid_grant", "invalid_scope", "invalid_target", "invalid_redirect_uri", "invalid_client_metadata"];
  return fail(known.includes(a.error) ? a.error : "invalid_request", text);
}

export async function handleOAuth(route: OAuthRoute, req: Request, deps: OAuthDeps, cfg: OAuthConfig): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (route === "resource-metadata" || route === "server-metadata") {
    if (req.method !== "GET") return json({ error: "invalid_request" }, 405, { Allow: "GET, OPTIONS" });
    return json(route === "resource-metadata" ? resourceMetadata(cfg) : serverMetadata(cfg), 200, { "Cache-Control": "public, max-age=300" });
  }
  if (req.method !== "POST") return json({ error: "invalid_request" }, 405, { Allow: "POST, OPTIONS" });

  try {
    if (route === "register") return await register(req, deps);
    if (route === "revoke") return await revoke(req, deps);
    return await token(req, deps, cfg);
  } catch {
    return fail("server_error", "Could not reach SocioVik. Try again.", 500);
  }
}

async function register(req: Request, deps: OAuthDeps): Promise<Response> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return fail("invalid_client_metadata", "Send JSON");
  }
  const text = await readText(req);
  if (text === null) return fail("invalid_client_metadata", "Request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("invalid_client_metadata", "Send JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_client_metadata", "Send a JSON object");
  const m = body as Record<string, unknown>;

  const uris = m.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10) {
    return fail("invalid_redirect_uri", "Give 1 to 10 return addresses in redirect_uris");
  }
  for (const u of uris) {
    const problem = redirectProblem(u);
    if (problem) return fail("invalid_redirect_uri", problem);
  }
  const grants = m.grant_types;
  if (grants !== undefined && !(Array.isArray(grants) && grants.includes("authorization_code"))) {
    return fail("invalid_client_metadata", "Only the authorization_code grant, with refresh_token, is offered");
  }
  const responses = m.response_types;
  if (responses !== undefined && !(Array.isArray(responses) && responses.includes("code"))) {
    return fail("invalid_client_metadata", "Only the response type code is offered");
  }

  const answer = await deps.register({
    name: typeof m.client_name === "string" ? m.client_name.slice(0, 200) : "",
    redirectUris: uris as string[],
    clientUri: typeof m.client_uri === "string" ? m.client_uri.slice(0, 400) : null,
    caller: await callerOf(req),
  });
  const stop = dbFailure(answer);
  if (stop) return stop;
  // Every app is a public client: it gets no secret and proves itself with PKCE.
  return json({
    client_id: answer.client_id,
    client_id_issued_at: answer.issued_at,
    client_name: answer.client_name,
    ...(answer.client_uri ? { client_uri: answer.client_uri } : {}),
    redirect_uris: answer.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: OAUTH_SCOPES.join(" "),
  }, 201);
}

async function token(req: Request, deps: OAuthDeps, cfg: OAuthConfig): Promise<Response> {
  const form = await readForm(req);
  if (!form) return fail("invalid_request", "Send a form, each field once");
  const clientId = form.get("client_id") ?? "";
  if (!UUID_RE.test(clientId)) return fail("invalid_client", "client_id is missing or unknown", 401);
  // A token is only ever for this server (RFC 8707).
  const resource = form.get("resource");
  if (resource !== undefined && !sameResource(cfg.resource, resource)) {
    return fail("invalid_target", "This sign-in gives tokens for the SocioVik MCP server only");
  }
  const grant = form.get("grant_type");
  const caller = await callerOf(req);

  let answer: OAuthAnswer;
  const access = newToken("svo_");
  const refresh = newToken("svr_");
  if (grant === "authorization_code") {
    const code = form.get("code") ?? "";
    const verifier = form.get("code_verifier");
    if (verifier === undefined) return fail("invalid_request", "code_verifier is missing");
    if (!CODE_RE.test(code) || !isVerifier(verifier)) return fail("invalid_grant", "The code is wrong, used or too old. Connect again.");
    answer = await deps.exchange({
      codeHash: await hashKey(code), clientId, redirectUri: form.get("redirect_uri") ?? null,
      challenge: await pkceChallenge(verifier), resource: cfg.resource,
      accessHash: await hashKey(access), refreshHash: await hashKey(refresh), caller,
    });
  } else if (grant === "refresh_token") {
    const old = form.get("refresh_token") ?? "";
    if (!REFRESH_RE.test(old)) return fail("invalid_grant", "The connection has ended. Connect again.");
    const scopes = parseScope(form.get("scope"));
    if (scopes === null) return fail("invalid_scope", "Unknown access level");
    answer = await deps.refresh({
      refreshHash: await hashKey(old), clientId, scopes: scopes.length ? scopes : null,
      accessHash: await hashKey(access), newRefreshHash: await hashKey(refresh), caller,
    });
  } else {
    return fail("unsupported_grant_type", "Use authorization_code or refresh_token");
  }

  const stop = dbFailure(answer);
  if (stop) return stop;
  const scopes = Array.isArray(answer.scopes) ? answer.scopes.filter((s): s is string => typeof s === "string") : [];
  return json({
    access_token: access,
    token_type: "Bearer",
    expires_in: typeof answer.expires_in === "number" ? answer.expires_in : 3600,
    refresh_token: refresh,
    scope: OAUTH_SCOPES.filter((s) => scopes.includes(s)).join(" "),
  });
}

async function revoke(req: Request, deps: OAuthDeps): Promise<Response> {
  const form = await readForm(req);
  if (!form) return fail("invalid_request", "Send a form, each field once");
  const clientId = form.get("client_id") ?? "";
  const given = form.get("token") ?? "";
  // RFC 7009: an unknown token is no error.
  if (UUID_RE.test(clientId) && ANY_TOKEN_RE.test(given)) await deps.revoke({ tokenHash: await hashKey(given), clientId });
  return json({});
}
