// Access keys for the MCP server (ADR-032). A key is "svk_" and 64 hex characters.
// The database stores only its SHA-256, so the key is hashed here and only the hash leaves this function.

const KEY_RE = /^svk_[0-9a-f]{64}$/;

export function isKeyShape(value: string): boolean {
  return KEY_RE.test(value);
}

/** Lower-case hex SHA-256 of the key, the same as the database's encode(sha256(...), 'hex'). */
export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The key of a request: from "Authorization: Bearer <key>", or as the last part of the address
 * (".../mcp/<key>") for apps that take only a link. Null when there is none or it has the wrong shape.
 */
export function readKey(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1];
  if (bearer) return isKeyShape(bearer) ? bearer : null;
  const last = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  return isKeyShape(last) ? last : null;
}

// ── Connected apps (ADR-035) ─────────────────────────────────
// An app that signed in holds an access token "svo_" and 64 hex characters. It is sent only in the
// Authorization header, never in the address.

const APP_TOKEN_RE = /^svo_[0-9a-f]{64}$/;

export interface Credential {
  token: string;
  /** "key": a personal access key. "app": the access token of a connected app. */
  kind: "key" | "app";
}

/** What the request carries to prove who it is, or null. `sent` tells whether it tried at all. */
export function readCredential(req: Request): { credential: Credential | null; sent: boolean } {
  const header = req.headers.get("authorization") ?? "";
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(header)?.[1];
  if (bearer && APP_TOKEN_RE.test(bearer)) return { credential: { token: bearer, kind: "app" }, sent: true };
  const key = readKey(req);
  return { credential: key ? { token: key, kind: "key" } : null, sent: header !== "" || key !== null };
}
