import { SkeletonStatsRow } from '@/components/ux/skeleton';

export default function AnalyticsLoading() {
  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
      <SkeletonStatsRow count={4} />
      <div className="mt-6 space-y-3">
        <div className="h-64 bg-gray-200 rounded-xl animate-pulse" />
      </div>
    </div>
  );
}
