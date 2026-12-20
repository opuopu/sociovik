'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { AuthShell } from '@/components/auth/auth-shell';
import { Spinner } from '@/components/ux/spinner';

export default function InvitePage({ params }: { params: { token: string } }) {
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextQuery = `?next=${encodeURIComponent(`/invite/${params.token}`)}`;

  // Accepting needs a click: the link works once, so opening it must not use it up.
  const handleAccept = async () => {
    if (!user) return;
    setAccepting(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('accept_workspace_invitation', { p_token: params.token });
    if (rpcError) {
      setError(rpcError.message);
      setAccepting(false);
      return;
    }
    if (data?.workspace_id) localStorage.setItem(`sv_workspace_${user.id}`, data.workspace_id);
    router.replace('/dashboard');
  };

  const handleSwitchAccount = async () => {
    setError(null);
    await signOut();
  };

  return (
    <AuthShell title="Workspace invitation" description="You have been invited to join a workspace">
      {loading ? (
        <div className="flex justify-center py-6">
          <Spinner className="h-6 w-6" label="Loading" />
        </div>
      ) : user ? (
        <div className="space-y-4">
          <p className="text-center text-sm text-muted-foreground">
            Signed in as <strong className="break-all text-foreground">{user.email}</strong>
          </p>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">{error}</p>
          )}
          <Button className="h-11 w-full" onClick={handleAccept} disabled={accepting}>
            {accepting ? <Spinner className="h-4 w-4 text-current" label="Accepting invitation" /> : 'Accept invitation'}
          </Button>
          <Button variant="outline" className="h-11 w-full" onClick={handleSwitchAccount} disabled={accepting}>
            Use a different account
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-center text-sm leading-relaxed text-muted-foreground">
            Sign in or create an account with the email address that was invited. You will come back here to accept.
          </p>
          <Button className="h-11 w-full" asChild>
            <Link href={`/login${nextQuery}`}>Sign in</Link>
          </Button>
          <Button variant="outline" className="h-11 w-full" asChild>
            <Link href={`/signup${nextQuery}`}>Create account</Link>
          </Button>
        </div>
      )}
    </AuthShell>
  );
}
