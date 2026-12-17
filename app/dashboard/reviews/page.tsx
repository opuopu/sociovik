'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import {
  Star, Users, Megaphone, Send, CheckCircle, Clock, Eye,
  MousePointer, TrendingUp, Plus, AlertTriangle, ArrowRight, Sparkles,
} from 'lucide-react';

export default function ReviewsPage() {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [stats, setStats] = useState({ customers: 0, campaigns: 0, sent: 0, reviewed: 0, pending: 0, rate: '0' });
  const [recentCampaigns, setRecentCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!workspace) { setLoading(false); return; }
      const ws = workspace.id;
      const countRequests = (statuses: string[]) =>
        supabase.from('review_requests').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).in('status', statuses);
      const [custRes, campCountRes, campRes, sentRes, reviewedRes, pendingRes] = await Promise.all([
        supabase.from('review_customers').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
        supabase.from('review_campaigns').select('id', { count: 'exact', head: true }).eq('workspace_id', ws),
        supabase.from('review_campaigns').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(5),
        // Failed and bounced messages never count as sent.
        countRequests(['sent', 'delivered', 'opened', 'clicked', 'reviewed']),
        countRequests(['reviewed']),
        countRequests(['pending']),
      ]);
      const err = custRes.error ?? campCountRes.error ?? campRes.error ?? sentRes.error ?? reviewedRes.error ?? pendingRes.error;
      setLoadError(err ? err.message : null);
      const sent = sentRes.count ?? 0;
      const reviewed = reviewedRes.count ?? 0;
      const pending = pendingRes.count ?? 0;
      setStats({
        customers: custRes.count ?? 0,
        campaigns: campCountRes.count ?? 0,
        sent, reviewed, pending,
        rate: sent > 0 ? ((reviewed / sent) * 100).toFixed(1) : '0',
      });
      setRecentCampaigns(campRes.data ?? []);
      setLoading(false);
    };
    load();
  }, [workspace]);

  const STATUS_COLORS: Record<string, string> = {
    active: 'bg-green-50 text-green-700 border-green-200',
    draft: 'bg-gray-100 text-gray-600 border-gray-200',
    paused: 'bg-amber-50 text-amber-700 border-amber-200',
    completed: 'bg-blue-50 text-blue-700 border-blue-200',
    scheduled: 'bg-purple-50 text-purple-700 border-purple-200',
  };

  const KPI_CARDS = [
    { label: 'Customers',    value: stats.customers, icon: Users,        bg: 'bg-blue-50',   color: 'text-blue-600' },
    { label: 'Sent',         value: stats.sent,      icon: Send,         bg: 'bg-indigo-50', color: 'text-indigo-600' },
    { label: 'Reviews',      value: stats.reviewed,  icon: Star,         bg: 'bg-amber-50',  color: 'text-amber-600' },
    { label: 'Pending',      value: stats.pending,   icon: Clock,        bg: 'bg-orange-50', color: 'text-orange-600' },
    { label: 'Review Rate',  value: `${stats.rate}%`, icon: TrendingUp,  bg: 'bg-green-50',  color: 'text-green-600' },
    { label: 'Campaigns',    value: stats.campaigns, icon: Megaphone,    bg: 'bg-purple-50', color: 'text-purple-600' },
  ];

  const QUICK_ACTIONS = [
    { href: '/dashboard/reviews/customers', label: 'Import Customers', icon: Users, color: 'bg-blue-600' },
    { href: '/dashboard/reviews/campaigns', label: 'New Campaign',     icon: Megaphone, color: 'bg-purple-600' },
    { href: '/dashboard/reviews/templates', label: 'Create Template',  icon: Sparkles, color: 'bg-amber-500' },
    { href: '/dashboard/reviews/analytics', label: 'View Analytics',   icon: TrendingUp, color: 'bg-green-600' },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-6xl space-y-7 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-500" />Review Center
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">Manage customers, templates and review campaigns</p>
          {loadError && <p className="text-xs text-red-500 mt-1">Could not load some figures: {loadError}</p>}
        </div>
        <Button className="h-9 bg-blue-600 hover:bg-blue-700 text-white" asChild>
          <Link href="/dashboard/reviews/campaigns"><Plus className="w-4 h-4 mr-1.5" />New Campaign</Link>
        </Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {KPI_CARDS.map((k) => (
          <div key={k.label} className={`${k.bg} rounded-xl p-4 text-center`}>
            <k.icon className={`w-5 h-5 ${k.color} mx-auto mb-1.5`} />
            <p className={`text-xl font-bold ${k.color}`}>{k.value}</p>
            <p className="text-xs text-gray-500">{k.label}</p>
          </div>
        ))}
      </div>

      {/* Quick actions */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {QUICK_ACTIONS.map((a) => (
            <Link key={a.href} href={a.href}
              className="group bg-white border border-gray-100 rounded-xl p-4 hover:shadow-md hover:border-blue-100 transition-all flex flex-col gap-3">
              <div className={`w-10 h-10 ${a.color} rounded-xl flex items-center justify-center group-hover:scale-105 transition-transform`}>
                <a.icon className="w-5 h-5 text-white" />
              </div>
              <p className="text-sm font-semibold text-gray-900">{a.label}</p>
            </Link>
          ))}
        </div>
      </div>

      {/* Recent campaigns */}
      <Card className="border-gray-100 shadow-none">
        <div className="flex items-center justify-between p-4 border-b border-gray-50">
          <h3 className="text-sm font-semibold text-gray-900">Recent Campaigns</h3>
          <Button variant="link" size="sm" className="text-xs text-blue-600 p-0" asChild>
            <Link href="/dashboard/reviews/campaigns">View all <ArrowRight className="w-3 h-3 ml-1" /></Link>
          </Button>
        </div>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-8"><div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : recentCampaigns.length === 0 ? (
            <div className="text-center py-10">
              <Megaphone className="w-10 h-10 text-gray-200 mx-auto mb-2" />
              <p className="text-sm text-gray-400 mb-3">No campaigns yet</p>
              <Button className="bg-blue-600 hover:bg-blue-700 text-white h-9" asChild>
                <Link href="/dashboard/reviews/campaigns">Create First Campaign</Link>
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {recentCampaigns.map((c) => (
                <div key={c.id} className="flex items-center gap-4 px-4 py-3 hover:bg-gray-50 transition-colors">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{c.name}</p>
                    <p className="text-xs text-gray-400 capitalize">{c.channel} · {new Date(c.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
                  </div>
                  <div className="hidden sm:flex gap-6 text-center">
                    {[['Sent', c.sent_count], ['Opened', c.opened_count], ['Reviewed', c.reviewed_count]].map(([l, v]) => (
                      <div key={l}><p className="text-sm font-bold text-gray-900">{v ?? 0}</p><p className="text-[10px] text-gray-400">{l}</p></div>
                    ))}
                  </div>
                  <Badge className={`text-[10px] border capitalize ${STATUS_COLORS[c.status] ?? STATUS_COLORS.draft}`}>{c.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* How it works */}
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-gray-900 mb-4">How Review Automation Works</h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[
            { step: '1', title: 'Import Customers',  desc: 'Upload a CSV or add customers', icon: Users },
            { step: '2', title: 'Create Template',   desc: 'Write WhatsApp/Email/SMS message', icon: Sparkles },
            { step: '3', title: 'Launch Campaign',   desc: 'Create a review request for your customers', icon: Send },
            { step: '4', title: 'Collect Reviews',   desc: 'Track conversions once sending is connected', icon: Star },
          ].map((s) => (
            <div key={s.step} className="flex items-start gap-3">
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">{s.step}</div>
              <div>
                <p className="text-xs font-semibold text-gray-900">{s.title}</p>
                <p className="text-[10px] text-gray-500 mt-0.5">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
