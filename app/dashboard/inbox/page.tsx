'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Inbox, MessageSquare, AtSign, Star, Send, Search, Filter,
  ChevronDown, RefreshCw, MoreVertical, Check, CheckCheck,
  Tag, UserCheck, AlignLeft, Clock, Sparkles, Bookmark,
  AlertCircle, Archive, X, Plus, Circle,
} from 'lucide-react';

// ── Platform Config ─────────────────────────────────────────────────────────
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
};

const SENTIMENT_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  positive: { label: 'Positive', color: 'text-green-600', dot: 'bg-green-400' },
  neutral:  { label: 'Neutral',  color: 'text-gray-500',  dot: 'bg-gray-400' },
  negative: { label: 'Negative', color: 'text-red-600',   dot: 'bg-red-400' },
};

const PRIORITY_COLORS: Record<string, string> = {
  low:    'text-gray-400', normal: 'text-blue-400',
  high:   'text-orange-500', urgent: 'text-red-500',
};

const DEMO_CONVERSATIONS = [
  { id: 'd1', platform: 'instagram', contact_name: 'Priya Sharma', contact_handle: '@priya.sh', last_message: 'Love this product! Can I get a discount code? 😊', last_message_at: new Date(Date.now() - 300000).toISOString(), message_type: 'comment', status: 'open', is_starred: true, is_read: false, priority: 'high', sentiment: 'positive', assigned_to: null, labels: ['VIP'] },
  { id: 'd2', platform: 'facebook', contact_name: 'Rahul Verma', contact_handle: 'rahul.verma', last_message: 'I placed an order 3 days ago and still no update. This is frustrating!', last_message_at: new Date(Date.now() - 900000).toISOString(), message_type: 'message', status: 'open', is_starred: false, is_read: false, priority: 'urgent', sentiment: 'negative', assigned_to: null, labels: ['Support'] },
  { id: 'd3', platform: 'twitter', contact_name: 'Anita Desai', contact_handle: '@anitad_official', last_message: "Just tried your new service and it's amazing! Highly recommend 🔥", last_message_at: new Date(Date.now() - 3600000).toISOString(), message_type: 'mention', status: 'open', is_starred: false, is_read: true, priority: 'normal', sentiment: 'positive', assigned_to: null, labels: [] },
  { id: 'd4', platform: 'google_business', contact_name: 'Mohammed Ali', contact_handle: null, last_message: '4 stars - Great service but delivery was delayed by a day.', last_message_at: new Date(Date.now() - 7200000).toISOString(), message_type: 'review', status: 'open', is_starred: false, is_read: true, priority: 'normal', sentiment: 'neutral', assigned_to: null, labels: ['Review'] },
  { id: 'd5', platform: 'whatsapp', contact_name: 'Sunita Patel', contact_handle: '+91 98765 43210', last_message: 'Hi, when will my order #4521 be delivered?', last_message_at: new Date(Date.now() - 10800000).toISOString(), message_type: 'dm', status: 'pending', is_starred: false, is_read: true, priority: 'high', sentiment: 'neutral', assigned_to: null, labels: ['Order'] },
  { id: 'd6', platform: 'linkedin', contact_name: 'Kiran Rao', contact_handle: 'kiran-rao-mktg', last_message: 'Would love to explore a partnership opportunity with your brand.', last_message_at: new Date(Date.now() - 86400000).toISOString(), message_type: 'message', status: 'open', is_starred: true, is_read: true, priority: 'normal', sentiment: 'positive', assigned_to: null, labels: ['Partnership'] },
];

const DEMO_MESSAGES: Record<string, any[]> = {
  d1: [
    { id: 'm1', direction: 'inbound',  content: 'Wow, love your latest reel! So creative 🎉', created_at: new Date(Date.now() - 600000).toISOString(), is_internal_note: false },
    { id: 'm2', direction: 'inbound',  content: 'Love this product! Can I get a discount code? 😊', created_at: new Date(Date.now() - 300000).toISOString(), is_internal_note: false },
  ],
  d2: [
    { id: 'm3', direction: 'inbound',  content: 'Hi, I placed order #9832 three days ago.', created_at: new Date(Date.now() - 1800000).toISOString(), is_internal_note: false },
    { id: 'm4', direction: 'outbound', content: 'Hi Rahul! We apologize for the delay. Let me check your order status right now.', created_at: new Date(Date.now() - 1200000).toISOString(), is_internal_note: false },
    { id: 'm5', direction: 'inbound',  content: 'I placed an order 3 days ago and still no update. This is frustrating!', created_at: new Date(Date.now() - 900000).toISOString(), is_internal_note: false },
  ],
};

const QUICK_REPLIES = [
  "Thanks for reaching out! We'll get back to you within 24 hours.",
  "Hi! Thank you for your kind words. We're glad you love our products! 😊",
  "We apologize for the inconvenience. Let us resolve this for you right away.",
  "Thank you for your review! We're continuously working to improve our service.",
];

const AI_REPLY_MAP: Record<string, string> = {
  positive: "Thank you so much for your kind words! 😊 We're thrilled you had a great experience. Your support means the world to us. Stay tuned for more exciting updates!",
  neutral:  "Thank you for your feedback! We appreciate you taking the time to share your experience. We're working on improving our service continuously. Feel free to reach out if you need anything!",
  negative: "We sincerely apologize for this experience and completely understand your frustration. This is not the standard we hold ourselves to. Please DM us your order details so we can resolve this immediately. 🙏",
};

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
      className={`w-full text-left px-3 py-3 border-b border-gray-50 hover:bg-gray-50 transition-colors ${active ? 'bg-blue-50 border-l-2 border-l-blue-600' : ''}`}>
      <div className="flex items-start gap-3">
        <div className="relative flex-shrink-0">
          <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-white text-sm"
            style={{ backgroundColor: pm.color }}>
            {conv.contact_name[0].toUpperCase()}
          </div>
          <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center"
            style={{ backgroundColor: pm.color }}>
            <span className="text-[6px] font-bold text-white">{conv.platform[0].toUpperCase()}</span>
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-0.5">
            <p className={`text-xs font-semibold truncate ${!conv.is_read ? 'text-gray-900' : 'text-gray-600'}`}>{conv.contact_name}</p>
            <span className="text-[10px] text-gray-400 flex-shrink-0 ml-2">{timeAgo(conv.last_message_at)}</span>
          </div>
          <p className={`text-[11px] truncate ${!conv.is_read ? 'text-gray-700' : 'text-gray-400'}`}>{conv.last_message}</p>
          <div className="flex items-center gap-1.5 mt-1">
            {conv.priority === 'urgent' && <AlertCircle className="w-3 h-3 text-red-500" />}
            {conv.priority === 'high' && <Circle className="w-2 h-2 fill-orange-400 text-orange-400" />}
            {conv.is_starred && <Star className="w-3 h-3 text-amber-400 fill-amber-400" />}
            {conv.labels?.slice(0, 2).map((l: string) => (
              <span key={l} className="text-[9px] bg-blue-50 text-blue-600 px-1 rounded">{l}</span>
            ))}
            {conv.sentiment && (
              <span className={`text-[9px] font-medium ${SENTIMENT_CONFIG[conv.sentiment]?.color}`}>
                {conv.sentiment}
              </span>
            )}
          </div>
        </div>
        {!conv.is_read && <div className="w-2 h-2 rounded-full bg-blue-600 flex-shrink-0 mt-1" />}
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
  const [filterType, setFilterType] = useState('all');
  const [showUnread, setShowUnread] = useState(false);
  const [showStarred, setShowStarred] = useState(false);
  const [reply, setReply] = useState('');
  const [isNote, setIsNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [savedRepliesOpen, setSavedRepliesOpen] = useState(false);
  const [newConvOpen, setNewConvOpen] = useState(false);
  const [newConvForm, setNewConvForm] = useState({ platform: 'instagram', contact_name: '', message_type: 'message', last_message: '' });
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadConversations = async () => {
    if (!workspace) {
      setConversations(DEMO_CONVERSATIONS);
      setLoading(false);
      return;
    }
    const { data } = await supabase
      .from('inbox_conversations')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('last_message_at', { ascending: false })
      .limit(100);
    setConversations(data && data.length > 0 ? data : DEMO_CONVERSATIONS);
    setLoading(false);
  };

  const loadMessages = async (convId: string) => {
    if (convId.startsWith('d')) {
      setMessages(DEMO_MESSAGES[convId] ?? []);
      return;
    }
    const { data } = await supabase
      .from('inbox_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at');
    setMessages(data ?? []);
  };

  useEffect(() => { loadConversations(); }, [workspace]);
  useEffect(() => { if (activeConv) loadMessages(activeConv.id); }, [activeConv]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const handleSelectConv = (conv: any) => {
    setActiveConv(conv);
    // Mark as read locally
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_read: true } : c));
    if (!conv.id.startsWith('d') && workspace) {
      supabase.from('inbox_conversations').update({ is_read: true }).eq('id', conv.id);
    }
  };

  const handleSend = async () => {
    if (!reply.trim() || !activeConv) return;
    setSending(true);
    const msg = {
      id: `local_${Date.now()}`,
      conversation_id: activeConv.id,
      content: reply,
      direction: 'outbound',
      is_internal_note: isNote,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, msg]);
    setReply('');

    if (!activeConv.id.startsWith('d') && workspace) {
      await supabase.from('inbox_messages').insert({
        conversation_id: activeConv.id,
        workspace_id: workspace.id,
        content: reply,
        direction: 'outbound',
        is_internal_note: isNote,
        sent_by: user!.id,
      });
      await supabase.from('inbox_conversations').update({ last_message: reply.slice(0, 100), last_message_at: new Date().toISOString() }).eq('id', activeConv.id);
    }
    setSending(false);
    toast({ title: isNote ? 'Internal note added' : 'Reply sent' });
  };

  const handleAIReply = async () => {
    if (!activeConv) return;
    setAiGenerating(true);
    await new Promise(r => setTimeout(r, 700));
    const sentiment = activeConv.sentiment ?? 'neutral';
    setReply(AI_REPLY_MAP[sentiment] ?? AI_REPLY_MAP.neutral);
    setAiGenerating(false);
  };

  const handleToggleStar = async (conv: any) => {
    const newVal = !conv.is_starred;
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, is_starred: newVal } : c));
    if (!conv.id.startsWith('d') && workspace) {
      await supabase.from('inbox_conversations').update({ is_starred: newVal }).eq('id', conv.id);
    }
  };

  const handleClose = async (conv: any) => {
    setConversations(prev => prev.map(c => c.id === conv.id ? { ...c, status: 'closed' } : c));
    if (!conv.id.startsWith('d') && workspace) {
      await supabase.from('inbox_conversations').update({ status: 'closed' }).eq('id', conv.id);
    }
    if (activeConv?.id === conv.id) setActiveConv(null);
    toast({ title: 'Conversation closed' });
  };

  const handleCreateConv = async () => {
    if (!workspace || !newConvForm.contact_name.trim()) return;
    const { data } = await supabase.from('inbox_conversations').insert({
      workspace_id: workspace.id,
      platform: newConvForm.platform,
      contact_name: newConvForm.contact_name,
      last_message: newConvForm.last_message || '(no message)',
      message_type: newConvForm.message_type,
      status: 'open',
      is_read: false,
    }).select().single();
    if (data) {
      setConversations(prev => [data, ...prev]);
      setActiveConv(data);
    }
    setNewConvOpen(false);
    setNewConvForm({ platform: 'instagram', contact_name: '', message_type: 'message', last_message: '' });
  };

  const filtered = conversations.filter(c => {
    if (showUnread && c.is_read) return false;
    if (showStarred && !c.is_starred) return false;
    if (filterPlatform !== 'all' && c.platform !== filterPlatform) return false;
    if (filterStatus !== 'all' && c.status !== filterStatus) return false;
    if (filterType !== 'all' && c.message_type !== filterType) return false;
    if (search && !c.contact_name.toLowerCase().includes(search.toLowerCase()) && !c.last_message.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const unreadCount = conversations.filter(c => !c.is_read).length;

  return (
    <div className="flex h-[calc(100vh-112px)] overflow-hidden animate-fade-in">
      {/* ── Conversation List ── */}
      <div className="w-72 flex-shrink-0 border-r border-gray-100 flex flex-col bg-white">
        {/* Header */}
        <div className="p-3 border-b border-gray-100 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-gray-900">Inbox</h2>
              {unreadCount > 0 && (
                <span className="text-[10px] bg-blue-600 text-white rounded-full px-1.5 font-semibold">{unreadCount}</span>
              )}
            </div>
            <div className="flex gap-1">
              <button onClick={() => setShowStarred(!showStarred)}
                className={`p-1.5 rounded-lg ${showStarred ? 'bg-amber-50 text-amber-600' : 'text-gray-400 hover:bg-gray-100'}`}>
                <Star className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setShowUnread(!showUnread)}
                className={`p-1.5 rounded-lg ${showUnread ? 'bg-blue-50 text-blue-600' : 'text-gray-400 hover:bg-gray-100'}`}>
                <Circle className="w-3.5 h-3.5" />
              </button>
              <button className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100" onClick={() => setNewConvOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-300" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search conversations…"
              className="pl-8 h-8 border-gray-200 text-xs" />
          </div>
          <div className="flex gap-1">
            <select value={filterPlatform} onChange={e => setFilterPlatform(e.target.value)}
              className="flex-1 h-7 px-2 border border-gray-200 rounded-lg text-[11px] text-gray-600 focus:outline-none">
              <option value="all">All platforms</option>
              {Object.entries(PLATFORM_META).map(([p, m]) => <option key={p} value={p}>{m.label}</option>)}
            </select>
            <select value={filterType} onChange={e => setFilterType(e.target.value)}
              className="flex-1 h-7 px-2 border border-gray-200 rounded-lg text-[11px] text-gray-600 focus:outline-none">
              <option value="all">All types</option>
              <option value="message">Messages</option>
              <option value="comment">Comments</option>
              <option value="mention">Mentions</option>
              <option value="review">Reviews</option>
            </select>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center px-4">
              <Inbox className="w-10 h-10 text-gray-200 mb-2" />
              <p className="text-xs text-gray-400">No conversations found</p>
            </div>
          ) : filtered.map(conv => (
            <ConvRow key={conv.id} conv={conv} active={activeConv?.id === conv.id} onClick={() => handleSelectConv(conv)} />
          ))}
        </div>
      </div>

      {/* ── Conversation Detail ── */}
      {activeConv ? (
        <div className="flex-1 flex flex-col min-w-0">
          {/* Conv header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 bg-white">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-white text-sm"
                style={{ backgroundColor: PLATFORM_META[activeConv.platform]?.color ?? '#6b7280' }}>
                {activeConv.contact_name[0].toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">{activeConv.contact_name}</p>
                <div className="flex items-center gap-2">
                  <p className="text-xs text-gray-400">{PLATFORM_META[activeConv.platform]?.label} · {activeConv.message_type}</p>
                  {activeConv.sentiment && (
                    <span className={`flex items-center gap-1 text-[10px] font-medium ${SENTIMENT_CONFIG[activeConv.sentiment]?.color}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${SENTIMENT_CONFIG[activeConv.sentiment]?.dot}`} />
                      {activeConv.sentiment}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge className={`text-[10px] border capitalize ${activeConv.status === 'open' ? 'bg-green-50 text-green-700 border-green-200' : activeConv.status === 'closed' ? 'bg-gray-100 text-gray-500 border-gray-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                {activeConv.status}
              </Badge>
              <button onClick={() => handleToggleStar(activeConv)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <Star className={`w-4 h-4 ${activeConv.is_starred ? 'fill-amber-400 text-amber-400' : 'text-gray-400'}`} />
              </button>
              {activeConv.status !== 'closed' && (
                <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" onClick={() => handleClose(activeConv)}>
                  <Archive className="w-3.5 h-3.5 mr-1" />Close
                </Button>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50">
            {messages.length === 0 && (
              <div className="text-center py-8">
                <MessageSquare className="w-10 h-10 text-gray-200 mx-auto mb-2" />
                <p className="text-xs text-gray-400">No messages yet</p>
              </div>
            )}
            {messages.map(msg => (
              <div key={msg.id} className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[70%] rounded-2xl px-4 py-2.5 ${
                  msg.is_internal_note
                    ? 'bg-amber-50 border border-amber-200 text-amber-800'
                    : msg.direction === 'outbound'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white border border-gray-100 text-gray-800'
                }`}>
                  {msg.is_internal_note && <p className="text-[10px] font-semibold mb-1 opacity-60">Internal Note</p>}
                  <p className="text-sm leading-relaxed">{msg.content}</p>
                  <p className={`text-[10px] mt-1 ${msg.direction === 'outbound' && !msg.is_internal_note ? 'text-blue-200' : 'text-gray-400'}`}>
                    {new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Reply bar */}
          <div className="border-t border-gray-100 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 mb-2">
              <button onClick={() => setIsNote(false)}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${!isNote ? 'bg-blue-50 text-blue-700' : 'text-gray-500 hover:bg-gray-100'}`}>
                Reply
              </button>
              <button onClick={() => setIsNote(true)}
                className={`px-3 py-1 rounded-lg text-xs font-medium ${isNote ? 'bg-amber-50 text-amber-700' : 'text-gray-500 hover:bg-gray-100'}`}>
                Internal Note
              </button>
            </div>
            <textarea value={reply} onChange={e => setReply(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSend(); }}
              placeholder={isNote ? 'Add internal note (not visible to customer)…' : 'Type your reply… (Ctrl+Enter to send)'}
              className={`w-full px-3 py-2 border rounded-xl text-sm resize-none focus:outline-none focus:ring-2 min-h-[72px] ${
                isNote ? 'border-amber-200 bg-amber-50 focus:ring-amber-300' : 'border-gray-200 focus:ring-blue-500'
              }`} />
            <div className="flex items-center justify-between">
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" className="h-8 text-xs text-blue-600" onClick={handleAIReply} disabled={aiGenerating}>
                  {aiGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin mr-1" /> : <Sparkles className="w-3.5 h-3.5 mr-1" />}AI Reply
                </Button>
                <Button variant="ghost" size="sm" className="h-8 text-xs text-gray-500" onClick={() => setSavedRepliesOpen(true)}>
                  <Bookmark className="w-3.5 h-3.5 mr-1" />Quick Replies
                </Button>
              </div>
              <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleSend} disabled={sending || !reply.trim()}>
                {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <><Send className="w-4 h-4 mr-1.5" />Send</>}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center bg-gray-50">
          <Inbox className="w-16 h-16 text-gray-200 mb-4" />
          <p className="text-sm font-semibold text-gray-500">Select a conversation</p>
          <p className="text-xs text-gray-400 mt-1">Choose from the list on the left to view messages</p>
        </div>
      )}

      {/* Quick Replies Dialog */}
      <Dialog open={savedRepliesOpen} onOpenChange={setSavedRepliesOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Bookmark className="w-4 h-4 text-blue-600" />Quick Replies</DialogTitle></DialogHeader>
          <div className="space-y-2">
            {QUICK_REPLIES.map((r, i) => (
              <button key={i} onClick={() => { setReply(r); setSavedRepliesOpen(false); }}
                className="w-full text-left p-3 border border-gray-100 rounded-xl hover:border-blue-200 hover:bg-blue-50 transition-all text-sm text-gray-700">
                {r}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* New Conversation Dialog */}
      <Dialog open={newConvOpen} onOpenChange={setNewConvOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>New Conversation</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Platform</label>
              <Select value={newConvForm.platform} onValueChange={v => setNewConvForm({ ...newConvForm, platform: v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(PLATFORM_META).map(([p, m]) => <SelectItem key={p} value={p}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Contact Name *</label>
              <Input value={newConvForm.contact_name} onChange={e => setNewConvForm({ ...newConvForm, contact_name: e.target.value })} placeholder="Customer name" className="h-10 border-gray-200" />
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700 mb-1.5 block">Type</label>
              <Select value={newConvForm.message_type} onValueChange={v => setNewConvForm({ ...newConvForm, message_type: v })}>
                <SelectTrigger className="h-10 border-gray-200 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="message">Direct Message</SelectItem>
                  <SelectItem value="comment">Comment</SelectItem>
                  <SelectItem value="mention">Mention</SelectItem>
                  <SelectItem value="review">Review</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 h-10 border-gray-200" onClick={() => setNewConvOpen(false)}>Cancel</Button>
              <Button className="flex-1 h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleCreateConv} disabled={!newConvForm.contact_name.trim()}>Create</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
