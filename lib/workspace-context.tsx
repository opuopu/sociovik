'use client';

import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth-context';
import { emailInvitation } from './email';
import { pickWorkspace, workspaceLoadStep } from './permissions';

export type WorkspaceRole = 'master_admin' | 'admin' | 'manager' | 'content_creator' | 'client';

export interface Workspace {
  id: string;
  name: string;
  slug: string | null;
  owner_id: string;
  logo_url: string | null;
  website: string | null;
  industry: string | null;
  timezone: string;
  country: string | null;
  description: string | null;
  brand_color: string | null;
  plan: string;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  status: 'active' | 'suspended' | 'pending';
  joined_at: string;
}

export type Permission =
  | 'manage_billing'
  | 'manage_subscription'
  | 'manage_workspace'
  | 'manage_members'
  | 'manage_clients'
  | 'manage_projects'
  | 'manage_campaigns'
  | 'manage_calendar'
  | 'manage_approval'
  | 'manage_brand_kits'
  | 'manage_collections'
  | 'manage_analytics'
  | 'manage_reports'
  | 'manage_ai_studio'
  | 'publish_posts'
  | 'schedule_posts'
  | 'approve_content'
  | 'create_content'
  | 'upload_media'
  | 'submit_approval'
  | 'review_content'
  | 'view_dashboard'
  | 'view_analytics'
  | 'view_calendar'
  | 'view_reports'
  | 'download_reports'
  | 'upload_references'
  | 'manage_platform';

export interface CreateWorkspaceInput {
  name: string;
  logo_url?: string;
  industry?: string;
  timezone?: string;
  country?: string;
  description?: string;
  brand_color?: string;
}

interface WorkspaceContextType {
  workspace: Workspace | null;
  workspaces: Workspace[];
  role: WorkspaceRole | null;
  loading: boolean;
  error: string | null;
  switchWorkspace: (id: string) => void;
  refreshWorkspace: () => Promise<void>;
  createWorkspace: (input: CreateWorkspaceInput) => Promise<{ workspace: Workspace | null; error: string | null }>;
  canDo: (action: Permission) => boolean;
}

const ROLE_PERMISSIONS: Record<WorkspaceRole, Permission[]> = {
  master_admin: [
    'manage_billing', 'manage_subscription', 'manage_workspace', 'manage_members',
    'manage_clients', 'manage_projects', 'manage_campaigns', 'manage_calendar',
    'manage_approval', 'manage_brand_kits', 'manage_collections', 'manage_analytics',
    'manage_reports', 'manage_ai_studio', 'publish_posts', 'schedule_posts',
    'approve_content', 'create_content', 'upload_media', 'submit_approval',
    'review_content', 'view_dashboard', 'view_analytics', 'view_calendar',
    'view_reports', 'download_reports', 'upload_references', 'manage_platform',
  ],
  admin: [
    'manage_billing', 'manage_subscription', 'manage_workspace', 'manage_members',
    'manage_clients', 'manage_projects', 'manage_campaigns', 'manage_calendar',
    'manage_approval', 'manage_brand_kits', 'manage_collections', 'manage_analytics',
    'manage_reports', 'manage_ai_studio', 'publish_posts', 'schedule_posts',
    'approve_content', 'create_content', 'upload_media', 'submit_approval',
    'review_content', 'view_dashboard', 'view_analytics', 'view_calendar',
    'view_reports', 'download_reports', 'upload_references',
  ],
  manager: [
    'manage_clients', 'manage_projects', 'manage_campaigns', 'manage_calendar',
    'manage_approval', 'manage_collections', 'manage_analytics', 'manage_reports',
    'manage_ai_studio', 'publish_posts', 'schedule_posts', 'approve_content',
    'create_content', 'upload_media', 'submit_approval', 'review_content',
    'view_dashboard', 'view_analytics', 'view_calendar', 'view_reports',
    'download_reports', 'upload_references',
  ],
  content_creator: [
    'manage_ai_studio', 'create_content', 'upload_media', 'manage_collections',
    'submit_approval', 'view_dashboard', 'view_calendar', 'view_analytics',
    'upload_references',
  ],
  client: [
    'view_dashboard', 'view_analytics', 'view_calendar', 'view_reports',
    'download_reports', 'approve_content', 'review_content', 'upload_references',
  ],
};

async function insertWorkspace(
  userId: string,
  values: Record<string, unknown>,
): Promise<{ workspace: Workspace | null; error: string | null }> {
  const { data: newWs, error: wsError } = await supabase
    .from('workspaces')
    .insert({ ...values, owner_id: userId })
    .select()
    .single();
  if (wsError || !newWs) return { workspace: null, error: wsError?.message ?? 'Failed to create workspace' };

  const { error: memberError } = await supabase.from('workspace_members').insert({
    workspace_id: newWs.id, user_id: userId, role: 'admin', status: 'active',
  });
  if (memberError) {
    await supabase.from('workspaces').delete().eq('id', newWs.id);
    return { workspace: null, error: memberError.message };
  }
  return { workspace: newWs, error: null };
}

// Row security hides rows instead of raising an error, so "no row changed" is a failure too.
export async function updateMember(
  memberId: string,
  patch: { role: WorkspaceRole } | { status: 'active' | 'suspended' },
): Promise<string | null> {
  const { data, error } = await supabase.from('workspace_members').update(patch).eq('id', memberId).select('id');
  if (error) return error.message;
  return data?.length ? null : 'You do not have permission to change this member.';
}

export async function removeMember(memberId: string): Promise<string | null> {
  const { data, error } = await supabase.from('workspace_members').delete().eq('id', memberId).select('id');
  if (error) return error.message;
  return data?.length ? null : 'You do not have permission to remove this member.';
}

export interface WorkspaceInvitation {
  id: string;
  invite_email: string;
  role: WorkspaceRole;
  expires_at: string;
}

export function useInvitations(workspaceId: string | undefined, enabled: boolean) {
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    const request = ++requestRef.current;
    if (!workspaceId || !enabled) { setInvitations([]); setError(null); return; }
    // token_hash is not readable, so the columns must be named.
    const { data, error: listError } = await supabase
      .from('workspace_invitations')
      .select('id, invite_email, role, expires_at')
      .eq('workspace_id', workspaceId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (request !== requestRef.current) return;
    setError(listError?.message ?? null);
    setInvitations((data ?? []) as WorkspaceInvitation[]);
  }, [workspaceId, enabled]);

  useEffect(() => { reload(); }, [reload]);

  // emailError is null when the invitation was emailed. The link is returned either way.
  const invite = async (email: string, role: WorkspaceRole): Promise<{ link: string | null; error: string | null; emailError: string | null }> => {
    if (!workspaceId) return { link: null, error: 'No workspace selected', emailError: null };
    const { data, error: rpcError } = await supabase.rpc('create_workspace_invitation', {
      p_workspace_id: workspaceId, p_email: email.trim(), p_role: role,
    });
    if (rpcError || !data?.token) return { link: null, error: rpcError?.message ?? 'Failed to create the invitation', emailError: null };
    reload();
    const emailError = await emailInvitation(data.id, data.token);
    return { link: `${window.location.origin}/invite/${data.token}`, error: null, emailError };
  };

  const cancel = async (id: string): Promise<string | null> => {
    const { data, error: deleteError } = await supabase.from('workspace_invitations').delete().eq('id', id).select('id');
    reload();
    if (deleteError) return deleteError.message;
    return data?.length ? null : 'This invitation no longer exists or you cannot cancel it.';
  };

  return { invitations, error, reload, invite, cancel };
}

const WorkspaceContext = createContext<WorkspaceContextType>({
  workspace: null,
  workspaces: [],
  role: null,
  loading: true,
  error: null,
  switchWorkspace: () => {},
  refreshWorkspace: async () => {},
  createWorkspace: async () => ({ workspace: null, error: null }),
  canDo: () => false,
});

interface WorkspaceProviderProps {
  children: ReactNode;
  /** For pages that work without a workspace: never creates one, and a failed load does not replace the page. */
  optional?: boolean;
}

export function WorkspaceProvider({ children, optional = false }: WorkspaceProviderProps) {
  const { user, profile, profileSettledFor, profileFailed, refreshProfile } = useAuth();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleLoadedFor, setRoleLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | undefined>(undefined);

  const step = workspaceLoadStep({ userId: user?.id, profileSettledFor, roleLoadedFor });
  const profileReady = step === 'role' || step === 'ready';
  // A role that was looked up for another user never counts.
  const currentRole = step === 'ready' ? role : null;

  const isMasterAdmin = profile?.is_admin === true;

  const loadWorkspaces = useCallback(async (mounted: { current: boolean }) => {
    if (!user || !profileReady) return; // still loading: the effect below runs again when this changes
    const isCurrent = () => mounted.current && userIdRef.current === user.id;
    const finish = () => { setRoleLoadedFor(user.id); setLoading(false); };

    // A failed query is not the same as "no workspaces": stop here, create nothing.
    const fail = (message: string) => {
      if (!isCurrent()) return;
      setError(message);
      finish();
    };

    if (isMasterAdmin) {
      const { data, error: listError } = await supabase
        .from('workspaces')
        .select('*')
        .order('created_at', { ascending: false });
      if (!isCurrent()) return;
      if (listError) { fail(listError.message); return; }
      const list: Workspace[] = data ?? [];
      setWorkspaces(list);
      const savedId = typeof window !== 'undefined' ? localStorage.getItem(`sv_workspace_${user.id}`) : null;
      setWorkspace((prev) => pickWorkspace(list, user.id, prev?.id, savedId));
      setRole('master_admin');
      setError(null);
      finish();
      return;
    }

    const [{ data: memberRows, error: memberError }, { data: ownedRows, error: ownedError }] = await Promise.all([
      supabase.from('workspace_members').select('workspace_id, role, status').eq('user_id', user.id).eq('status', 'active'),
      supabase.from('workspaces').select('*').eq('owner_id', user.id),
    ]);

    if (!isCurrent()) return;
    const firstError = memberError ?? ownedError;
    if (firstError) { fail(firstError.message); return; }

    const memberWorkspaceIds = (memberRows ?? []).map((r: any) => r.workspace_id);
    let allWorkspaces: Workspace[] = ownedRows ?? [];

    if (memberWorkspaceIds.length > 0) {
      const { data: memberWorkspaces, error: listError } = await supabase
        .from('workspaces')
        .select('*')
        .in('id', memberWorkspaceIds);
      if (!isCurrent()) return;
      if (listError) { fail(listError.message); return; }
      allWorkspaces = [
        ...allWorkspaces,
        ...(memberWorkspaces ?? []).filter((w: Workspace) => !allWorkspaces.find((ow) => ow.id === w.id)),
      ];
    }

    // Only a user with no workspace and no active membership gets one created.
    if (!optional && allWorkspaces.length === 0 && memberWorkspaceIds.length === 0) {
      // Without the profile we cannot tell whether this is a master admin, who must not get one.
      if (profileFailed) { fail('Your profile could not be loaded.'); return; }
      const created = await insertWorkspace(user.id, {
        name: `${profile?.full_name || user.email?.split('@')[0] || 'My'}'s Workspace`,
      });
      if (!isCurrent()) return;
      if (!created.workspace) { fail(created.error ?? 'Failed to create workspace'); return; }
      allWorkspaces = [created.workspace];
    }

    setWorkspaces(allWorkspaces);

    const savedId = typeof window !== 'undefined' ? localStorage.getItem(`sv_workspace_${user.id}`) : null;
    const activeWs = (savedId && allWorkspaces.find((w) => w.id === savedId)) || allWorkspaces[0] || null;
    activeIdRef.current = activeWs?.id ?? null;
    setWorkspace(activeWs);

    const memberRow = (memberRows ?? []).find((r: any) => r.workspace_id === activeWs?.id);
    if (activeWs?.owner_id === user.id) setRole('admin');
    else setRole((memberRow?.role as WorkspaceRole | undefined) ?? null);

    setError(null);
    finish();
  }, [user?.id, isMasterAdmin, profile?.full_name, optional, profileReady, profileFailed]);

  // Nothing carries over from the previous user.
  useEffect(() => {
    userIdRef.current = user?.id;
    activeIdRef.current = null;
    setWorkspaces([]);
    setWorkspace(null);
    setRole(null);
    setRoleLoadedFor(null);
    setError(null);
  }, [user?.id]);

  useEffect(() => {
    const mounted = { current: true };
    setLoading(true);
    loadWorkspaces(mounted);
    return () => { mounted.current = false; };
  }, [loadWorkspaces]);

  const switchWorkspace = (id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws || !user) return;
    activeIdRef.current = id;
    setWorkspace(ws);
    if (typeof window !== 'undefined') localStorage.setItem(`sv_workspace_${user.id}`, id);

    if (isMasterAdmin) { setRole('master_admin'); setLoading(false); return; }
    if (ws.owner_id === user.id) { setRole('admin'); setLoading(false); return; }

    // No access until the new role is known, so the old role never carries over.
    setRole(null);
    setLoading(true);
    supabase
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', id)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle()
      .then(({ data, error: roleError }) => {
        if (activeIdRef.current !== id) return;
        setError(roleError?.message ?? null);
        setRole((data?.role as WorkspaceRole | undefined) ?? null);
        setLoading(false);
      });
  };

  const createWorkspace = async (input: CreateWorkspaceInput): Promise<{ workspace: Workspace | null; error: string | null }> => {
    if (!user) return { workspace: null, error: 'Not authenticated' };

    const slug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 50);

    const { workspace: newWs, error: createError } = await insertWorkspace(user.id, {
      name: input.name.trim(),
      slug: `${slug}-${Date.now()}`,
      logo_url: input.logo_url || null,
      industry: input.industry || null,
      timezone: input.timezone || 'UTC',
      country: input.country || null,
      description: input.description || null,
      brand_color: input.brand_color || '#3B82F6',
    });
    if (!newWs) return { workspace: null, error: createError };

    if (typeof window !== 'undefined') localStorage.setItem(`sv_workspace_${user.id}`, newWs.id);
    await loadWorkspaces({ current: true });

    activeIdRef.current = newWs.id;
    setWorkspace(newWs);
    setRole(isMasterAdmin ? 'master_admin' : 'admin');

    return { workspace: newWs, error: null };
  };

  const refreshWorkspace = async () => {
    const mounted = { current: true };
    setLoading(true);
    // Once the profile can be read again, the effect above reloads the workspaces.
    if (profileFailed && (await refreshProfile())) return;
    await loadWorkspaces(mounted);
  };

  const canDo = (action: Permission): boolean => {
    if (!currentRole) return false;
    return ROLE_PERMISSIONS[currentRole]?.includes(action) ?? false;
  };

  return (
    <WorkspaceContext.Provider value={{ workspace, workspaces, role: currentRole, loading: loading || step !== 'ready', error, switchWorkspace, refreshWorkspace, createWorkspace, canDo }}>
      {user && error && !workspace && !optional ? (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
          <div role="alert" className="w-full max-w-sm bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center">
            <h1 className="text-lg font-bold text-gray-900 mb-1">Could not load your workspace</h1>
            <p className="text-sm text-gray-500 mb-4 break-words">{error}</p>
            <button
              onClick={refreshWorkspace}
              disabled={loading}
              className="h-9 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
            >
              {loading ? 'Retrying...' : 'Try again'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {user && error && (
            <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl shadow-lg px-4 py-2.5 text-xs text-red-700">
              <span className="min-w-0 break-words">Could not refresh your workspace: {error}</span>
              <button onClick={refreshWorkspace} disabled={loading} className="font-semibold underline flex-shrink-0 disabled:opacity-50">
                Try again
              </button>
            </div>
          )}
          {children}
        </>
      )}
    </WorkspaceContext.Provider>
  );
}

export const useWorkspace = () => useContext(WorkspaceContext);
