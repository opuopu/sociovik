import { PageContainer } from '@/components/ux/page-container';
import { SkeletonList } from '@/components/ux/skeleton';

export default function ScheduleLoading() {
  return (
    <PageContainer>
      <div className="h-8 w-48 bg-muted rounded-lg animate-pulse mb-6" />
      <div className="border border-border rounded-xl overflow-hidden">
        <SkeletonList count={6} />
      </div>
    </PageContainer>
  );
}
