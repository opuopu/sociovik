// Apps that signed in to SocioVik (ADR-035): the consent page and the list in Settings > AI Tools.
// The database decides who may do what.
import { supabase } from '@/lib/supabase';
import type { Ask, AskScope } from '@/lib/mcp-oauth-ask';

type Result<T> = { data: T; error: null } | { data: null; error: string };

export interface ConsentWorkspace {
  id: string;
  name: string;
  can_write: boolean;
}
export interface ConsentInfo {
  name: string;
  site: string | null;
  workspaces: ConsentWorkspace[];
}
export interface ConnectedApp {
  id: string;
  app_name: string;
  app_site: string | null;
  scopes: AskScope[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
}

/** The app that asks and the workspaces of the signed-in person. Fails when the app or its return address is unknown. */
export async function consentInfo(ask: Pick<Ask, 'clientId' | 'redirectUri'>): Promise<Result<ConsentInfo>> {
  const { data, error } = await supabase.rpc('mcp_oauth_consent_info', { p_client_id: ask.clientId, p_redirect_uri: ask.redirectUri });
  if (error) return { data: null, error: error.message };
  const r = data as Partial<ConsentInfo> | null;
  if (!r?.name) return { data: null, error: 'SocioVik does not know this app' };
  return { data: { name: r.name, site: r.site ?? null, workspaces: Array.isArray(r.workspaces) ? r.workspaces : [] }, error: null };
}

/** The person says yes. Gives the code the app swaps for tokens; it works once, for 5 minutes. */
export async function approve(ask: Ask, workspaceId: string, scopes: AskScope[]): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('mcp_oauth_approve', {
    p_client_id: ask.clientId, p_redirect_uri: ask.redirectUri, p_code_challenge: ask.codeChallenge,
    p_workspace_id: workspaceId, p_scopes: scopes, p_resource: ask.resource,
  });
  if (error) return { data: null, error: error.message };
  const code = (data as { code?: string } | null)?.code;
  return code ? { data: code, error: null } : { data: null, error: 'Could not connect the app' };
}

export async function listConnectedApps(workspaceId: string): Promise<Result<ConnectedApp[]>> {
  const { data, error } = await supabase.rpc('list_mcp_oauth_grants', { p_workspace_id: workspaceId });
  if (error) return { data: null, error: error.message };
  return { data: (data ?? []) as ConnectedApp[], error: null };
}

export async function disconnectApp(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('revoke_mcp_oauth_grant', { p_id: id });
  return error ? error.message : null;
}
