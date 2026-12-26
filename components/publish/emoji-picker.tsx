'use client';

import { useMemo, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Smile } from 'lucide-react';

// A small built-in list: the emoji and the words it can be found by.
export const EMOJIS: { e: string; n: string }[] = [
  { e: '😀', n: 'grin smile happy' }, { e: '😂', n: 'laugh joy tears' }, { e: '😊', n: 'blush smile' }, { e: '😍', n: 'love heart eyes' },
  { e: '😎', n: 'cool sunglasses' }, { e: '🤩', n: 'star struck wow' }, { e: '🥳', n: 'party celebrate' }, { e: '😉', n: 'wink' },
  { e: '🤔', n: 'think' }, { e: '😢', n: 'cry sad' }, { e: '😮', n: 'surprised wow' }, { e: '🙏', n: 'thanks pray please' },
  { e: '👍', n: 'thumbs up like yes' }, { e: '👎', n: 'thumbs down no' }, { e: '👏', n: 'clap applause' }, { e: '🙌', n: 'hands raised praise' },
  { e: '💪', n: 'strong muscle' }, { e: '🤝', n: 'handshake deal' }, { e: '👋', n: 'wave hello' }, { e: '👉', n: 'point right' },
  { e: '❤️', n: 'red heart love' }, { e: '💙', n: 'blue heart' }, { e: '💚', n: 'green heart' }, { e: '💛', n: 'yellow heart' },
  { e: '🔥', n: 'fire hot' }, { e: '✨', n: 'sparkles new' }, { e: '⭐', n: 'star' }, { e: '🌟', n: 'glowing star' },
  { e: '🎉', n: 'party popper celebrate' }, { e: '🎁', n: 'gift present' }, { e: '🏆', n: 'trophy winner' }, { e: '🎯', n: 'target goal' },
  { e: '🚀', n: 'rocket launch' }, { e: '💡', n: 'idea bulb' }, { e: '📣', n: 'megaphone announce' }, { e: '📢', n: 'loudspeaker announce' },
  { e: '📅', n: 'calendar date' }, { e: '⏰', n: 'alarm clock time' }, { e: '📍', n: 'pin location place' }, { e: '📞', n: 'phone call' },
  { e: '✉️', n: 'email mail envelope' }, { e: '🔗', n: 'link' }, { e: '📷', n: 'camera photo' }, { e: '🎥', n: 'video camera film' },
  { e: '📱', n: 'mobile phone' }, { e: '💻', n: 'laptop computer' }, { e: '🛒', n: 'cart shopping' }, { e: '💰', n: 'money bag price' },
  { e: '✅', n: 'check done yes' }, { e: '❌', n: 'cross no' }, { e: '⚠️', n: 'warning' }, { e: '❗', n: 'exclamation important' },
  { e: '☕', n: 'coffee tea' }, { e: '🍕', n: 'pizza food' }, { e: '🍰', n: 'cake dessert' }, { e: '🍽️', n: 'plate dinner food' },
  { e: '🌞', n: 'sun day' }, { e: '🌙', n: 'moon night' }, { e: '🌈', n: 'rainbow' }, { e: '🌸', n: 'flower blossom' },
  { e: '🏠', n: 'house home' }, { e: '🎓', n: 'graduation education' }, { e: '📚', n: 'books read' }, { e: '⚽', n: 'football soccer sport' },
];

/** The emoji whose name contains the search words. All of them for an empty search. */
export function findEmoji(search: string): { e: string; n: string }[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return EMOJIS;
  return EMOJIS.filter((x) => words.every((w) => x.n.includes(w)));
}

/** Puts `emoji` into `text` at the cursor, or over the selection. Returns the new text and cursor. */
export function insertAtCursor(text: string, emoji: string, start: number, end: number): { text: string; cursor: number } {
  const s = Math.max(0, Math.min(start, text.length));
  const e = Math.max(s, Math.min(end, text.length));
  return { text: text.slice(0, s) + emoji + text.slice(e), cursor: s + emoji.length };
}

export function EmojiPicker({ onPick, disabled }: { onPick: (emoji: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => findEmoji(search), [search]);

  const pick = (emoji: string) => { onPick(emoji); setOpen(false); setSearch(''); };

  const onGridKey = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const cols = 8;
    const move: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols };
    if (ev.key in move) {
      ev.preventDefault();
      const next = move[ev.key];
      if (next < 0) (document.getElementById('emoji-search') as HTMLInputElement | null)?.focus();
      else items[Math.min(next, items.length - 1)]?.focus();
    }
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSearch(''); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-10" disabled={disabled} aria-label="Insert emoji" aria-haspopup="dialog">
          <Smile className="mr-2 h-4 w-4" aria-hidden="true" />Emoji
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] p-3" aria-label="Emoji" onCloseAutoFocus={(e) => e.preventDefault()}>
        <Input id="emoji-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, like heart"
          aria-label="Search emoji by name" className="mb-2 h-10"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) { e.preventDefault(); pick(matches[0].e); }
            if (e.key === 'ArrowDown') { e.preventDefault(); gridRef.current?.querySelector<HTMLButtonElement>('button')?.focus(); }
          }} />
        {matches.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No emoji match.</p>
        ) : (
          <div ref={gridRef} onKeyDown={onGridKey} role="group" aria-label="Emoji list" className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto">
            {matches.map((x) => (
              <button key={x.e} type="button" onClick={() => pick(x.e)} aria-label={x.n.split(' ')[0] === '' ? x.e : x.n} title={x.n}
                className="flex h-9 w-full items-center justify-center rounded text-xl hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {x.e}
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
