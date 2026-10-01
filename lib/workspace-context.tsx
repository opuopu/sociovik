'use client';

import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth-context';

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

const WorkspaceContext = createContext<WorkspaceContextType>({
  workspace: null,
  workspaces: [],
  role: null,
  loading: true,
  switchWorkspace: () => {},
  refreshWorkspace: async () => {},
  createWorkspace: async () => ({ workspace: null, error: null }),
  canDo: () => false,
});

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [role, setRole] = useState<WorkspaceRole | null>(null);
  const [loading, setLoading] = useState(true);

  const isMasterAdmin = profile?.is_admin === true;

  const loadWorkspaces = useCallback(async (mounted: { current: boolean }) => {
    if (!user) { if (mounted.current) setLoading(false); return; }

    if (isMasterAdmin) {
      const { data } = await supabase
        .from('workspaces')
        .select('*')
        .order('created_at', { ascending: false });
      if (!mounted.current) return;
      const list = data ?? [];
      setWorkspaces(list);
      setWorkspace((prev) => prev ?? list[0] ?? null);
      setRole('master_admin');
      setLoading(false);
      return;
    }

    const [{ data: memberRows }, { data: ownedRows }] = await Promise.all([
      supabase.from('workspace_members').select('workspace_id, role, status').eq('user_id', user.id).eq('status', 'active'),
      supabase.from('workspaces').select('*').eq('owner_id', user.id),
    ]);

    if (!mounted.current) return;

    const memberWorkspaceIds = (memberRows ?? []).map((r: any) => r.workspace_id);
    let allWorkspaces: Workspace[] = ownedRows ?? [];

    if (memberWorkspaceIds.length > 0) {
      const { data: memberWorkspaces } = await supabase
        .from('workspaces')
        .select('*')
        .in('id', memberWorkspaceIds);
      if (!mounted.current) return;
      allWorkspaces = [
        ...allWorkspaces,
        ...(memberWorkspaces ?? []).filter((w: Workspace) => !allWorkspaces.find((ow) => ow.id === w.id)),
      ];
    }

    if (allWorkspaces.length === 0) {
      const { data: newWs } = await supabase
        .from('workspaces')
        .insert({ name: `${profile?.full_name || user.email?.split('@')[0] || 'My'}'s Workspace`, owner_id: user.id })
        .select()
        .single();
      if (!mounted.current) return;
      if (newWs) {
        await supabase.from('workspace_members').insert({
          workspace_id: newWs.id, user_id: user.id, role: 'admin', status: 'active',
        });
        if (!mounted.current) return;
        allWorkspaces = [newWs];
      }
    }

    setWorkspaces(allWorkspaces);

    const savedId = typeof window !== 'undefined' ? localStorage.getItem(`sv_workspace_${user.id}`) : null;
    const activeWs = (savedId && allWorkspaces.find((w) => w.id === savedId)) || allWorkspaces[0];
    setWorkspace(activeWs ?? null);

    if (activeWs) {
      const memberRow = (memberRows ?? []).find((r: any) => r.workspace_id === activeWs.id);
      setRole(activeWs.owner_id === user.id || !memberRow ? 'admin' : memberRow.role as WorkspaceRole);
    }

    setLoading(false);
  }, [user?.id, isMasterAdmin, profile?.full_name]);

  useEffect(() => {
    const mounted = { current: true };
    setLoading(true);
    loadWorkspaces(mounted);
    return () => { mounted.current = false; };
  }, [loadWorkspaces]);

  const switchWorkspace = (id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws || !user) return;
    setWorkspace(ws);
    if (typeof window !== 'undefined') localStorage.setItem(`sv_workspace_${user.id}`, id);

    if (isMasterAdmin) { setRole('master_admin'); return; }
    if (ws.owner_id === user.id) { setRole('admin'); return; }

    supabase
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', id)
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle()
      .then(({ data }) => {
        setRole(data ? (data.role as WorkspaceRole) : 'content_creator');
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

    const { data: newWs, error: wsError } = await supabase
      .from('workspaces')
      .insert({
        name: input.name.trim(),
        slug: `${slug}-${Date.now()}`,
        owner_id: user.id,
        logo_url: input.logo_url || null,
        industry: input.industry || null,
        timezone: input.timezone || 'UTC',
        country: input.country || null,
        description: input.description || null,
        brand_color: input.brand_color || '#3B82F6',
      })
      .select()
      .single();

    if (wsError || !newWs) return { workspace: null, error: wsError?.message ?? 'Failed to create workspace' };

    await supabase.from('workspace_members').insert({
      workspace_id: newWs.id,
      user_id: user.id,
      role: 'admin',
      status: 'active',
    });

    const mounted = { current: true };
    await loadWorkspaces(mounted);

    if (typeof window !== 'undefined') localStorage.setItem(`sv_workspace_${user.id}`, newWs.id);
    setWorkspace(newWs);
    setRole('admin');

    return { workspace: newWs, error: null };
  };

  const refreshWorkspace = async () => {
    const mounted = { current: true };
    setLoading(true);
    await loadWorkspaces(mounted);
  };

  const canDo = (action: Permission): boolean => {
    if (!role) return false;
    return ROLE_PERMISSIONS[role]?.includes(action) ?? false;
  };

  return (
    <WorkspaceContext.Provider value={{ workspace, workspaces, role, loading, switchWorkspace, refreshWorkspace, createWorkspace, canDo }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export const useWorkspace = () => useContext(WorkspaceContext);
