'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { guardDecision } from '@/lib/mfa';
import { WorkspaceProvider } from '@/lib/workspace-context';
import { Sidebar } from '@/components/sidebar';
import { Spinner } from '@/components/ux/spinner';

function SettingsShell({ children }: { children: React.ReactNode }) {
  const { user, loading, aal, aalSettledFor } = useAuth();
  const router = useRouter();
  const decision = guardDecision({ loading, userId: user?.id ?? null, aalFor: aalSettledFor, aal });

  useEffect(() => {
    if (decision === 'login') router.replace('/login');
    else if (decision === 'code') router.replace(`/login?step=code&next=${encodeURIComponent(window.location.pathname)}`);
  }, [decision, router]);

  if (decision === 'wait') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted">
        <Spinner className="h-8 w-8" label="Loading" />
      </div>
    );
  }

  if (decision !== 'allow') return null;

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

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider optional>
      <SettingsShell>{children}</SettingsShell>
    </WorkspaceProvider>
  );
}
