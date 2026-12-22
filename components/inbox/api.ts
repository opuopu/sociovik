import { supabase } from '@/lib/supabase';
import {
  type Cursor, type InboxAccount, type InboxTag, type InboxView, type InboxConversation, type InboxFilters, type InboxMessage, type WaTemplate,
  filtersToJson, isMissingFunction, templateChoice,
} from '@/lib/inbox';

// Every call goes through a database function of ADR-008. There is no direct table write here.

export interface Result<T> { data: T | null; error: string | null; missing: boolean }

type Err = { code?: string; message?: string; name?: string } | null;
const fail = <T,>(e: Err): Result<T> => ({ data: null, error: e?.message || 'Something went wrong', missing: isMissingFunction(e) });
const ok = <T,>(data: T): Result<T> => ({ data, error: null, missing: false });

export async function listAccounts(workspaceId: string): Promise<Result<InboxAccount[]>> {
  const { data, error } = await supabase.rpc('list_inbox_accounts', { p_workspace_id: workspaceId });
  return error ? fail(error) : ok((data ?? []) as InboxAccount[]);
}

export async function listConversations(
  workspaceId: string, filters: InboxFilters, limit: number, cursor: Cursor,
): Promise<Result<InboxConversation[]>> {
  const { data, error } = await supabase.rpc('list_inbox_conversations', {
    p_workspace_id: workspaceId,
    p_filters: filtersToJson(filters),
    p_limit: limit,
    p_before: cursor.before,
    p_before_id: cursor.before_id,
  });
  return error ? fail(error) : ok((data ?? []) as InboxConversation[]);
}

export async function listMessages(conversationId: string, limit: number, cursor: Cursor): Promise<Result<InboxMessage[]>> {
  const { data, error } = await supabase.rpc('list_inbox_messages', {
    p_conversation_id: conversationId, p_limit: limit, p_before: cursor.before, p_before_id: cursor.before_id,
  });
  return error ? fail(error) : ok((data ?? []) as InboxMessage[]);
}

export async function updateConversation(id: string, changes: Record<string, unknown>): Promise<string | null> {
  const { error } = await supabase.rpc('update_inbox_conversation', { p_conversation_id: id, p_changes: changes });
  return error?.message ?? null;
}

export async function addNote(id: string, content: string): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('add_inbox_note', { p_conversation_id: id, p_content: content });
  return error ? fail(error) : ok(data as string);
}

/** The same request id gives the same message, so this can be repeated after a network error. */
export async function queueReply(id: string, requestId: string, content: string, replyTo: string | null): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('queue_inbox_reply', {
    p_conversation_id: id, p_request_id: requestId, p_content: content, p_reply_to: replyTo,
  });
  return error ? fail(error) : ok(data as string);
}

/** A WhatsApp template (ADR-013). The server checks it and the rights again; the same request id gives the same message. */
export async function queueTemplate(
  id: string, requestId: string, choice: ReturnType<typeof templateChoice>, preview: string,
): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('queue_inbox_template', {
    p_conversation_id: id, p_request_id: requestId, p_template: choice, p_preview: preview,
  });
  return error ? fail(error) : ok(data as string);
}

/** The approved templates of a WhatsApp number, read from Meta by the edge function. */
export async function listTemplates(accountId: string): Promise<Result<WaTemplate[]>> {
  const { data, error } = await supabase.functions.invoke('social-inbox', { body: { action: 'templates', account_id: accountId } });
  if (error) {
    // The function answers with a short text for the person; read it when there is one.
    let message = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (typeof body?.error === 'string') message = body.error;
    } catch { /* keep the general text */ }
    return { data: null, error: message || 'Could not load the templates', missing: false };
  }
  return ok(((data as { templates?: WaTemplate[] })?.templates ?? []) as WaTemplate[]);
}

export async function resolveReply(messageId: string, action: 'retry' | 'mark_sent'): Promise<string | null> {
  const { error } = await supabase.rpc('resolve_inbox_reply', { p_message_id: messageId, p_action: action });
  return error?.message ?? null;
}

/** Asks the edge function to send one queued message. An error here is not fatal: the message stays queued and the cron picks it up. */
export async function sendMessage(messageId: string): Promise<string | null> {
  const { error } = await supabase.functions.invoke('social-inbox', { body: { action: 'send', message_id: messageId } });
  return error?.message ?? null;
}

export async function deleteConversation(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_inbox_conversation', { p_conversation_id: id });
  return error?.message ?? null;
}

export interface SavedReply { id: string; name: string; content: string }

// Saved replies stay per workspace and are plain reads of their own table.
export async function listSavedReplies(workspaceId: string): Promise<Result<SavedReply[]>> {
  const { data, error } = await supabase
    .from('inbox_saved_replies')
    .select('id, name, content')
    .eq('workspace_id', workspaceId)
    .order('name')
    .limit(200);
  return error ? fail(error) : ok((data ?? []) as SavedReply[]);
}

// ── Inboxes, tags and the contact note (ADR-023) ─────────────────────────────

export async function listViews(workspaceId: string): Promise<Result<InboxView[]>> {
  const { data, error } = await supabase.rpc('list_inbox_views', { p_workspace_id: workspaceId });
  return error ? fail(error) : ok(((data ?? []) as InboxView[]).map((v) => ({ ...v, unread_count: Number(v.unread_count) || 0 })));
}

export async function saveView(workspaceId: string, viewId: string | null, name: string, accountIds: string[]): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('save_inbox_view', {
    p_workspace_id: workspaceId, p_view_id: viewId, p_name: name, p_account_ids: accountIds,
  });
  return error ? fail(error) : ok(data as string);
}

export async function deleteView(viewId: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_inbox_view', { p_view_id: viewId });
  return error?.message ?? null;
}

export async function listTags(workspaceId: string): Promise<Result<InboxTag[]>> {
  const { data, error } = await supabase.rpc('list_inbox_tags', { p_workspace_id: workspaceId });
  return error ? fail(error) : ok(((data ?? []) as InboxTag[]).map((t) => ({ ...t, conversation_count: Number(t.conversation_count) || 0 })));
}

export async function getNote(conversationId: string): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('get_inbox_note', { p_conversation_id: conversationId });
  return error ? fail(error) : ok((data as string | null) ?? '');
}

export async function setNote(conversationId: string, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('set_inbox_note', { p_conversation_id: conversationId, p_note: note });
  return error?.message ?? null;
}
