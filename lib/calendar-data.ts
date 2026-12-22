import { supabase } from '@/lib/supabase';
import { parseSettings, noteProblem, type CalendarNote, type CalendarSettings } from '@/lib/calendar-tools';

export async function loadSettings(): Promise<CalendarSettings | null> {
  const { data, error } = await supabase.from('calendar_settings').select('settings').maybeSingle();
  if (error) return null; // the table may not exist yet: the defaults are used
  return data ? parseSettings(data.settings) : null;
}

export async function saveSettings(settings: CalendarSettings): Promise<string | null> {
  const { error } = await supabase.from('calendar_settings').upsert({ settings }, { onConflict: 'user_id' });
  return error?.message ?? null;
}

export async function listNotes(workspaceId: string, from: string, to: string): Promise<{ notes: CalendarNote[]; error: string | null }> {
  const { data, error } = await supabase.from('calendar_notes').select('id, note_date, body, user_id')
    .eq('workspace_id', workspaceId).gte('note_date', from).lt('note_date', to).order('note_date').order('created_at').limit(1000);
  return { notes: (data ?? []) as CalendarNote[], error: error?.message ?? null };
}

export async function saveNote(workspaceId: string, id: string | null, date: string, body: string): Promise<string | null> {
  const bad = noteProblem(body, date);
  if (bad) return bad;
  const { data, error } = id
    ? await supabase.from('calendar_notes').update({ note_date: date, body: body.trim() }).eq('id', id).select('id')
    : await supabase.from('calendar_notes').insert({ workspace_id: workspaceId, note_date: date, body: body.trim() }).select('id');
  if (error) return error.message;
  return data?.length ? null : 'You cannot change this note.';
}

export async function deleteNote(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('calendar_notes').delete().eq('id', id).select('id');
  if (error) return error.message;
  return data?.length ? null : 'You cannot delete this note.';
}

/** Tags of the posts on screen: post id -> tag ids. */
export async function loadTagLinks(postIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < postIds.length; i += 200) {
    const { data } = await supabase.from('post_tag_links').select('post_id, tag_id').in('post_id', postIds.slice(i, i + 200));
    for (const l of data ?? []) (out[l.post_id] ??= []).push(l.tag_id);
  }
  return out;
}

/** Moves one post to a new time (drag and drop). The access rules and the guard of the database decide. */
export async function movePost(id: string, iso: string): Promise<string | null> {
  const { data, error } = await supabase.from('publishing_posts').update({ scheduled_at: iso })
    .eq('id', id).in('status', ['scheduled', 'queued', 'draft']).select('id');
  if (error) return error.message;
  return data?.length ? null : 'The post was not moved. It may have been changed by someone else, or you may not have access to it.';
}
