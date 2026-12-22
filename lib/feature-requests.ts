import { supabase } from '@/lib/supabase';

export const REQUEST_AREAS = [
  { id: 'accounts', label: 'Social accounts' },
  { id: 'compose', label: 'Create posts' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'queue', label: 'Queues' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'team', label: 'Team and approvals' },
  { id: 'billing', label: 'Billing and tokens' },
  { id: 'other', label: 'Something else' },
] as const;

export type RequestStatus = 'new' | 'planned' | 'done' | 'declined';

export interface FeatureRequest {
  id: string; title: string; details: string; area: string; status: RequestStatus;
  created_at: string; user_email: string | null; user_name: string | null; workspace_name: string | null;
}

export function requestErrors(f: { title: string; details: string }): { title?: string; details?: string } {
  const e: { title?: string; details?: string } = {};
  const t = f.title.trim().length;
  if (t < 3) e.title = 'Give your idea a short title (at least 3 characters).';
  else if (t > 120) e.title = 'Keep the title under 120 characters.';
  if (f.details.trim().length > 2000) e.details = 'Keep the details under 2000 characters.';
  return e;
}

export async function submitFeatureRequest(
  f: { title: string; details: string; area: string }, workspaceId: string | null,
): Promise<string | null> {
  const { error } = await supabase.rpc('submit_feature_request', {
    p_title: f.title, p_details: f.details, p_area: f.area, p_workspace_id: workspaceId,
  });
  return error ? error.message : null;
}

export async function listFeatureRequests(status: RequestStatus | null) {
  const { data, error } = await supabase.rpc('list_feature_requests', { p_status: status, p_limit: 200 });
  return { rows: (data ?? []) as FeatureRequest[], error: error ? error.message : null };
}

export async function setFeatureRequestStatus(id: string, status: RequestStatus): Promise<string | null> {
  const { error } = await supabase.rpc('set_feature_request_status', { p_id: id, p_status: status });
  return error ? error.message : null;
}
