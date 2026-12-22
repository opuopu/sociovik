'use client';

import { useMemo } from 'react';
import { Link2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';

// Same rule as the publisher: an address runs to the next space or bracket, closing punctuation is not part of it.
const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?)\]}]+$/;

export function findLinks(text: string): string[] {
  const out: string[] = [];
  for (const m of Array.from(text.matchAll(URL_PATTERN))) {
    const url = m[0].replace(TRAILING, '');
    try {
      const u = new URL(url);
      if ((u.protocol === 'http:' || u.protocol === 'https:') && url.length <= 2048) out.push(url);
    } catch { /* not an address */ }
  }
  return Array.from(new Set(out));
}

/** What is saved in metadata.shortenLinks: only a choice that differs from the workspace setting. */
export function overrideToSave(choice: boolean | null, workspaceDefault: boolean, hasLinks: boolean): boolean | null {
  return hasLinks && choice !== null && choice !== workspaceDefault ? choice : null;
}

export function ShortLinkOption({ text, workspaceDefault, choice, onChange }: {
  text: string; workspaceDefault: boolean; choice: boolean | null; onChange: (v: boolean) => void;
}) {
  const urls = useMemo(() => findLinks(text), [text]);
  if (urls.length === 0) return null;
  const on = choice ?? workspaceDefault;
  return (
    <div className="space-y-2 rounded-lg bg-muted p-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="compose-shorten" className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
          <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />Shorten links
        </label>
        <Switch id="compose-shorten" checked={on} onCheckedChange={onChange} aria-describedby="compose-shorten-hint" />
      </div>
      <p id="compose-shorten-hint" className="text-xs text-muted-foreground">
        {on ? 'Links are swapped for short links when the post goes out.' : 'Links go out as you wrote them.'}
        {choice !== null && choice !== workspaceDefault ? ' This post differs from your workspace setting.' : ''}
      </p>
      {on && (
        <ul className="space-y-1" aria-label="Links that will be shortened">
          {urls.slice(0, 10).map((u) => (
            <li key={u} className="break-all text-xs text-foreground">
              {u} <span className="text-muted-foreground">→ short link made when the post goes out</span>
            </li>
          ))}
          {urls.length > 10 && <li className="text-xs text-muted-foreground">and {urls.length - 10} more</li>}
        </ul>
      )}
    </div>
  );
}
