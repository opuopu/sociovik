// Access keys and setup texts for Settings > AI Tools (ADR-032, ADR-035). The database decides who may do what.
import { supabase } from '@/lib/supabase';

export type KeyScope = 'read' | 'write_drafts' | 'schedule';

export interface AccessKey {
  id: string;
  name: string;
  scopes: KeyScope[];
  token_hint: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
type Result<T> = { data: T; error: null } | { data: null; error: string };

export const SCOPE_LABELS: Record<KeyScope, string> = {
  read: 'Read',
  write_drafts: 'Write drafts',
  schedule: 'Schedule posts',
};
export const LIFETIMES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
] as const;

export function serverUrl(): string {
  return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/mcp`;
}

export function keyState(k: Pick<AccessKey, 'revoked_at' | 'expires_at'>, now = Date.now()): 'active' | 'revoked' | 'expired' {
  if (k.revoked_at) return 'revoked';
  return Date.parse(k.expires_at) <= now ? 'expired' : 'active';
}

export async function listKeys(workspaceId: string): Promise<Result<AccessKey[]>> {
  const { data, error } = await supabase.rpc('list_mcp_tokens', { p_workspace_id: workspaceId });
  if (error) return { data: null, error: error.message };
  return { data: (data ?? []) as AccessKey[], error: null };
}

export async function createKey(workspaceId: string, name: string, scopes: KeyScope[], days: number): Promise<Result<{ id: string; token: string }>> {
  const { data, error } = await supabase.rpc('create_mcp_token', {
    p_workspace_id: workspaceId, p_name: name.trim(), p_scopes: scopes, p_days: days,
  });
  if (error) return { data: null, error: error.message };
  const r = data as { id?: string; token?: string } | null;
  if (!r?.id || !r.token) return { data: null, error: 'Could not create the key' };
  return { data: { id: r.id, token: r.token }, error: null };
}

export async function revokeKey(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('revoke_mcp_token', { p_id: id });
  return error ? error.message : null;
}

// ── Setup cards ──────────────────────────────────────────────

export interface SetupApp {
  id: string;
  name: string;
  /** How the app proves who it is: by signing in to SocioVik (ADR-035), or with an access key. */
  auth: 'sign-in' | 'key';
  /** Plain steps, in order. */
  steps: string[];
  /** Text to copy, if the app takes one. */
  snippet?: { label: string; text: string };
  /** A second way, with an access key, for apps that can also sign in. */
  withKey?: { label: string; text: string };
  /** The old way: the key inside the link. Still works; sign-in is safer. */
  legacyLink?: string;
}

const KEY_PLACEHOLDER = 'YOUR_KEY';

/** Setup for each app. With a key, the snippets carry it; without, they show YOUR_KEY. */
export function setupApps(url: string, key?: string): SetupApp[] {
  const k = key || KEY_PLACEHOLDER;
  const secretLink = `${url}/${k}`;
  return [
    {
      id: 'chatgpt', name: 'ChatGPT', auth: 'sign-in',
      steps: [
        'In ChatGPT open Settings > Apps & Connectors > Advanced and turn on Developer mode.',
        'Choose Create, give it the name SocioVik and paste the server address below.',
        'Set Authentication to OAuth and create the connector.',
        'Sign in to SocioVik when asked, pick the workspace and what ChatGPT may do, and choose Allow.',
        'In a chat, pick SocioVik from the tools menu.',
      ],
      snippet: { label: 'Server address', text: url },
      legacyLink: secretLink,
    },
    {
      id: 'claude', name: 'Claude', auth: 'sign-in',
      steps: [
        'In Claude open Settings > Connectors and choose Add custom connector.',
        'Name it SocioVik and paste the server address below.',
        'Choose Connect. Sign in to SocioVik, pick the workspace and what Claude may do, and choose Allow.',
        'Turn the connector on in a chat from the tools menu.',
      ],
      snippet: { label: 'Server address', text: url },
      legacyLink: secretLink,
    },
    {
      id: 'claude-code', name: 'Claude Code', auth: 'sign-in',
      steps: [
        'Run this in a terminal.',
        'Type /mcp in Claude Code, choose sociovik and then Authenticate. Your browser opens: sign in and choose Allow.',
      ],
      snippet: { label: 'Command', text: `claude mcp add --transport http sociovik ${url}` },
      withKey: { label: 'Or with an access key', text: `claude mcp add --transport http sociovik ${url} --header "Authorization: Bearer ${k}"` },
    },
    {
      id: 'cursor', name: 'Cursor', auth: 'key',
      steps: ['Open Cursor Settings > MCP and choose Add new MCP server, or open ~/.cursor/mcp.json.', 'Add this and save.'],
      snippet: {
        label: 'mcp.json',
        text: JSON.stringify({ mcpServers: { sociovik: { url, headers: { Authorization: `Bearer ${k}` } } } }, null, 2),
      },
    },
    {
      id: 'zapier', name: 'Zapier', auth: 'key',
      steps: [
        'In a Zap, add the step MCP Client by Zapier.',
        'Server URL: the address below. Transport: Streamable HTTP.',
        `Authentication: Bearer token, and paste your key.`,
        'Choose the SocioVik tool the step should run, like create_draft.',
      ],
      snippet: { label: 'Server address', text: url },
    },
    {
      id: 'n8n', name: 'n8n', auth: 'key',
      steps: [
        'Add an MCP Client Tool node to your AI Agent.',
        'Endpoint: the address below. Server Transport: HTTP Streamable.',
        'Authentication: Bearer Auth. Create a credential with your key as the token.',
      ],
      snippet: { label: 'Endpoint', text: url },
    },
    {
      id: 'other', name: 'Any other tool', auth: 'key',
      steps: [
        'SocioVik is a remote MCP server using Streamable HTTP.',
        'If the app can sign in (OAuth), give it only the server address and sign in to SocioVik when asked.',
        'If not, send an access key in the header Authorization: Bearer YOUR_KEY.',
      ],
      snippet: { label: 'Settings', text: `Server address: ${url}\nTransport: Streamable HTTP\nHeader: Authorization: Bearer ${k}` },
      legacyLink: secretLink,
    },
  ];
}
