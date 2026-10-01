import { SkeletonGrid } from '@/components/ux/skeleton';

export default function MediaLoading() {
  return (
    <div className="p-6 lg:p-8 max-w-7xl">
      <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse mb-6" />
      <SkeletonGrid count={9} />
    </div>
  );
}
