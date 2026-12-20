'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ux/spinner';
import { Logo } from '@/components/ux/logo';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, Check, Clock, MessageSquare, RefreshCw, X } from 'lucide-react';

type Decision = 'approved' | 'rejected' | 'changes_requested';

interface SharedApprovalData {
  entity_type: string;
  entity_title: string | null;
  status: 'pending' | Decision;
  notes: string | null;
  reviewer_notes: string | null;
  due_date: string | null;
  created_at: string;
}

const STATUS_CONFIG: Record<SharedApprovalData['status'], { label: string; className: string; icon: any }> = {
  pending:           { label: 'Waiting for your review', className: 'bg-warning-soft text-warning', icon: Clock },
  approved:          { label: 'Approved',                className: 'bg-success-soft text-success', icon: Check },
  rejected:          { label: 'Rejected',                className: 'bg-destructive-soft text-destructive', icon: X },
  changes_requested: { label: 'Changes requested',       className: 'bg-info-soft text-info', icon: MessageSquare },
};

// Older tokens are base64 and can hold characters that arrive percent-encoded.
const decodeToken = (token: string) => {
  try { return decodeURIComponent(token); } catch { return token; }
};

const formatDate = (dt: string) => new Date(dt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function SharedApproval({ token: rawToken }: { token: string }) {
  const token = decodeToken(rawToken);
  const [approval, setApproval] = useState<SharedApprovalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState<Decision | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_shared_approval', { p_token: token });
    setLoadError(error ? error.message || 'Please try again.' : null);
    setApproval(error ? null : (data as SharedApprovalData | null));
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const respond = async (status: Decision) => {
    setSaving(status);
    setSubmitError(null);
    const { error } = await supabase.rpc('respond_shared_approval', {
      p_token: token,
      p_status: status,
      p_notes: notes.trim() || null,
    });
    setSaving(null);
    if (error) {
      setSubmitError(error.message || 'Please try again.');
      return;
    }
    setApproval((prev) => prev && { ...prev, status, reviewer_notes: notes.trim() || null });
  };

  const sc = approval ? STATUS_CONFIG[approval.status] ?? STATUS_CONFIG.pending : null;

  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-secondary p-4">
      <div className="w-full max-w-lg animate-fade-up space-y-5 rounded-xl bg-card p-6 shadow-card sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <Logo size="sm" />
          <p className="text-sm text-muted-foreground">Content review</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : loadError ? (
          <div className="text-center py-8">
            <AlertCircle className="mx-auto mb-3 h-10 w-10 text-destructive" aria-hidden="true" />
            <h1 className="text-lg font-semibold text-foreground">Could not load this review</h1>
            <p className="mb-4 mt-1 text-sm text-muted-foreground">{loadError}</p>
            <Button variant="outline" className="h-10" onClick={load}>
              <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Try again
            </Button>
          </div>
        ) : !approval || !sc ? (
          <div className="text-center py-8">
            <AlertCircle className="mx-auto mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-lg font-semibold text-foreground">This review link is not valid</h1>
            <p className="mt-1 text-sm text-muted-foreground">Ask the person who sent it for a new link.</p>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-2xl font-bold text-foreground break-words">{approval.entity_title ?? 'Untitled content'}</h1>
              <div className="flex items-center gap-2 flex-wrap mt-2">
                <Badge className={`flex items-center gap-1 border-transparent text-xs ${sc.className}`}><sc.icon className="h-3 w-3" aria-hidden="true" />{sc.label}</Badge>
                <span className="text-sm text-muted-foreground capitalize">{approval.entity_type}</span>
                <span className="text-sm text-muted-foreground">Sent {formatDate(approval.created_at)}</span>
                {approval.due_date && <span className="text-sm text-muted-foreground">Due {formatDate(approval.due_date)}</span>}
              </div>
            </div>

            {approval.notes && (
              <div className="rounded-lg bg-secondary p-4">
                <p className="mb-1 text-sm font-semibold text-foreground">Notes from the team</p>
                <p className="whitespace-pre-wrap break-words text-base text-muted-foreground">{approval.notes}</p>
              </div>
            )}

            {approval.status === 'pending' ? (
              <>
                <div>
                  <label htmlFor="review-notes" className="mb-1.5 block text-sm font-semibold text-foreground">Your feedback (optional)</label>
                  <Textarea id="review-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={4} placeholder="Add feedback or the reason for your decision…" className="resize-none text-base" />
                </div>
                {submitError && (
                  <p role="alert" className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">Your response was not saved: {submitError}</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Button variant="success" className="h-11 text-sm" onClick={() => respond('approved')} disabled={!!saving}>
                    <Check className="mr-1 h-4 w-4" aria-hidden="true" />{saving === 'approved' ? 'Saving…' : 'Approve'}
                  </Button>
                  <Button variant="outline" className="h-11 text-sm" onClick={() => respond('changes_requested')} disabled={!!saving}>
                    <MessageSquare className="mr-1 h-4 w-4" aria-hidden="true" />{saving === 'changes_requested' ? 'Saving…' : 'Request changes'}
                  </Button>
                  <Button variant="outline" className="h-11 text-sm text-destructive hover:text-destructive" onClick={() => respond('rejected')} disabled={!!saving}>
                    <X className="mr-1 h-4 w-4" aria-hidden="true" />{saving === 'rejected' ? 'Saving…' : 'Reject'}
                  </Button>
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-secondary p-4" role="status">
                <p className="text-base text-foreground">This review has been answered. You can close this page.</p>
                {approval.reviewer_notes && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground break-words">Feedback: {approval.reviewer_notes}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
