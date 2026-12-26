'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { addPostComment, cleanComment, COMMENT_MAX, deletePostComment, listPostComments, type PostComment } from '@/lib/post-comments';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Trash2 } from 'lucide-react';
import { useLocalisation } from '@/lib/use-localisation';
import { formatStamp } from '@/lib/localisation';
import { supabase } from '@/lib/supabase';
import { applyMention, matchMentions, mentionedIds, mentionQuery, splitMentions, type Mentionable } from '@/components/publish/comment-mentions';

/** Teammates who can open this post. Empty when the list cannot be read: comments still work without mentions. */
async function listMentionable(postId: string): Promise<Mentionable[]> {
  const { data, error } = await supabase.rpc('list_post_mentionable', { p_post_id: postId });
  return error ? [] : ((data ?? []) as Mentionable[]);
}

/** Saves a comment and tells the mentioned teammates. The database drops anyone without access to the post. */
async function addCommentWithMentions(postId: string, body: string, mentions: string[]): Promise<string | null> {
  if (mentions.length === 0) return addPostComment(postId, body);
  const text = cleanComment(body);
  if (!text) return `A comment needs 1 to ${COMMENT_MAX} characters`;
  const { error } = await supabase.rpc('add_post_comment_mentions', { p_post_id: postId, p_body: text, p_mentions: mentions });
  return error?.message ?? null;
}

/** Internal comments of the team on one saved post. Never sent to a network. */
export function PostCommentsPanel({ postId, onCount }: { postId: string | null; onCount?: (count: number) => void }) {
  const loc = useLocalisation();
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [people, setPeople] = useState<Mentionable[]>([]);
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [cursor, setCursor] = useState(0);
  const [menuOff, setMenuOff] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    const r = await listPostComments(postId);
    setLoading(false);
    setComments(r.comments);
    setError(r.error ?? '');
    if (!r.error) onCount?.(r.comments.length);
  }, [postId, onCount]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    setPeople([]);
    setPicked([]);
    if (!postId) return;
    let stale = false;
    listMentionable(postId).then((rows) => { if (!stale) setPeople(rows); });
    return () => { stale = true; };
  }, [postId]);

  if (!postId) {
    return (
      <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
        Comments are for your team only and stay with a saved post. Save this post as a draft, then open it to add comments.
      </p>
    );
  }

  const send = async () => {
    if (!cleanComment(text) || sending) return;
    setSending(true);
    const err = await addCommentWithMentions(postId, text, mentionedIds(text, picked));
    setSending(false);
    if (err) { setError(err); return; }
    setText('');
    setPicked([]);
    setError('');
    load();
  };
  const remove = async (id: string) => {
    const err = await deletePostComment(id);
    if (err) setError(err); else load();
  };

  const query = menuOff ? null : mentionQuery(text, cursor);
  const matches = query && people.length > 0 ? matchMentions(people, query.query) : [];
  const menuOpen = matches.length > 0;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const names = people.map((p) => p.name);
  const pick = (person: Mentionable) => {
    if (!query) return;
    const next = applyMention(text, query.start, cursor, person.name);
    if (next.text.length > COMMENT_MAX) return;
    setText(next.text);
    setCursor(next.cursor);
    setPicked((prev) => (prev.some((p) => p.user_id === person.user_id) ? prev : [...prev, person]));
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.cursor, next.cursor);
    });
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!menuOpen) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((activeIndex + 1) % matches.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((activeIndex - 1 + matches.length) % matches.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[activeIndex]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenuOff(true); }
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Only your team sees these comments. They are not posted.</p>
      {error && <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>}
      {loading && comments.length === 0 ? <p className="text-sm text-muted-foreground">Loading…</p>
        : comments.length === 0 ? <p className="text-sm text-muted-foreground">No comments yet.</p>
        : (
          <ul className="max-h-80 space-y-3 overflow-y-auto pr-1">
            {comments.map((c) => (
              <li key={c.id} className="rounded-lg bg-muted p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 truncate text-sm font-semibold text-foreground">{c.mine ? 'You' : c.author_name}</p>
                  <div className="flex shrink-0 items-center gap-1">
                    <time dateTime={c.created_at} className="text-xs text-muted-foreground">
                      {formatStamp(c.created_at, loc)}
                    </time>
                    {c.can_delete && (
                      <button type="button" aria-label="Delete comment" onClick={() => remove(c.id)}
                        className="-my-1 flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">
                  {splitMentions(c.body, names).map((part, i) => (part.mention
                    ? <span key={i} className="font-semibold text-primary">{part.text}</span>
                    : <span key={i}>{part.text}</span>))}
                </p>
              </li>
            ))}
          </ul>
        )}
      <div className="relative">
        <label htmlFor="post-comment-text" className="sr-only">Write a comment</label>
        <Textarea id="post-comment-text" ref={inputRef} value={text} maxLength={COMMENT_MAX}
          onChange={(e) => { setText(e.target.value); setCursor(e.target.selectionStart ?? e.target.value.length); setMenuOff(false); setActive(0); }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={onKeyDown} onBlur={() => window.setTimeout(() => setMenuOff(true), 150)}
          role="combobox" aria-autocomplete="list" aria-expanded={menuOpen} aria-controls="post-comment-mentions"
          aria-activedescendant={menuOpen ? `post-comment-mention-${activeIndex}` : undefined}
          aria-describedby={people.some((p) => !p.mine) ? 'post-comment-hint' : undefined}
          placeholder="Write a comment for your team" className="min-h-[80px] resize-y text-sm" />
        {menuOpen && (
          <ul id="post-comment-mentions" role="listbox" aria-label="Teammates to mention"
            className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-float">
            {matches.map((p, i) => (
              <li key={p.user_id} id={`post-comment-mention-${i}`} role="option" aria-selected={i === activeIndex}
                onMouseDown={(e) => { e.preventDefault(); pick(p); }} onMouseEnter={() => setActive(i)}
                className={`flex min-h-11 cursor-pointer items-center truncate rounded-md px-3 text-sm text-foreground ${i === activeIndex ? 'bg-accent text-accent-foreground' : ''}`}>
                {p.name}
              </li>
            ))}
          </ul>
        )}
        {people.some((p) => !p.mine) && (
          <p id="post-comment-hint" className="mt-1.5 text-xs text-muted-foreground">Type @ to mention a teammate who can see this post. They get a notification.</p>
        )}
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-xs tabular-nums text-muted-foreground">{text.length}/{COMMENT_MAX}</span>
          <Button onClick={send} pending={sending} disabled={!cleanComment(text)}>Add comment</Button>
        </div>
      </div>
    </div>
  );
}
