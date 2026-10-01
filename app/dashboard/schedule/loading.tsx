import { SkeletonList } from '@/components/ux/skeleton';

export default function ScheduleLoading() {
  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
      <div className="border border-gray-100 rounded-xl overflow-hidden">
        <SkeletonList count={6} />
      </div>
    </div>
  );
}
