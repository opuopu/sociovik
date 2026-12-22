import { supabase } from '@/lib/supabase';
import { deleteMedia } from '@/lib/media-upload';
import type { WorkspaceRole } from '@/lib/workspace-context';

export type LibraryItemType = 'caption' | 'image' | 'video' | 'document' | 'audio' | 'other';

export interface LibraryFolder {
  id: string;
  parent_id: string | null;
  name: string;
}

export interface LibraryItem {
  id: string;
  source: 'caption' | 'media';
  item_type: LibraryItemType;
  name: string;
  content: string;
  file_url: string | null;
  platform: string | null;
  tags: string[];
  folder_id: string | null;
  creator_id: string | null;
  creator_name: string;
  created_at: string;
  total_count: number;
}

export interface LibraryQuery {
  workspaceId: string;
  folderId: string | null;
  unfiled: boolean;
  search: string;
  types: string[];
  tags: string[];
  creator: string | null;
  sort: 'created' | 'name';
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export const PAGE_SIZE = 24;

export const TYPE_LABELS: Record<LibraryItemType, string> = {
  caption: 'Caption', image: 'Image', video: 'Video', document: 'Document', audio: 'Audio', other: 'Other',
};

/** Same rule as the database: viewing needs the library right, changing also needs a role other than client. */
export function canEditLibrary(role: WorkspaceRole | null, canView: boolean): boolean {
  return canView && !!role && role !== 'client';
}

export async function fetchLibraryItems(q: LibraryQuery): Promise<{ items: LibraryItem[]; total: number; error: string }> {
  const { data, error } = await supabase.rpc('list_library_items', {
    p_workspace_id: q.workspaceId,
    p_folder_id: q.folderId,
    p_unfiled: q.unfiled,
    p_search: q.search || null,
    p_types: q.types.length ? q.types : null,
    p_tags: q.tags.length ? q.tags : null,
    p_creator: q.creator,
    p_sort: q.sort,
    p_dir: q.dir,
    p_limit: q.pageSize,
    p_offset: q.page * q.pageSize,
  });
  if (error) return { items: [], total: 0, error: error.message };
  const items = (data ?? []) as LibraryItem[];
  return { items, total: items.length ? Number(items[0].total_count) : 0, error: '' };
}

export async function fetchFolders(workspaceId: string): Promise<{ folders: LibraryFolder[]; counts: Record<string, number>; unfiled: number; error: string }> {
  const [f, c] = await Promise.all([
    supabase.from('library_folders').select('id, parent_id, name').eq('workspace_id', workspaceId).order('name').limit(1000),
    supabase.rpc('library_folder_counts', { p_workspace_id: workspaceId }),
  ]);
  const counts: Record<string, number> = {};
  let unfiled = 0;
  for (const row of (c.data ?? []) as { folder_id: string | null; item_count: number }[]) {
    if (row.folder_id) counts[row.folder_id] = Number(row.item_count);
    else unfiled = Number(row.item_count);
  }
  return { folders: (f.data ?? []) as LibraryFolder[], counts, unfiled, error: f.error?.message ?? c.error?.message ?? '' };
}

export async function fetchTagNames(workspaceId: string): Promise<string[]> {
  const { data } = await supabase.from('post_tags').select('name').eq('workspace_id', workspaceId).order('name').limit(1000);
  return (data ?? []).map((t: { name: string }) => t.name);
}

export function parseTags(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,;]/)) {
    const t = raw.trim().slice(0, 40);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 10);
}

/** Saves tags on an item. New names are added to the shared tag list (also used by posts). */
export async function saveItemTags(item: LibraryItem, _workspaceId: string, _userId: string, tags: string[]): Promise<string> {
  const { error } = await supabase.rpc('set_library_item_tags', { p_item_id: item.id, p_source: item.source, p_names: tags });
  return error?.message ?? '';
}

export async function createFolder(workspaceId: string, userId: string, name: string): Promise<{ id?: string; error: string }> {
  const { data, error } = await supabase.from('library_folders')
    .insert({ workspace_id: workspaceId, parent_id: null, name: name.trim().slice(0, 60), created_by: userId }).select('id').single();
  if (error || !data) return { error: error?.message ?? 'Could not create the folder.' };
  return { id: (data as { id: string }).id, error: '' };
}

export async function moveItems(items: LibraryItem[], folderId: string | null): Promise<string> {
  const groups: [string, string[]][] = [
    ['ai_content_library', items.filter((i) => i.source === 'caption').map((i) => i.id)],
    ['media_library', items.filter((i) => i.source === 'media').map((i) => i.id)],
  ];
  let moved = 0;
  for (const [table, ids] of groups) {
    if (!ids.length) continue;
    const { data, error } = await supabase.from(table).update({ folder_id: folderId }).in('id', ids).select('id');
    if (error) return error.message;
    moved += data?.length ?? 0;
  }
  // A blocked update changes no rows and gives no error, so count what changed.
  if (moved < items.length) return moved === 0 ? 'Nothing was moved. You may not have the right to change these items.' : `Only ${moved} of ${items.length} items were moved.`;
  return '';
}

/** Edits a saved caption in place (title, text, tags) or the name of a media item. */
export async function updateItem(item: LibraryItem, v: { name: string; content: string; tags: string[] }): Promise<string> {
  if (item.source === 'caption') {
    if (!v.content.trim()) return 'Write the text first.';
    const { data, error } = await supabase.from('ai_content_library').update({ title: v.name.trim(), content: v.content.trim() }).eq('id', item.id).select('id');
    if (error) return error.message;
    if (!data?.length) return 'Could not save. You may not have the right to change this item.';
  } else if (v.name.trim() && v.name.trim() !== item.name) {
    const { data, error } = await supabase.from('media_library').update({ name: v.name.trim() }).eq('id', item.id).select('id');
    if (error) return error.message;
    if (!data?.length) return 'Could not save. You may not have the right to change this item.';
  }
  return saveItemTags(item, '', '', v.tags);
}

/** Deletes items. Media also removes the stored file. Returns the failures and any notices. */
export async function deleteItems(items: LibraryItem[], userId: string): Promise<{ done: number; error: string; notice: string }> {
  let done = 0; let error = ''; let notice = '';
  for (const item of items) {
    try {
      if (item.source === 'media') {
        notice = (await deleteMedia({ id: item.id, file_url: item.file_url ?? '', uploaded_by: item.creator_id }, userId)) ?? notice;
      } else {
        const { data, error: e } = await supabase.from('ai_content_library').delete().eq('id', item.id).select('id');
        if (e) throw new Error(e.message);
        if (!data?.length) throw new Error('You can delete only captions you saved yourself.');
      }
      done++;
    } catch (e) { error = e instanceof Error ? e.message : 'Could not delete.'; }
  }
  return { done, error, notice };
}

/** Where "Use in post" goes. A caption becomes the user's own draft first, so Compose opens it with the link it already reads. */
export async function inPostHref(item: LibraryItem, userId: string, workspaceId: string): Promise<{ href?: string; error?: string }> {
  if (item.source === 'media') {
    if (!item.file_url) return { error: 'This file has no link.' };
    return { href: `/dashboard/publish/compose?media=${encodeURIComponent(item.file_url)}` };
  }
  const { data, error } = await supabase.from('ai_drafts')
    .insert({ user_id: userId, workspace_id: workspaceId, title: item.name.slice(0, 80) || 'From library', content: item.content, platform: item.platform ?? 'general', status: 'draft' })
    .select('id').single();
  if (error || !data) return { error: error?.message ?? 'Could not prepare the post.' };
  await supabase.from('ai_content_library').update({ use_count: 1 }).eq('id', item.id).then(() => undefined, () => undefined);
  return { href: `/dashboard/publish/compose?draft=${data.id}` };
}

/** Compose reads only files from our own media bucket. */
export function isComposeMedia(url: string | null): boolean {
  return !!url && url.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/post-media/`);
}
