import { supabase } from '@/lib/supabase';

// Queue templates (ADR-018). The database picks the slots and checks every right.

export interface TemplateSlot { weekday: number; time: string } // weekday 1 = Monday ... 7 = Sunday

export interface QueueTemplate {
  id: string;
  workspace_id: string;
  name: string;
  is_default: boolean;
  slots: TemplateSlot[];
  account_ids: string[];
}

export const WEEKDAYS = [
  { n: 1, short: 'Mon', long: 'Monday' }, { n: 2, short: 'Tue', long: 'Tuesday' },
  { n: 3, short: 'Wed', long: 'Wednesday' }, { n: 4, short: 'Thu', long: 'Thursday' },
  { n: 5, short: 'Fri', long: 'Friday' }, { n: 6, short: 'Sat', long: 'Saturday' },
  { n: 7, short: 'Sun', long: 'Sunday' },
];

export const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** "HH:MM" from the database ("HH:MM:SS") or from a time input. */
export function normalizeTime(t: string): string { return (t ?? '').slice(0, 5); }

/** "14:30" -> "2:30 PM" */
export function timeLabel(t: string): string {
  const [h, m] = normalizeTime(t).split(':').map((x) => parseInt(x, 10));
  if (isNaN(h) || isNaN(m)) return t;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function sortSlots(slots: TemplateSlot[]): TemplateSlot[] {
  return [...slots].sort((a, b) => a.weekday - b.weekday || a.time.localeCompare(b.time));
}

/** Adds `time` to every listed weekday. Duplicates are not added. Invalid time: nothing changes. */
export function addTime(slots: TemplateSlot[], weekdays: number[], time: string): TemplateSlot[] {
  const t = normalizeTime(time);
  if (!TIME_RE.test(t)) return slots;
  const next = [...slots];
  for (const d of weekdays) {
    if (d >= 1 && d <= 7 && !next.some((s) => s.weekday === d && s.time === t)) next.push({ weekday: d, time: t });
  }
  return sortSlots(next);
}

export function removeTime(slots: TemplateSlot[], weekday: number, time: string): TemplateSlot[] {
  return slots.filter((s) => !(s.weekday === weekday && s.time === time));
}

export function slotsOfDay(slots: TemplateSlot[], weekday: number): TemplateSlot[] {
  return sortSlots(slots.filter((s) => s.weekday === weekday));
}

/** One line for the list: "12 times a week". */
export function weeklySummary(slots: TemplateSlot[]): string {
  const n = slots.length;
  return n === 0 ? 'No times yet' : `${n} ${n === 1 ? 'time' : 'times'} a week`;
}

export async function listQueueTemplates(workspaceId: string): Promise<{ templates: QueueTemplate[]; error: string | null }> {
  const { data: tpls, error } = await supabase.from('queue_templates')
    .select('id, workspace_id, name, is_default').eq('workspace_id', workspaceId).order('created_at').limit(500);
  if (error) return { templates: [], error: error.message };
  const ids = (tpls ?? []).map((t: any) => t.id as string);
  if (ids.length === 0) return { templates: [], error: null };

  // Pages of 1000 rows: slots and assignments can pass the limit.
  const slotRows: any[] = [];
  for (;;) {
    const { data, error: e } = await supabase.from('queue_template_slots').select('template_id, weekday, slot_time')
      .in('template_id', ids).order('template_id').order('weekday').order('slot_time').range(slotRows.length, slotRows.length + 999);
    if (e) return { templates: [], error: e.message };
    slotRows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const accRows: any[] = [];
  for (;;) {
    const { data, error: e } = await supabase.from('queue_template_accounts').select('template_id, account_id')
      .in('template_id', ids).order('account_id').range(accRows.length, accRows.length + 999);
    if (e) return { templates: [], error: e.message };
    accRows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const templates = (tpls ?? []).map((t: any): QueueTemplate => ({
    id: t.id, workspace_id: t.workspace_id, name: t.name, is_default: t.is_default,
    slots: sortSlots(slotRows.filter((s) => s.template_id === t.id).map((s) => ({ weekday: s.weekday, time: normalizeTime(s.slot_time) }))),
    account_ids: accRows.filter((a) => a.template_id === t.id).map((a) => a.account_id),
  }));
  return { templates, error: null };
}

async function call(fn: string, args: Record<string, unknown>): Promise<{ data: any; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  return { data, error: error?.message ?? null };
}

export async function saveQueueTemplate(
  id: string | null, workspaceId: string, name: string, slots: TemplateSlot[], makeDefault: boolean,
): Promise<{ id: string | null; error: string | null }> {
  const r = await call('save_queue_template', { p_id: id, p_workspace_id: workspaceId, p_name: name, p_slots: slots, p_make_default: makeDefault });
  return { id: r.error ? null : (r.data as string), error: r.error };
}
export const setDefaultQueueTemplate = async (id: string) => (await call('set_default_queue_template', { p_template_id: id })).error;
export const deleteQueueTemplate = async (id: string) => (await call('delete_queue_template', { p_template_id: id })).error;
export const setTemplateAccounts = async (id: string, accountIds: string[]) => (await call('set_template_accounts', { p_template_id: id, p_account_ids: accountIds })).error;

/** Next free slots of an account in the workspace time zone. */
export async function nextQueueSlots(accountId: string, workspaceId: string, count = 1): Promise<{ slots: string[]; error: string | null }> {
  const r = await call('next_queue_slots', { p_account_id: accountId, p_workspace_id: workspaceId, p_count: count });
  return { slots: r.error ? [] : ((r.data ?? []) as string[]), error: r.error };
}

/** Call after the posts were inserted with the slots, so "Requeue" knows them. */
export const markPostsQueued = async (postIds: string[]) => (await call('mark_posts_queued', { p_post_ids: postIds })).error;

export async function requeueAccountPosts(accountId: string, workspaceId: string): Promise<{ moved: number; error: string | null }> {
  const r = await call('requeue_account_posts', { p_account_id: accountId, p_workspace_id: workspaceId });
  return { moved: r.error ? 0 : Number(r.data ?? 0), error: r.error };
}
