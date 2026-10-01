'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '@/lib/workspace-context';
import type { Permission } from '@/lib/workspace-context';
import { Loader2 } from 'lucide-react';

interface RouteGuardProps {
  children: React.ReactNode;
  require: Permission;
  redirectTo?: string;
}

export function RouteGuard({ children, require, redirectTo = '/dashboard' }: RouteGuardProps) {
  const { canDo, loading } = useWorkspace();
  const router = useRouter();
  const allowed = canDo(require);

  useEffect(() => {
    if (!loading && !allowed) {
      router.replace(redirectTo);
    }
  }, [loading, allowed, redirectTo, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!allowed) return null;

  return <>{children}</>;
}
