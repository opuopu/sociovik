'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MessageCircle, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConsent } from '@/components/consent/cookie-consent';
import { cn } from '@/lib/utils';
import { whatsappLink } from '@/lib/whatsapp';
import { readChatConfig } from '@/lib/support-chat';
import { askBot, BOT_MAX_CHARS, OPEN_BOT_EVENT, replyParts, showBotOn, type BotMessage } from '@/lib/support-bot';

const LIVE_CHAT = readChatConfig(process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID, process.env.NEXT_PUBLIC_TAWK_WIDGET_ID) !== null;
const BOT_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/support-bot`;
const GREETING = 'Hello. Ask me about plans, prices or how to do something in SocioVik. I answer from our help pages, so for anything about your own account please talk to a person.';

interface Item extends BotMessage {
  id: number;
  /** A notice from the chat itself, such as a failed send. Not part of the conversation. */
  notice?: boolean;
}

/** A reply as plain text. Paths of our own pages become links; nothing else does. */
function ReplyText({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  return (
    <>
      {replyParts(text).map((part, i) =>
        part.href ? (
          <Link key={i} href={part.href} onClick={onNavigate} className="font-medium text-primary underline underline-offset-2">
            {part.text}
          </Link>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * The support assistant: a bubble at the bottom right that opens a small chat window.
 * Mounted once for the whole site. The conversation lives in this tab only and is not stored.
 */
export function SupportBot() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const titleId = useId();
  const nextId = useRef(1);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Without consent the live chat widget is not loaded, so the assistant stays on its pages too.
  const liveChat = useConsent()?.marketing === true && LIVE_CHAT;
  const visible = showBotOn(pathname, liveChat);
  const inDashboard = pathname === '/dashboard' || !!pathname?.startsWith('/dashboard/');
  const whatsapp = whatsappLink(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER);

  const close = useCallback(() => {
    setOpen(false);
    // Back to where the visitor was: the bubble, or the page's own button on small screens.
    const target = returnFocus.current?.isConnected ? returnFocus.current : bubbleRef.current;
    window.setTimeout(() => target?.focus(), 0);
  }, []);

  // Pages have their own "Ask the assistant" button where the bubble is hidden.
  useEffect(() => {
    const show = () => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    };
    window.addEventListener(OPEN_BOT_EVENT, show);
    return () => window.removeEventListener(OPEN_BOT_EVENT, show);
  }, []);

  useEffect(() => {
    if (open && visible) inputRef.current?.focus();
  }, [open, visible]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: 'end' });
  }, [open, items, pending]);

  const send = async () => {
    const question = text.trim();
    if (!question || pending) return;
    const mine: Item = { id: nextId.current++, role: 'user', content: question };
    const history = [...items.filter((item) => !item.notice), mine];
    setItems((list) => [...list, mine]);
    setText('');
    setPending(true);
    const answer = await askBot(history, { url: BOT_URL, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '' });
    setPending(false);
    setItems((list) => [
      ...list,
      'reply' in answer
        ? { id: nextId.current++, role: 'assistant', content: answer.reply }
        : { id: nextId.current++, role: 'assistant', content: answer.error, notice: true },
    ]);
    inputRef.current?.focus();
  };

  // Keeps Tab inside the window while it is open; Esc closes it.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const stops = Array.from(panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea:not([disabled])'));
    if (stops.length === 0) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!visible) return null;

  if (!open) {
    return (
      <button
        ref={bubbleRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={false}
        aria-label="Open the support assistant"
        onClick={() => { returnFocus.current = null; setOpen(true); }}
        className={cn(
          'fixed right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-offset-background transition-transform duration-150 ease-out hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none sm:right-5 print:hidden',
          // In the app the bubble sits above the bottom button bars, and small screens use the page's own button.
          inDashboard ? 'bottom-24 hidden lg:flex [body:has([data-full-bleed])_&]:hidden' : 'bottom-4 sm:bottom-5',
        )}
      >
        <MessageCircle className="h-6 w-6" aria-hidden="true" />
      </button>
    );
  }

  const left = BOT_MAX_CHARS - Array.from(text).length;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="fixed inset-x-3 bottom-3 z-40 flex max-h-[min(36rem,calc(100dvh-1.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-background text-foreground shadow-2xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[23.5rem] print:hidden"
    >
      <div className="flex items-center gap-3 border-b border-border bg-primary px-4 py-3 text-primary-foreground">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-sm font-semibold">SocioVik assistant</h2>
          <p className="text-xs opacity-85">Automated answers from our help pages</p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close the support assistant"
          className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-primary-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-[9rem] flex-1 overflow-y-auto px-4 py-4 scrollbar-thin">
        <p className="mb-3 max-w-[88%] whitespace-pre-line rounded-2xl rounded-bl-md bg-muted px-3.5 py-2.5 text-sm leading-relaxed">{GREETING}</p>
        {/* New replies are read out as they arrive. */}
        <div role="log" aria-live="polite" aria-relevant="additions" className="flex flex-col gap-3">
          {items.map((item) => (
            <div key={item.id} className={cn('flex', item.role === 'user' ? 'justify-end' : 'justify-start')}>
              <p
                className={cn(
                  'max-w-[88%] whitespace-pre-line break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed',
                  item.role === 'user' && 'rounded-br-md bg-primary text-primary-foreground',
                  item.role === 'assistant' && !item.notice && 'rounded-bl-md bg-muted',
                  item.notice && 'rounded-bl-md bg-destructive-soft font-medium text-destructive',
                )}
              >
                <span className="sr-only">{item.role === 'user' ? 'You: ' : 'Assistant: '}</span>
                {item.role === 'user' ? item.content : <ReplyText text={item.content} onNavigate={close} />}
              </p>
            </div>
          ))}
        </div>
        {pending && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">Writing a reply…</p>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-border px-3 pb-3 pt-3"
        onSubmit={(event) => { event.preventDefault(); void send(); }}
      >
        <div className="flex items-end gap-2">
          <label htmlFor={`${titleId}-input`} className="sr-only">Your question</label>
          <textarea
            id={`${titleId}-input`}
            ref={inputRef}
            value={text}
            rows={2}
            maxLength={BOT_MAX_CHARS}
            placeholder="Type your question"
            aria-describedby={left <= 100 ? `${titleId}-left` : undefined}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, Shift+Enter starts a new line. Not while a word is still being composed.
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={pending || !text.trim()}>
            <Send className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        {left <= 100 && (
          <p id={`${titleId}-left`} className="mt-1 text-xs text-muted-foreground">{left} characters left</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Talk to a person:</span>
          {whatsapp && (
            <Button asChild variant="outline" size="sm" className="h-8 px-3 text-xs">
              <a href={whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="h-8 px-3 text-xs">
            <Link href="/contact" onClick={close}>Contact us</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
