'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ux/logo';
import { Spinner } from '@/components/ux/spinner';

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
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-secondary px-4 py-10">
      <div className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 text-center">
          <Logo href="/" size="md" />
          <h1 className="mt-6 text-2xl font-bold text-foreground">Unsubscribe</h1>
        </div>
        <div className="space-y-4 rounded-xl bg-card p-6 shadow-card">
          {doneFor ? (
            <p role="status" className="break-words text-center text-base text-muted-foreground">
              Done. You will not get review requests or reports from <strong className="text-foreground">{doneFor}</strong> any more.
            </p>
          ) : (
            <>
              <p className="text-center text-base text-muted-foreground">
                Stop review requests and reports from the business that sent you this email?
              </p>
              {error && (
                <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>
              )}
              <Button className="h-12 w-full" onClick={handleUnsubscribe} disabled={saving}>
                {saving ? <Spinner className="text-primary-foreground" /> : 'Unsubscribe'}
              </Button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
