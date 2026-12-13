'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { PLATFORM_PUBLISH_CONFIG, STATUS_CONFIG, toLocalInputValue, localInputToUtcIso, type PublishingPost, type PostStatus } from '@/lib/publish';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Calendar, ChevronLeft, ChevronRight, Clock, Send,
  Filter, RefreshCw, Plus, LayoutList, LayoutGrid, ExternalLink, RotateCcw, XCircle,
} from 'lucide-react';
import Link from 'next/link';

type CalendarView = 'month' | 'week' | 'list' | 'agenda';

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}
function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay();
}

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

export default function CalendarPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [posts, setPosts] = useState<PublishingPost[]>([]);
  const [accountNames, setAccountNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<CalendarView>('month');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [today] = useState(new Date());
  const [current, setCurrent] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [weekOffset, setWeekOffset] = useState(0);
  const [selected, setSelected] = useState<PublishingPost | null>(null);
  const [editContent, setEditContent] = useState('');
  const [rescheduleAt, setRescheduleAt] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!user) return;
    let q = supabase
      .from('publishing_posts')
      .select('*')
      .not('scheduled_at', 'is', null)
      .order('scheduled_at', { ascending: true })
      .limit(500);
    q = workspace ? q.eq('workspace_id', workspace.id) : q.eq('user_id', user.id);
    const { data, error } = await q;
    if (error) toast({ title: 'Could not load calendar', description: error.message, variant: 'destructive' });
    setPosts((data ?? []) as PublishingPost[]);
    const ids = Array.from(new Set((data ?? []).map((p: any) => p.social_account_id).filter(Boolean)));
    if (ids.length) {
      const { data: accs } = await supabase
        .from('social_accounts')
        .select('id, account_display_name, account_username')
        .in('id', ids);
      const names: Record<string, string> = {};
      for (const a of accs ?? []) {
        const handle = (a.account_username ?? '').replace(/^@+/, '');
        names[a.id] = a.account_display_name || (handle ? `@${handle}` : '');
      }
      setAccountNames(names);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [user, workspace]);

  const openPost = (post: PublishingPost) => {
    setSelected(post);
    setEditContent(post.content ?? '');
    setRescheduleAt(post.scheduled_at ? toLocalInputValue(new Date(post.scheduled_at)) : '');
  };

  // All mutations go to publishing_posts only (ADR-001).
  const mutate = async (patch: Record<string, any>, okTitle: string) => {
    if (!selected) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('publishing_posts').update(patch).eq('id', selected.id);
      if (error) { toast({ title: 'Update failed', description: error.message, variant: 'destructive' }); return; }
      toast({ title: okTitle });
      setSelected(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = () => {
    if (!editContent.trim()) { toast({ title: 'Content cannot be empty', variant: 'destructive' }); return; }
    mutate({ content: editContent, title: editContent.slice(0, 80) }, 'Post updated');
  };
  const handleReschedule = () => {
    const iso = rescheduleAt ? localInputToUtcIso(rescheduleAt) : null;
    if (!iso || new Date(iso).getTime() < Date.now() + 60_000) {
      toast({ title: 'Pick a future time', variant: 'destructive' });
      return;
    }
    mutate({ scheduled_at: iso, status: 'scheduled' }, 'Post rescheduled');
  };
  const handleCancel = () => mutate({ status: 'cancelled' }, 'Post cancelled');
  const handleRetry = () => mutate({
    status: 'scheduled', scheduled_at: new Date().toISOString(), error_message: '',
    retry_count: (selected?.retry_count ?? 0) + 1, last_retry_at: new Date().toISOString(),
  }, 'Retry queued');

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

  const prevMonth = () => setCurrent((c) => c.month === 0 ? { year: c.year - 1, month: 11 } : { ...c, month: c.month - 1 });
  const nextMonth = () => setCurrent((c) => c.month === 11 ? { year: c.year + 1, month: 0 } : { ...c, month: c.month + 1 });

  const daysInMonth = getDaysInMonth(current.year, current.month);
  const firstDay = getFirstDayOfMonth(current.year, current.month);
  const calCells = Array.from({ length: firstDay + daysInMonth }, (_, i) => i < firstDay ? null : i - firstDay + 1);

  // Get this week's days
  const startOfWeek = new Date(today);
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(today.getDate() - today.getDay() + weekOffset * 7);
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    return d;
  });

  return (
    <div className="p-6 lg:p-8 max-w-7xl animate-fade-in space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-blue-600" /> Content Calendar
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">{filtered.length} posts</p>
        </div>
        <div className="flex gap-2">
          {/* View switcher */}
          <div className="flex rounded-lg border border-gray-200 overflow-hidden">
            {(['month','week','list','agenda'] as CalendarView[]).map((v) => (
              <button key={v} onClick={() => setView(v)}
                className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${view === v ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                {v}
              </button>
            ))}
          </div>
          <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
            <Link href="/dashboard/publish/compose"><Plus className="w-4 h-4 mr-1.5" />New Post</Link>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-3">
        <Select value={filterPlatform} onValueChange={setFilterPlatform}>
          <SelectTrigger className="h-9 w-40 border-gray-200 text-sm"><SelectValue placeholder="All platforms" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All platforms</SelectItem>
            {Object.entries(PLATFORM_PUBLISH_CONFIG).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="h-9 w-36 border-gray-200 text-sm"><SelectValue placeholder="All statuses" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {Object.entries(STATUS_CONFIG).map(([s, c]) => <SelectItem key={s} value={s}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : (
        <>
          {/* ── Month View ── */}
          {view === 'month' && (
            <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
              {/* Nav */}
              <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
                <button onClick={prevMonth} className="p-1.5 hover:bg-gray-100 rounded-lg"><ChevronLeft className="w-4 h-4 text-gray-600" /></button>
                <h2 className="text-sm font-semibold text-gray-900">{MONTH_NAMES[current.month]} {current.year}</h2>
                <button onClick={nextMonth} className="p-1.5 hover:bg-gray-100 rounded-lg"><ChevronRight className="w-4 h-4 text-gray-600" /></button>
              </div>
              {/* Day headers */}
              <div className="grid grid-cols-7 border-b border-gray-50">
                {DAY_NAMES.map((d) => (
                  <div key={d} className="py-2 text-center text-[10px] font-semibold text-gray-400 uppercase">{d}</div>
                ))}
              </div>
              {/* Calendar grid */}
              <div className="grid grid-cols-7">
                {calCells.map((day, i) => {
                  if (!day) return <div key={`empty-${i}`} className="min-h-[80px] border-r border-b border-gray-50 bg-gray-50/30" />;
                  const date = new Date(current.year, current.month, day);
                  const dateStr = date.toDateString();
                  const dayPosts = postsByDate[dateStr] ?? [];
                  const isToday = dateStr === today.toDateString();
                  return (
                    <div key={day} className={`min-h-[80px] border-r border-b border-gray-50 p-1.5 ${isToday ? 'bg-blue-50/40' : 'hover:bg-gray-50'} transition-colors`}>
                      <span className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full mb-1 ${isToday ? 'bg-blue-600 text-white' : 'text-gray-600'}`}>
                        {day}
                      </span>
                      <div className="space-y-0.5">
                        {dayPosts.slice(0, 3).map((post) => {
                          const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                          return (
                            <button key={post.id} onClick={() => openPost(post)} className="w-full text-left flex items-center gap-1 px-1 py-0.5 rounded text-[10px] truncate"
                              style={{ backgroundColor: pc ? pc.bg : '#f3f4f6', color: pc ? pc.color : '#374151' }}>
                              <span className="font-semibold">{post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''} {pc?.label?.split(' ')[0] ?? post.platform}</span>
                              <span className="ml-auto opacity-70">{(STATUS_CONFIG[post.status as PostStatus] ?? STATUS_CONFIG.draft).label}</span>
                            </button>
                          );
                        })}
                        {dayPosts.length > 3 && (
                          <div className="text-[10px] text-gray-400 px-1">+{dayPosts.length - 3} more</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Week View ── */}
          {view === 'week' && (
            <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
                <button onClick={() => setWeekOffset((w) => w - 1)} className="p-1.5 hover:bg-gray-100 rounded-lg"><ChevronLeft className="w-4 h-4 text-gray-600" /></button>
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-semibold text-gray-900">
                    {weekDays[0].toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} - {weekDays[6].toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </h2>
                  {weekOffset !== 0 && <button onClick={() => setWeekOffset(0)} className="text-xs text-blue-600 hover:underline">This week</button>}
                </div>
                <button onClick={() => setWeekOffset((w) => w + 1)} className="p-1.5 hover:bg-gray-100 rounded-lg"><ChevronRight className="w-4 h-4 text-gray-600" /></button>
              </div>
              <div className="grid grid-cols-7 border-b border-gray-100">
                {weekDays.map((d) => {
                  const isToday = d.toDateString() === today.toDateString();
                  const dayPosts = postsByDate[d.toDateString()] ?? [];
                  return (
                    <div key={d.toISOString()} className="min-h-[200px] border-r border-gray-50 last:border-r-0">
                      <div className={`py-3 px-2 border-b border-gray-50 ${isToday ? 'bg-blue-50' : ''}`}>
                        <p className="text-[10px] text-gray-400 font-medium">{DAY_NAMES[d.getDay()]}</p>
                        <p className={`text-lg font-bold ${isToday ? 'text-blue-600' : 'text-gray-900'}`}>{d.getDate()}</p>
                      </div>
                      <div className="p-1.5 space-y-1">
                        {dayPosts.map((post) => {
                          const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                          return (
                            <button key={post.id} onClick={() => openPost(post)} className="w-full text-left p-1.5 rounded-lg text-[10px]"
                              style={{ backgroundColor: pc?.bg ?? '#f3f4f6' }}>
                              <p className="font-semibold truncate" style={{ color: pc?.color }}>
                                {post.scheduled_at ? new Date(post.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''} {pc?.label?.split(' ')[0]}
                              </p>
                              <p className="text-gray-600 truncate mt-0.5">{(post.title ?? post.content ?? '').slice(0, 30)}</p>
                              <p className="text-gray-400 mt-0.5">{(STATUS_CONFIG[post.status as PostStatus] ?? STATUS_CONFIG.draft).label}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── List View ── */}
          {(view === 'list' || view === 'agenda') && (
            <div className="space-y-2">
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Calendar className="w-12 h-12 text-gray-200 mb-3" />
                  <p className="text-sm text-gray-400 mb-3">No scheduled posts</p>
                  <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" asChild>
                    <Link href="/dashboard/publish/compose">Schedule a post</Link>
                  </Button>
                </div>
              ) : (
                filtered.map((post) => {
                  const pc = PLATFORM_PUBLISH_CONFIG[post.platform];
                  const sc = STATUS_CONFIG[post.status as PostStatus] ?? STATUS_CONFIG.draft;
                  return (
                    <div key={post.id} onClick={() => openPost(post)} className="flex items-center gap-3 p-4 bg-white border border-gray-100 rounded-xl hover:shadow-sm transition-all cursor-pointer">
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm flex-shrink-0"
                        style={{ backgroundColor: pc?.color ?? '#6b7280' }}>
                        {post.platform[0].toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">{post.title || post.content?.slice(0, 70)}</p>
                        <p className="text-xs text-gray-400">
                          {pc?.label} ·{' '}
                          {post.scheduled_at ? new Date(post.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}
                        </p>
                      </div>
                      <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border} flex-shrink-0`}>{sc.label}</Badge>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </>
      )}

      {/* Post detail drawer */}
      <Sheet open={!!selected} onOpenChange={(o) => { if (!o) setSelected(null); }}>
        <SheetContent className="overflow-y-auto">
          {selected && (() => {
            const sc = STATUS_CONFIG[selected.status as PostStatus] ?? STATUS_CONFIG.draft;
            const pc = PLATFORM_PUBLISH_CONFIG[selected.platform];
            const editable = ['scheduled', 'draft', 'failed'].includes(selected.status);
            return (
              <div className="space-y-4">
                <SheetHeader>
                  <SheetTitle>{pc?.label ?? selected.platform} post</SheetTitle>
                  {selected.social_account_id && accountNames[selected.social_account_id] && (
                    <p className="text-xs text-gray-500">Account: {accountNames[selected.social_account_id]}</p>
                  )}
                  <SheetDescription>
                    {selected.scheduled_at ? new Date(selected.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not scheduled'}
                  </SheetDescription>
                </SheetHeader>
                <Badge className={`text-[10px] border ${sc.bg} ${sc.text} ${sc.border}`}>{sc.label}</Badge>
                {selected.error_message && (
                  <div className="p-2 bg-red-50 rounded-lg text-xs text-red-700"><span className="font-semibold">Error:</span> {selected.error_message}</div>
                )}
                {selected.external_permalink && (
                  <a href={selected.external_permalink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-blue-600 hover:underline">
                    <ExternalLink className="w-3 h-3" />View published post
                  </a>
                )}
                {selected.published_at && <p className="text-xs text-gray-500">Published {new Date(selected.published_at).toLocaleString('en-IN')}</p>}
                {(selected.retry_count ?? 0) > 0 && <p className="text-xs text-gray-400">Retried {selected.retry_count} time{selected.retry_count !== 1 ? 's' : ''}</p>}

                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Content</label>
                  <Textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} disabled={!editable}
                    className="min-h-[120px] text-sm resize-none border-gray-200" />
                  {editable && (
                    <Button size="sm" variant="outline" className="mt-2 h-8 text-xs" disabled={busy || editContent === selected.content} onClick={handleSaveEdit}>Save changes</Button>
                  )}
                </div>

                {editable && (
                  <div>
                    <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Reschedule</label>
                    <input type="datetime-local" value={rescheduleAt} min={toLocalInputValue(new Date())} onChange={(e) => setRescheduleAt(e.target.value)}
                      className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm" />
                    <Button size="sm" variant="outline" className="mt-2 h-8 text-xs" disabled={busy || !rescheduleAt} onClick={handleReschedule}>
                      <Clock className="w-3.5 h-3.5 mr-1" />Reschedule
                    </Button>
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  {selected.status === 'failed' && (
                    <Button size="sm" className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white" disabled={busy} onClick={handleRetry}>
                      <RotateCcw className="w-3.5 h-3.5 mr-1" />Retry
                    </Button>
                  )}
                  {['scheduled', 'draft', 'failed'].includes(selected.status) && (
                    <Button size="sm" variant="outline" className="h-8 text-xs border-red-200 text-red-600 hover:bg-red-50" disabled={busy} onClick={handleCancel}>
                      <XCircle className="w-3.5 h-3.5 mr-1" />Cancel post
                    </Button>
                  )}
                </div>
              </div>
            );
          })()}
        </SheetContent>
      </Sheet>
    </div>
  );
}
