'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { MotionList } from '@/components/ux/motion-list';
import { Collapse } from '@/components/ux/collapse';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  Inbox, MessageSquare, Star, Send, Search,
  Bookmark, AlertCircle, Archive, Plus, Circle, ArrowLeft, ChevronDown,
} from 'lucide-react';

// ── Platform Config ─────────────────────────────────────────────────────────
// Platform brand colours are data, not theme colours.
const PLATFORM_META: Record<string, { label: string; color: string; bg: string }> = {
  instagram:       { label: 'Instagram',      color: '#E1306C', bg: '#fdf2f8' },
  facebook:        { label: 'Facebook',       color: '#1877F2', bg: '#eff6ff' },
  twitter:         { label: 'X (Twitter)',    color: '#14171A', bg: '#f9fafb' },
  linkedin:        { label: 'LinkedIn',       color: '#0A66C2', bg: '#eff6ff' },
  threads:         { label: 'Threads',        color: '#000000', bg: '#f9fafb' },
  pinterest:       { label: 'Pinterest',      color: '#E60023', bg: '#fff1f2' },
  youtube:         { label: 'YouTube',        color: '#FF0000', bg: '#fff1f2' },
  google_business: { label: 'Google',         color: '#4285F4', bg: '#eff6ff' },
  whatsapp:        { label: 'WhatsApp',       color: '#25D366', bg: '#f0fdf4' },
  telegram:        { label: 'Telegram',       color: '#229ED9', bg: '#f0f9ff' },
};

const SENTIMENT_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  positive: { label: 'Positive', color: 'text-success', dot: 'bg-success' },
  neutral:  { label: 'Neutral',  color: 'text-muted-foreground',  dot: 'bg-muted-foreground' },
  negative: { label: 'Negative', color: 'text-destructive',   dot: 'bg-destructive' },
};

// Values of inbox_conversations.message_type. The address holds the chosen one: ?type=comment
const MESSAGE_TYPES = ['message', 'comment', 'mention', 'review', 'dm'];

const QUICK_REPLIES = [
  "Thanks for reaching out! We'll get back to you within 24 hours.",
  "Hi! Thank you for your kind words. We're glad you love our products! 😊",
  "We apologize for the inconvenience. Let us resolve this for you right away.",
  "Thank you for your review! We're continuously working to improve our service.",
];

const FILTER_SELECT =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground transition-colors hover:border-muted-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// ── Conversation Row ──────────────────────────────────────────────────────────
function ConvRow({ conv, active, onClick }: { conv: any; active: boolean; onClick: () => void }) {
  const pm = PLATFORM_META[conv.platform] ?? { label: conv.platform, color: '#6b7280', bg: '#f3f4f6' };
  const timeAgo = (dt: string) => {
    const diff = Date.now() - new Date(dt).getTime();
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
    return `${Math.floor(diff / 86400000)}d`;
  };
  return (
    <button onClick={onClick}
      className={cn(
        'w-full border-b border-border/60 border-l-2 px-4 py-3.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        active ? 'border-l-primary bg-accent' : 'border-l-transparent'
      )}>
      <div className="flex items-start gap-3">
        <div className="relative flex-shrink-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">
            {(conv.contact_name ?? '?')[0].toUpperCase()}
          </div>
          <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-background" style={{ backgroundColor: pm.color }} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center justify-between">
            <p className={cn('truncate text-sm text-foreground', !conv.is_read ? 'font-bold' : 'font-medium')}>{conv.contact_name}</p>
            <span className="ml-2 flex-shrink-0 text-xs text-muted-foreground">{timeAgo(conv.last_message_at)}</span>
          </div>
          <p className={cn('truncate text-sm', !conv.is_read ? 'text-foreground' : 'text-muted-foreground')}>{conv.last_message}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{pm.label}</span>
            {conv.priority === 'urgent' && <AlertCircle className="h-3.5 w-3.5 text-destructive" aria-label="Urgent" />}
            {conv.priority === 'high' && <Circle className="h-2.5 w-2.5 fill-warning text-warning" aria-label="High priority" />}
            {conv.is_starred && <Star className="h-3.5 w-3.5 fill-warning text-warning" aria-label="Starred" />}
            {conv.labels?.slice(0, 2).map((l: string) => (
              <span key={l} className="rounded bg-info-soft px-1.5 text-xs text-info">{l}</span>
            ))}
            {conv.sentiment && (
              <span className={cn('text-xs font-medium capitalize', SENTIMENT_CONFIG[conv.sentiment]?.color)}>
                {conv.sentiment}
              </span>
            )}
          </div>
        </div>
        {!conv.is_read && <div className="mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-primary" aria-label="Unread" />}
      </div>
    </button>
  );
}

// ── Main Inbox Page ───────────────────────────────────────────────────────────
export default function InboxPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { toast } = useToast();

  const [conversations, setConversations] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [activeConv, setActiveConv] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const router = useRouter();
  const typeParam = useSearchParams().get('type') ?? '';
  const filterType = MESSAGE_TYPES.includes(typeParam) ? typeParam : 'all';
  const setFilterType = (type: string) =>
    router.replace(type === 'all' ? '/dashboard/inbox' : `/dashboard/inbox?type=${type}`);
  const [showUnread, setShowUnread] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // One unfinished note per conversation, so text never moves to another contact.
  const [notes, setNotes] = useState<Record<string, string>>({});
  const reply = activeConv ? notes[activeConv.id] ?? '' : '';
  const setReply = (text: string) => { if (activeConv) setNotes(prev => ({ ...prev, [activeConv.id]: text })); };
  const [sending, setSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [savedRepliesOpen, setSavedRepliesOpen] = useState(false);
  const [newConvOpen, setNewConvOpen] = useState(false);
  const [newConvForm, setNewConvForm] = useState({ platform: 'instagram', contact_name: '', message_type: 'message', last_message: '' });
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  // What is on screen now. An answer for anything else arrived too late and is dropped.
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeConv?.id ?? null;
  const workspaceIdRef = useRef<string | undefined>(undefined);
  workspaceIdRef.current = workspace?.id;

  const loadConversations = async () => {
    if (!workspace) {
      setConversations([]);
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from('inbox_conversations')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('last_message_at', { ascending: false })
      .limit(100);
    if (workspaceIdRef.current !== workspace.id) return;
    if (error) {
      setLoadError(error.message);
      setConversations([]);
    } else {
      setLoadError(null);
      setConversations(data ?? []);
    }
    setLoading(false);
  };

  const loadMessages = async (convId: string) => {
    const { data, error } = await supabase
      .from('inbox_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at');
    if (activeIdRef.current !== convId) return;
    if (error) {
      setMessages([]);
      toast({ title: 'Could not load messages', description: error.message, variant: 'destructive' });
      return;
    }
    setMessages(data ?? []);
  };

  useEffect(() => { setActiveConv(null); setMobileView('list'); }, [workspace?.id]);
  useEffect(() => { loadConversations(); }, [workspace]);
  useEffect(() => {
    setMessages([]);
    if (activeConv) loadMessages(activeConv.id);
  }, [activeConv?.id]);
  // On phones a new tab must show its list, not the conversation that was open.
  useEffect(() => { setMobileView('list'); }, [filterType]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const handleSelectConv = async (conv: any) => {
    setActiveConv(conv);
    if (conv.is_read) return;
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_read: true } : c));
    const { error } = await supabase.from('inbox_conversations').update({ is_read: true }).eq('id', conv.id);
    if (error) {
      setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_read: false } : c));
      toast({ title: 'Could not mark as read', description: error.message, variant: 'destructive' });
    }
  };

  // No message provider is connected, so a reply is stored as an internal note only.
  const handleSend = async () => {
    if (!reply.trim() || !activeConv || !workspace || !user) return;
    setSending(true);
    const convId: string = activeConv.id;
    const content = reply.trim();
    const { data, error } = await supabase.from('inbox_messages').insert({
      conversation_id: convId,
      workspace_id: workspace.id,
      content,
      direction: 'outbound',
      is_internal_note: true,
      sent_by: user.id,
    }).select().single();
    if (error) {
      setSending(false);
      toast({ title: 'Could not save note', description: error.message, variant: 'destructive' });
      return;
    }
    if (activeIdRef.current === convId) setMessages(prev => prev.some(m => m.id === data.id) ? prev : [...prev, data]);
    // Text typed while the note was being saved stays.
    setNotes(prev => (prev[convId] ?? '').trim() === content ? { ...prev, [convId]: '' } : prev);
    const { error: updErr } = await supabase.from('inbox_conversations')
      .update({ last_message: content.slice(0, 100), last_message_at: new Date().toISOString() })
      .eq('id', convId);
    setSending(false);
    if (updErr) {
      toast({ title: 'Note saved, but the conversation was not updated', description: updErr.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Internal note saved (not sent)', variant: 'success' });
  };

  // Ctrl+Enter and the button both come here; a note that is being saved is not saved again.
  const submitNote = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      await handleSend();
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleToggleStar = async (conv: any) => {
    const newVal = !conv.is_starred;
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_starred: newVal } : c));
    setActiveConv((a: any) => a && a.id === conv.id ? { ...a, is_starred: newVal } : a);
    const { error } = await supabase.from('inbox_conversations').update({ is_starred: newVal }).eq('id', conv.id);
    if (error) {
      setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_starred: !newVal } : c));
      setActiveConv((a: any) => a && a.id === conv.id ? { ...a, is_starred: !newVal } : a);
      toast({ title: 'Could not update star', description: error.message, variant: 'destructive' });
    }
  };

  const handleClose = async (conv: any) => {
    const { error } = await supabase.from('inbox_conversations').update({ status: 'closed' }).eq('id', conv.id);
    if (error) {
      toast({ title: 'Could not close conversation', description: error.message, variant: 'destructive' });
      return;
    }
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, status: 'closed' } : c));
    if (activeConv?.id === conv.id) setActiveConv(null);
    toast({ title: 'Conversation closed', variant: 'success' });
  };

  const handleCreateConv = async () => {
    if (!workspace || !newConvForm.contact_name.trim() || !newConvForm.last_message.trim()) return;
    setCreating(true);
    const { data, error } = await supabase.from('inbox_conversations').insert({
      workspace_id: workspace.id,
      platform: newConvForm.platform,
      contact_name: newConvForm.contact_name.trim(),
      last_message: newConvForm.last_message.trim(),
      message_type: newConvForm.message_type,
      status: 'open',
      is_read: false,
    }).select().single();
    if (error || !data) {
      setCreating(false);
      toast({ title: 'Could not create conversation', description: error?.message, variant: 'destructive' });
      return;
    }
    const { error: msgErr } = await supabase.from('inbox_messages').insert({
      conversation_id: data.id,
      workspace_id: workspace.id,
      content: newConvForm.last_message.trim(),
      direction: 'inbound',
      is_internal_note: false,
    });
    setCreating(false);
    if (msgErr) toast({ title: 'Conversation created, but its first message was not saved', description: msgErr.message, variant: 'destructive' });
    setConversations(prev => [data, ...prev]);
    setActiveConv(data);
    setNewConvOpen(false);
    setMobileView('chat');
    setNewConvForm({ platform: 'instagram', contact_name: '', message_type: 'message', last_message: '' });
  };

  const filtered = conversations.filter(c => {
    if (showUnread && c.is_read) return false;
    if (showStarred && !c.is_starred) return false;
    if (filterPlatform !== 'all' && c.platform !== filterPlatform) return false;
    if (filterStatus !== 'all' && c.status !== filterStatus) return false;
    if (filterType !== 'all' && c.message_type !== filterType) return false;
    if (search && !(c.contact_name ?? '').toLowerCase().includes(search.toLowerCase()) && !(c.last_message ?? '').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const unreadCount = conversations.filter(c => !c.is_read).length;
  const activeFilters = [filterPlatform, filterType, filterStatus].filter(v => v !== 'all').length;

  const showChat = !!activeConv && mobileView === 'chat';

  return (
    <div className="flex h-full overflow-hidden bg-background animate-fade-in">
      {/* ── Conversation List ── */}
      <div className={cn(
        'w-full flex-shrink-0 flex-col border-r border-border bg-background md:w-80 lg:w-96',
        showChat ? 'hidden md:flex' : 'flex'
      )}>
        {/* Header */}
        <div className="space-y-3 border-b border-border/70 p-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-bold text-foreground">Inbox</h1>
            <Button aria-label="New conversation" className="px-4" onClick={() => setNewConvOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />New
            </Button>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search conversations…"
              className="h-10 pl-9 text-sm" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setShowUnread(!showUnread)} aria-label="Show unread only" aria-pressed={showUnread}
              className={cn('h-10 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', showUnread ? 'bg-accent text-accent-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground')}>
              Unread{unreadCount > 0 && <span className="ml-1.5 font-semibold tabular-nums text-primary">{unreadCount}</span>}
            </button>
            <button onClick={() => setShowStarred(!showStarred)} aria-label="Show starred only" aria-pressed={showStarred}
              className={cn('h-10 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', showStarred ? 'bg-accent text-accent-foreground' : 'bg-secondary text-muted-foreground hover:text-foreground')}>
              Starred
            </button>
            <button type="button" onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen} aria-controls="inbox-filters"
              className="ml-auto flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Filters{activeFilters > 0 && <span className="font-semibold text-primary">({activeFilters})</span>}
              <ChevronDown className={cn('h-4 w-4 transition-transform duration-200', filtersOpen && 'rotate-180')} aria-hidden="true" />
            </button>
          </div>
          <Collapse id="inbox-filters" open={filtersOpen} className={filtersOpen ? '' : '!mt-0'} clipClassName="-m-1 p-1">
            <div className="grid grid-cols-1 gap-2 pt-1">
            <select value={filterPlatform} onChange={e => setFilterPlatform(e.target.value)} aria-label="Platform" className={FILTER_SELECT}>
              <option value="all">All platforms</option>
              {Object.entries(PLATFORM_META).map(([p, m]) => <option key={p} value={p}>{m.label}</option>)}
            </select>
            <select value={filterType} onChange={e => setFilterType(e.target.value)} aria-label="Type" className={FILTER_SELECT}>
              <option value="all">All types</option>
              <option value="message">Messages</option>
              <option value="comment">Comments</option>
              <option value="mention">Mentions</option>
              <option value="review">Reviews</option>
              <option value="dm">Direct messages</option>
            </select>
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} aria-label="Status" className={FILTER_SELECT}>
              <option value="all">All status</option>
              <option value="open">Open</option>
              <option value="pending">Pending</option>
              <option value="snoozed">Snoozed</option>
              <option value="closed">Closed</option>
            </select>
            </div>
          </Collapse>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading conversations"><SkeletonList count={7} /></div>}>
          {loadError ? (
            <ErrorState title="Could not load conversations" message={loadError} onRetry={loadConversations} className="py-10" />
          ) : conversations.length === 0 ? (
            <EmptyState icon={Inbox} title="No messages yet"
              description="Messages from the social networks are not connected yet. Conversations you add manually will appear here." className="py-10" />
          ) : filtered.length === 0 ? (
            <EmptyState icon={Search} title="No conversations match the filters" className="py-10" />
          ) : (
            <MotionList>{filtered.map(conv => (
            <ConvRow key={conv.id} conv={conv} active={activeConv?.id === conv.id} onClick={() => { handleSelectConv(conv); setMobileView('chat'); }} />
            ))}</MotionList>
          )}
          </LoadingSwap>
        </div>
      </div>

      {/* ── Conversation Detail ── */}
      {activeConv ? (
        <div className={cn('min-w-0 flex-1 flex-col', showChat ? 'flex' : 'hidden md:flex')}>
          {/* Conv header */}
          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-background px-3 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Back to conversations" onClick={() => setMobileView('list')}>
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">
                {(activeConv.contact_name ?? '?')[0].toUpperCase()}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-foreground">{activeConv.contact_name}</h2>
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs text-muted-foreground">{PLATFORM_META[activeConv.platform]?.label ?? activeConv.platform} · {activeConv.message_type}</p>
                  {activeConv.sentiment && (
                    <span className={cn('flex items-center gap-1 text-xs font-medium', SENTIMENT_CONFIG[activeConv.sentiment]?.color)}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', SENTIMENT_CONFIG[activeConv.sentiment]?.dot)} />
                      {activeConv.sentiment}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">
              <Badge variant={activeConv.status === 'open' ? 'success' : activeConv.status === 'closed' ? 'neutral' : 'warning'} className="capitalize">
                {activeConv.status}
              </Badge>
              <button onClick={() => handleToggleStar(activeConv)} aria-label={activeConv.is_starred ? 'Remove star' : 'Star conversation'}
                className="flex h-10 w-10 items-center justify-center rounded-lg transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Star className={cn('h-5 w-5', activeConv.is_starred ? 'fill-warning text-warning' : 'text-muted-foreground')} />
              </button>
              {activeConv.status !== 'closed' && (
                <Button variant="outline" size="sm" onClick={() => handleClose(activeConv)}>
                  <Archive className="mr-1.5 h-4 w-4" />Close
                </Button>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-muted/60 p-4 sm:p-6">
            {messages.length === 0 && (
              <div className="py-8 text-center">
                <MessageSquare className="mx-auto mb-2 h-10 w-10 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No messages yet</p>
              </div>
            )}
            {messages.map(msg => (
              <div key={msg.id} className={cn('flex', msg.direction === 'outbound' ? 'justify-end' : 'justify-start')}>
                <div className={cn(
                  'max-w-[85%] rounded-2xl px-4 py-2.5 sm:max-w-[70%]',
                  msg.is_internal_note
                    ? 'border border-warning/30 bg-warning-soft text-foreground'
                    : msg.direction === 'outbound'
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-background text-foreground'
                )}>
                  {msg.is_internal_note && <p className="mb-1 text-xs font-semibold text-warning">Internal note (not sent)</p>}
                  <p className="break-words text-sm leading-relaxed">{msg.content}</p>
                  <p className={cn('mt-1 text-xs', msg.direction === 'outbound' && !msg.is_internal_note ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
                    {new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Reply bar */}
          <div className="space-y-3 border-t border-border/70 bg-background p-3 sm:px-6 sm:py-4">
            <p id="inbox-note-hint" className="text-xs text-muted-foreground">
              Message sending is not connected yet. What you write here is saved as an internal note (not sent).
            </p>
            <Textarea value={reply} onChange={e => setReply(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitNote(); }}
              placeholder="Write an internal note… (Ctrl+Enter to save)" aria-label="Internal note" aria-describedby="inbox-note-hint"
              className="min-h-[72px] resize-none" />
            <div className="flex items-center justify-between">
              <Button variant="ghost" size="sm" onClick={() => setSavedRepliesOpen(true)}>
                <Bookmark className="mr-1.5 h-4 w-4" />Quick Replies
              </Button>
              <Button pending={sending} onClick={submitNote} disabled={sending || !reply.trim()}>
                <Send className="mr-1.5 h-4 w-4" />Save note
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center bg-muted/60 md:flex">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-accent">
            <Inbox className="h-8 w-8 text-accent-foreground" aria-hidden="true" />
          </div>
          <p className="text-base font-semibold text-foreground">Select a conversation</p>
          <p className="mt-1 text-sm text-muted-foreground">Choose from the list on the left to view messages</p>
        </div>
      )}

      {/* Quick Replies Dialog */}
      <Dialog open={savedRepliesOpen} onOpenChange={setSavedRepliesOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Bookmark className="h-4 w-4 text-primary" />Quick Replies</DialogTitle></DialogHeader>
          <div className="space-y-2">
            {QUICK_REPLIES.map((r, i) => (
              <button key={i} onClick={() => { setReply(r); setSavedRepliesOpen(false); }}
                className="w-full rounded-xl border border-border p-3 text-left text-sm text-foreground transition-colors hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {r}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* New Conversation Dialog */}
      <Dialog open={newConvOpen} onOpenChange={setNewConvOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-sm">
          <DialogHeader><DialogTitle>New Conversation</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label htmlFor="inbox-platform" className="mb-1.5 block text-sm font-semibold text-foreground">Platform</label>
              <Select value={newConvForm.platform} onValueChange={v => setNewConvForm({ ...newConvForm, platform: v })}>
                <SelectTrigger id="inbox-platform" className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(PLATFORM_META).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="inbox-contact-name" className="mb-1.5 block text-sm font-semibold text-foreground">Contact Name *</label>
              <Input id="inbox-contact-name" value={newConvForm.contact_name} onChange={e => setNewConvForm({ ...newConvForm, contact_name: e.target.value })} placeholder="Customer name" className="h-10" />
            </div>
            <div>
              <label htmlFor="inbox-type" className="mb-1.5 block text-sm font-semibold text-foreground">Type</label>
              <Select value={newConvForm.message_type} onValueChange={v => setNewConvForm({ ...newConvForm, message_type: v })}>
                <SelectTrigger id="inbox-type" className="h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="message">Direct Message</SelectItem>
                  <SelectItem value="comment">Comment</SelectItem>
                  <SelectItem value="mention">Mention</SelectItem>
                  <SelectItem value="review">Review</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="inbox-first-message" className="mb-1.5 block text-sm font-semibold text-foreground">First message *</label>
              <Textarea id="inbox-first-message" value={newConvForm.last_message} onChange={e => setNewConvForm({ ...newConvForm, last_message: e.target.value })}
                placeholder="What did the customer write?"
                className="min-h-[72px] resize-none" />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-10 flex-1" onClick={() => setNewConvOpen(false)}>Cancel</Button>
              <Button className="h-10 flex-1" pending={creating} onClick={handleCreateConv} disabled={creating || !newConvForm.contact_name.trim() || !newConvForm.last_message.trim()}>Create</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
