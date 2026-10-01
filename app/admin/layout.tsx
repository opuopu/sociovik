'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import Link from 'next/link';
import { Zap, LayoutDashboard, Settings, ArrowLeft, Loader2, ShieldAlert, Activity, Link2, Layers, Users2 } from 'lucide-react';
import { usePathname } from 'next/navigation';

const adminNav = [
  { href: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/workspaces', label: 'Workspaces', icon: Layers },
  { href: '/admin/users', label: 'Users', icon: Users2 },
  { href: '/admin/ai-settings', label: 'AI Settings', icon: Settings },
  { href: '/admin/ai-diagnostics', label: 'Diagnostics', icon: Activity },
  { href: '/admin/integrations', label: 'Integrations', icon: Link2 },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!user) return null;

  // Non-admin users see access denied (also guard when profile hasn't loaded yet)
  if (!loading && !profile?.is_admin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="w-16 h-16 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-8 h-8 text-red-500" />
          </div>
          <h1 className="text-xl font-bold text-gray-900 mb-2">Access Denied</h1>
          <p className="text-gray-500 mb-4">You don&apos;t have admin privileges to access this page.</p>
          <Link href="/dashboard" className="text-blue-600 hover:underline text-sm">
            Return to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Admin top bar */}
      <div className="bg-white border-b border-gray-100 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center h-14 gap-6">
            {/* Logo */}
            <Link href="/" className="flex items-center gap-2 font-bold text-blue-600 flex-shrink-0">
              <div className="w-6 h-6 bg-blue-600 rounded-md flex items-center justify-center">
                <Zap className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="hidden sm:inline text-sm">SocioVik</span>
            </Link>

            <div className="h-4 w-px bg-gray-200" />

            <span className="text-xs font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded-full border border-red-100">Admin</span>

            <div className="h-4 w-px bg-gray-200" />

            {/* Admin nav */}
            <nav className="flex items-center gap-1">
              {adminNav.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <item.icon className="w-3.5 h-3.5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Back to dashboard */}
            <Link
              href="/dashboard"
              className="ml-auto flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-600 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              User Dashboard
            </Link>
          </div>
        </div>
      </div>

      {children}
    </div>
  );
}
