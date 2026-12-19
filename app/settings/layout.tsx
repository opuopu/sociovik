'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { WorkspaceProvider } from '@/lib/workspace-context';
import { Sidebar } from '@/components/sidebar';
import { Spinner } from '@/components/ux/spinner';

function SettingsShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  if (loading) {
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

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider optional>
      <SettingsShell>{children}</SettingsShell>
    </WorkspaceProvider>
  );
}
