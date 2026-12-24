'use client';

import { useCallback, useEffect, useState } from 'react';
import { getApprovalLink, respondApprovalLink, type LinkDecision, type LinkPost, type SharedLink, type TextLink } from '@/lib/approval-links';
import { isVideoUrl } from '@/lib/media-checks';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ux/spinner';
import { Logo } from '@/components/ux/logo';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, Check, Clock, MessageSquare, RefreshCw, X, type LucideIcon } from 'lucide-react';

const STATUS_CONFIG: Record<'pending' | LinkDecision, { label: string; className: string; icon: LucideIcon }> = {
  pending:           { label: 'Waiting for your review', className: 'bg-warning-soft text-warning', icon: Clock },
  approved:          { label: 'Approved',                className: 'bg-success-soft text-success', icon: Check },
  rejected:          { label: 'Rejected',                className: 'bg-destructive-soft text-destructive', icon: X },
  changes_requested: { label: 'Changes requested',       className: 'bg-info-soft text-info', icon: MessageSquare },
};

const NOTE_LABEL: Record<LinkDecision, string> = {
  approved: 'Note for the team (optional)',
  changes_requested: 'What should change? *',
  rejected: 'Why is it rejected? *',
};

// Older tokens are base64 and can hold characters that arrive percent-encoded.
const decodeToken = (token: string) => {
  try { return decodeURIComponent(token); } catch { return token; }
};

const formatDate = (dt: string) => new Date(dt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const formatWhen = (dt: string | null) =>
  dt ? new Date(dt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'No time set';

function StatusBadge({ status }: { status: 'pending' | LinkDecision }) {
  const sc = STATUS_CONFIG[status] ?? STATUS_CONFIG.pending;
  return <Badge className={`flex items-center gap-1 border-transparent text-xs ${sc.className}`}><sc.icon className="h-3 w-3" aria-hidden="true" />{sc.label}</Badge>;
}

function Message({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <div className="py-8 text-center">
      <AlertCircle className={`mx-auto mb-3 h-10 w-10 ${onRetry ? 'text-destructive' : 'text-muted-foreground'}`} aria-hidden="true" />
      <h1 className="text-lg font-semibold text-foreground">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      {onRetry && (
        <Button variant="outline" className="mt-4 h-10" onClick={onRetry}>
          <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Try again
        </Button>
      )}
    </div>
  );
}

/** An old link: typed title and notes only. Nothing can be answered here any more. */
function TextReview({ link }: { link: TextLink }) {
  return (
    <>
      <div>
        <h1 className="break-words text-2xl font-bold text-foreground">{link.entity_title ?? 'Untitled content'}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={link.status} />
          <span className="text-sm capitalize text-muted-foreground">{link.entity_type}</span>
          <span className="text-sm text-muted-foreground">Sent {formatDate(link.created_at)}</span>
          {link.due_date && <span className="text-sm text-muted-foreground">Due {formatDate(link.due_date)}</span>}
        </div>
      </div>
      {link.notes && (
        <div className="rounded-lg bg-secondary p-4">
          <p className="mb-1 text-sm font-semibold text-foreground">Notes from the team</p>
          <p className="whitespace-pre-wrap break-words text-base text-muted-foreground">{link.notes}</p>
        </div>
      )}
      {link.reviewer_notes && link.status !== 'pending' && (
        <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">Feedback: {link.reviewer_notes}</p>
      )}
      <p role="status" className="rounded-lg bg-secondary p-4 text-sm text-foreground">
        This is an older review link and can only be read. Ask the team for a new link to approve the posts themselves.
      </p>
    </>
  );
}

function PostCard({ post, index, token, onAnswered, onStale }: {
  post: LinkPost; index: number; token: string;
  onAnswered: (id: string, decision: LinkDecision, note: string) => void;
  onStale: () => void;
}) {
  const [choice, setChoice] = useState<LinkDecision | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const media = post.media_urls ?? [];
  const noteNeeded = choice !== null && choice !== 'approved';

  const send = async () => {
    if (!choice || saving || (noteNeeded && !note.trim())) return;
    setSaving(true);
    setError(null);
    const res = await respondApprovalLink(token, post.id, choice, note, post.requested_at);
    setSaving(false);
    if (res.error) {
      setError(res.error);
      // The post changed or was decided elsewhere: show its present state.
      if (/changed|not waiting|already answered/i.test(res.error)) onStale();
      return;
    }
    onAnswered(post.id, choice, note.trim());
  };

  return (
    <li className="space-y-3 rounded-xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">Post {index + 1}</span>
        <span>{[post.platform, post.account_name].filter(Boolean).join(', ')}</span>
        <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{formatWhen(post.scheduled_at)}</span>
        {post.state === 'answered' && post.decision && <StatusBadge status={post.decision} />}
      </div>

      {post.title && post.title !== post.content && <p className="break-words text-base font-semibold text-foreground">{post.title}</p>}
      {post.content && <p className="max-w-[70ch] whitespace-pre-wrap break-words text-base leading-relaxed text-foreground">{post.content}</p>}

      {media.length > 0 && (
        <div className={`grid gap-2 ${media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {media.map((url, i) => (
            <div key={`${url}#${i}`} className="overflow-hidden rounded-lg bg-muted">
              {isVideoUrl(url)
                ? <video src={url} controls preload="metadata" className="max-h-96 w-full" aria-label={`Video ${i + 1} of post ${index + 1}`} />
                : <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={`Image ${i + 1} of post ${index + 1}`} loading="lazy" className="max-h-96 w-full object-contain" /></a>}
            </div>
          ))}
        </div>
      )}
      {post.link_url && (
        <a href={post.link_url} target="_blank" rel="noopener noreferrer" className="block break-all text-sm text-primary underline underline-offset-2">{post.link_url}</a>
      )}

      {post.state === 'answered' && (
        <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-foreground">
          Your answer is saved{post.decision === 'approved' ? ' and the post is scheduled.' : ' and the author has been told.'}
          {post.note && <span className="mt-1 block whitespace-pre-wrap break-words text-muted-foreground">Your note: {post.note}</span>}
        </p>
      )}
      {post.state === 'closed' && (
        <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-muted-foreground">This post no longer waits for review. The team already decided on it or is changing it.</p>
      )}

      {post.state === 'waiting' && (
        <div className="space-y-3 border-t border-border/70 pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label={`Your answer for post ${index + 1}`}>
            <Button variant={choice === 'approved' ? 'success' : 'outline'} className="h-11 text-sm" aria-pressed={choice === 'approved'} disabled={saving} onClick={() => setChoice('approved')}>
              <Check className="mr-1 h-4 w-4" aria-hidden="true" />Approve
            </Button>
            <Button variant={choice === 'changes_requested' ? 'default' : 'outline'} className="h-11 text-sm" aria-pressed={choice === 'changes_requested'} disabled={saving} onClick={() => setChoice('changes_requested')}>
              <MessageSquare className="mr-1 h-4 w-4" aria-hidden="true" />Request changes
            </Button>
            <Button variant={choice === 'rejected' ? 'destructive' : 'outline'} className={`h-11 text-sm ${choice === 'rejected' ? '' : 'text-destructive hover:text-destructive'}`} aria-pressed={choice === 'rejected'} disabled={saving} onClick={() => setChoice('rejected')}>
              <X className="mr-1 h-4 w-4" aria-hidden="true" />Reject
            </Button>
          </div>
          {choice && (
            <>
              <div>
                <label htmlFor={`note-${post.id}`} className="mb-1.5 block text-sm font-semibold text-foreground">{NOTE_LABEL[choice]}</label>
                <Textarea id={`note-${post.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={900} rows={3}
                  placeholder={choice === 'approved' ? 'Anything the team should know' : 'The author sees this note'} className="resize-none text-base" />
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button className="h-11" pending={saving} disabled={saving || (noteNeeded && !note.trim())} onClick={send}>
                  {choice === 'approved' ? 'Confirm approval' : choice === 'rejected' ? 'Send rejection' : 'Send change request'}
                </Button>
                <Button variant="ghost" className="h-11" disabled={saving} onClick={() => { setChoice(null); setError(null); }}>Cancel</Button>
              </div>
            </>
          )}
          {error && <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">Your answer was not saved: {error}</p>}
        </div>
      )}
    </li>
  );
}

export default function SharedApproval({ token: rawToken }: { token: string }) {
  const token = decodeToken(rawToken);
  const [link, setLink] = useState<SharedLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    const res = await getApprovalLink(token);
    setLoadError(res.error);
    if (!res.error || !quiet) setLink(res.link);
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const markAnswered = (id: string, decision: LinkDecision, note: string) =>
    setLink((prev) => prev && prev.kind === 'posts'
      ? { ...prev, posts: (prev.posts ?? []).map((p) => p.id === id ? { ...p, state: 'answered', decision, note: note || null } : p) }
      : prev);

  const posts = link?.kind === 'posts' ? link.posts ?? [] : [];
  const waiting = posts.filter((p) => p.state === 'waiting').length;

  return (
    <main id="main-content" className="flex min-h-screen items-start justify-center bg-secondary p-4 sm:py-10">
      <div className={`w-full animate-fade-up space-y-5 rounded-xl bg-card p-6 shadow-card sm:p-8 ${link?.kind === 'posts' && !link.expired ? 'max-w-2xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between gap-3">
          <Logo size="sm" />
          <p className="text-sm text-muted-foreground">Content review</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : loadError && !link ? (
          <Message title="Could not load this review" text={loadError} onRetry={() => load()} />
        ) : !link ? (
          <Message title="This review link is not valid" text="Ask the person who sent it for a new link." />
        ) : link.kind === 'text' ? (
          <TextReview link={link} />
        ) : link.expired ? (
          <Message title="This review link has expired" text="Ask the person who sent it for a new link." />
        ) : (
          <>
            <div>
              <h1 className="break-words text-2xl font-bold text-foreground">{link.title ?? 'Posts for review'}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {link.workspace_name && <span>From {link.workspace_name}</span>}
                <span>{posts.length} {posts.length === 1 ? 'post' : 'posts'}, {waiting} waiting for your answer</span>
                {link.due_date && <span>Due {formatDate(link.due_date)}</span>}
                {link.expires_at && <span>Link open until {formatDate(link.expires_at)}</span>}
              </div>
            </div>

            {link.notes && (
              <div className="rounded-lg bg-secondary p-4">
                <p className="mb-1 text-sm font-semibold text-foreground">Notes from the team</p>
                <p className="whitespace-pre-wrap break-words text-base text-muted-foreground">{link.notes}</p>
              </div>
            )}

            {posts.length === 0 ? (
              <p role="status" className="rounded-lg bg-secondary p-4 text-sm text-foreground">The posts of this link were removed. There is nothing to review.</p>
            ) : (
              <ul className="space-y-4">
                {posts.map((post, i) => (
                  <PostCard key={`${post.id}:${post.requested_at}`} post={post} index={i} token={token} onAnswered={markAnswered} onStale={() => load(true)} />
                ))}
              </ul>
            )}

            {posts.length > 0 && waiting === 0 && (
              <p role="status" className="rounded-lg bg-success-soft p-4 text-sm text-success">Every post of this link has an answer. You can close this page.</p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
