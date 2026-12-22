// Data calls for short links (ADR-028). The database decides who may do what.
import { supabase } from '@/lib/supabase';

export interface ShortLink {
  id: string; code: string; target_url: string; clicks: number; created_at: string;
  created_by_name: string; post_id: string | null; can_delete: boolean;
}
export interface ShortLinkSettings { auto_shorten: boolean; excluded_platforms: string[] }
type Result<T> = { data: T; error: null } | { data: null; error: string };

export const PAGE_SIZE = 50;

export async function listShortLinks(ws: string, search: string, offset: number): Promise<Result<{ rows: ShortLink[]; total: number }>> {
  const { data, error } = await supabase.rpc('list_short_links', {
    p_workspace_id: ws, p_search: search.trim() || null, p_limit: PAGE_SIZE, p_offset: offset,
  });
  if (error) return { data: null, error: error.message };
  const rows = (data ?? []) as (ShortLink & { total: number | string })[];
  return { data: { rows: rows.map(({ total: _t, ...r }) => ({ ...r, clicks: Number(r.clicks) })), total: Number(rows[0]?.total ?? 0) }, error: null };
}

export async function createShortLink(ws: string, url: string): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('create_short_link', { p_workspace_id: ws, p_url: url.trim() });
  return error ? { data: null, error: error.message } : { data: String(data), error: null };
}

export async function deleteShortLink(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_short_link', { p_id: id });
  return error ? error.message : null;
}

export async function getShortLinkSettings(ws: string): Promise<Result<ShortLinkSettings>> {
  const { data, error } = await supabase.rpc('get_short_link_settings', { p_workspace_id: ws });
  if (error) return { data: null, error: error.message };
  const row = (data as ShortLinkSettings[] | null)?.[0];
  return { data: { auto_shorten: row?.auto_shorten ?? false, excluded_platforms: row?.excluded_platforms ?? [] }, error: null };
}

export async function saveShortLinkSettings(ws: string, s: ShortLinkSettings): Promise<string | null> {
  const { error } = await supabase.rpc('set_short_link_settings', { p_workspace_id: ws, p_auto: s.auto_shorten, p_excluded: s.excluded_platforms });
  return error ? error.message : null;
}
