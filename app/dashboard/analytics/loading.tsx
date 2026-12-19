import { SkeletonStatsRow } from '@/components/ux/skeleton';
import { PageContainer } from '@/components/ux/page-container';

export default function AnalyticsLoading() {
  return (
    <PageContainer>
      <div className="mb-6 h-8 w-48 animate-pulse rounded-lg bg-muted" />
      <SkeletonStatsRow count={4} />
      <div className="mt-6 space-y-3">
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    </PageContainer>
  );
}
