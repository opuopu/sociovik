'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { type InboxConversation, type ReplyMode, canSubmit, charLimit, countsBytes, safeHttpUrl, usedLength } from '@/lib/inbox';
import type { SavedReply } from './api';
import { cn } from '@/lib/utils';
import { Bookmark, ExternalLink, Lock, Send } from 'lucide-react';

interface Props {
  conv: InboxConversation;
  text: string;
  onText: (t: string) => void;
  mode: ReplyMode;
  onMode: (m: ReplyMode) => void;
  busy: boolean;
  error: string | null;
  saved: SavedReply[];
  onSubmit: () => void;
}

export function ReplyBox({ conv, text, onText, mode, onMode, busy, error, saved, onSubmit }: Props) {
  // The mode is the person's choice. A refresh that changes can_reply never changes it.
  const note = mode === 'note';
  const blocked = !conv.can_reply;
  const isNote = note;
  const limit = charLimit(conv.platform, conv.kind, isNote);
  const bytes = countsBytes(conv.platform, conv.kind, isNote);
  const used = usedLength(text.trim(), bytes);
  const link = safeHttpUrl(conv.permalink) ?? safeHttpUrl(conv.post_permalink);

  if (blocked && !note) {
    return (
      <div className="space-y-3 border-t border-border/70 bg-background p-4 sm:px-6">
        <p className="text-sm text-foreground">{conv.reply_block_reason || 'You cannot reply to this conversation here.'}</p>
        <div className="flex flex-wrap gap-2">
          {link && (
            <Button asChild variant="outline" size="sm">
              <a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />Open on the network</a>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onMode('note')}>Write an internal note</Button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3 border-t p-3 sm:px-6 sm:py-4', isNote ? 'border-warning/40 bg-warning-soft' : 'border-border/70 bg-background')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {blocked ? (
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground">Internal note</p>
            <Button variant="ghost" size="sm" onClick={() => onMode('reply')}>Back</Button>
          </div>
        ) : (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <Switch checked={note} onCheckedChange={(v) => onMode(v ? 'note' : 'reply')} aria-label="Internal note" />
            Internal note
          </label>
        )}
        {!blocked && saved.length > 0 && !note && (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm"><Bookmark className="mr-1.5 h-4 w-4" aria-hidden="true" />Saved replies</Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-72 w-80 space-y-1 overflow-y-auto p-2">
              {saved.map((r) => (
                <button key={r.id} type="button" onClick={() => onText(text ? `${text}\n${r.content}` : r.content)}
                  className="w-full rounded-lg p-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="block font-medium text-foreground">{r.name}</span>
                  <span className="line-clamp-2 text-muted-foreground">{r.content}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        )}
      </div>
      {isNote && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-warning">
          <Lock className="h-4 w-4 flex-shrink-0" aria-hidden="true" />Only your team sees this. It is not sent to the customer.
        </p>
      )}
      <Textarea value={text} onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSubmit(); }}
        placeholder={isNote ? 'Write a note for your team' : 'Write a reply (Ctrl+Enter to send)'}
        aria-label={isNote ? 'Internal note' : 'Reply'} aria-describedby="inbox-reply-count"
        className={cn('min-h-[72px] resize-none', isNote && 'border-warning/50 bg-background')} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <p id="inbox-reply-count" className={cn('text-xs tabular-nums', used > limit ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
          {used} / {limit}{bytes && used > limit ? ' (Instagram counts letters like Bangla and emoji as more than one)' : ''}
        </p>
        <Button pending={busy} disabled={!canSubmit(text, limit, busy, bytes)} onClick={onSubmit}
          variant={isNote ? 'outline' : 'default'} className={isNote ? 'border-warning/50 text-warning hover:text-warning' : undefined}>
          {isNote ? <Lock className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Send className="mr-1.5 h-4 w-4" aria-hidden="true" />}
          {isNote ? 'Save note' : error ? 'Try again' : 'Send reply'}
        </Button>
      </div>
    </div>
  );
}
