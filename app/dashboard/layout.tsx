'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/auth-context';
import { WorkspaceProvider } from '@/lib/workspace-context';
import { Sidebar } from '@/components/sidebar';
import { ErrorBoundary } from '@/components/error-boundary';
import { SkeletonStatsRow } from '@/components/ux/skeleton';

const SupportChatbot = dynamic(() => import('@/components/support-chatbot').then(m => m.SupportChatbot), { ssr: false });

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
      <div className="min-h-screen bg-gray-50 p-8">
        <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
        <SkeletonStatsRow count={3} />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      <Sidebar />
      <main id="main-content" className="flex-1 overflow-y-auto scrollbar-thin">
        <ErrorBoundary fallbackLabel="Dashboard section failed to load">
          {children}
        </ErrorBoundary>
      </main>
      <SupportChatbot />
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
