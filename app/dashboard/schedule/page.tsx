'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { editResetsApproval, RESET_NOTICE } from '@/lib/compose-plan';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG, toLocalInputValue, localInputToUtcIso, textUsage, textLimitProblem, textWarning, type PublishingPost, type PostStatus } from '@/lib/publish';
import {
  addDaysKey, canDrag, dayKey, dayNames, DEFAULT_SETTINGS, dropProblem, fetchWindow, filterCount, formatDateTime, formatDay, formatDayLong, formatTime, keyOf,
  matchesFilter, MONTH_LONG, monthGrid, movedTo, moreCount, NO_CALENDAR_FILTER, notesVisible, stepAnchor, viewRange, weekStartKey,
  zoneOf, type CalendarFilter, type CalendarNote, type CalendarSettings, type CalendarView,
} from '@/lib/calendar-tools';
import { deleteNote, listNotes, loadSettings, loadTagLinks, movePost, saveNote, saveSettings } from '@/lib/calendar-data';
import { listAllWorkspaceAccounts } from '@/lib/team-access';
import { listAccountGroups } from '@/lib/account-groups';
import { loadActiveMembers } from '@/lib/collaboration';
import { listTags } from '@/lib/setup-data';
import { authorLabel, canChangePost, listWorkspacePosts, type WorkspacePost } from '@/lib/workspace-posts';
import { CalendarFilterPanel, type FilterOptions } from '@/components/schedule/calendar-filter';
import { CalendarSettingsDialog, NoteDialog } from '@/components/schedule/calendar-dialogs';
import { PostCommentsPanel } from '@/components/publish/post-comments';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { Card } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton, SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import {
  AlertCircle, Calendar, CheckCircle, ChevronLeft, ChevronRight, Clock, FileText, Hourglass, Layers, Plus, ExternalLink, RefreshCw, RotateCcw,
  Search, SlidersHorizontal, Settings, StickyNote, XCircle, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { holidaysOn } from '@/lib/holidays';

type DrawerAction = 'save' | 'reschedule' | 'cancel' | 'retry';

/** Posts shown in a month cell before "+N more". */
const CELL_LIMIT = 3;
const VIEWS: { value: CalendarView; label: string }[] = [
  { value: 'list', label: 'List' }, { value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' },
];

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const STATUS_STYLE: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  scheduled: 'bg-info-soft text-info',
  queued: 'bg-warning-soft text-warning',
  publishing: 'bg-warning-soft text-warning',
  published: 'bg-success-soft text-success',
  failed: 'bg-destructive-soft text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
  pending_approval: 'bg-accent text-accent-foreground',
};

const STATUS_ICON: Record<PostStatus, { icon: LucideIcon; text: string }> = {
  draft: { icon: FileText, text: 'text-muted-foreground' },
  scheduled: { icon: Clock, text: 'text-info' },
  queued: { icon: Layers, text: 'text-warning' },
  publishing: { icon: RefreshCw, text: 'text-warning' },
  published: { icon: CheckCircle, text: 'text-success' },
  failed: { icon: AlertCircle, text: 'text-destructive' },
  cancelled: { icon: XCircle, text: 'text-muted-foreground' },
  pending_approval: { icon: Hourglass, text: 'text-accent-foreground' },
};

const statusLabel = (status: string) => (STATUS_CONFIG[status as PostStatus] ?? STATUS_CONFIG.draft).label;

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant="neutral" className={`shrink-0 ${STATUS_STYLE[status as PostStatus] ?? STATUS_STYLE.draft}`}>
      {statusLabel(status)}
    </Badge>
  );
}

function PlatformMark({ platform, className }: { platform: string; className: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center bg-muted-foreground font-bold text-white ${className}`}
      style={{ backgroundColor: PLATFORM_PUBLISH_CONFIG[platform]?.color }} aria-hidden="true">
      <PlatformIcon platform={platform} className="h-3/5 w-3/5" />
    </span>
  );
}

// Compact post shown inside the month and week grids. A waiting post can be dragged to another day.
function PostChip({ post, onOpen, showTitle, s }: { post: WorkspacePost; onOpen: (post: WorkspacePost) => void; showTitle?: boolean; s: CalendarSettings }) {
  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
  const { icon: Icon, text } = STATUS_ICON[post.status] ?? STATUS_ICON.draft;
  const drag = canDrag(post) && canChangePost(post);
  return (
    <button onClick={() => onOpen(post)} title={post.title || post.content}
      draggable={drag}
      onDragStart={drag ? (e) => { e.dataTransfer.setData('text/post-id', post.id); e.dataTransfer.effectAllowed = 'move'; } : undefined}
      className={`block w-full rounded-lg border border-border/70 bg-card p-1.5 text-left text-xs transition-[border-color,box-shadow] duration-150 hover:border-accent-foreground/30 hover:shadow-card-hover ${drag ? 'cursor-grab active:cursor-grabbing' : ''} ${FOCUS}`}>
      <span className="flex items-center gap-1.5">
        <PlatformMark platform={post.platform} className="h-5 w-5 rounded text-xs" />
        <span className="truncate font-semibold tabular-nums text-foreground">{formatTime(post.scheduled_at, s)}</span>
        <span className="sr-only">{pc?.label ?? post.platform}</span>
      </span>
      {showTitle && <span className="mt-1.5 line-clamp-2 break-words leading-snug text-foreground/80">{post.title || post.content}</span>}
      <span className={`mt-1 flex items-center gap-1 ${text} ${post.status === 'failed' ? 'font-semibold' : 'font-medium'}`}>
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span className="truncate">{statusLabel(post.status)}</span>
      </span>
    </button>
  );
}

function NoteChip({ note, onOpen }: { note: CalendarNote; onOpen: (n: CalendarNote) => void }) {
  return (
    <button onClick={() => onOpen(note)} title={note.body}
      className={`flex min-h-10 w-full items-center gap-1.5 rounded-md bg-accent px-1.5 py-1 lg:min-h-0 text-left text-[11px] font-medium text-accent-foreground ${FOCUS}`}>
      <StickyNote className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{note.body}</span>
    </button>
  );
}

// Full-width post used by the list view, the day view and the day lists on small screens.
function PostRow({ post, onOpen, timeOnly, s }: { post: WorkspacePost; onOpen: (post: WorkspacePost) => void; timeOnly?: boolean; s: CalendarSettings }) {
  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
  return (
    <button onClick={() => onOpen(post)}
      className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted sm:gap-4 sm:px-5 ${FOCUS} focus-visible:ring-inset`}>
      <PlatformMark platform={post.platform} className="h-10 w-10 rounded-lg text-sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{post.title || post.content}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {pc?.label ?? post.platform} · {timeOnly ? formatTime(post.scheduled_at, s) : post.scheduled_at ? formatDateTime(post.scheduled_at, s) : '—'}
          {!post.is_mine && ` · ${authorLabel(post)}`}
        </span>
      </span>
      <StatusBadge status={post.status} />
    </button>
  );
}

// Posts, notes and holidays of the days that have any, one day after another.
function DayList({ days, postsByDay, notesByDay, today, onOpen, onNote, emptyText, s, holidays }: {
  days: string[]; postsByDay: Record<string, WorkspacePost[]>; notesByDay: Record<string, CalendarNote[]>; today: string;
  onOpen: (post: WorkspacePost) => void; onNote: (n: CalendarNote) => void; emptyText: string; s: CalendarSettings; holidays: boolean;
}) {
  const busyDays = days.filter((d) => (postsByDay[d] ?? []).length > 0 || (notesByDay[d] ?? []).length > 0);
  if (busyDays.length === 0) return <p className="px-5 py-14 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <div className="divide-y divide-border/70">
      {busyDays.map((d) => (
        <section key={d}>
          <h3 className={`flex flex-wrap items-center gap-2 px-4 pb-1 pt-4 text-sm font-semibold sm:px-5 ${d === today ? 'text-primary' : 'text-foreground'}`}>
            {formatDayLong(d, s)}
            {d === today && <Badge variant="info">Today</Badge>}
            {holidays && holidaysOn(d).map((h) => <Badge key={h.name} variant="neutral" className="bg-warning-soft text-warning">{h.name}</Badge>)}
          </h3>
          {(notesByDay[d] ?? []).length > 0 && (
            <div className="space-y-1 px-4 pb-1 sm:px-5">{notesByDay[d].map((n) => <NoteChip key={n.id} note={n} onOpen={onNote} />)}</div>
          )}
          {(postsByDay[d] ?? []).map((post) => <PostRow key={post.id} post={post} onOpen={onOpen} timeOnly s={s} />)}
        </section>
      ))}
    </div>
  );
}

export default function CalendarPage() {
  const { user } = useAuth();
  const { workspace, loading: workspaceLoading } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<WorkspacePost[]>([]);
  const [notes, setNotes] = useState<CalendarNote[]>([]);
  const [accountNames, setAccountNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>('month');
  const [settings, setSettings] = useState<CalendarSettings>(DEFAULT_SETTINGS);
  const [filter, setFilter] = useState<CalendarFilter>(NO_CALENDAR_FILTER);
  const [searchText, setSearchText] = useState('');
  const [tagPosts, setTagPosts] = useState<Record<string, string[]>>({});
  const [options, setOptions] = useState<FilterOptions>({ accounts: [], teams: [], clients: [], tags: [] });
  const [teamAccounts, setTeamAccounts] = useState<Record<string, string[]>>({});
  const tz = zoneOf(settings);
  const [now, setNow] = useState(() => new Date());
  const todayKey = dayKey(now, tz);
  const [anchor, setAnchor] = useState(() => dayKey(new Date(), zoneOf(DEFAULT_SETTINGS)));
  const [selected, setSelected] = useState<WorkspacePost | null>(null);
  const [editContent, setEditContent] = useState('');
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [busy, setBusy] = useState<DrawerAction | null>(null);
  const [showHolidays, setShowHolidays] = useState(true);
  const [slideClass, setSlideClass] = useState('animate-fade-in');
  const [filterOpen, setFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noteEdit, setNoteEdit] = useState<{ note: CalendarNote | null; date: string } | null>(null);
  const [pendingMove, setPendingMove] = useState<{ post: WorkspacePost; target: Date } | null>(null);
  const [moving, setMoving] = useState(false);
  const [dropKey, setDropKey] = useState<string | null>(null);

  // The saved settings of this person.
  useEffect(() => {
    let stale = false;
    loadSettings().then((s) => {
      if (stale || !s) return;
      setSettings(s);
      setAnchor(dayKey(new Date(), zoneOf(s)));
    });
    return () => { stale = true; };
  }, [user?.id]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  // Choices of the filter panel. Each list is read once per workspace.
  const workspaceId = workspace?.id;
  useEffect(() => {
    if (!workspaceId) return;
    let stale = false;
    setOptions({ accounts: [], teams: [], clients: [], tags: [] });
    setTeamAccounts({});
    listAllWorkspaceAccounts(workspaceId).then((r) => {
      if (!stale) setOptions((o) => ({ ...o, accounts: r.accounts.map((a) => ({ id: a.id, label: `${a.name || a.username || a.platform} (${PLATFORM_PUBLISH_CONFIG[a.platform]?.label ?? a.platform})` })) }));
    });
    listAccountGroups(workspaceId).then((r) => {
      if (stale) return;
      setOptions((o) => ({ ...o, teams: r.groups.map((g) => ({ id: g.id, label: g.name })) }));
      setTeamAccounts(Object.fromEntries(r.groups.map((g) => [g.id, g.accounts.map((a: any) => a.account_id ?? a.id)])));
    });
    loadActiveMembers(workspaceId).then((r) => {
      if (!stale) setOptions((o) => ({ ...o, clients: r.members.filter((m) => m.role === 'client').map((m) => ({ id: m.user_id, label: m.name })) }));
    });
    listTags(workspaceId).then((r) => { if (!stale && r.data) setOptions((o) => ({ ...o, tags: r.data!.map((t) => ({ id: t.id, label: t.name })) })); });
    return () => { stale = true; };
  }, [workspaceId]);

  const range = viewRange(view === 'list' ? 'month' : view, anchor, settings.weekStart);
  const win = fetchWindow(range, tz);

  // Only the newest request may update the page: the range can change while one is running.
  const latestLoad = useRef(0);
  const load = async () => {
    if (!user) return;
    // The workspace decides which posts are read, so nothing is read before it is known.
    if (workspaceLoading) return;
    const loadId = ++latestLoad.current;
    // The database decides which posts of teammates this person sees.
    const { posts: rows, error } = await listWorkspacePosts({ workspaceId: workspace?.id, userId: user.id, from: win.from, to: win.to, sort: 'scheduled' });
    if (loadId !== latestLoad.current) return;
    if (error) {
      setLoadError(error);
      setLoading(false);
      return;
    }
    setLoadError(null);
    setPosts(rows);
    setLoading(false);
    if (workspace) {
      listNotes(workspace.id, range.from, range.to).then((r) => { if (loadId === latestLoad.current) setNotes(r.notes); });
    }
    const ids = Array.from(new Set(rows.map((p) => p.social_account_id).filter(Boolean)));
    if (ids.length) {
      const { data: accs } = await supabase
        .from('social_accounts')
        .select('id, account_display_name, account_username')
        .in('id', ids);
      if (loadId !== latestLoad.current) return;
      const names: Record<string, string> = {};
      for (const p of rows) if (p.social_account_id && p.account_name) names[p.social_account_id] = p.account_name;
      for (const a of accs ?? []) {
        const handle = (a.account_username ?? '').replace(/^@+/, '');
        names[a.id] = a.account_display_name || (handle ? `@${handle}` : '');
      }
      setAccountNames(names);
    }
  };

  // A save can finish after the month was changed. It must reload the range on screen now.
  const currentLoad = useRef(load);
  currentLoad.current = load;

  const reload = () => { setLoading(true); load(); };

  useEffect(() => { reload(); }, [user?.id, workspace?.id, workspaceLoading, win.from, win.to]);

  // Tags of the posts are read only when the tag filter is in use.
  useEffect(() => {
    if (!filter.tags.length || !posts.length) { setTagPosts({}); return; }
    // The workspace list brings the tags along, also for posts of teammates.
    if (posts.every((p) => Array.isArray(p.tag_ids))) { setTagPosts(Object.fromEntries(posts.map((p) => [p.id, p.tag_ids ?? []]))); return; }
    let stale = false;
    loadTagLinks(posts.map((p) => p.id)).then((m) => { if (!stale) setTagPosts(m); });
    return () => { stale = true; };
  }, [filter.tags.length, posts]);

  const openPost = (post: WorkspacePost) => {
    setSelected(post);
    setEditContent(post.content ?? '');
    setRescheduleAt(post.scheduled_at ? toLocalInputValue(new Date(post.scheduled_at)) : '');
  };

  // All mutations go to publishing_posts only (ADR-001).
  const mutate = async (patch: Record<string, any>, okTitle: string, action: DrawerAction) => {
    if (!selected) return;
    setBusy(action);
    try {
      // The database may refuse a change, for example a post that needs approval first. Its message is shown as it is.
      const { data, error } = await supabase.from('publishing_posts').update(patch).eq('id', selected.id).select('id');
      if (error) { toast({ title: 'Update failed', description: error.message, variant: 'destructive' }); return; }
      if (!data?.length) { toast({ title: 'Update failed', description: 'The post was not changed. It may have been changed by someone else, or you may not have access to it.', variant: 'destructive' }); return; }
      toast({ title: okTitle, variant: 'success' });
      setSelected(null);
      await currentLoad.current();
    } finally {
      setBusy(null);
    }
  };

  const hasMedia = (selected?.media_urls?.length ?? 0) > 0;
  const limitProblem = (text: string) => selected ? textLimitProblem(selected.platform, text, hasMedia) : null;

  const handleSaveEdit = () => {
    if (!editContent.trim()) { toast({ title: 'Content cannot be empty', variant: 'destructive' }); return; }
    // A draft may be saved at any length. It is checked when it gets a time.
    const problem = selected && selected.status !== 'draft' ? limitProblem(editContent) : null;
    if (problem) { toast({ title: 'Text too long', description: problem, variant: 'destructive' }); return; }
    mutate({ content: editContent, title: editContent.slice(0, 80) }, 'Post updated', 'save');
  };
  // Rescheduling and retrying send the saved text, not what is typed in the box.
  const savedTextBlocked = (next: string) => {
    const problem = limitProblem(selected?.content ?? '');
    if (!problem) return false;
    const fixed = !limitProblem(editContent);
    toast({
      title: fixed ? 'Save your shorter text first' : 'Text too long',
      description: fixed ? `The saved text is still over the limit. Select Save changes, then ${next}.` : `${problem} Save it, then ${next}.`,
      variant: 'destructive',
    });
    return true;
  };
  const handleReschedule = () => {
    const iso = rescheduleAt ? localInputToUtcIso(rescheduleAt) : null;
    if (!iso || new Date(iso).getTime() < Date.now() + 60_000) {
      toast({ title: 'Pick a future time', variant: 'destructive' });
      return;
    }
    if (savedTextBlocked('reschedule')) return;
    mutate({ scheduled_at: iso, status: 'scheduled' }, 'Post rescheduled', 'reschedule');
  };
  const handleCancel = () => mutate({ status: 'cancelled' }, 'Post cancelled', 'cancel');
  const handleRetry = () => {
    if (savedTextBlocked('retry')) return;
    mutate({
      status: 'scheduled', scheduled_at: new Date().toISOString(), error_message: '',
      retry_count: (selected?.retry_count ?? 0) + 1, last_retry_at: new Date().toISOString(),
    }, 'Retry queued', 'retry');
  };

  // Search text reaches the filter after typing stops.
  useEffect(() => {
    if (searchText === filter.search) return;
    const t = setTimeout(() => setFilter((f) => ({ ...f, search: searchText })), 250);
    return () => clearTimeout(t);
  }, [searchText, filter.search]);

  const ctx = useMemo(() => ({ teamAccounts, tagPosts }), [teamAccounts, tagPosts]);
  const filtered = useMemo(() => posts.filter((p) => matchesFilter(p, filter, ctx)), [posts, filter, ctx]);

  // Build day -> posts map. The day is the day in the chosen time zone.
  const postsByDay = useMemo(() => filtered.reduce((acc, post) => {
    if (!post.scheduled_at) return acc;
    const k = dayKey(post.scheduled_at, tz);
    if (k < range.from || k >= range.to) return acc;
    (acc[k] ??= []).push(post);
    return acc;
  }, {} as Record<string, WorkspacePost[]>), [filtered, tz, range.from, range.to]);
  const shownNotes = notesVisible(filter) ? notes.filter((n) => !filter.search.trim() || n.body.toLowerCase().includes(filter.search.trim().toLowerCase())) : [];
  const notesByDay = shownNotes.reduce((acc, n) => { (acc[n.note_date] ??= []).push(n); return acc; }, {} as Record<string, CalendarNote[]>);
  const postCount = Object.values(postsByDay).reduce((n, l) => n + l.length, 0);

  // The new range comes in from the side it lies on.
  const FROM_LEFT = 'animate-in fade-in-0 slide-in-from-left-4 duration-250 ease-out-soft';
  const FROM_RIGHT = 'animate-in fade-in-0 slide-in-from-right-4 duration-250 ease-out-soft';
  const step = (by: -1 | 1) => { setSlideClass(by < 0 ? FROM_LEFT : FROM_RIGHT); setAnchor((a) => stepAnchor(view === 'list' ? 'month' : view, a, by)); };
  const todayInRange = todayKey >= range.from && todayKey < range.to;
  const atToday = todayInRange && (view !== 'day' || anchor === todayKey);
  const goToToday = () => { setSlideClass(todayKey < range.from ? FROM_LEFT : FROM_RIGHT); setAnchor(todayKey); };

  const [ay, am] = anchor.split('-').map(Number);
  const grid = monthGrid(ay, am - 1, settings.weekStart);
  const calCells = Array.from({ length: grid.lead + grid.days }, (_, i) => i < grid.lead ? null : i - grid.lead + 1);
  const trailingCells = (7 - (calCells.length % 7)) % 7;
  const weekFirst = weekStartKey(anchor, settings.weekStart);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysKey(weekFirst, i));
  const monthDays = Array.from({ length: grid.days }, (_, i) => keyOf(ay, am, i + 1));
  const names = dayNames(settings.weekStart);
  const showHolidayRows = settings.holidayCountry === 'IN' && showHolidays;
  const isFiltered = filterCount(filter) > 0 || !!filter.search.trim();
  const rangeLabel = view === 'day' ? formatDayLong(anchor, settings)
    : view === 'week' ? `${formatDay(weekDays[0], settings)} - ${formatDay(weekDays[6], settings)}`
    : `${MONTH_LONG[am - 1]} ${ay}`;
  const emptyText = isFiltered ? 'No posts match these filters' : view === 'day' ? 'No posts on this day' : view === 'week' ? 'No posts this week' : 'No posts this month';

  // The drawer keeps its post while it slides out.
  const lastSelected = useRef<WorkspacePost | null>(null);
  if (selected) lastSelected.current = selected;
  const shown = selected ?? lastSelected.current;

  // ---- Notes ----
  const refreshNotes = useCallback(async () => {
    if (!workspace) return;
    const r = await listNotes(workspace.id, range.from, range.to);
    setNotes(r.notes);
  }, [workspace, range.from, range.to]);
  const submitNote = async (date: string, body: string) => {
    if (!workspace || !noteEdit) return null;
    const err = await saveNote(workspace.id, noteEdit.note?.id ?? null, date, body);
    if (err) return err;
    toast({ title: noteEdit.note ? 'Note updated' : 'Note added', variant: 'success' });
    setNoteEdit(null);
    await refreshNotes();
    return null;
  };
  const removeNote = async () => {
    if (!noteEdit?.note) return null;
    const err = await deleteNote(noteEdit.note.id);
    if (err) return err;
    toast({ title: 'Note deleted', variant: 'success' });
    setNoteEdit(null);
    await refreshNotes();
    return null;
  };

  // ---- Settings ----
  const closeSettings = async (next: CalendarSettings | null) => {
    if (!next) { setSettingsOpen(false); return null; }
    const err = await saveSettings(next);
    if (err) return `Could not save the settings. ${err}`;
    setSettings(next);
    if (zoneOf(next) !== tz) setAnchor(dayKey(new Date(), zoneOf(next)));
    setSettingsOpen(false);
    toast({ title: 'Settings saved', variant: 'success' });
    return null;
  };

  // ---- Drag and drop ----
  const doMove = async (post: WorkspacePost, target: Date) => {
    setMoving(true);
    const err = await movePost(post.id, target.toISOString());
    setMoving(false);
    setPendingMove(null);
    if (err) { toast({ title: 'Could not move the post', description: err, variant: 'destructive' }); return; }
    toast({ title: 'Post moved', description: formatDateTime(target.toISOString(), settings), variant: 'success' });
    await currentLoad.current();
  };
  const dropOn = (key: string, postId: string) => {
    setDropKey(null);
    const post = posts.find((p) => p.id === postId);
    if (!post?.scheduled_at || !canDrag(post) || !canChangePost(post)) return;
    const target = movedTo(post.scheduled_at, key, tz);
    if (!target) return;
    const problem = dropProblem(target);
    if (problem) { toast({ title: 'Cannot move the post', description: problem, variant: 'destructive' }); return; }
    if (settings.confirmDrag) setPendingMove({ post, target });
    else doMove(post, target);
  };
  const dropProps = (key: string) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('text/post-id')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropKey !== key) setDropKey(key); } },
    onDragLeave: () => setDropKey((k) => (k === key ? null : k)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData('text/post-id'); if (id) dropOn(key, id); },
  });
  const dropStyle = (key: string) => (dropKey === key ? 'ring-2 ring-inset ring-primary bg-primary/5' : '');

  const addNoteButton = (key: string) => (
    <button type="button" onClick={() => setNoteEdit({ note: null, date: key })} aria-label={`Add a note on ${formatDayLong(key, settings)}`} title="Add a note"
      className={`flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 ${FOCUS}`}>
      <Plus className="h-4 w-4" aria-hidden="true" />
    </button>
  );
  const dayExtras = (key: string) => (
    <>
      {showHolidayRows && holidaysOn(key).map((h) => (
        <p key={h.name} title={h.name} className="mb-1 truncate rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">{h.name}</p>
      ))}
      {(notesByDay[key] ?? []).length > 0 && (
        <div className="mb-1 space-y-1">{notesByDay[key].map((n) => <NoteChip key={n.id} note={n} onOpen={(note) => setNoteEdit({ note, date: note.note_date })} />)}</div>
      )}
    </>
  );
  const openNote = (n: CalendarNote) => setNoteEdit({ note: n, date: n.note_date });

  return (
    <PageContainer className="animate-fade-in">
      <PageHeader
        title="Content calendar"
        description={loading ? 'Loading posts…' : loadError ? undefined : `${postCount} post${postCount === 1 ? '' : 's'}${shownNotes.length ? ` and ${shownNotes.length} note${shownNotes.length === 1 ? '' : 's'}` : ''}`}
        actions={
          <>
            <Button variant="outline" onClick={() => setNoteEdit({ note: null, date: todayKey })}><StickyNote className="mr-2 h-4 w-4" aria-hidden="true" />Add note</Button>
            <Button asChild>
              <Link href="/dashboard/publish/compose"><Plus className="mr-2 h-4 w-4" aria-hidden="true" />New post</Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segmented label="Calendar view" className="w-full lg:w-fit">
          {VIEWS.map((v) => (
            <button key={v.value} onClick={() => { setSlideClass('animate-fade-in'); setView(v.value); }} aria-pressed={view === v.value}
              className={segmentItem(view === v.value, 'flex-1 lg:flex-none')}>
              {v.label}
            </button>
          ))}
        </Segmented>
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <div className="relative w-full sm:w-64 sm:flex-none">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search posts and notes" aria-label="Search the calendar" className="h-10 bg-card pl-9" />
          </div>
          <Button variant="outline" className="h-10" onClick={() => setFilterOpen(true)}>
            <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />Filter
            {filterCount(filter) > 0 && <Badge variant="info" className="ml-2">{filterCount(filter)}</Badge>}
          </Button>
          <Button variant="outline" size="icon" className="h-10 w-10" onClick={() => setSettingsOpen(true)} aria-label="Calendar settings" title="Calendar settings">
            <Settings className="h-4 w-4" aria-hidden="true" />
          </Button>
          {settings.holidayCountry !== 'none' && (
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
              <input type="checkbox" checked={showHolidays} onChange={(e) => setShowHolidays(e.target.checked)} className="h-4 w-4 rounded border-input accent-primary" />
              Holidays &amp; festivals
            </label>
          )}
        </div>
      </div>
      {isFiltered && (
        <p className="-mt-3 mb-4 flex items-center gap-2 text-sm text-muted-foreground">
          Showing filtered results.
          <Button variant="ghost" size="sm" className="h-10 px-2 sm:h-8" onClick={() => { setFilter(NO_CALENDAR_FILTER); setSearchText(''); }}>Clear filters</Button>
        </p>
      )}

      <Card className="overflow-hidden" aria-busy={loading}>
        {/* Navigation stays in place while a new range loads */}
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
          <h2 className="min-w-0 text-base font-semibold tabular-nums text-foreground sm:text-lg" aria-live="polite">{rangeLabel}</h2>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="outline" className="mr-1 px-3" onClick={goToToday} disabled={atToday}>Today</Button>
            <Button variant="ghost" size="icon" onClick={() => step(-1)} aria-label={`Previous ${view === 'list' ? 'month' : view}`}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" onClick={() => step(1)} aria-label={`Next ${view === 'list' ? 'month' : view}`}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
          </div>
        </div>

        {loadError && !loading ? (
          <div role="alert"><ErrorState title="Could not load calendar" message={loadError} onRetry={reload} /></div>
        ) : view === 'month' || view === 'week' ? (
          <div key={`${view}-${win.from}`} className={slideClass}>
            {/* Small screens: one day after another */}
            <LoadingSwap className="lg:hidden" loading={loading} skeleton={<SkeletonList count={6} />}>
              {() => <DayList days={view === 'week' ? weekDays : monthDays} postsByDay={postsByDay} notesByDay={notesByDay} today={todayKey} onOpen={openPost}
                onNote={openNote} emptyText={emptyText} s={settings} holidays={showHolidayRows} />}
            </LoadingSwap>

            {/* Large screens: the days are known at once, so only the posts wait for data */}
            <div className="hidden lg:block">
              {!loading && postCount === 0 && shownNotes.length === 0 && (
                <p className="animate-fade-in border-b border-border/70 bg-muted px-5 py-2.5 text-sm text-muted-foreground">{emptyText}</p>
              )}
              {view === 'month' ? (
                <>
                  <div className="grid grid-cols-7 border-b border-border/70">
                    {names.map((d, i) => (
                      <div key={d} className={`px-3 py-2.5 text-xs font-semibold ${todayKey.slice(0, 7) === anchor.slice(0, 7) && (i + settings.weekStart) % 7 === new Date(todayKey).getUTCDay() ? 'text-primary' : 'text-muted-foreground'}`}>{d}</div>
                    ))}
                  </div>
                  <div className="-mb-px -mr-px grid grid-cols-7">
                    {calCells.map((day, i) => {
                      if (!day) return <div key={`empty-${i}`} className="min-h-[8.5rem] border-b border-r border-border/70 bg-muted/50" />;
                      const key = keyOf(ay, am, day);
                      const dayPosts = postsByDay[key] ?? [];
                      const isToday = key === todayKey;
                      return (
                        <div key={day} {...dropProps(key)} className={`min-h-[8.5rem] min-w-0 border-b border-r border-border/70 p-1.5 ${isToday ? 'bg-primary/5' : ''} ${dropStyle(key)}`}>
                          <div className="mb-1 flex items-center justify-between">
                            <span aria-current={isToday ? 'date' : undefined} className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${isToday ? 'bg-primary text-primary-foreground' : 'text-foreground'}`}>
                              {day}
                            </span>
                            {addNoteButton(key)}
                          </div>
                          {dayExtras(key)}
                          {loading ? (
                            i % 3 === 0 && <Skeleton className="h-12 rounded-lg" />
                          ) : dayPosts.length > 0 && (
                            <div className="animate-fade-in space-y-1">
                              {dayPosts.slice(0, CELL_LIMIT).map((post) => <PostChip key={post.id} post={post} onOpen={openPost} s={settings} />)}
                              {moreCount(dayPosts.length, CELL_LIMIT) > 0 && (
                                <details key={key} className="group">
                                  <summary className={`cursor-pointer list-none rounded-md px-2 py-1.5 text-xs font-semibold text-primary hover:bg-muted [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                                    <span className="group-open:hidden">+{moreCount(dayPosts.length, CELL_LIMIT)} more</span>
                                    <span className="hidden group-open:inline">Show less</span>
                                  </summary>
                                  <div className="mt-1 space-y-1">
                                    {dayPosts.slice(CELL_LIMIT).map((post) => <PostChip key={post.id} post={post} onOpen={openPost} s={settings} />)}
                                  </div>
                                </details>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {Array.from({ length: trailingCells }, (_, i) => (
                      <div key={`trailing-${i}`} className="min-h-[8.5rem] border-b border-r border-border/70 bg-muted/50" />
                    ))}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-7 divide-x divide-border/70">
                  {weekDays.map((key, i) => {
                    const isToday = key === todayKey;
                    const dayPosts = postsByDay[key] ?? [];
                    return (
                      <div key={key} {...dropProps(key)} className={`min-h-[24rem] min-w-0 ${isToday ? 'bg-primary/5' : ''} ${dropStyle(key)}`}>
                        <div className="border-b border-border/70 px-3 py-3">
                          <div className="mb-1 flex items-start justify-between">
                            <div>
                              <p className={`text-xs font-semibold ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>{names[i]}</p>
                              <p aria-current={isToday ? 'date' : undefined} className={`text-xl font-bold tabular-nums ${isToday ? 'text-primary' : 'text-foreground'}`}>{Number(key.slice(8))}</p>
                            </div>
                            {addNoteButton(key)}
                          </div>
                          {dayExtras(key)}
                        </div>
                        <div className="p-1.5">
                          {loading ? (
                            i % 2 === 0 && <Skeleton className="h-20 rounded-lg" />
                          ) : dayPosts.length > 0 && (
                            <div className="animate-fade-in space-y-1.5">
                              {dayPosts.map((post) => <PostChip key={post.id} post={post} onOpen={openPost} showTitle s={settings} />)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : view === 'day' ? (
          <div key={`day-${anchor}`} className={slideClass}>
            <LoadingSwap loading={loading} skeleton={<SkeletonList count={4} />}>
              {() => (
                <div className={dropKey === anchor ? 'ring-2 ring-inset ring-primary' : ''} {...dropProps(anchor)}>
                  <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
                    {anchor === todayKey && <Badge variant="info">Today</Badge>}
                    {showHolidayRows && holidaysOn(anchor).map((h) => <Badge key={h.name} variant="neutral" className="bg-warning-soft text-warning">{h.name}</Badge>)}
                    <Button variant="outline" size="sm" className="ml-auto h-10 sm:h-9" onClick={() => setNoteEdit({ note: null, date: anchor })}><StickyNote className="mr-1.5 h-4 w-4" aria-hidden="true" />Add note</Button>
                  </div>
                  {(notesByDay[anchor] ?? []).length > 0 && (
                    <div className="space-y-1 border-b border-border/70 px-4 py-3 sm:px-5">{notesByDay[anchor].map((n) => <NoteChip key={n.id} note={n} onOpen={openNote} />)}</div>
                  )}
                  {(postsByDay[anchor] ?? []).length === 0 ? (
                    <p className="px-5 py-14 text-center text-sm text-muted-foreground">{emptyText}</p>
                  ) : (
                    <div className="divide-y divide-border/70">
                      {postsByDay[anchor].map((post) => <PostRow key={post.id} post={post} onOpen={openPost} timeOnly s={settings} />)}
                    </div>
                  )}
                </div>
              )}
            </LoadingSwap>
          </div>
        ) : (
          <div key={`list-${win.from}`} className={slideClass}>
            <LoadingSwap loading={loading} skeleton={<SkeletonList count={6} />}>
              {() => postCount === 0 && shownNotes.length === 0 ? (
                <EmptyState icon={Calendar} title={isFiltered ? emptyText : 'No scheduled posts this month'} actionLabel="Schedule a post" actionHref="/dashboard/publish/compose" />
              ) : (
                <DayList days={monthDays} postsByDay={postsByDay} notesByDay={notesByDay} today={todayKey} onOpen={openPost}
                  onNote={openNote} emptyText={emptyText} s={settings} holidays={showHolidayRows} />
              )}
            </LoadingSwap>
          </div>
        )}
      </Card>

      <CalendarFilterPanel open={filterOpen} onOpenChange={setFilterOpen} value={filter} options={options}
        onApply={(next) => setFilter({ ...next, search: filter.search })} />
      {settingsOpen && <CalendarSettingsDialog value={settings} onClose={closeSettings} />}
      {noteEdit && (
        <NoteDialog note={noteEdit.note} date={noteEdit.date} canChange={!noteEdit.note || noteEdit.note.user_id === user?.id}
          onSave={submitNote} onDelete={removeNote} onClose={() => setNoteEdit(null)} />
      )}

      {/* Confirm before a dragged post is moved */}
      <AlertDialog open={!!pendingMove} onOpenChange={(o) => { if (!o && !moving) setPendingMove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move this post?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingMove && `It will go out on ${formatDateTime(pendingMove.target.toISOString(), settings)}, instead of ${formatDateTime(pendingMove.post.scheduled_at, settings)}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={moving}>Keep the time</AlertDialogCancel>
            <AlertDialogAction disabled={moving} onClick={(e) => { e.preventDefault(); if (pendingMove) doMove(pendingMove.post, pendingMove.target); }}>
              {moving ? 'Moving' : 'Move post'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Post detail drawer */}
      <Sheet open={!!selected} onOpenChange={(o) => { if (!o) setSelected(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {shown && (() => {
            const pc = PLATFORM_PUBLISH_CONFIG[shown.platform];
            // Only the author can change a post. A teammate reads it.
            const mine = canChangePost(shown);
            const editable = mine && ['scheduled', 'draft', 'failed'].includes(shown.status);
            const warning = editable ? textWarning(shown.platform, editContent) : null;
            const usage = textUsage(shown.platform, editContent, (shown.media_urls?.length ?? 0) > 0);
            return (
              <div className="space-y-6">
                <SheetHeader>
                  <div className="flex items-center gap-3">
                    <PlatformMark platform={shown.platform} className="h-11 w-11 rounded-lg text-base" />
                    <div className="min-w-0">
                      <SheetTitle>{pc?.label ?? shown.platform} post</SheetTitle>
                      {shown.social_account_id && accountNames[shown.social_account_id] && (
                        <p className="truncate text-sm text-muted-foreground">Account: {accountNames[shown.social_account_id]}</p>
                      )}
                      {!mine && <p className="truncate text-sm text-muted-foreground">Written {authorLabel(shown)}. Only the author can change it.</p>}
                    </div>
                  </div>
                </SheetHeader>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <StatusBadge status={shown.status} />
                    <SheetDescription className="font-medium text-foreground">
                      {shown.scheduled_at ? formatDateTime(shown.scheduled_at, settings) : 'Not scheduled'}
                    </SheetDescription>
                  </div>
                  {shown.error_message && (
                    <div className="break-words rounded-lg bg-destructive-soft p-3 text-sm text-destructive"><span className="font-semibold">Error:</span> {shown.error_message}</div>
                  )}
                  {shown.published_at && <p className="text-sm text-muted-foreground">Published {formatDateTime(shown.published_at, settings)}</p>}
                  {(shown.retry_count ?? 0) > 0 && <p className="text-sm text-muted-foreground">Retried {shown.retry_count} time{shown.retry_count !== 1 ? 's' : ''}</p>}
                  {shown.external_permalink && (
                    <a href={shown.external_permalink} target="_blank" rel="noopener noreferrer" className={`flex min-h-10 w-fit items-center gap-1.5 rounded-md text-sm font-semibold text-primary hover:underline ${FOCUS}`}>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />View published post
                    </a>
                  )}
                  {mine && shown.status === 'failed' && (
                    <Button className="w-full" pending={busy === 'retry'} disabled={!!busy} onClick={handleRetry}>
                      <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />Retry
                    </Button>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label htmlFor="calendar-post-content" className="text-sm font-semibold text-foreground">Content</label>
                    {editable && (
                      <span className={`text-xs font-medium tabular-nums ${usage.over ? 'text-destructive' : 'text-muted-foreground'}`}>{usage.length}/{usage.limit}</span>
                    )}
                  </div>
                  <Textarea id="calendar-post-content" value={editContent} onChange={(e) => setEditContent(e.target.value)} readOnly={!editable}
                    aria-invalid={editable && usage.over} aria-describedby={editable && usage.over ? 'calendar-post-limit' : undefined}
                    className="min-h-[180px] resize-y text-base leading-relaxed sm:text-sm" />
                  {editable && usage.over && (
                    <p id="calendar-post-limit" className="mt-2 animate-fade-in text-sm text-destructive">
                      {textLimitProblem(shown.platform, editContent, (shown.media_urls?.length ?? 0) > 0)}
                    </p>
                  )}
                  {warning && <p className="mt-2 animate-fade-in text-sm text-warning">{warning}</p>}
                  {editable && editResetsApproval(shown) && (
                    <p role="status" className="mt-2 text-sm text-warning">{RESET_NOTICE}</p>
                  )}
                  {editable && (
                    <Button variant="outline" className="mt-3 w-full sm:w-auto" pending={busy === 'save'} disabled={!!busy || editContent === shown.content} onClick={handleSaveEdit}>Save changes</Button>
                  )}
                </div>

                {editable && (
                  <div>
                    <label htmlFor="calendar-post-time" className="mb-2 block text-sm font-semibold text-foreground">Reschedule</label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input id="calendar-post-time" type="datetime-local" value={rescheduleAt} min={toLocalInputValue(new Date())} onChange={(e) => setRescheduleAt(e.target.value)}
                        className={`h-11 w-full min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base text-foreground transition-colors sm:text-sm ${FOCUS}`} />
                      <Button variant="outline" className="h-11 shrink-0" pending={busy === 'reschedule'} disabled={!!busy || !rescheduleAt} onClick={handleReschedule}>
                        <Clock className="mr-2 h-4 w-4" aria-hidden="true" />Reschedule
                      </Button>
                    </div>
                  </div>
                )}

                <div className="border-t border-border/70 pt-4">
                  <h3 className="mb-2 text-sm font-semibold text-foreground">Comments</h3>
                  <PostCommentsPanel postId={shown.id} />
                </div>

                {editable && (
                  <div className="border-t border-border/70 pt-4">
                    <Button variant="ghost" className="-ml-3 px-3 text-destructive hover:bg-destructive-soft hover:text-destructive" pending={busy === 'cancel'} disabled={!!busy} onClick={handleCancel}>
                      <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />Cancel post
                    </Button>
                  </div>
                )}
              </div>
            );
          })()}
        </SheetContent>
      </Sheet>
    </PageContainer>
  );
}
