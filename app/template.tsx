import { RouteProgress } from '@/components/ux/route-progress';

/** Adds the route progress bar. It has no wrapper element, so layouts and page heights stay as they are. */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <>
      <RouteProgress />
      {children}
    </>
  );
}
