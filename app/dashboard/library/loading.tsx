import { SkeletonGrid, Skeleton } from '@/components/ux/skeleton';
import { PageContainer } from '@/components/ux/page-container';

export default function LibraryLoading() {
  return (
    <PageContainer>
      <Skeleton className="mb-6 h-8 w-56 rounded-lg" />
      <SkeletonGrid count={6} />
    </PageContainer>
  );
}
