'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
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
  pending:           { label: 'Waiting for your review', className: 'bg-amber-50 text-amber-700 border-amber-200',    icon: Clock },
  approved:          { label: 'Approved',                className: 'bg-green-50 text-green-700 border-green-200',    icon: Check },
  rejected:          { label: 'Rejected',                className: 'bg-red-50 text-red-700 border-red-200',          icon: X },
  changes_requested: { label: 'Changes requested',       className: 'bg-purple-50 text-purple-700 border-purple-200', icon: MessageSquare },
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
    <main id="main-content" className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white border border-gray-100 rounded-2xl p-6 space-y-5">
        <p className="text-xs text-gray-500">SocioVik content review</p>

        {loading ? (
          <div className="flex justify-center py-12"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
        ) : loadError ? (
          <div className="text-center py-8">
            <AlertCircle className="w-10 h-10 text-red-300 mx-auto mb-3" />
            <h1 className="text-sm font-semibold text-gray-900">Could not load this review</h1>
            <p className="text-xs text-gray-500 mt-1 mb-4">{loadError}</p>
            <Button variant="outline" size="sm" className="h-9 border-gray-200" onClick={load}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Try again
            </Button>
          </div>
        ) : !approval || !sc ? (
          <div className="text-center py-8">
            <AlertCircle className="w-10 h-10 text-gray-300 mx-auto mb-3" />
            <h1 className="text-sm font-semibold text-gray-900">This review link is not valid</h1>
            <p className="text-xs text-gray-500 mt-1">Ask the person who sent it for a new link.</p>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-xl font-bold text-gray-900 break-words">{approval.entity_title ?? 'Untitled content'}</h1>
              <div className="flex items-center gap-2 flex-wrap mt-2">
                <Badge className={`text-[10px] border flex items-center gap-1 ${sc.className}`}><sc.icon className="w-3 h-3" />{sc.label}</Badge>
                <span className="text-xs text-gray-400 capitalize">{approval.entity_type}</span>
                <span className="text-xs text-gray-400">Sent {formatDate(approval.created_at)}</span>
                {approval.due_date && <span className="text-xs text-gray-400">Due {formatDate(approval.due_date)}</span>}
              </div>
            </div>

            {approval.notes && (
              <div className="p-3 bg-gray-50 rounded-xl">
                <p className="text-xs font-semibold text-gray-700 mb-1">Notes from the team</p>
                <p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{approval.notes}</p>
              </div>
            )}

            {approval.status === 'pending' ? (
              <>
                <div>
                  <label htmlFor="review-notes" className="text-xs font-semibold text-gray-700 mb-1.5 block">Your feedback (optional)</label>
                  <Textarea id="review-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={4} placeholder="Add feedback or the reason for your decision…" className="border-gray-200 resize-none text-sm" />
                </div>
                {submitError && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">Your response was not saved: {submitError}</p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Button className="h-10 bg-green-600 hover:bg-green-700 text-white text-xs" onClick={() => respond('approved')} disabled={!!saving}>
                    <Check className="w-3.5 h-3.5 mr-1" />{saving === 'approved' ? 'Saving…' : 'Approve'}
                  </Button>
                  <Button variant="outline" className="h-10 border-purple-200 text-purple-700 hover:bg-purple-50 text-xs" onClick={() => respond('changes_requested')} disabled={!!saving}>
                    <MessageSquare className="w-3.5 h-3.5 mr-1" />{saving === 'changes_requested' ? 'Saving…' : 'Request changes'}
                  </Button>
                  <Button variant="outline" className="h-10 border-red-200 text-red-600 hover:bg-red-50 text-xs" onClick={() => respond('rejected')} disabled={!!saving}>
                    <X className="w-3.5 h-3.5 mr-1" />{saving === 'rejected' ? 'Saving…' : 'Reject'}
                  </Button>
                </div>
              </>
            ) : (
              <div className="p-3 bg-gray-50 rounded-xl" role="status">
                <p className="text-sm text-gray-700">This review has been answered. You can close this page.</p>
                {approval.reviewer_notes && <p className="text-xs text-gray-500 mt-2 whitespace-pre-wrap break-words">Feedback: {approval.reviewer_notes}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
