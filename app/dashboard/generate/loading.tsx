import { PageContainer } from '@/components/ux/page-container';
import { Skeleton, SkeletonCard } from '@/components/ux/skeleton';

/** Same order as the page: title, tabs, prompt, then options beside the result. */
export default function GenerateLoading() {
  return (
    <PageContainer>
      <div role="status" aria-label="Loading" className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-12 w-full rounded-lg sm:w-96" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SkeletonCard />
          <Skeleton className="min-h-[18rem] rounded-xl lg:col-span-2" />
        </div>
      </div>
    </PageContainer>
  );
}
