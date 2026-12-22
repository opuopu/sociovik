'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Collapse } from '@/components/ux/collapse';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { PLATFORM_PUBLISH_CONFIG } from '@/lib/publish';
import {
  type InboxAccount, type InboxConversation, type InboxFilters, KIND_LABELS, activeFilterCount, timeAgo, windowLeft,
} from '@/lib/inbox';
import { PLATFORM_META } from '@/lib/social';
import { cn } from '@/lib/utils';
import { ChevronDown, Inbox, Search, Star } from 'lucide-react';

export const platformLabel = (p: string) => PLATFORM_PUBLISH_CONFIG[p]?.label ?? p;

/** A small mark in the network's color, next to its name. */
export function PlatformMark({ platform }: { platform: string }) {
  const meta = PLATFORM_META[platform];
  if (!meta) return null;
  return (
    <span aria-hidden="true" className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded text-[10px] font-bold leading-none text-white"
      style={{ backgroundColor: meta.color === '#000000' ? '#1a1a1a' : meta.color }}>
      {meta.icon}
    </span>
  );
}

const FIELD =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground transition-colors hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const PILL = 'h-10 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Member { user_id: string; name: string }

interface Props {
  accounts: InboxAccount[];
  members: Member[];
  userId: string | null;
  filters: InboxFilters;
  onFilters: (next: InboxFilters) => void;
  rows: InboxConversation[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  activeId: string | null;
  onSelect: (c: InboxConversation) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

export function ConversationList(p: Props) {
  const { filters, onFilters } = p;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(filters.search);
  const unread = p.accounts.reduce((n, a) => n + Number(a.unread_count || 0), 0);
  const extra = activeFilterCount(filters);
  const enabled = p.accounts.filter((a) => a.is_enabled);
  const platforms = Array.from(new Set(enabled.map((a) => a.platform)));
  const set = (patch: Partial<InboxFilters>) => onFilters({ ...filters, ...patch });

  // The search is sent after a short pause so every key does not ask the server.
  useEffect(() => {
    if (search === filters.search) return;
    const t = setTimeout(() => onFilters({ ...filters, search }), 400);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSearch(filters.search); }, [filters.search]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 border-b border-border/70 p-4">
        <h1 className="text-2xl font-bold text-foreground">Inbox</h1>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search names and messages" aria-label="Search conversations" className="h-10 pl-9 text-sm" />
        </div>
        <div className="flex gap-2" role="group" aria-label="Open or done">
          {(['open', 'done'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={filters.status === s} onClick={() => set({ status: s })}
              className={cn(PILL, 'flex-1 capitalize', filters.status === s ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground')}>
              {s}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={filters.unread} onClick={() => set({ unread: !filters.unread })}
            className={cn(PILL, filters.unread ? 'bg-accent text-accent-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground')}>
            Unread{unread > 0 && <span className="ml-1.5 font-semibold tabular-nums text-primary">{unread}</span>}
          </button>
          <button type="button" aria-pressed={filters.starred} onClick={() => set({ starred: !filters.starred })}
            className={cn(PILL, filters.starred ? 'bg-accent text-accent-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground')}>
            Starred
          </button>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="inbox-filters"
            className="ml-auto flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Filters{extra > 0 && <span className="font-semibold text-primary">({extra})</span>}
            <ChevronDown className={cn('h-4 w-4 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
          </button>
        </div>
        <Collapse id="inbox-filters" open={open} className={open ? '' : '!mt-0'} clipClassName="-m-1 p-1">
          <div className="grid grid-cols-1 gap-2 pt-1">
            <select aria-label="Account" className={FIELD} value={filters.accountIds[0] ?? ''}
              onChange={(e) => set({ accountIds: e.target.value ? [e.target.value] : [] })}>
              <option value="">All accounts</option>
              {enabled.map((a) => <option key={a.account_id} value={a.account_id}>{a.name || a.username || platformLabel(a.platform)} ({platformLabel(a.platform)})</option>)}
            </select>
            <select aria-label="Network" className={FIELD} value={filters.platform} onChange={(e) => set({ platform: e.target.value })}>
              <option value="">All networks</option>
              {platforms.map((pl) => <option key={pl} value={pl}>{platformLabel(pl)}</option>)}
            </select>
            <select aria-label="Type" className={FIELD} value={filters.kind} onChange={(e) => set({ kind: e.target.value as InboxFilters['kind'] })}>
              <option value="">Messages, comments and mentions</option>
              <option value="message">Messages</option>
              <option value="comment">Comments</option>
              <option value="mention">Mentions</option>
            </select>
            <select aria-label="Assigned to" className={FIELD} value={filters.assignedTo} onChange={(e) => set({ assignedTo: e.target.value })}>
              <option value="">Anyone</option>
              {p.userId && <option value={p.userId}>Me</option>}
              {p.members.filter((m) => m.user_id !== p.userId).map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
            <Input aria-label="Tag" placeholder="Tag" value={filters.tag} onChange={(e) => set({ tag: e.target.value })} className="h-10 text-sm" maxLength={40} />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground">From
                <Input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} className="mt-1 h-10 text-sm" />
              </label>
              <label className="text-xs text-muted-foreground">To
                <Input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} className="mt-1 h-10 text-sm" />
              </label>
            </div>
            {extra > 0 && (
              <Button variant="ghost" size="sm" onClick={() => onFilters({ ...filters, accountIds: [], platform: '', kind: '', unread: false, starred: false, assignedTo: '', tag: '', search: '', from: '', to: '' })}>
                Clear filters
              </Button>
            )}
          </div>
        </Collapse>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" data-inbox-list>
        {p.loading ? (
          <div role="status" aria-label="Loading conversations"><SkeletonList count={7} /></div>
        ) : p.error ? (
          <ErrorState title="Could not load conversations" message={p.error} onRetry={p.onRetry} className="py-10" />
        ) : p.rows.length === 0 ? (
          <EmptyState icon={extra > 0 ? Search : Inbox} className="py-10"
            title={extra > 0 ? 'Nothing found' : filters.status === 'done' ? 'No finished conversations' : 'Nothing here yet'}
            description={extra > 0 ? 'Try fewer filters.' : filters.status === 'done' ? undefined : 'New messages and comments will show up here.'} />
        ) : (
          <>
            <ul>
              {p.rows.map((c) => <Row key={c.id} c={c} active={c.id === p.activeId} onClick={() => p.onSelect(c)} />)}
            </ul>
            {p.hasMore && (
              <div className="p-4">
                <Button variant="outline" className="w-full" pending={p.loadingMore} onClick={p.onLoadMore}>Load more</Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Row({ c, active, onClick }: { c: InboxConversation; active: boolean; onClick: () => void }) {
  const name = c.contact_name || c.contact_handle || 'Unknown';
  return (
    <li>
      <button type="button" onClick={onClick} aria-current={active ? 'true' : undefined}
        className={cn(
          'w-full border-b border-border/60 border-l-2 px-4 py-3.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          active ? 'border-l-primary bg-accent' : 'border-l-transparent',
        )}>
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-0.5 flex items-center justify-between gap-2">
              <p className={cn('truncate text-sm text-foreground', !c.is_read ? 'font-bold' : 'font-medium')}>{name}</p>
              <span className="flex-shrink-0 text-xs text-muted-foreground">{timeAgo(c.last_message_at)}</span>
            </div>
            <p className={cn('line-clamp-2 break-words text-sm', !c.is_read ? 'text-foreground' : 'text-muted-foreground')}>{c.last_message}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><PlatformMark platform={c.platform} />{platformLabel(c.platform)}</span>
              <span>{KIND_LABELS[c.kind] ?? c.kind}</span>
              {c.platform === 'whatsapp' && (
                <span className={cn('rounded px-1.5', windowLeft(c.reply_until) ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground')}>
                  {windowLeft(c.reply_until) ?? 'Template only'}
                </span>
              )}
              {c.account_name && <span className="truncate">{c.account_name}</span>}
              {c.is_starred && <Star className="h-3.5 w-3.5 fill-warning text-warning" aria-label="Starred" />}
              {(c.tags ?? []).slice(0, 2).map((t) => <span key={t} className="rounded bg-info-soft px-1.5 text-info">{t}</span>)}
            </div>
          </div>
          {!c.is_read && <span className="mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-primary" aria-label="Unread" />}
        </div>
      </button>
    </li>
  );
}
