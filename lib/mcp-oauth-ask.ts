// What an app asks for when it sends a person to /oauth/authorize (ADR-035), and the way back to the app.
// No imports: the checks here run in the browser and in tests. The database decides in the end
// (mcp_oauth_consent_info, mcp_oauth_approve).

export type AskScope = 'read' | 'write_drafts' | 'schedule';
export const ASK_SCOPES: readonly AskScope[] = ['read', 'write_drafts', 'schedule'];

export interface Ask {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  /** The access the app asked for, known levels only. Null when it named none. */
  scopes: AskScope[] | null;
  /** This server's address as the app named it, or null. */
  resource: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

/** The app's address, where people sign in and say yes. The edge function must use the same (MCP_OAUTH_ISSUER). */
export function oauthIssuer(): string {
  return (process.env.NEXT_PUBLIC_MCP_OAUTH_ISSUER || 'https://www.sociovik.com').replace(/\/+$/, '');
}

function sameAddress(a: string, b: string): boolean {
  const norm = (u: string) => {
    try {
      const url = new URL(u);
      if (url.hash || url.search || url.username || url.password) return null;
      return url.origin + url.pathname.replace(/\/+$/, '');
    } catch {
      return null;
    }
  };
  const x = norm(a);
  return x !== null && x === norm(b);
}

/**
 * Reads the request from the page address. A problem is shown to the person on our own page;
 * nobody is ever sent to the app's return address because of a wrong request.
 */
export function readAsk(search: string, serverUrl: string): { ask: Ask; problem: null } | { ask: null; problem: string } {
  const params = new URLSearchParams(search);
  const seen = new Set<string>();
  for (const key of Array.from(params.keys())) {
    if (seen.has(key)) return { ask: null, problem: 'The app sent the same value twice.' };
    seen.add(key);
  }
  const no = (problem: string) => ({ ask: null, problem });

  const clientId = params.get('client_id') ?? '';
  if (!UUID_RE.test(clientId)) return no('SocioVik does not know this app.');
  const redirectUri = params.get('redirect_uri') ?? '';
  if (!redirectUri || redirectUri.length > 500) return no('The app did not say where to return to.');
  if (params.get('response_type') !== 'code') return no('The app asked for a kind of sign-in SocioVik does not offer.');
  const codeChallenge = params.get('code_challenge') ?? '';
  if (params.get('code_challenge_method') !== 'S256' || !CHALLENGE_RE.test(codeChallenge)) {
    return no('The app did not send a valid proof (PKCE with S256).');
  }
  const state = params.get('state');
  if (state !== null && state.length > 1000) return no('The app sent too much data.');
  const resource = params.get('resource');
  if (resource !== null && !sameAddress(serverUrl, resource)) return no('The app asked for access to another server.');

  const asked = (params.get('scope') ?? '').split(' ').filter(Boolean);
  const known = ASK_SCOPES.filter((s) => asked.includes(s));
  return {
    ask: { clientId, redirectUri, codeChallenge, state, scopes: asked.length ? known : null, resource: resource === null ? null : serverUrl },
    problem: null,
  };
}

const DESKTOP_SCHEMES = ['cursor:', 'vscode:', 'vscode-insiders:'];
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export interface ReturnPlace {
  /** What to show the person: the host, or the name of the desktop app link. */
  label: string;
  /** True when the address is on the person's own computer or opens a desktop app. */
  local: boolean;
}

/** Where the app's return address leads, or null when it is not a kind SocioVik sends anybody to. */
export function returnPlace(redirectUri: string): ReturnPlace | null {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === 'https:' && url.hostname) return { label: url.host, local: false };
  if (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)) return { label: url.host, local: true };
  if (DESKTOP_SCHEMES.includes(url.protocol)) return { label: `${url.protocol}//${url.host}`, local: true };
  return null;
}

/** The app's return address with the answer added. Null when the address is not one to send anybody to. */
export function returnUrl(redirectUri: string, answer: { code: string } | { error: 'access_denied' }, state: string | null): string | null {
  if (!returnPlace(redirectUri)) return null;
  const url = new URL(redirectUri);
  for (const key of ['code', 'error', 'state', 'iss']) url.searchParams.delete(key);
  if ('code' in answer) url.searchParams.set('code', answer.code);
  else url.searchParams.set('error', answer.error);
  if (state !== null) url.searchParams.set('state', state);
  url.searchParams.set('iss', oauthIssuer());
  return url.toString();
}

/** The access levels offered on the consent page, and which start ticked. */
export function offeredScopes(asked: AskScope[] | null, canWrite: boolean): { offered: AskScope[]; ticked: AskScope[] } {
  const wanted = asked && asked.length ? ASK_SCOPES.filter((s) => s === 'read' || asked.includes(s)) : [...ASK_SCOPES];
  const offered = wanted.filter((s) => s === 'read' || canWrite);
  // An app that named nothing gets read only, unless the person ticks more.
  return { offered, ticked: asked && asked.length ? offered : ['read'] };
}
