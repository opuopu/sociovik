'use client';

import { useLayoutEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
import { type InboxMessage, attachmentLinks, deliveryLabel, sendLabel } from '@/lib/inbox';
import { cn } from '@/lib/utils';
import { MessageSquare } from 'lucide-react';

type Action = 'retry' | 'mark_sent' | 'send_again';

interface Props {
  conversationId: string;
  messages: InboxMessage[];
  loading: boolean;
  error: string | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  onOlder: () => void;
  onRetryLoad: () => void;
  onResolve: (m: InboxMessage, a: Action) => void;
  resolvingId: string | null;
  /** Changes when the person sends something: then the thread jumps to the bottom. */
  jumpKey: number;
}

const TONE: Record<string, 'neutral' | 'info' | 'success' | 'destructive' | 'warning'> = {
  neutral: 'neutral', info: 'info', success: 'success', danger: 'destructive', warning: 'warning',
};

export function Thread(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // was at the bottom before the last change
  const prevHeight = useRef<number | null>(null); // set while older messages are loading
  const lastConv = useRef<string | null>(null);
  const lastJump = useRef(p.jumpKey);

  const onScroll = () => {
    const el = box.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const askOlder = () => {
    prevHeight.current = box.current?.scrollHeight ?? null;
    p.onOlder();
  };

  // New messages move the view only when the person is at the bottom; older ones keep the place.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (lastConv.current !== p.conversationId) {
      lastConv.current = p.conversationId;
      pinned.current = true;
    }
    if (lastJump.current !== p.jumpKey) { lastJump.current = p.jumpKey; pinned.current = true; }
    if (prevHeight.current !== null) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
      prevHeight.current = null;
    } else if (pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [p.messages, p.loading, p.conversationId, p.jumpKey]);

  return (
    <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-muted/60 p-4 sm:p-6">
      {p.loading ? (
        <div role="status" aria-label="Loading messages"><SkeletonList count={3} /></div>
      ) : p.error ? (
        <ErrorState title="Could not load messages" message={p.error} onRetry={p.onRetryLoad} className="py-10" />
      ) : (
        <>
          {p.hasOlder && (
            <div className="text-center">
              <Button variant="outline" size="sm" pending={p.loadingOlder} onClick={askOlder}>Older messages</Button>
            </div>
          )}
          {p.messages.length === 0 && <EmptyState icon={MessageSquare} title="No messages yet" className="py-10" />}
          {p.messages.map((m) => <Bubble key={m.id} m={m} resolving={p.resolvingId === m.id} onResolve={p.onResolve} />)}
        </>
      )}
    </div>
  );
}

function Bubble({ m, resolving, onResolve }: { m: InboxMessage; resolving: boolean; onResolve: (m: InboxMessage, a: Action) => void }) {
  const out = m.direction === 'outbound';
  const note = m.is_internal_note;
  const state = out && !note ? sendLabel(m.send_status) : null;
  const links = attachmentLinks(m.attachments);
  const who = note || out ? (m.sent_by_name ?? 'Team') : m.author_name;
  return (
    <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div className={cn(
        'max-w-[88%] rounded-2xl px-4 py-2.5 sm:max-w-[70%]',
        note ? 'border border-dashed border-warning/60 bg-warning-soft text-foreground'
          : out ? 'bg-primary text-primary-foreground' : 'border border-border bg-background text-foreground',
      )}>
        {note && <p className="mb-1 text-xs font-semibold text-warning">Internal note. Not sent.</p>}
        {who && <p className={cn('mb-0.5 text-xs font-medium', out && !note ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{who}</p>}
        {/* Customer text is plain text: React escapes it and line breaks are kept by CSS. */}
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.content}</p>
        {m.is_hidden && <p className="mt-1 text-xs text-muted-foreground">Hidden on the network</p>}
        {links.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {links.map((l, i) => (
              <li key={`${l.url}#${i}`}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className={cn('break-all text-sm underline underline-offset-2', out && !note ? 'text-primary-foreground' : 'text-primary')}>{l.label}</a>
              </li>
            ))}
          </ul>
        )}
        <p className={cn('mt-1 text-xs', out && !note ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
          {new Date(m.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </p>
        {state && (
          <div className="mt-2 space-y-2 rounded-lg bg-background p-2 text-foreground">
            <div className="flex flex-wrap gap-1.5">
              {m.is_template && <Badge variant="neutral">Template</Badge>}
              <Badge variant={TONE[state.tone]} className="max-w-full whitespace-normal">{state.text}</Badge>
              {m.send_status === 'sent' && deliveryLabel(m.delivery_status) && (
                <Badge variant={m.delivery_status === 'failed' ? 'destructive' : 'info'}>{deliveryLabel(m.delivery_status)}</Badge>
              )}
            </div>
            {m.send_error && (m.send_status === 'failed' || m.send_status === 'unknown' || m.delivery_status === 'failed') && (
              <p className="break-words text-xs text-muted-foreground">{m.send_error}</p>
            )}
            {state.actions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {state.actions.map((a) => (
                  <Button key={a} size="sm" variant="outline" disabled={resolving} pending={resolving}
                    onClick={() => onResolve(m, a)}>
                    {a === 'retry' ? 'Try again' : a === 'mark_sent' ? 'Mark as sent' : 'Send again'}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
