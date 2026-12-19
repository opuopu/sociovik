import { SkeletonCard, Skeleton } from '@/components/ux/skeleton';
import { PageContainer } from '@/components/ux/page-container';

export default function HistoryLoading() {
  return (
    <PageContainer>
      <Skeleton className="mb-6 h-8 w-56 rounded-lg" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)}
      </div>
    </PageContainer>
  );
}
