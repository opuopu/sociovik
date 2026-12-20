'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { WorkspaceProvider } from '@/lib/workspace-context';
import { Sidebar } from '@/components/sidebar';
import { ErrorBoundary } from '@/components/error-boundary';
import { PageContainer } from '@/components/ux/page-container';
import { SkeletonStatsRow } from '@/components/ux/skeleton';

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen bg-muted" role="status" aria-label="Loading">
        {/* Same footprint as the real shell, so nothing jumps when it appears */}
        <div className="hidden w-24 flex-shrink-0 bg-sidebar lg:block" />
        <div className="min-w-0 flex-1">
          <div className="h-14 border-b border-border bg-background" />
          <PageContainer>
            <div className="mb-6 h-8 w-48 animate-pulse rounded-lg bg-border" />
            <SkeletonStatsRow count={4} />
          </PageContainer>
        </div>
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
        <ErrorBoundary fallbackLabel="Dashboard section failed to load">
          {children}
        </ErrorBoundary>
      </main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <DashboardShell>{children}</DashboardShell>
    </WorkspaceProvider>
  );
}
