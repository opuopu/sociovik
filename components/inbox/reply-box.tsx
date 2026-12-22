'use client';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { type InboxConversation, type ReplyMode, type WaTemplate, canSubmit, charLimit, countsBytes, networkName, replyBlockNotice, safeHttpUrl, usedLength, windowLeft } from '@/lib/inbox';
import type { SavedReply } from './api';
import { TemplatePicker } from './template-picker';
import { cn } from '@/lib/utils';
import { Bookmark, Clock, ExternalLink, Lock, Send, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useAiAssist } from '@/components/ai/use-ai-assist';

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
  /** WhatsApp: send an approved template. */
  onTemplate: (t: WaTemplate, values: Record<string, string>) => void;
}

export function ReplyBox({ conv, text, onText, mode, onMode, busy, error, saved, onSubmit, onTemplate }: Props) {
  // The mode is the person's choice. A refresh that changes can_reply never changes it.
  const note = mode === 'note';
  const notice = replyBlockNotice(conv);
  const blocked = notice !== null;
  const isNote = note;
  const limit = charLimit(conv.platform, conv.kind, isNote);
  const bytes = countsBytes(conv.platform, conv.kind, isNote);
  const used = usedLength(text.trim(), bytes);
  const link = safeHttpUrl(conv.permalink) ?? safeHttpUrl(conv.post_permalink);
  const whatsapp = conv.platform === 'whatsapp';
  const left = whatsapp ? windowLeft(conv.reply_until) : null;
  const assist = useAiAssist('reply_suggestion');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const suggest = async () => {
    const incoming = (conv.last_message ?? '').trim();
    if (!incoming) return;
    const who = conv.contact_name || conv.contact_handle || 'a customer';
    const res = await assist.run({
      prompt: incoming.slice(0, 2000), platform: conv.platform,
      context: `A ${conv.kind} on ${conv.platform} from ${who}.`,
    });
    if (res) setSuggestions((res.items ?? (res.text ? [res.text] : [])).slice(0, 3));
  };

  if (blocked && !note && whatsapp && conv.can_send_template) {
    return (
      <div className="space-y-3 border-t border-border/70 bg-background p-4 sm:px-6">
        <p className="text-sm text-foreground">{notice || 'Send an approved template.'}</p>
        <TemplatePicker accountId={conv.account_id} busy={busy} error={error} onSend={onTemplate} />
        <Button variant="ghost" size="sm" onClick={() => onMode('note')}>Write an internal note</Button>
      </div>
    );
  }

  if (blocked && !note) {
    return (
      <div className="space-y-3 border-t border-border/70 bg-background p-4 sm:px-6">
        <Textarea value="" disabled readOnly placeholder="Replies are closed for this conversation" aria-label="Reply (closed)" aria-describedby="inbox-reply-closed"
          className="min-h-[56px] resize-none" />
        <p id="inbox-reply-closed" role="status" className="flex items-start gap-2 text-sm text-foreground">
          <Clock className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />{notice}
        </p>
        <div className="flex flex-wrap gap-2">
          {link && (
            <Button asChild variant="outline" size="sm">
              <a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />Open in {networkName(conv.platform)}</a>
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
        {!note && left && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground" title="WhatsApp allows free text for 24 hours after the customer's last message">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />Reply window: {left}
          </p>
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
      {!note && (
        <div className="space-y-2">
          <Button type="button" variant="outline" size="sm" pending={assist.loading}
            disabled={assist.loading || !(conv.last_message ?? '').trim()} onClick={suggest}>
            <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" />Suggest replies with AI · {assist.cost} tokens
          </Button>
          {suggestions.length > 0 && (
            <ul className="space-y-1" aria-label="Suggested replies">
              {suggestions.map((r, i) => (
                <li key={i}>
                  <button type="button" onClick={() => onText(r)}
                    className="w-full rounded-lg border border-border/70 p-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {r}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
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
