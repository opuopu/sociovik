'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { type InboxConversation, KIND_LABELS, safeHttpUrl } from '@/lib/inbox';
import { platformLabel } from './conversation-list';
import * as api from './api';
import { CheckCircle2, ExternalLink, RotateCcw, Star, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  conv: InboxConversation;
  members: { user_id: string; name: string }[];
  onChange: (changes: Record<string, unknown>) => void;
}

const FIELD =
  'h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function DetailsPanel({ conv, members, onChange }: Props) {
  const [tag, setTag] = useState('');
  const tags = conv.tags ?? [];
  const post = safeHttpUrl(conv.post_permalink);
  const link = safeHttpUrl(conv.permalink);
  const avatar = safeHttpUrl(conv.contact_avatar);

  const addTag = () => {
    const t = tag.trim().slice(0, 40);
    setTag('');
    if (!t || tags.includes(t) || tags.length >= 20) return;
    onChange({ tags: [...tags, t] });
  };

  return (
    <div className="space-y-5 p-4">
      <section aria-label="Contact" className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">Contact</h3>
        <div className="flex items-center gap-3 pb-1">
          {avatar
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={avatar} alt="" className="h-12 w-12 rounded-full object-cover" referrerPolicy="no-referrer" />
            : <div aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-lg font-bold text-accent-foreground">{(conv.contact_name || conv.contact_handle || '?').slice(0, 1).toUpperCase()}</div>}
          <p className="min-w-0 break-words text-sm font-medium text-foreground">{conv.contact_name || 'Unknown'}</p>
        </div>
        {conv.contact_handle && <p className="break-all text-sm text-muted-foreground">{conv.contact_handle}</p>}
        <p className="text-sm text-muted-foreground">{platformLabel(conv.platform)} · {KIND_LABELS[conv.kind] ?? conv.kind}</p>
        {conv.account_name && <p className="text-sm text-muted-foreground">Account: {conv.account_name}</p>}
      </section>

      <section className="space-y-2">
        <label htmlFor="inbox-assignee" className="text-sm font-semibold text-foreground">Assigned to</label>
        <select id="inbox-assignee" className={FIELD} value={conv.assigned_to ?? ''}
          onChange={(e) => onChange({ assigned_to: e.target.value || null })}>
          <option value="">Nobody</option>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
        </select>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">Tags</h3>
        {tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <li key={t} className="flex items-center gap-1 rounded-full bg-info-soft py-0.5 pl-2.5 pr-1 text-xs text-info">
                {t}
                <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange({ tags: tags.filter((x) => x !== t) })}
                  className="flex h-10 w-10 items-center justify-center rounded-full sm:h-6 sm:w-6 hover:bg-info/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Add a tag" aria-label="Add a tag" maxLength={40} className="h-10 text-sm"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} />
          <Button variant="outline" onClick={addTag} disabled={!tag.trim()}>Add</Button>
        </div>
      </section>

      <NoteBox conversationId={conv.id} />

      <section className="flex flex-col gap-2">
        <Button variant="outline" onClick={() => onChange({ status: conv.status === 'open' ? 'done' : 'open' })}>
          {conv.status === 'open'
            ? <><CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Mark as done</>
            : <><RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Reopen</>}
        </Button>
        <Button variant="outline" aria-pressed={conv.is_starred} onClick={() => onChange({ is_starred: !conv.is_starred })}>
          <Star className={cn('mr-1.5 h-4 w-4', conv.is_starred && 'fill-warning text-warning')} aria-hidden="true" />
          {conv.is_starred ? 'Remove star' : 'Star'}
        </Button>
      </section>

      {(post || link) && (
        <section className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">On the network</h3>
          {post && (
            <a href={post} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-primary underline underline-offset-2">
              <ExternalLink className="h-4 w-4 flex-shrink-0" aria-hidden="true" />Open the post
            </a>
          )}
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-primary underline underline-offset-2">
              <ExternalLink className="h-4 w-4 flex-shrink-0" aria-hidden="true" />Open the conversation
            </a>
          )}
        </section>
      )}
    </div>
  );
}

/** A note about the contact, kept with the conversation and seen by the team. */
function NoteBox({ conversationId }: { conversationId: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setSaved(null); setText(''); setError(null);
    api.getNote(conversationId).then((r) => {
      if (!live) return;
      if (r.error) { setError(r.error); setSaved(''); return; }
      setSaved(r.data ?? ''); setText(r.data ?? '');
    });
    return () => { live = false; };
  }, [conversationId]);

  const save = async () => {
    setBusy(true); setError(null);
    const err = await api.setNote(conversationId, text);
    setBusy(false);
    if (err) setError(err); else setSaved(text.trim());
  };
  const dirty = saved !== null && text.trim() !== saved;

  return (
    <section className="space-y-2">
      <label htmlFor="inbox-contact-note" className="text-sm font-semibold text-foreground">Note</label>
      <Textarea id="inbox-contact-note" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} disabled={saved === null}
        placeholder="Write something your team should know" className="min-h-[72px] resize-none" />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button variant="outline" size="sm" onClick={save} pending={busy} disabled={!dirty}>Save note</Button>
    </section>
  );
}
