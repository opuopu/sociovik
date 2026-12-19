import { SkeletonList } from '@/components/ux/skeleton';

export default function ScheduleLoading() {
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl">
      <div className="h-8 w-48 bg-muted rounded-lg animate-pulse mb-6" />
      <div className="border border-border rounded-xl overflow-hidden">
        <SkeletonList count={6} />
      </div>
    </div>
  );
}
