// The SocioVik MCP server (ADR-032): JSON-RPC 2.0 over the Streamable HTTP transport, answers as JSON.
// Stateless: no sessions and no server-sent stream. Every request carries an access key, or the access
// token of an app that signed in (ADR-035); the database checks it and runs each tool as its owner,
// with that person's rights.
import { hashKey, readCredential } from "./tokens.ts";
import { checkArgs, findTool, toolsFor } from "./tools.ts";

export type AnswerCode = "auth" | "rate" | "scope" | "denied" | "input" | "failed";
export interface DbAnswer {
  result?: unknown;
  error?: string;
  code?: AnswerCode;
}
export interface McpOptions {
  /** Where apps read how to sign in (RFC 9728). Named in every 401 and 403. */
  resourceMetadata?: string;
}
export const SCOPES = ["read", "write_drafts", "schedule"];
export interface McpDeps {
  /** Runs mcp_call in the database. Gets the hash of the key, never the key. */
  call(keyHash: string, tool: string, args: Record<string, unknown>): Promise<DbAnswer>;
}

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER_INFO = { name: "sociovik", title: "SocioVik", version: "1.0.0" };
const INSTRUCTIONS =
  "SocioVik schedules social media posts. Start with list_accounts to get account ids. " +
  "create_draft saves drafts; schedule_post schedules for a later time and never posts at once. " +
  "Times are ISO 8601; the workspace time zone is in list_workspaces.";
const MAX_BODY = 64 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id, last-event-id",
  "Access-Control-Expose-Headers": "www-authenticate",
};

type Id = string | number | null;

function reply(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}
const rpcError = (id: Id, code: number, message: string, status = 200, extra: Record<string, string> = {}) =>
  reply({ jsonrpc: "2.0", id, error: { code, message } }, status, extra);
const rpcResult = (id: Id, result: unknown) => reply({ jsonrpc: "2.0", id, result });

/** The Bearer challenge of RFC 6750, with the place to read how to sign in and the access to ask for. */
export function challenge(opts: McpOptions, error?: "invalid_token" | "insufficient_scope", scope = SCOPES.join(" ")): string {
  const parts = ['realm="SocioVik"'];
  if (error) parts.push(`error="${error}"`);
  if (opts.resourceMetadata) parts.push(`resource_metadata="${opts.resourceMetadata}"`);
  parts.push(`scope="${scope}"`);
  return "Bearer " + parts.join(", ");
}

function textResult(text: string, isError: boolean, structured?: unknown) {
  const out: Record<string, unknown> = { content: [{ type: "text", text }], isError };
  if (structured && typeof structured === "object" && !Array.isArray(structured)) out.structuredContent = structured;
  return out;
}

async function readBody(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY) return null;
  const text = await req.text();
  return new TextEncoder().encode(text).length > MAX_BODY ? null : text;
}

export async function handleMcp(req: Request, deps: McpDeps, opts: McpOptions = {}): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  // No server-sent stream and no sessions to end.
  if (req.method !== "POST") return reply(null, 405, { Allow: "POST, OPTIONS" });

  const version = req.headers.get("mcp-protocol-version");
  if (version && !PROTOCOL_VERSIONS.includes(version)) return rpcError(null, -32600, `Unsupported protocol version ${version}`, 400);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return rpcError(null, -32700, "Send JSON", 415);
  }

  const { credential, sent } = readCredential(req);
  // Nothing sent: only say how to sign in. Something sent that does not work: say so.
  const noKey = (id: Id, tried = true) =>
    rpcError(id, -32001, "Sign in to SocioVik, or add a working access key: Settings > AI Tools.", 401, {
      "WWW-Authenticate": challenge(opts, tried ? "invalid_token" : undefined),
    });
  if (!credential) return noKey(null, sent);

  const body = await readBody(req);
  if (body === null) return rpcError(null, -32600, "Request too large", 413);
  let msg: unknown;
  try {
    msg = JSON.parse(body);
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }
  if (Array.isArray(msg)) return rpcError(null, -32600, "Send one message at a time", 400);
  if (!msg || typeof msg !== "object") return rpcError(null, -32600, "Invalid request", 400);
  const m = msg as Record<string, unknown>;
  const hasId = "id" in m;
  const id: Id = typeof m.id === "string" || typeof m.id === "number" ? m.id : null;
  if (m.jsonrpc !== "2.0" || (hasId && id === null)) return rpcError(null, -32600, "Invalid request", 400);
  // Replies from the client, and notifications, need no answer.
  if (typeof m.method !== "string") return "result" in m || "error" in m ? reply(null, 202) : rpcError(id, -32600, "Invalid request", 400);
  if (!hasId) return reply(null, 202);

  const params = m.params && typeof m.params === "object" && !Array.isArray(m.params) ? m.params as Record<string, unknown> : {};
  const keyHash = await hashKey(credential.token);

  let answer!: DbAnswer;
  const ask = async (tool: string, args: Record<string, unknown>): Promise<Response | null> => {
    try {
      answer = await deps.call(keyHash, tool, args);
    } catch {
      return rpcError(id, -32603, "Could not reach SocioVik. Try again.");
    }
    if (answer.code === "auth") return noKey(id);
    if (answer.code === "rate") return rpcError(id, -32002, answer.error ?? "Too many calls. Wait a minute.", 429, { "Retry-After": "60" });
    return null;
  };

  switch (m.method) {
    case "initialize": {
      const stop = await ask("session", {});
      if (stop) return stop;
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping": {
      const stop = await ask("session", {});
      return stop ?? rpcResult(id, {});
    }
    case "tools/list": {
      const stop = await ask("session", {});
      if (stop) return stop;
      const scopes = sessionScopes(answer);
      return rpcResult(id, {
        tools: toolsFor(scopes).map(({ scope: _s, ...tool }) => tool),
      });
    }
    case "tools/call": {
      const tool = findTool(params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool ${typeof params.name === "string" ? params.name.slice(0, 60) : ""}`.trim());
      const args = params.arguments ?? {};
      const problem = checkArgs(tool, args);
      if (problem) return rpcResult(id, textResult(problem, true));
      const stop = await ask(tool.name, args as Record<string, unknown>);
      if (stop) return stop;
      // A connected app that lacks the access level is told which one to ask for (step-up, RFC 6750).
      if (answer.code === "scope" && credential.kind === "app") {
        const needed = tool.scope === "read" ? "read" : `read ${tool.scope}`;
        return rpcError(id, -32003, answer.error ?? "This app may not do this.", 403, {
          "WWW-Authenticate": challenge(opts, "insufficient_scope", needed),
        });
      }
      if (answer.error !== undefined || answer.code) {
        return rpcResult(id, textResult(answer.error ?? "Could not do this. Try again.", true));
      }
      const result = answer.result ?? null;
      return rpcResult(id, textResult(JSON.stringify(result), false, result));
    }
    default:
      return rpcError(id, -32601, "Method not found");
  }
}

function sessionScopes(answer: DbAnswer): string[] {
  const ws = (answer.result as { workspaces?: { key_access?: unknown }[] } | undefined)?.workspaces?.[0];
  return Array.isArray(ws?.key_access) ? ws.key_access.filter((s): s is string => typeof s === "string") : [];
}
