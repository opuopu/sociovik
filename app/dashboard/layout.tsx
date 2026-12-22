'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { guardDecision } from '@/lib/mfa';
import { WorkspaceProvider, useWorkspace } from '@/lib/workspace-context';
import { workspaceMfaGate } from '@/lib/workspace-security';
import { MfaRequiredGate } from '@/components/workspace/mfa-required-gate';
import { Sidebar } from '@/components/sidebar';
import { SupportChat } from '@/components/support/support-chat';
import { ErrorBoundary } from '@/components/error-boundary';
import { BrandingApplier } from '@/components/workspace/branding-applier';
import { PlanAccessBanner } from '@/components/billing/plan-access-banner';
import { PageContainer } from '@/components/ux/page-container';
import { SkeletonStatsRow } from '@/components/ux/skeleton';

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading, aal, aalSettledFor } = useAuth();
  const router = useRouter();
  const decision = guardDecision({ loading, userId: user?.id ?? null, aalFor: aalSettledFor, aal });
  // A workspace may ask every member for two-factor (ADR-029). The database refuses the data too.
  const { workspace } = useWorkspace();
  const mfaGate = workspaceMfaGate(workspace, aal);

  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (user) wasSignedIn.current = true;
    const path = window.location.pathname + window.location.search;
    if (decision === 'login') {
      // A link from an email opens again after signing in. After signing out there is nothing to go back to.
      router.replace(wasSignedIn.current ? '/login' : `/login?next=${encodeURIComponent(path)}`);
    } else if (decision === 'code') {
      // Two-factor is on and this session has not passed the code step yet.
      router.replace(`/login?step=code&next=${encodeURIComponent(path)}`);
    }
  }, [user, decision, router]);

  if (decision === 'wait') {
    return (
      <div className="flex min-h-screen bg-muted" role="status" aria-label="Loading">
        {/* Same footprint as the real shell, so nothing jumps when it appears */}
        <div className="hidden w-60 flex-shrink-0 bg-sidebar lg:block" />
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

  if (decision !== 'allow') return null;

  return (
    <div className="flex h-screen overflow-hidden bg-muted supports-[height:100dvh]:h-[100dvh]">
      <Sidebar />
      <main
        id="main-content"
        tabIndex={-1}
        className="min-w-0 page-scroller flex-1 overflow-y-auto scrollbar-thin focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
      >
        <PlanAccessBanner />
        <ErrorBoundary fallbackLabel="Dashboard section failed to load">
          {mfaGate === 'setup' ? <MfaRequiredGate /> : children}
        </ErrorBoundary>
        <SupportChat className="px-4 pb-6 sm:px-6 [.page-scroller:has([data-full-bleed])_&]:hidden" />
      </main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <BrandingApplier />
      <DashboardShell>{children}</DashboardShell>
    </WorkspaceProvider>
  );
}
