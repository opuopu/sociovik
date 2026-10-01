'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  MessageCircle, X, Send, Bot, User, Loader2,
  HelpCircle, Zap, BookOpen, ChevronDown
} from 'lucide-react';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  ts: number;
}

const STORAGE_KEY = 'sv_support_chat';
const MAX_HISTORY = 20;

const FAQ_SHORTCUTS = [
  { label: 'How to invite a team member?', q: 'How do I invite a team member to my workspace?' },
  { label: 'AI token costs?', q: 'How many tokens does each AI generation use?' },
  { label: 'Approval workflow steps?', q: 'What are the steps in the approval workflow?' },
  { label: 'Client access?', q: 'What can a client role see and do in the platform?' },
];

const SYSTEM_PROMPT = `You are SocioVik Support, a helpful AI assistant for the SocioVik platform — an AI-powered social media management SaaS for agencies.

Platform overview:
- Multi-tenant workspace system: each agency has one workspace
- 5 roles: Master Admin (platform owner), Admin (agency owner), Manager, Content Creator, Client (read-only)
- AI Studio: generates text posts, captions, hashtags, images, and videos using OpenAI, Claude, Gemini, DeepSeek, Flux, Ideogram, and more
- Token bank: 50 tokens/text generation, 50 tokens/image generation, 300 tokens/video generation
- Approval workflow: Draft → Pending Review → Needs Changes → Approved → Rejected → Scheduled → Published → Failed
- Features: Team management, Client management, Projects, Campaigns, Media Library, Content Calendar, Reports, Notifications
- Supabase for auth and database, n8n for publishing automation

Role permissions:
- Admin: full access including billing, workspace settings, and member management
- Manager: manage clients, projects, campaigns, calendar, approvals; can publish and schedule
- Content Creator: create content, use AI Studio, submit for approval, view calendar
- Client: view dashboard, analytics, calendar, reports; approve/review content; upload references

Common answers:
- Invite team: Go to Team page → "Invite Member" button → enter email and select role
- Token purchase: Go to Billing/Settings page or upgrade your plan
- Approval workflow: Content creators draft content → submit for review → manager/admin approves/requests changes → approved content gets scheduled/published
- Social accounts: Connect via Settings → Accounts → select platform → authenticate via OAuth
- AI Studio: Go to Dashboard → Generate → enter a prompt → choose content type and platform → click Generate

Keep answers concise, helpful, and friendly. If you don't know something specific, direct users to contact support@sociovik.com.`;

function buildContextNote(role: string | null, workspaceName: string | null): string {
  if (!role) return '';
  return `\n\n[User context: Role = ${role}, Workspace = ${workspaceName ?? 'unknown'}]`;
}

export function SupportChatbot() {
  const { user, profile } = useAuth();
  const { role, workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showFAQ, setShowFAQ] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Load from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setMessages(JSON.parse(stored));
    } catch {}
  }, []);

  const persistMessages = useCallback((msgs: Message[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-MAX_HISTORY)));
    } catch {}
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }, [messages, open]);

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading) return;
    setShowFAQ(false);

    const userMsg: Message = { role: 'user', content: text.trim(), ts: Date.now() };
    const next = [...messages, userMsg];
    setMessages(next);
    persistMessages(next);
    setInput('');
    setLoading(true);

    try {
      const contextNote = buildContextNote(role, workspace?.name ?? null);
      const systemWithContext = SYSTEM_PROMPT + contextNote;

      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const res = await fetch(`${supabaseUrl}/functions/v1/ai-generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          prompt: text.trim(),
          contentType: 'post',
          platform: 'general',
          tone: 'Professional',
          systemOverride: systemWithContext,
          skipTokenDeduction: true,
        }),
      });

      const json = await res.json();
      const reply: Message = {
        role: 'assistant',
        content: json.content ?? json.error ?? 'Sorry, I could not get a response. Please try again.',
        ts: Date.now(),
      };
      const withReply = [...next, reply];
      setMessages(withReply);
      persistMessages(withReply);
    } catch {
      const errMsg: Message = {
        role: 'assistant',
        content: 'Something went wrong. Please try again or email support@sociovik.com.',
        ts: Date.now(),
      };
      const withErr = [...next, errMsg];
      setMessages(withErr);
      persistMessages(withErr);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const clearHistory = () => {
    setMessages([]);
    localStorage.removeItem(STORAGE_KEY);
    setShowFAQ(true);
  };

  return (
    <>
      {/* Floating button */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-50 w-12 h-12 bg-blue-600 hover:bg-blue-700 text-white rounded-full shadow-lg flex items-center justify-center transition-all hover:scale-105 active:scale-95"
        aria-label="Support Chat"
      >
        {open ? <X className="w-5 h-5" /> : <MessageCircle className="w-5 h-5" />}
      </button>

      {/* Chat panel */}
      {open && (
        <div className="fixed bottom-20 right-5 z-50 w-[350px] max-h-[560px] bg-white rounded-2xl shadow-2xl border border-gray-100 flex flex-col overflow-hidden animate-slide-up">
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 bg-blue-600 text-white flex-shrink-0">
            <div className="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold">SocioVik Support</p>
              <p className="text-[10px] opacity-75">AI-powered help</p>
            </div>
            <button onClick={clearHistory} className="text-[10px] opacity-60 hover:opacity-100 transition-opacity">Clear</button>
            <button onClick={() => setOpen(false)} className="opacity-70 hover:opacity-100 transition-opacity ml-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 min-h-0">
            {messages.length === 0 && (
              <div className="text-center py-4">
                <div className="w-10 h-10 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-2">
                  <HelpCircle className="w-5 h-5 text-blue-600" />
                </div>
                <p className="text-xs text-gray-600 font-medium">Hi{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}!</p>
                <p className="text-[11px] text-gray-400 mt-0.5">Ask me anything about SocioVik.</p>
              </div>
            )}

            {messages.map((msg, i) => (
              <div key={i} className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'assistant' && (
                  <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5 text-blue-600" />
                  </div>
                )}
                <div className={`max-w-[78%] px-3 py-2 rounded-xl text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white rounded-br-sm'
                    : 'bg-gray-100 text-gray-800 rounded-bl-sm'
                }`}>
                  {msg.content}
                </div>
                {msg.role === 'user' && (
                  <div className="w-6 h-6 bg-gray-200 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                    <User className="w-3.5 h-3.5 text-gray-600" />
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex gap-2 items-start">
                <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0">
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                </div>
                <div className="bg-gray-100 px-3 py-2 rounded-xl rounded-bl-sm">
                  <Loader2 className="w-3.5 h-3.5 text-gray-400 animate-spin" />
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* FAQ shortcuts */}
          {showFAQ && messages.length === 0 && (
            <div className="px-3 pb-2 space-y-1.5">
              <p className="text-[10px] text-gray-400 font-medium px-1">Quick questions</p>
              {FAQ_SHORTCUTS.map((faq) => (
                <button
                  key={faq.label}
                  onClick={() => sendMessage(faq.q)}
                  className="w-full text-left text-[11px] px-3 py-2 bg-gray-50 hover:bg-blue-50 hover:text-blue-700 text-gray-600 rounded-lg border border-gray-100 transition-colors"
                >
                  {faq.label}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <div className="flex items-end gap-2 px-3 py-3 border-t border-gray-100 flex-shrink-0">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question..."
              rows={1}
              className="flex-1 text-xs resize-none border-gray-200 rounded-xl py-2 px-3 min-h-[36px] max-h-[90px] scrollbar-thin"
            />
            <Button
              size="sm"
              onClick={() => sendMessage(input)}
              disabled={!input.trim() || loading}
              className="w-9 h-9 p-0 bg-blue-600 hover:bg-blue-700 text-white rounded-xl flex-shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
