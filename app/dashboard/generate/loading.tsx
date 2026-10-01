import { SkeletonCard } from '@/components/ux/skeleton';

export default function GenerateLoading() {
  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  );
}
