// Pure rules for the composer, the post drafts and the approval list (ADR-007).
// No database or React code here, so the rules can be tested alone.

export type ComposeMode = 'now' | 'schedule' | 'queue' | 'draft';

export const PICKER_ROWS = 200; // the most rows the account list draws at once
export const CHIP_MAX = 20; // the most chips of selected accounts

export interface PickerAccount {
  id: string;
  platform: string;
  name: string;
  handle?: string | null;
  connection_status?: string | null;
}

export const isConnectedAccount = (a: { connection_status?: string | null }): boolean =>
  !a.connection_status || a.connection_status === 'connected';

/** Accounts that match the search text (name or handle) and the platform ('all' = any). */
export function filterPickerAccounts<T extends PickerAccount>(accounts: T[], search: string, platform: string): T[] {
  const q = search.trim().toLowerCase().replace(/^@+/, '');
  return accounts.filter((a) => {
    if (platform && platform !== 'all' && a.platform !== platform) return false;
    if (!q) return true;
    return a.name.toLowerCase().includes(q) || (a.handle ?? '').toLowerCase().replace(/^@+/, '').includes(q);
  });
}

/** The rows to draw and how many matches are left out. */
export function pickerView<T>(matches: T[], limit = PICKER_ROWS): { rows: T[]; more: number } {
  return { rows: matches.slice(0, limit), more: Math.max(0, matches.length - limit) };
}

export const moreMatchText = (n: number): string => `${n} more match. Search to see them.`;

/** Adds every connected account that matches, also those not drawn. Accounts that need reconnecting are skipped. */
export function selectShown(selected: string[], rows: PickerAccount[]): string[] {
  const next = [...selected];
  const have = new Set(selected);
  for (const r of rows) {
    if (isConnectedAccount(r) && !have.has(r.id)) { next.push(r.id); have.add(r.id); }
  }
  return next;
}

/** Chips for the first `max` selected accounts, and how many more are selected. */
export function chipView(selected: string[], max = CHIP_MAX): { chips: string[]; extra: number } {
  return { chips: selected.slice(0, max), extra: Math.max(0, selected.length - max) };
}

// ── Approval ──────────────────────────────────────────────────────────────────

/** A saved draft is not sent anywhere, so only the other three ways go through approval. */
export const usesApproval = (mode: ComposeMode, needs: boolean): boolean => needs && mode !== 'draft';

export const APPROVAL_NOTICE = 'Your post goes out after approval.';

export function approvalNotice(mode: ComposeMode, needs: boolean): string | null {
  return usesApproval(mode, needs) ? APPROVAL_NOTICE : null;
}

export function submitLabel(mode: ComposeMode, needs: boolean, count: number): string {
  if (usesApproval(mode, needs)) return 'Send for approval';
  if (mode === 'now') return count > 0 ? `Publish to ${count} Account${count !== 1 ? 's' : ''}` : 'Publish';
  if (mode === 'schedule') return 'Schedule post';
  if (mode === 'queue') return 'Add to queue';
  return 'Save as draft';
}

/** A post that needs approval is always stored as a draft, never as publishing or scheduled. */
export function rowStatus(mode: ComposeMode, needs: boolean): 'publishing' | 'draft' | 'scheduled' {
  if (usesApproval(mode, needs) || mode === 'draft') return 'draft';
  return mode === 'now' ? 'publishing' : 'scheduled';
}

/** The wanted time. "Now" and drafts have none. */
export function rowScheduledAt(mode: ComposeMode, scheduledIso: string | null, queueSlotIso: string | null): string | null {
  if (mode === 'schedule') return scheduledIso;
  if (mode === 'queue') return queueSlotIso;
  return null;
}

// ── Editing a saved post ──────────────────────────────────────────────────────

/** Only the user's own drafts, in this workspace, can be opened for editing. */
export function isOwnDraft(
  row: { user_id?: string | null; status?: string | null; workspace_id?: string | null } | null | undefined,
  userId: string | null | undefined,
  workspaceId: string | null | undefined,
): boolean {
  if (!row || !userId || row.user_id !== userId || row.status !== 'draft') return false;
  return !row.workspace_id || row.workspace_id === workspaceId;
}

/** A post that has not gone out yet: a draft, or one that waits for its time. */
export const EDITABLE_STATUSES = ['draft', 'scheduled', 'queued'];

/** Only the user's own posts that have not gone out, in this workspace, can be opened for editing. */
export function isOwnEditable(
  row: { user_id?: string | null; status?: string | null; workspace_id?: string | null } | null | undefined,
  userId: string | null | undefined,
  workspaceId: string | null | undefined,
): boolean {
  if (!row || !userId || row.user_id !== userId || !EDITABLE_STATUSES.includes(row.status ?? '')) return false;
  return !row.workspace_id || row.workspace_id === workspaceId;
}

/**
 * Which account updates the opened row and which ones get a new row. The row keeps its
 * own account if it is still selected, otherwise the first selected account takes it.
 */
export function planRows(targetIds: string[], editing: { accountId: string | null } | null): { updateAccountId: string | null; insertAccountIds: string[] } {
  if (!editing || targetIds.length === 0) return { updateAccountId: null, insertAccountIds: [...targetIds] };
  const keep = editing.accountId && targetIds.includes(editing.accountId) ? editing.accountId : targetIds[0];
  return { updateAccountId: keep, insertAccountIds: targetIds.filter((id) => id !== keep) };
}

export interface ApprovalFields {
  approval_status?: string | null;
  approval_note?: string | null;
}

/** Approval state of a draft for display, or null when it was never sent. */
export function approvalLabel(post: ApprovalFields): { text: string; tone: 'warning' | 'destructive' } | null {
  if (post.approval_status === 'pending') return { text: 'Waiting for approval', tone: 'warning' };
  if (post.approval_status === 'rejected') {
    const note = post.approval_note?.trim();
    return { text: note ? `Rejected: ${note}` : 'Rejected', tone: 'destructive' };
  }
  return null;
}

/** A draft can be sent for approval unless it is already waiting or approved. */
export const canSendForApproval = (post: ApprovalFields): boolean =>
  !post.approval_status || post.approval_status === 'none' || post.approval_status === 'rejected';

/** Editing a waiting or approved post sets it back, so the author is told first. */
export function editResetsApproval(post: ApprovalFields): boolean {
  return post.approval_status === 'approved' || post.approval_status === 'pending';
}

export const RESET_NOTICE = 'This post is already approved or waiting. If you change it, it needs approval again.';

// ── Review ────────────────────────────────────────────────────────────────────

/** True when the wanted time is missing or already past, so the post is scheduled for now. */
export function wantedTimePassed(scheduledAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!scheduledAt) return true;
  const t = Date.parse(scheduledAt);
  return Number.isNaN(t) || t <= now;
}

export const PAST_TIME_NOTICE = 'It will be published now.';

/** Message after an approval. `status` is what the database returned. */
export function approvedMessage(status: string | null, scheduledAt: string | null | undefined, now: number = Date.now()): string {
  const state = status ? ` Status: ${status}.` : '';
  if (wantedTimePassed(scheduledAt, now)) return `Approved.${state} ${PAST_TIME_NOTICE}`;
  return `Approved.${state} It goes out at the wanted time.`;
}

const OWN_MEDIA = '/storage/v1/object/public/post-media/';

/** What the approver must know besides the text: video title, who can see it, and files we do not store. */
export function reviewDetails(post: {
  platform: string; title?: string | null; media_urls?: string[] | null; metadata?: Record<string, unknown> | null;
}): string[] {
  const out: string[] = [];
  const meta = (post.metadata ?? {}) as { youtube?: { privacyStatus?: string }; tiktok?: { privacyLevel?: string } };
  if (post.platform === 'youtube') out.push(`Video title: ${post.title || 'none'}`);
  const privacy = post.platform === 'youtube' ? meta.youtube?.privacyStatus : post.platform === 'tiktok' ? meta.tiktok?.privacyLevel : undefined;
  if (privacy) out.push(`Privacy: ${privacy.toLowerCase().replace(/_/g, ' ')}`);
  if ((post.media_urls ?? []).some((u) => !u.includes(OWN_MEDIA))) {
    out.push('A file of this post is stored on another site and can change after approval');
  }
  return out;
}
