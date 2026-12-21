import { RouteGuard } from '@/components/route-guard';

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return <RouteGuard require="view_reports">{children}</RouteGuard>;
}
