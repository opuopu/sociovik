// Data calls for custom fields, mention groups and post tags (ADR-016). The database makes the real decision.
import { supabase } from '@/lib/supabase';
import { cleanHandles, fieldKeyProblem, handlesProblem, tagProblem, GROUP_NAME_MAX, type Handles } from '@/lib/setup-rules';


export interface CustomField { id: string; key: string; created_at: string }
export interface FieldValue { field_id: string; account_id: string; value: string }
export interface MentionGroup { id: string; name: string; handles: Handles; created_at: string }
export interface PostTag { id: string; name: string; colour: string }

type Result<T> = { data: T; error: null } | { data: null; error: string };
const fail = (message: string): { data: null; error: string } => ({ data: null, error: message });
const friendly = (message: string, what: string) =>
  /duplicate key/i.test(message) ? `This ${what} already exists.` : message;

async function all<T>(table: string, columns: string, workspaceId: string, order: string): Promise<Result<T[]>> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await supabase.from(table).select(columns).eq('workspace_id', workspaceId)
      .order(order, { ascending: true }).range(rows.length, rows.length + 999);
    if (error) return fail(error.message);
    rows.push(...((data ?? []) as unknown as T[]));
    if ((data?.length ?? 0) < 1000) return { data: rows, error: null };
  }
}

export const listFields = (ws: string) => all<CustomField>('custom_fields', 'id, key, created_at', ws, 'key');
export const listGroups = (ws: string) => all<MentionGroup>('mention_groups', 'id, name, handles, created_at', ws, 'name');
export const listTags = (ws: string) => all<PostTag>('post_tags', 'id, name, colour', ws, 'name');

/** Values of the fields for the accounts the reader may use (the database hides the rest). */
export async function listFieldValues(ws: string, fieldIds?: string[]): Promise<Result<FieldValue[]>> {
  const rows: FieldValue[] = [];
  for (;;) {
    let q = supabase.from('custom_field_values').select('field_id, account_id, value').eq('workspace_id', ws)
      .order('field_id').order('account_id').range(rows.length, rows.length + 999);
    if (fieldIds) q = q.in('field_id', fieldIds);
    const { data, error } = await q;
    if (error) return fail(error.message);
    rows.push(...((data ?? []) as FieldValue[]));
    if ((data?.length ?? 0) < 1000) return { data: rows, error: null };
  }
}

/** Creates or renames a field, then saves its values: filled ones are written, emptied ones are removed. */
export async function saveField(
  ws: string, id: string | null, key: string, values: Record<string, string>, before: Record<string, string>,
): Promise<string | null> {
  const bad = fieldKeyProblem(key);
  if (bad) return bad;
  let fieldId = id;
  if (id) {
    const { data, error } = await supabase.from('custom_fields').update({ key }).eq('id', id).select('id');
    if (error) return friendly(error.message, 'key');
    if (!data?.length) return 'You cannot change this field.';
  } else {
    const { data, error } = await supabase.from('custom_fields').insert({ workspace_id: ws, key }).select('id').single();
    if (error || !data) return friendly(error?.message ?? 'Could not save the field.', 'key');
    fieldId = data.id;
  }
  const upserts = Object.entries(values).filter(([a, v]) => v.trim() && v !== before[a]);
  const removes = Object.keys(before).filter((a) => !(values[a] ?? '').trim());
  for (const [account, value] of upserts) {
    const { error } = before[account] !== undefined
      ? await supabase.from('custom_field_values').update({ value }).eq('field_id', fieldId!).eq('account_id', account)
      : await supabase.from('custom_field_values').insert({ field_id: fieldId, workspace_id: ws, account_id: account, value });
    if (error) return error.message;
  }
  if (removes.length) {
    const { error } = await supabase.from('custom_field_values').delete().eq('field_id', fieldId!).in('account_id', removes);
    if (error) return error.message;
  }
  return null;
}

async function remove(table: string, id: string): Promise<string | null> {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select('id');
  if (error) return error.message;
  return data?.length ? null : 'You cannot delete this.';
}
export const deleteField = (id: string) => remove('custom_fields', id);
export const deleteGroup = (id: string) => remove('mention_groups', id);
export const deleteTag = (id: string) => remove('post_tags', id);

export async function saveGroup(ws: string, id: string | null, name: string, handles: Handles): Promise<string | null> {
  const n = name.trim();
  if (!n) return 'Enter a name.';
  if (n.length > GROUP_NAME_MAX) return `The name can have ${GROUP_NAME_MAX} characters at most.`;
  const bad = handlesProblem(handles);
  if (bad) return bad;
  const row = { name: n, handles: cleanHandles(handles) };
  const { data, error } = id
    ? await supabase.from('mention_groups').update(row).eq('id', id).select('id')
    : await supabase.from('mention_groups').insert({ workspace_id: ws, ...row }).select('id');
  if (error) return friendly(error.message, 'name');
  return data?.length ? null : 'You cannot change this group.';
}

export async function saveTag(ws: string, id: string | null, name: string, colour: string): Promise<string | null> {
  const bad = tagProblem(name, colour);
  if (bad) return bad;
  const row = { name: name.trim(), colour };
  const { data, error } = id
    ? await supabase.from('post_tags').update(row).eq('id', id).select('id')
    : await supabase.from('post_tags').insert({ workspace_id: ws, ...row }).select('id');
  if (error) return friendly(error.message, 'name');
  return data?.length ? null : 'You cannot change this tag.';
}

/** Replaces the tags of a post (the author's own post). */
export async function setPostTags(ws: string, postId: string, tagIds: string[]): Promise<string | null> {
  const { error: delErr } = await supabase.from('post_tag_links').delete().eq('post_id', postId);
  if (delErr) return delErr.message;
  if (!tagIds.length) return null;
  const { error } = await supabase.from('post_tag_links').insert(tagIds.map((t) => ({ post_id: postId, tag_id: t, workspace_id: ws })));
  return error?.message ?? null;
}

export async function tagIdsOfPost(postId: string): Promise<string[]> {
  const { data } = await supabase.from('post_tag_links').select('tag_id').eq('post_id', postId);
  return (data ?? []).map((r: { tag_id: string }) => r.tag_id);
}
