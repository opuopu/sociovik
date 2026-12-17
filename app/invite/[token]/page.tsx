'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Zap, Loader2 } from 'lucide-react';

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
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2 font-bold text-xl text-blue-600">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center">
              <Zap className="w-5 h-5 text-white" />
            </div>
            SocioVik
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-6 mb-1">Workspace invitation</h1>
          <p className="text-gray-500 text-sm">You have been invited to join a workspace</p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          {loading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            </div>
          ) : user ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 text-center">
                Signed in as <strong className="break-all">{user.email}</strong>
              </p>
              {error && (
                <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{error}</p>
              )}
              <Button className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white" onClick={handleAccept} disabled={accepting}>
                {accepting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Accept invitation'}
              </Button>
              <Button variant="outline" className="w-full h-10" onClick={handleSwitchAccount} disabled={accepting}>
                Use a different account
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 text-center">
                Sign in or create an account with the email address that was invited. You will come back here to accept.
              </p>
              <Button className="w-full h-10 bg-blue-600 hover:bg-blue-700 text-white" asChild>
                <Link href={`/login${nextQuery}`}>Sign in</Link>
              </Button>
              <Button variant="outline" className="w-full h-10" asChild>
                <Link href={`/signup${nextQuery}`}>Create account</Link>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
