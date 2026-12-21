import { RouteGuard } from '@/components/route-guard';

export default function LibraryLayout({ children }: { children: React.ReactNode }) {
  return <RouteGuard require="view_library">{children}</RouteGuard>;
}
