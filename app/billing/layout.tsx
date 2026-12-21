'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { WorkspaceProvider, useWorkspace } from '@/lib/workspace-context';
import { Sidebar } from '@/components/sidebar';
import { Spinner } from '@/components/ux/spinner';

function BillingShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { workspace, canDo, loading: workspaceLoading } = useWorkspace();
  // Only the owner sees billing. A user without any workspace is the owner of their own plan.
  const blocked = !workspaceLoading && !!workspace && !canDo('manage_billing');

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
    else if (!loading && blocked) router.replace('/dashboard');
  }, [user, loading, blocked, router]);

  if (loading || (user && (workspaceLoading || blocked))) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <Spinner className="h-8 w-8" label="Loading" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-muted supports-[height:100dvh]:h-[100dvh]">
      <Sidebar />
      <main
        id="main-content"
        tabIndex={-1}
        className="min-w-0 page-scroller flex-1 overflow-y-auto scrollbar-thin focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
      >
        {children}
      </main>
    </div>
  );
}

export default function BillingLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider optional>
      <BillingShell>{children}</BillingShell>
    </WorkspaceProvider>
  );
}
