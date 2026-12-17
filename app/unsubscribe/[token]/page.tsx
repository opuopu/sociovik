'use client';

import { useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Zap, Loader2 } from 'lucide-react';

export default function UnsubscribePage({ params }: { params: { token: string } }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneFor, setDoneFor] = useState<string | null>(null);

  // Needs a click: mail scanners open links, and that must not unsubscribe anyone.
  const handleUnsubscribe = async () => {
    setSaving(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('unsubscribe_email', { p_token: params.token });
    setSaving(false);
    if (rpcError) { setError(rpcError.message); return; }
    setDoneFor(typeof data === 'string' && data ? data : 'this sender');
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2 font-bold text-xl text-blue-600">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center">
              <Zap className="w-5 h-5 text-white" />
            </div>
            SocioVik
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-6">Unsubscribe</h1>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-4">
          {doneFor ? (
            <p role="status" className="text-sm text-gray-600 text-center break-words">
              Done. You will not get review requests or reports from <strong>{doneFor}</strong> any more.
            </p>
          ) : (
            <>
              <p className="text-sm text-gray-600 text-center">
                Stop review requests and reports from the business that sent you this email?
              </p>
              {error && (
                <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>
              )}
              <Button className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleUnsubscribe} disabled={saving}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Unsubscribe'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
