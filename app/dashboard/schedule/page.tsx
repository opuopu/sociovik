'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { editResetsApproval, RESET_NOTICE } from '@/lib/compose-plan';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG, toLocalInputValue, localInputToUtcIso, calendarRange, textUsage, textLimitProblem, textWarning, type PublishingPost, type PostStatus } from '@/lib/publish';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { PlatformIcon } from '@/components/marketing/platforms';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Card } from '@/components/ui/card';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { Skeleton, SkeletonList } from '@/components/ux/skeleton';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import {
  AlertCircle, Calendar, CheckCircle, ChevronLeft, ChevronRight, Clock, FileText, Hourglass,
  Layers, Plus, ExternalLink, RefreshCw, RotateCcw, XCircle, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { holidaysOn } from '@/lib/holidays';

type DrawerAction = 'save' | 'reschedule' | 'cancel' | 'retry';
type CalendarView = 'month' | 'week' | 'list';

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}
function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay();
}

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

/** Rows per request. A range with more posts is read in several requests. */
const PAGE_SIZE = 500;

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
const timeLabel = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';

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

// Compact post shown inside the month and week grids.
function PostChip({ post, onOpen, showTitle }: { post: PublishingPost; onOpen: (post: PublishingPost) => void; showTitle?: boolean }) {
  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
  const { icon: Icon, text } = STATUS_ICON[post.status] ?? STATUS_ICON.draft;
  return (
    <button onClick={() => onOpen(post)} title={post.title || post.content}
      className={`block w-full rounded-lg border border-border/70 bg-card p-1.5 text-left text-xs transition-[border-color,box-shadow] duration-150 hover:border-accent-foreground/30 hover:shadow-card-hover ${FOCUS}`}>
      <span className="flex items-center gap-1.5">
        <PlatformMark platform={post.platform} className="h-5 w-5 rounded text-xs" />
        <span className="truncate font-semibold tabular-nums text-foreground">{timeLabel(post.scheduled_at)}</span>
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

// Full-width post used by the list view and by the day lists on small screens.
function PostRow({ post, onOpen, timeOnly }: { post: PublishingPost; onOpen: (post: PublishingPost) => void; timeOnly?: boolean }) {
  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
  return (
    <button onClick={() => onOpen(post)}
      className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted sm:gap-4 sm:px-5 ${FOCUS} focus-visible:ring-inset`}>
      <PlatformMark platform={post.platform} className="h-10 w-10 rounded-lg text-sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{post.title || post.content}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {pc?.label ?? post.platform} ·{' '}
          {timeOnly
            ? timeLabel(post.scheduled_at)
            : post.scheduled_at ? new Date(post.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
        </span>
      </span>
      <StatusBadge status={post.status} />
    </button>
  );
}

// Small screens: the same posts as the grid, one day after another.
function DayList({ days, postsByDate, today, onOpen, emptyText }: {
  days: Date[];
  postsByDate: Record<string, PublishingPost[]>;
  today: Date;
  onOpen: (post: PublishingPost) => void;
  emptyText: string;
}) {
  const busyDays = days.filter((d) => (postsByDate[d.toDateString()] ?? []).length > 0);
  if (busyDays.length === 0) {
    return <p className="px-5 py-14 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <div className="divide-y divide-border/70">
      {busyDays.map((d) => {
        const isToday = d.toDateString() === today.toDateString();
        return (
          <section key={d.toDateString()}>
            <h3 className={`flex items-center gap-2 px-4 pb-1 pt-4 text-sm font-semibold sm:px-5 ${isToday ? 'text-primary' : 'text-foreground'}`}>
              {d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
              {isToday && <Badge variant="info">Today</Badge>}
            </h3>
            {postsByDate[d.toDateString()].map((post) => <PostRow key={post.id} post={post} onOpen={onOpen} timeOnly />)}
          </section>
        );
      })}
    </div>
  );
}

export default function CalendarPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [accountNames, setAccountNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>('month');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [today] = useState(new Date());
  const [current, setCurrent] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [weekOffset, setWeekOffset] = useState(0);
  const [selected, setSelected] = useState<PublishingPost | null>(null);
  const [editContent, setEditContent] = useState('');
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [busy, setBusy] = useState<DrawerAction | null>(null);
  const [showHolidays, setShowHolidays] = useState(true);
  const [slideClass, setSlideClass] = useState('animate-fade-in');

  const range = calendarRange({ view, year: current.year, month: current.month, today, weekOffset });
  const fromIso = range.from.toISOString();
  const toIso = range.to.toISOString();

  // Only the newest request may update the page: the range can change while one is running.
  const latestLoad = useRef(0);
  const load = async () => {
    if (!user) return;
    const loadId = ++latestLoad.current;
    const rows: PublishingPost[] = [];
    while (true) {
      let q = supabase
        .from('publishing_posts')
        .select('*')
        .gte('scheduled_at', fromIso)
        .lt('scheduled_at', toIso)
        .order('scheduled_at', { ascending: true })
        .order('id', { ascending: true })
        .range(rows.length, rows.length + PAGE_SIZE - 1);
      q = workspace ? q.eq('workspace_id', workspace.id) : q.eq('user_id', user.id);
      const { data, error } = await q;
      if (loadId !== latestLoad.current) return;
      if (error) {
        setLoadError(error.message);
        setLoading(false);
        return;
      }
      rows.push(...((data ?? []) as PublishingPost[]));
      if ((data ?? []).length < PAGE_SIZE) break;
    }
    setLoadError(null);
    setPosts(rows);
    setLoading(false);
    const ids = Array.from(new Set(rows.map((p) => p.social_account_id).filter(Boolean)));
    if (ids.length) {
      const { data: accs } = await supabase
        .from('social_accounts')
        .select('id, account_display_name, account_username')
        .in('id', ids);
      if (loadId !== latestLoad.current) return;
      const names: Record<string, string> = {};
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

  useEffect(() => { reload(); }, [user?.id, workspace?.id, fromIso, toIso]);

  const openPost = (post: PublishingPost) => {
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

  const filtered = posts.filter((p) => {
    const matchPlatform = filterPlatform === 'all' || p.platform === filterPlatform;
    const matchStatus = filterStatus === 'all' || p.status === filterStatus;
    return matchPlatform && matchStatus;
  });

  // Build date → posts map
  const postsByDate = filtered.reduce((acc, post) => {
    if (!post.scheduled_at) return acc;
    const date = new Date(post.scheduled_at).toDateString();
    if (!acc[date]) acc[date] = [];
    acc[date].push(post);
    return acc;
  }, {} as Record<string, PublishingPost[]>);

  // The new month or week comes in from the side it lies on.
  const FROM_LEFT = 'animate-in fade-in-0 slide-in-from-left-4 duration-250 ease-out-soft';
  const FROM_RIGHT = 'animate-in fade-in-0 slide-in-from-right-4 duration-250 ease-out-soft';
  const prevMonth = () => { setSlideClass(FROM_LEFT); setCurrent((c) => c.month === 0 ? { year: c.year - 1, month: 11 } : { ...c, month: c.month - 1 }); };
  const nextMonth = () => { setSlideClass(FROM_RIGHT); setCurrent((c) => c.month === 11 ? { year: c.year + 1, month: 0 } : { ...c, month: c.month + 1 }); };
  const monthsAway = (current.year - today.getFullYear()) * 12 + current.month - today.getMonth();
  const goToToday = () => {
    const away = view === 'week' ? weekOffset : monthsAway;
    setSlideClass(away > 0 ? FROM_LEFT : FROM_RIGHT);
    if (view === 'week') setWeekOffset(0);
    else setCurrent({ year: today.getFullYear(), month: today.getMonth() });
  };
  const moveWeek = (by: number) => { setSlideClass(by < 0 ? FROM_LEFT : FROM_RIGHT); setWeekOffset((w) => w + by); };

  const daysInMonth = getDaysInMonth(current.year, current.month);
  const firstDay = getFirstDayOfMonth(current.year, current.month);
  const calCells = Array.from({ length: firstDay + daysInMonth }, (_, i) => i < firstDay ? null : i - firstDay + 1);

  // Get this week's days
  const startOfWeek = calendarRange({ view: 'week', year: current.year, month: current.month, today, weekOffset }).from;
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    return d;
  });

  const monthDays = Array.from({ length: daysInMonth }, (_, i) => new Date(current.year, current.month, i + 1));
  const isWeek = view === 'week';
  const atToday = isWeek ? weekOffset === 0 : monthsAway === 0;
  const rangeLabel = isWeek
    ? `${weekDays[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} - ${weekDays[6].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
    : `${MONTH_NAMES[current.month]} ${current.year}`;
  const isFiltered = filterPlatform !== 'all' || filterStatus !== 'all';
  const emptyText = isFiltered ? 'No posts match these filters' : isWeek ? 'No posts this week' : 'No posts this month';

  // The drawer keeps its post while it slides out.
  const lastSelected = useRef<PublishingPost | null>(null);
  if (selected) lastSelected.current = selected;
  const shown = selected ?? lastSelected.current;

  const trailingCells = (7 - (calCells.length % 7)) % 7;

  return (
    <PageContainer className="animate-fade-in">
      <PageHeader
        title="Content calendar"
        description={loading ? 'Loading posts…' : loadError ? undefined : `${filtered.length} posts`}
        actions={
          <Button asChild>
            <Link href="/dashboard/publish/compose"><Plus className="mr-2 h-4 w-4" aria-hidden="true" />New post</Link>
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented label="Calendar view" className="w-full md:w-fit">
          {(['month','week','list'] as CalendarView[]).map((v) => (
            <button key={v} onClick={() => { setSlideClass('animate-fade-in'); setView(v); }} aria-pressed={view === v}
              className={segmentItem(view === v, 'flex-1 capitalize md:flex-none')}>
              {v}
            </button>
          ))}
        </Segmented>
        <div className="grid grid-cols-2 gap-3 md:flex">
          <label className="col-span-2 flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-foreground md:col-span-1">
            <input type="checkbox" checked={showHolidays} onChange={(e) => setShowHolidays(e.target.checked)} className="h-4 w-4 rounded border-input accent-primary" />
            Holidays &amp; festivals
          </label>
          <Select value={filterPlatform} onValueChange={setFilterPlatform}>
            <SelectTrigger className="h-10 w-full bg-card md:w-44" aria-label="Filter by platform"><SelectValue placeholder="All platforms" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All platforms</SelectItem>
              {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="h-10 w-full bg-card md:w-44" aria-label="Filter by status"><SelectValue placeholder="All statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {Object.entries(STATUS_CONFIG).map(([s, c]) => <SelectItem key={s} value={s}>{c.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card className="overflow-hidden" aria-busy={loading}>
        {/* Navigation stays in place while a new range loads */}
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3 sm:px-5">
          <h2 className="min-w-0 text-base font-semibold tabular-nums text-foreground sm:text-lg" aria-live="polite">{rangeLabel}</h2>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="outline" className="mr-1 px-3" onClick={goToToday} disabled={atToday}>{isWeek ? 'This week' : 'Today'}</Button>
            <Button variant="ghost" size="icon" onClick={isWeek ? () => moveWeek(-1) : prevMonth} aria-label={isWeek ? 'Previous week' : 'Previous month'}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
            <Button variant="ghost" size="icon" onClick={isWeek ? () => moveWeek(1) : nextMonth} aria-label={isWeek ? 'Next week' : 'Next month'}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
          </div>
        </div>

        {loadError && !loading ? (
          <div role="alert"><ErrorState title="Could not load calendar" message={loadError} onRetry={reload} /></div>
        ) : view === 'month' || view === 'week' ? (
          <div key={`${view}-${fromIso}`} className={slideClass}>
            {/* Small screens: one day after another */}
            <LoadingSwap className="lg:hidden" loading={loading} skeleton={<SkeletonList count={6} />}>
              {() => <DayList days={isWeek ? weekDays : monthDays} postsByDate={postsByDate} today={today} onOpen={openPost} emptyText={emptyText} />}
            </LoadingSwap>

            {/* Large screens: the days are known at once, so only the posts wait for data */}
            <div className="hidden lg:block">
              {!loading && filtered.length === 0 && (
                <p className="animate-fade-in border-b border-border/70 bg-muted px-5 py-2.5 text-sm text-muted-foreground">{emptyText}</p>
              )}
              {view === 'month' ? (
                <>
                  <div className="grid grid-cols-7 border-b border-border/70">
                    {DAY_NAMES.map((d, i) => (
                      <div key={d} className={`px-3 py-2.5 text-xs font-semibold ${monthsAway === 0 && i === today.getDay() ? 'text-primary' : 'text-muted-foreground'}`}>{d}</div>
                    ))}
                  </div>
                  <div className="-mb-px -mr-px grid grid-cols-7">
                    {calCells.map((day, i) => {
                      if (!day) return <div key={`empty-${i}`} className="min-h-[8.5rem] border-b border-r border-border/70 bg-muted/50" />;
                      const date = new Date(current.year, current.month, day);
                      const dateStr = date.toDateString();
                      const dayPosts = postsByDate[dateStr] ?? [];
                      const isToday = dateStr === today.toDateString();
                      return (
                        <div key={day} className={`min-h-[8.5rem] min-w-0 border-b border-r border-border/70 p-1.5 ${isToday ? 'bg-primary/5' : ''}`}>
                          <span aria-current={isToday ? 'date' : undefined} className={`mb-1 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${isToday ? 'bg-primary text-primary-foreground' : 'text-foreground'}`}>
                            {day}
                          </span>
                          {showHolidays && holidaysOn(date).map((h) => (
                            <p key={h.name} title={h.name} className="mb-1 truncate rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">{h.name}</p>
                          ))}
                          {loading ? (
                            i % 3 === 0 && <Skeleton className="h-12 rounded-lg" />
                          ) : dayPosts.length > 0 && (
                            <div className="animate-fade-in space-y-1">
                              {dayPosts.slice(0, 3).map((post) => <PostChip key={post.id} post={post} onOpen={openPost} />)}
                              {dayPosts.length > 3 && (
                                <details key={dateStr} className="group">
                                  <summary className={`cursor-pointer list-none rounded-md px-2 py-1.5 text-xs font-semibold text-primary hover:bg-muted [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                                    <span className="group-open:hidden">+{dayPosts.length - 3} more</span>
                                    <span className="hidden group-open:inline">Show less</span>
                                  </summary>
                                  <div className="mt-1 space-y-1">
                                    {dayPosts.slice(3).map((post) => <PostChip key={post.id} post={post} onOpen={openPost} />)}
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
                  {weekDays.map((d, i) => {
                    const isToday = d.toDateString() === today.toDateString();
                    const dayPosts = postsByDate[d.toDateString()] ?? [];
                    return (
                      <div key={d.toISOString()} className={`min-h-[24rem] min-w-0 ${isToday ? 'bg-primary/5' : ''}`}>
                        <div className="border-b border-border/70 px-3 py-3">
                          <p className={`text-xs font-semibold ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>{DAY_NAMES[d.getDay()]}</p>
                          <p aria-current={isToday ? 'date' : undefined} className={`text-xl font-bold tabular-nums ${isToday ? 'text-primary' : 'text-foreground'}`}>{d.getDate()}</p>
                          {showHolidays && holidaysOn(d).map((h) => (
                            <p key={h.name} title={h.name} className="mt-1 truncate rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">{h.name}</p>
                          ))}
                        </div>
                        <div className="p-1.5">
                          {loading ? (
                            i % 2 === 0 && <Skeleton className="h-20 rounded-lg" />
                          ) : dayPosts.length > 0 && (
                            <div className="animate-fade-in space-y-1.5">
                              {dayPosts.map((post) => <PostChip key={post.id} post={post} onOpen={openPost} showTitle />)}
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
        ) : (
          <div key={`list-${fromIso}`} className={slideClass}>
            <LoadingSwap loading={loading} skeleton={<SkeletonList count={6} />}>
              {() => filtered.length === 0 ? (
                <EmptyState icon={Calendar} title={isFiltered ? emptyText : 'No scheduled posts this month'} actionLabel="Schedule a post" actionHref="/dashboard/publish/compose" />
              ) : (
                <div className="divide-y divide-border/70">
                  {filtered.map((post) => <PostRow key={post.id} post={post} onOpen={openPost} />)}
                </div>
              )}
            </LoadingSwap>
          </div>
        )}
      </Card>

      {/* Post detail drawer */}
      <Sheet open={!!selected} onOpenChange={(o) => { if (!o) setSelected(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {shown && (() => {
            const pc = PLATFORM_PUBLISH_CONFIG[shown.platform];
            const editable = ['scheduled', 'draft', 'failed'].includes(shown.status);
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
                    </div>
                  </div>
                </SheetHeader>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <StatusBadge status={shown.status} />
                    <SheetDescription className="font-medium text-foreground">
                      {shown.scheduled_at ? new Date(shown.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not scheduled'}
                    </SheetDescription>
                  </div>
                  {shown.error_message && (
                    <div className="break-words rounded-lg bg-destructive-soft p-3 text-sm text-destructive"><span className="font-semibold">Error:</span> {shown.error_message}</div>
                  )}
                  {shown.published_at && <p className="text-sm text-muted-foreground">Published {new Date(shown.published_at).toLocaleString('en-IN')}</p>}
                  {(shown.retry_count ?? 0) > 0 && <p className="text-sm text-muted-foreground">Retried {shown.retry_count} time{shown.retry_count !== 1 ? 's' : ''}</p>}
                  {shown.external_permalink && (
                    <a href={shown.external_permalink} target="_blank" rel="noopener noreferrer" className={`flex min-h-10 w-fit items-center gap-1.5 rounded-md text-sm font-semibold text-primary hover:underline ${FOCUS}`}>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />View published post
                    </a>
                  )}
                  {shown.status === 'failed' && (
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
                  <Textarea id="calendar-post-content" value={editContent} onChange={(e) => setEditContent(e.target.value)} disabled={!editable}
                    aria-invalid={editable && usage.over} aria-describedby={editable && usage.over ? 'calendar-post-limit' : undefined}
                    className="min-h-[180px] resize-y text-base leading-relaxed sm:text-sm" />
                  {editable && usage.over && (
                    <p id="calendar-post-limit" className="mt-2 animate-fade-in text-sm text-destructive">
                      {textLimitProblem(shown.platform, editContent, (shown.media_urls?.length ?? 0) > 0)}
                    </p>
                  )}
                  {warning && <p className="mt-2 animate-fade-in text-sm text-warning">{warning}</p>}
                  {editable && shown.user_id === user?.id && editResetsApproval(shown) && (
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
