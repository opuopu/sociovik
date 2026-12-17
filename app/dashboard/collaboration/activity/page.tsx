'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useWorkspace } from '@/lib/workspace-context';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { toCsv } from '@/lib/real-analytics';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Activity, Search, Filter, RefreshCw, MessageSquare, CheckSquare, Plus, FileText, User, Download } from 'lucide-react';

const ACTION_CONFIG: Record<string, { label: string; color: string; bg: string; icon: any }> = {
  commented:         { label: 'Commented',          color: 'text-blue-700',   bg: 'bg-blue-100',   icon: MessageSquare },
  approved:          { label: 'Approved',           color: 'text-green-700',  bg: 'bg-green-100',  icon: CheckSquare },
  rejected:          { label: 'Rejected',           color: 'text-red-700',    bg: 'bg-red-100',    icon: CheckSquare },
  changes_requested: { label: 'Changes Requested',  color: 'text-amber-700',  bg: 'bg-amber-100',  icon: MessageSquare },
  assigned:          { label: 'Assigned',           color: 'text-purple-700', bg: 'bg-purple-100', icon: User },
  created:           { label: 'Created',            color: 'text-gray-700',   bg: 'bg-gray-100',   icon: Plus },
  updated:           { label: 'Updated',            color: 'text-gray-700',   bg: 'bg-gray-100',   icon: FileText },
  completed:         { label: 'Completed',          color: 'text-green-700',  bg: 'bg-green-100',  icon: CheckSquare },
  deleted:           { label: 'Deleted',            color: 'text-red-700',    bg: 'bg-red-100',    icon: FileText },
};

export default function ActivityLogPage() {
  const { workspace } = useWorkspace();
  const [activity, setActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterAction, setFilterAction] = useState('all');
  const [filterEntity, setFilterEntity] = useState('all');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const PAGE = 30;

  const load = async (reset = false) => {
    if (!workspace) return;
    if (reset) setLoading(true);
    const from = reset ? 0 : page * PAGE;
    const { data, error, count } = await supabase.from('collab_activity').select('*', { count: 'exact' }).eq('workspace_id', workspace.id).order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    setLoadError(error ? error.message : null);
    if (count !== null) setTotal(count);
    if (reset) setActivity(data ?? []);
    else setActivity(prev => [...prev, ...(data ?? [])]);
    setPage(reset ? 1 : page + 1);
    setLoading(false);
  };

  useEffect(() => { load(true); }, [workspace]);

  const handleExport = () => {
    const csv = toCsv([
      ['action', 'entity_type', 'entity_title', 'created_at'],
      ...filtered.map(a => [a.action, a.entity_type, a.entity_title, a.created_at]),
    ]);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'activity-log.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = activity.filter(a => {
    if (filterAction !== 'all' && a.action !== filterAction) return false;
    if (filterEntity !== 'all' && a.entity_type !== filterEntity) return false;
    if (search && !(a.entity_title ?? '').toLowerCase().includes(search.toLowerCase()) && !(a.action ?? '').toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const grouped = filtered.reduce((acc, a) => {
    const date = new Date(a.created_at).toDateString();
    if (!acc[date]) acc[date] = [];
    acc[date].push(a);
    return acc;
  }, {} as Record<string, any[]>);

  return (
    <div className="p-6 lg:p-8 max-w-4xl space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Audit Log</h1>
          <p className="text-xs text-gray-500 mt-0.5">{total ?? activity.length} events recorded{activity.length < (total ?? 0) ? ` · ${activity.length} loaded` : ''}</p>
          {loadError && <p className="text-xs text-red-500 mt-1">Could not load activity: {loadError}</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-9 border-gray-200 text-xs" onClick={handleExport}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" className="h-9 border-gray-200 text-xs" onClick={() => load(true)}>
            <RefreshCw className="w-4 h-4 mr-1.5" />Refresh
          </Button>
        </div>
      </div>

      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search activity…" className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
        <Select value={filterAction} onValueChange={setFilterAction}>
          <SelectTrigger className="h-9 w-36 border-gray-200 text-sm"><SelectValue placeholder="All actions" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            {Object.entries(ACTION_CONFIG).map(([v, c]) => <SelectItem key={v} value={v}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filterEntity} onValueChange={setFilterEntity}>
          <SelectTrigger className="h-9 w-36 border-gray-200 text-sm"><SelectValue placeholder="All types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {['post','draft','task','approval','campaign','asset','comment'].map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <Activity className="w-12 h-12 text-gray-200 mb-3" />
          <p className="text-sm text-gray-400">No activity recorded yet</p>
          <p className="text-xs text-gray-300 mt-1">Actions across the workspace will appear here</p>
        </div>
      ) : (
        <div className="space-y-5">
          {(Object.entries(grouped) as [string, any[]][]).map(([dateStr, events]) => (
            <div key={dateStr}>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
                {dateStr === new Date().toDateString() ? 'Today' : dateStr === new Date(Date.now() - 86400000).toDateString() ? 'Yesterday' : dateStr}
              </p>
              <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden divide-y divide-gray-50">
                {events.map((a: any) => {
                  const cfg = ACTION_CONFIG[a.action] ?? ACTION_CONFIG.updated;
                  const AIcon = cfg.icon;
                  return (
                    <div key={a.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors">
                      <div className={`w-7 h-7 ${cfg.bg} rounded-lg flex items-center justify-center flex-shrink-0`}>
                        <AIcon className={`w-3.5 h-3.5 ${cfg.color}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-800">
                          <span className={`font-semibold ${cfg.color}`}>{cfg.label}</span>
                          {a.entity_title && <> — <span className="font-medium text-gray-900">{a.entity_title}</span></>}
                          {a.entity_type && <span className="text-gray-400 capitalize"> ({a.entity_type})</span>}
                        </p>
                      </div>
                      <span className="text-[10px] text-gray-400 flex-shrink-0">
                        {new Date(a.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {activity.length < (total ?? 0) && (
            <Button variant="outline" className="w-full h-9 border-gray-200 text-sm" onClick={() => load(false)}>Load More</Button>
          )}
        </div>
      )}
    </div>
  );
}
