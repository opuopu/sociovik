// Signs the email of the signed-in user for the support chat (tawk.to secure mode):
// HMAC-SHA256 of the email with the site's JavaScript API key, as hex.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

export interface TokenUser {
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export interface IdentityDeps {
  apiKey: string | undefined;
  /** The user of a valid access token, or null. */
  getUser: (token: string) => Promise<TokenUser | null>;
}

export async function signEmail(email: string, apiKey: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(apiKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(email));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Reads nothing from the request but the access token. */
export async function handleIdentity(req: Request, deps: IdentityDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    const user = token ? await deps.getUser(token) : null;
    if (!user) return reply(401, { error: "Unauthorized" });
    if (!user.email || !user.email_confirmed_at) return reply(403, { error: "Email address is not confirmed" });

    const apiKey = deps.apiKey?.trim();
    if (!apiKey) return reply(503, { error: "Support chat is not set up" });

    const fullName = user.user_metadata?.full_name;
    const name = typeof fullName === "string" ? fullName.trim().slice(0, 100) : "";
    return reply(200, { email: user.email, hash: await signEmail(user.email, apiKey), ...(name ? { name } : {}) });
  } catch {
    return reply(500, { error: "Could not sign in to the support chat" });
  }
}
