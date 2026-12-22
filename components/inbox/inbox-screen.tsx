'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { loadActiveMembers } from '@/lib/collaboration';
import { Button } from '@/components/ui/button';
import { Collapse } from '@/components/ux/collapse';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  EMPTY_DRAFT, EMPTY_FILTERS, LIST_PAGE, MESSAGE_PAGE, REFRESH_MS,
  type InboxAccount, type InboxConversation, type InboxFilters, type InboxMessage, type ReplyDraft, type ReplyMode, type WaTemplate,
  templateChoice, templatePreview, afterAttempt, afterQueued, clearStoredDrafts, draftKey, inboxHref, kindFromParam, loadStored, saveStored, storageKey, submitMode, appendPage, cursorOf, isNetworkError, makeGuard, mergeFirstPage, mergeMessages,
  olderMessagesCursor, prependOlderMessages, requestIdFor, resolveAction, shouldRefresh, sortMessages,
} from '@/lib/inbox';
import * as api from './api';
import { ConversationList, platformLabel } from './conversation-list';
import { DetailsPanel } from './details-panel';
import { ReplyBox } from './reply-box';
import { Thread } from './thread';
import { ArrowLeft, ChevronDown, Inbox, Star } from 'lucide-react';
import { cn } from '@/lib/utils';

type AccountsState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'error'; error: string }
  | { status: 'ready'; list: InboxAccount[] };

const makeId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      });

export function InboxScreen() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const wsId = workspace?.id ?? null;

  const [accounts, setAccounts] = useState<AccountsState>({ status: 'loading' });
  const [members, setMembers] = useState<{ user_id: string; name: string }[]>([]);
  const [saved, setSaved] = useState<api.SavedReply[]>([]);

  const [filters, setFilters] = useState<InboxFilters>(EMPTY_FILTERS);
  const [rows, setRows] = useState<InboxConversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snap, setSnap] = useState<InboxConversation | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'thread'>('list');
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [jumpKey, setJumpKey] = useState(0);

  const [drafts, setDrafts] = useState<Record<string, ReplyDraft>>({});
  const [modes, setModes] = useState<Record<string, ReplyMode>>({});
  const router = useRouter();
  const kindParam = kindFromParam(useSearchParams().get('type'));
  const kindParamRef = useRef(kindParam); kindParamRef.current = kindParam;
  const userIdRef = useRef<string | null>(null); userIdRef.current = user?.id ?? null;
  const draftsRef = useRef<Record<string, ReplyDraft>>({}); draftsRef.current = drafts;
  const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; } };
  const [sendError, setSendError] = useState<Record<string, string | null>>({});
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({});

  // Latest values for the timer and for answers that arrive later.
  const rowsRef = useRef<InboxConversation[]>([]); rowsRef.current = rows;
  const messagesRef = useRef<InboxMessage[]>([]); messagesRef.current = messages;
  const filtersRef = useRef(filters); filtersRef.current = filters;
  const selectedIdRef = useRef<string | null>(null); selectedIdRef.current = selectedId;
  const wsRef = useRef<string | null>(null); wsRef.current = wsId;
  const listGuard = useRef(makeGuard());
  const msgGuard = useRef(makeGuard());
  const accountsGuard = useRef(makeGuard());
  const busy = useRef({ list: false, more: false, older: false, messages: false });
  const sendLock = useRef<Set<string>>(new Set());

  const selected = rows.find((r) => r.id === selectedId) ?? (snap && snap.id === selectedId ? snap : null);
  useEffect(() => {
    const live = rows.find((r) => r.id === selectedId);
    if (live) setSnap(live);
  }, [rows, selectedId]);

  // ── Loading ────────────────────────────────────────────────────────────────

  const loadAccounts = useCallback(async (quiet: boolean) => {
    if (!wsId) return;
    const token = quiet ? accountsGuard.current.peek() : accountsGuard.current.next();
    if (!quiet) setAccounts({ status: 'loading' });
    const res = await api.listAccounts(wsId);
    if (!accountsGuard.current.isCurrent(token) || wsRef.current !== wsId) return;
    if (res.missing) setAccounts({ status: 'missing' });
    else if (res.error) { if (!quiet) setAccounts({ status: 'error', error: res.error }); }
    else setAccounts({ status: 'ready', list: res.data ?? [] });
  }, [wsId]);

  const loadList = useCallback(async (mode: 'reset' | 'refresh') => {
    if (!wsId) return;
    const guard = listGuard.current;
    const token = mode === 'reset' ? guard.next() : guard.peek();
    if (mode === 'reset') { setListLoading(true); setListError(null); }
    busy.current.list = true;
    const res = await api.listConversations(wsId, filtersRef.current, LIST_PAGE, { before: null, before_id: null });
    busy.current.list = false;
    if (!guard.isCurrent(token) || wsRef.current !== wsId) return; // an answer for an earlier filter or workspace
    if (res.missing) { setAccounts({ status: 'missing' }); setListLoading(false); return; }
    if (res.error) {
      if (mode === 'reset') { setListError(res.error); setRows([]); setHasMore(false); setListLoading(false); }
      return; // a failed refresh keeps what is on screen
    }
    const fresh = res.data ?? [];
    if (mode === 'reset') {
      setRows(fresh);
      setHasMore(fresh.length >= LIST_PAGE);
    } else {
      const before = rowsRef.current.length;
      setRows((prev) => mergeFirstPage(prev, fresh, LIST_PAGE));
      setHasMore((h) => (fresh.length < LIST_PAGE ? false : h || before <= LIST_PAGE));
    }
    setListLoading(false);
  }, [wsId]);

  const loadMore = async () => {
    if (!wsId || busy.current.more) return;
    const guard = listGuard.current;
    const token = guard.peek();
    busy.current.more = true;
    setLoadingMore(true);
    const res = await api.listConversations(wsId, filtersRef.current, LIST_PAGE, cursorOf(rowsRef.current));
    busy.current.more = false;
    setLoadingMore(false); // always, so the button never hangs
    if (!guard.isCurrent(token) || wsRef.current !== wsId) return;
    if (res.error) { toast({ title: 'Could not load more', description: res.error, variant: 'destructive' }); return; }
    const older = res.data ?? [];
    setRows((prev) => appendPage(prev, older));
    setHasMore(older.length >= LIST_PAGE);
  };

  const loadMessages = useCallback(async (convId: string, mode: 'reset' | 'refresh') => {
    const guard = msgGuard.current;
    const token = mode === 'reset' ? guard.next() : guard.peek();
    if (mode === 'reset') { setMessages([]); setMsgError(null); setMsgLoading(true); setHasOlder(false); }
    busy.current.messages = true;
    const res = await api.listMessages(convId, MESSAGE_PAGE, { before: null, before_id: null });
    busy.current.messages = false;
    if (!guard.isCurrent(token) || selectedIdRef.current !== convId) return; // another conversation is open now
    if (res.error) {
      if (mode === 'reset') { setMsgError(res.error); setMsgLoading(false); }
      return;
    }
    const fresh = res.data ?? [];
    if (mode === 'reset') {
      setMessages(sortMessages(fresh));
      setHasOlder(fresh.length >= MESSAGE_PAGE);
    } else {
      setMessages((prev) => mergeMessages(prev, fresh, MESSAGE_PAGE));
      if (fresh.length < MESSAGE_PAGE) setHasOlder(false);
    }
    setMsgLoading(false);
  }, []);

  const loadOlder = async () => {
    const convId = selectedIdRef.current;
    if (!convId || busy.current.older) return;
    const guard = msgGuard.current;
    const token = guard.peek();
    busy.current.older = true;
    setLoadingOlder(true);
    const res = await api.listMessages(convId, MESSAGE_PAGE, olderMessagesCursor(messagesRef.current));
    busy.current.older = false;
    setLoadingOlder(false);
    if (!guard.isCurrent(token) || selectedIdRef.current !== convId) return;
    if (res.error) { toast({ title: 'Could not load older messages', description: res.error, variant: 'destructive' }); return; }
    const older = res.data ?? [];
    setMessages((prev) => prependOlderMessages(prev, older));
    setHasOlder(older.length >= MESSAGE_PAGE);
  };

  // Workspace change: start clean.
  useEffect(() => {
    setSelectedId(null); setSnap(null); setMessages([]); setRows([]); setMobileView('list');
    const start = { ...EMPTY_FILTERS, kind: kindParamRef.current };
    setFilters(start); filtersRef.current = start;
    setDrafts({}); setModes({}); setSendError({});
    msgGuard.current.next();
    if (!wsId) return;
    loadAccounts(false);
    loadList('reset');
    api.listSavedReplies(wsId).then((r) => { if (wsRef.current === wsId) setSaved(r.data ?? []); });
    loadActiveMembers(wsId).then((r) => { if (wsRef.current === wsId) setMembers(r.members.map((m) => ({ user_id: m.user_id, name: m.name }))); });
  }, [wsId]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeFilters = (next: InboxFilters) => {
    setFilters(next);
    filtersRef.current = next;
    loadList('reset');
    // The address and the kind filter stay equal.
    if (next.kind !== kindParamRef.current) router.replace(inboxHref(next.kind));
  };

  // The tabs change the address; the filter follows.
  useEffect(() => {
    if (!wsRef.current || filtersRef.current.kind === kindParam) return;
    const next = { ...filtersRef.current, kind: kindParam };
    setFilters(next); filtersRef.current = next;
    loadList('reset');
  }, [kindParam]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drafts of a user who signs out or changes are removed from the session.
  const lastUser = useRef<string | null>(null);
  useEffect(() => {
    const id = user?.id ?? null;
    if (lastUser.current && lastUser.current !== id) clearStoredDrafts(store(), lastUser.current);
    lastUser.current = id;
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (c: InboxConversation) => {
    setSelectedId(c.id); selectedIdRef.current = c.id;
    setSnap(c);
    setMobileView('thread');
    setDetailsOpen(false);
    restoreDrafts(c.id);
    loadMessages(c.id, 'reset');
    if (!c.is_read) change(c.id, { is_read: true });
  };

  // One timer, only while the page is visible. It also runs when the tab comes back.
  const refreshAll = useCallback(() => {
    if (!shouldRefresh(document.visibilityState, busy.current.list || busy.current.more || busy.current.older)) return;
    loadList('refresh');
    loadAccounts(true);
    const id = selectedIdRef.current;
    if (id && !busy.current.messages) loadMessages(id, 'refresh');
  }, [loadList, loadAccounts, loadMessages]);
  const refreshRef = useRef(refreshAll); refreshRef.current = refreshAll;
  useEffect(() => {
    const t = setInterval(() => refreshRef.current(), REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') refreshRef.current(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  // ── Changes ────────────────────────────────────────────────────────────────

  const change = async (id: string, changes: Record<string, unknown>) => {
    const apply = (c: InboxConversation): InboxConversation => ({ ...c, ...changes } as InboxConversation);
    const prevRow = rowsRef.current.find((r) => r.id === id) ?? snap;
    setRows((prev) => prev
      .map((r) => (r.id === id ? apply(r) : r))
      .filter((r) => r.id !== id || r.status === filtersRef.current.status));
    setSnap((s) => (s && s.id === id ? apply(s) : s));
    const err = await api.updateConversation(id, changes);
    if (err) {
      toast({ title: 'Could not save the change', description: err, variant: 'destructive' });
      if (prevRow) setSnap((s) => (s && s.id === id ? prevRow : s));
      loadList('refresh');
      return;
    }
    if ('is_read' in changes || 'status' in changes) loadAccounts(true);
  };

  // ── Sending ────────────────────────────────────────────────────────────────

  const modeOf = (id: string): ReplyMode => modes[id] ?? 'reply';
  const draftOf = (id: string, mode: ReplyMode = modeOf(id)) => drafts[draftKey(id, mode)] ?? EMPTY_DRAFT;
  const keyOf = (id: string, what: ReplyMode | 'mode') => storageKey(userIdRef.current ?? '', wsRef.current ?? '', id, what);
  const setDraft = (id: string, mode: ReplyMode, fn: (d: ReplyDraft) => ReplyDraft) => {
    const k = draftKey(id, mode);
    const next = fn(draftsRef.current[k] ?? EMPTY_DRAFT);
    draftsRef.current = { ...draftsRef.current, [k]: next };
    setDrafts(draftsRef.current);
    saveStored(store(), keyOf(id, mode), next.text);
  };
  const setMode = (id: string, mode: ReplyMode) => {
    setModes((m) => ({ ...m, [id]: mode }));
    saveStored(store(), keyOf(id, 'mode'), mode === 'note' ? 'note' : '');
  };
  // Text typed before a reload or a visit to another page comes back.
  const restoreDrafts = (id: string) => {
    for (const mode of ['reply', 'note'] as const) {
      const k = draftKey(id, mode);
      if (draftsRef.current[k]?.text) continue;
      const text = loadStored(store(), keyOf(id, mode));
      if (text) { draftsRef.current = { ...draftsRef.current, [k]: { ...EMPTY_DRAFT, text } }; }
    }
    setDrafts(draftsRef.current);
    setModes((m) => (m[id] ? m : loadStored(store(), keyOf(id, 'mode')) === 'note' ? { ...m, [id]: 'note' } : m));
  };
  const refreshThread = (id: string) => { loadMessages(id, 'refresh'); loadList('refresh'); };

  const submit = async () => {
    const conv = selected;
    if (!conv || sendLock.current.has(conv.id)) return;
    const id = conv.id;
    // Exactly the mode that is shown. A refresh cannot turn a note into a reply.
    const mode = modeOf(id);
    const action = submitMode(mode, conv.can_reply);
    if (action === 'blocked') return;
    const text = draftOf(id, mode).text.trim();
    if (!text) return;
    const asNote = action === 'note';
    sendLock.current.add(id);
    setSendingIds((s) => ({ ...s, [id]: true }));
    setSendError((s) => ({ ...s, [id]: null }));
    try {
      if (asNote) {
        const res = await api.addNote(id, text);
        if (res.error) { setSendError((s) => ({ ...s, [id]: `Note not saved: ${res.error}` })); return; }
        setDraft(id, 'note', (d) => afterQueued(d, text));
        setJumpKey((k) => k + 1);
        refreshThread(id);
        return;
      }
      const requestId = requestIdFor(draftOf(id, 'reply'), text, makeId);
      setDraft(id, 'reply', (d) => afterAttempt(d, text, requestId)); // kept if this try fails
      const queued = await api.queueReply(id, requestId, text, null);
      if (queued.error || !queued.data) {
        setSendError((s) => ({
          ...s,
          [id]: isNetworkError({ message: queued.error ?? '' })
            ? 'No connection. Your text is still here. Try again.'
            : `Not sent: ${queued.error ?? 'no answer'}. Your text is still here.`,
        }));
        return;
      }
      setDraft(id, 'reply', (d) => afterQueued(d, text));
      setJumpKey((k) => k + 1);
      await loadMessages(id, 'refresh');
      // The message is queued for good. If this call fails the server sends it later or marks it.
      const sendErr = await api.sendMessage(queued.data);
      if (sendErr) toast({ title: 'Reply is queued', description: 'It will be sent shortly. Check the status in the thread.' });
      refreshThread(id);
    } finally {
      sendLock.current.delete(id);
      setSendingIds((s) => ({ ...s, [id]: false }));
    }
  };

  // WhatsApp templates (ADR-013). The same choice is the same request, so a retry after a network error makes no second message.
  const templateRequests = useRef<Record<string, { key: string; id: string }>>({});
  const sendTemplate = async (t: WaTemplate, values: Record<string, string>) => {
    const conv = selected;
    if (!conv || sendLock.current.has(conv.id)) return;
    const id = conv.id;
    const choice = templateChoice(t, values);
    const key = JSON.stringify(choice);
    const prev = templateRequests.current[id];
    const requestId = prev && prev.key === key ? prev.id : makeId();
    templateRequests.current[id] = { key, id: requestId };
    sendLock.current.add(id);
    setSendingIds((s) => ({ ...s, [id]: true }));
    setSendError((s) => ({ ...s, [id]: null }));
    try {
      const queued = await api.queueTemplate(id, requestId, choice, templatePreview(t, values));
      if (queued.error || !queued.data) {
        setSendError((s) => ({
          ...s,
          [id]: isNetworkError({ message: queued.error ?? '' }) ? 'No connection. Try again.' : `Not sent: ${queued.error ?? 'no answer'}`,
        }));
        return;
      }
      delete templateRequests.current[id];
      setJumpKey((k) => k + 1);
      await loadMessages(id, 'refresh');
      const sendErr = await api.sendMessage(queued.data);
      if (sendErr) toast({ title: 'Template is queued', description: 'It will be sent shortly. Check the status in the thread.' });
      refreshThread(id);
    } finally {
      sendLock.current.delete(id);
      setSendingIds((s) => ({ ...s, [id]: false }));
    }
  };

  const resolve = async (m: InboxMessage, action: 'retry' | 'mark_sent' | 'send_again') => {
    const id = selectedIdRef.current;
    if (!id || resolvingId) return;
    setResolvingId(m.id);
    const err = await api.resolveReply(m.id, resolveAction(action));
    if (err) {
      toast({ title: 'Could not update the reply', description: err, variant: 'destructive' });
    } else if (action !== 'mark_sent') {
      const sendErr = await api.sendMessage(m.id);
      if (sendErr) toast({ title: 'Reply is queued', description: 'It will be sent shortly.' });
    }
    setResolvingId(null);
    if (selectedIdRef.current === id) refreshThread(id);
  };

  // ── Page states ────────────────────────────────────────────────────────────

  if (!wsId || accounts.status === 'loading') {
    return <div className="p-6" role="status" aria-label="Loading inbox"><SkeletonList count={6} /></div>;
  }
  if (accounts.status === 'missing') {
    return <EmptyState icon={Inbox} title="Inbox is not switched on yet" description="It will show up here as soon as it is ready." className="h-full" />;
  }
  if (accounts.status === 'error') {
    return <ErrorState title="Could not load the inbox" message={accounts.error} onRetry={() => { loadAccounts(false); loadList('reset'); }} className="h-full" />;
  }
  const list = accounts.list;
  if (list.length === 0) {
    return <EmptyState icon={Inbox} title="No accounts yet" description="Connect a Facebook, Instagram or WhatsApp Business account to get its messages and comments here."
      actionLabel="Go to accounts" actionHref="/dashboard/accounts" className="h-full" />;
  }
  const disabled = list.filter((a) => !a.is_enabled);
  if (disabled.length === list.length) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="text-2xl font-bold text-foreground">Inbox</h1>
        <p className="text-sm text-muted-foreground">The inbox is not enabled for any of your accounts yet.</p>
        <DisabledList accounts={disabled} />
      </div>
    );
  }

  const showThread = !!selected && mobileView === 'thread';
  const convDraft = selected ? draftOf(selected.id) : EMPTY_DRAFT;

  return (
    <div className="flex h-full overflow-hidden bg-background animate-fade-in">
      <div className={cn('w-full flex-shrink-0 flex-col border-r border-border bg-background md:w-80 lg:w-96', showThread ? 'hidden md:flex' : 'flex')}>
        {disabled.length > 0 && (
          <details className="border-b border-border/70 bg-warning-soft px-4 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-foreground">Inbox is off for {disabled.length} {disabled.length === 1 ? 'account' : 'accounts'}</summary>
            <div className="pt-2"><DisabledList accounts={disabled} /></div>
          </details>
        )}
        <div className="min-h-0 flex-1">
          <ConversationList
            accounts={list} members={members} userId={user?.id ?? null}
            filters={filters} onFilters={changeFilters}
            rows={rows} loading={listLoading} error={listError}
            hasMore={hasMore} loadingMore={loadingMore} activeId={selectedId}
            onSelect={select} onLoadMore={loadMore} onRetry={() => loadList('reset')}
          />
        </div>
      </div>

      {selected ? (
        <>
          <div className={cn('min-w-0 flex-1 flex-col', showThread ? 'flex' : 'hidden md:flex')}>
            <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-background px-3 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                <Button variant="ghost" size="icon" className="md:hidden" aria-label="Back to conversations" onClick={() => setMobileView('list')}>
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </Button>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold text-foreground">{selected.contact_name || selected.contact_handle || 'Unknown'}</h2>
                  <p className="truncate text-xs text-muted-foreground">{platformLabel(selected.platform)}{selected.account_name ? ` · ${selected.account_name}` : ''}</p>
                </div>
              </div>
              <div className="flex flex-shrink-0 items-center gap-1">
                <button type="button" onClick={() => change(selected.id, { is_starred: !selected.is_starred })} aria-pressed={selected.is_starred}
                  aria-label={selected.is_starred ? 'Remove star' : 'Star conversation'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Star className={cn('h-5 w-5', selected.is_starred ? 'fill-warning text-warning' : 'text-muted-foreground')} aria-hidden="true" />
                </button>
                <Button variant="ghost" size="sm" className="xl:hidden" aria-expanded={detailsOpen} aria-controls="inbox-details-inline" onClick={() => setDetailsOpen(!detailsOpen)}>
                  Details<ChevronDown className={cn('ml-1 h-4 w-4 transition-transform', detailsOpen && 'rotate-180')} aria-hidden="true" />
                </Button>
              </div>
            </div>
            <Collapse id="inbox-details-inline" open={detailsOpen} className="xl:hidden">
              <div className="max-h-[60vh] overflow-y-auto border-b border-border/70 bg-background">
                {detailsOpen && <DetailsPanel conv={selected} members={members} onChange={(c) => change(selected.id, c)} />}
              </div>
            </Collapse>
            <Thread
              conversationId={selected.id} messages={messages} loading={msgLoading} error={msgError}
              hasOlder={hasOlder} loadingOlder={loadingOlder} onOlder={loadOlder}
              onRetryLoad={() => loadMessages(selected.id, 'reset')}
              onResolve={resolve} resolvingId={resolvingId} jumpKey={jumpKey}
            />
            <ReplyBox
              key={selected.id} conv={selected} text={convDraft.text}
              onText={(t) => setDraft(selected.id, modeOf(selected.id), (d) => ({ ...d, text: t }))}
              mode={modeOf(selected.id)} onMode={(m) => setMode(selected.id, m)}
              busy={!!sendingIds[selected.id]} error={sendError[selected.id] ?? null}
              saved={saved} onSubmit={submit} onTemplate={sendTemplate}
            />
          </div>
          <aside aria-label="Conversation details" className="hidden w-72 flex-shrink-0 overflow-y-auto border-l border-border bg-background xl:block">
            <DetailsPanel key={selected.id} conv={selected} members={members} onChange={(c) => change(selected.id, c)} />
          </aside>
        </>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center bg-muted/60 md:flex">
          <Inbox className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-base font-semibold text-foreground">Select a conversation</p>
          <p className="mt-1 text-sm text-muted-foreground">Choose one from the list to read it.</p>
        </div>
      )}
    </div>
  );
}

function DisabledList({ accounts }: { accounts: InboxAccount[] }) {
  return (
    <ul className="space-y-2">
      {accounts.map((a) => (
        <li key={a.account_id} className="rounded-lg border border-border bg-background p-3 text-sm">
          <p className="font-medium text-foreground">{a.name || a.username || 'Account'} <span className="font-normal text-muted-foreground">({platformLabel(a.platform)})</span></p>
          <p className="mt-0.5 break-words text-muted-foreground">{a.reason || 'Not enabled.'}</p>
        </li>
      ))}
    </ul>
  );
}
