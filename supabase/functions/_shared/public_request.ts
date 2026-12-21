// For functions that anybody may call without signing in: CORS, answers and a limit per visitor and in total.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function answer(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Reads a small JSON object. Null: not JSON, not an object or too large. */
export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown> | null> {
  try {
    const text = await req.text();
    if (new TextEncoder().encode(text).length > maxBytes) return null;
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/** A visitor without a name: the address is hashed with a server secret, so it is never stored. */
export async function visitorKey(req: Request, secret: string): Promise<string> {
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${secret}:${ip}`));
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Limit {
  max: number;
  seconds: number;
}
export type CountCall = (key: string, name: string, limit: Limit) => Promise<boolean>;

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** True when the call is allowed. No answer from the database is a no. */
export function countWith(admin: RpcClient): CountCall {
  return async (key, name, limit) => {
    try {
      const { data, error } = await admin.rpc("check_rate_limit", {
        p_identifier: key, p_function_name: name, p_max_requests: limit.max, p_window_seconds: limit.seconds,
      });
      return !error && (data as { allowed?: unknown } | null)?.allowed === true;
    } catch {
      return false;
    }
  };
}
