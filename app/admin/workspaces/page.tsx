'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  Layers, Search, RefreshCw, Globe, Users, Calendar,
  Building, Clock, Trash2, Eye
} from 'lucide-react';

interface Workspace {
  id: string;
  name: string;
  owner_id: string;
  website: string | null;
  industry: string | null;
  plan: string;
  created_at: string;
  member_count?: number;
  client_count?: number;
}

export default function AdminWorkspacesPage() {
  const { toast } = useToast();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const loadWorkspaces = async () => {
    const { data } = await supabase
      .from('workspaces')
      .select('*')
      .order('created_at', { ascending: false });

    if (!data) { setLoading(false); return; }

    // Enrich with counts
    const enriched = await Promise.all(
      data.map(async (ws: Workspace) => {
        const [membersRes, clientsRes] = await Promise.all([
          supabase.from('workspace_members').select('id', { count: 'exact' }).eq('workspace_id', ws.id),
          supabase.from('clients').select('id', { count: 'exact' }).eq('workspace_id', ws.id),
        ]);
        return { ...ws, member_count: membersRes.count ?? 0, client_count: clientsRes.count ?? 0 };
      })
    );

    setWorkspaces(enriched);
    setLoading(false);
  };

  useEffect(() => { loadWorkspaces(); }, []);

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this workspace? This cannot be undone.')) return;
    // A delete that the access rules block returns no rows and no error.
    const { data, error } = await supabase.from('workspaces').delete().eq('id', id).select('id');
    if (error || !data?.length) {
      toast({
        title: 'Workspace not deleted',
        description: error?.message ?? 'It was already removed, or you are not allowed to delete it.',
        variant: 'destructive',
      });
    } else {
      toast({ title: 'Workspace deleted' });
    }
    loadWorkspaces();
  };

  const filtered = workspaces.filter((ws) =>
    ws.name.toLowerCase().includes(search.toLowerCase()) ||
    (ws.industry ?? '').toLowerCase().includes(search.toLowerCase())
  );

  const planBadge: Record<string, string> = {
    free: 'bg-gray-100 text-gray-600',
    essential: 'bg-blue-50 text-blue-700',
    premium: 'bg-blue-600 text-white',
    ultimate: 'bg-gray-900 text-white',
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Layers className="w-6 h-6 text-amber-600" /> All Workspaces
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{workspaces.length} workspaces on the platform.</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadWorkspaces} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Total', count: workspaces.length, bg: 'bg-blue-50', text: 'text-blue-700' },
          { label: 'Free', count: workspaces.filter((w) => w.plan === 'free').length, bg: 'bg-gray-50', text: 'text-gray-600' },
          { label: 'Essential', count: workspaces.filter((w) => w.plan === 'essential').length, bg: 'bg-blue-50', text: 'text-blue-700' },
          { label: 'Premium+', count: workspaces.filter((w) => ['premium','ultimate'].includes(w.plan)).length, bg: 'bg-indigo-50', text: 'text-indigo-700' },
        ].map((s) => (
          <Card key={s.label} className="border-gray-100 shadow-none">
            <CardContent className={`p-4 ${s.bg} rounded-xl`}>
              <p className={`text-2xl font-bold ${s.text}`}>{s.count}</p>
              <p className={`text-xs ${s.text} opacity-80`}>{s.label} Workspaces</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3 mb-5">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search workspaces..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 border-gray-200 text-sm" />
        </div>
      </div>

      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Layers className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-500">No workspaces found.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {filtered.map((ws) => (
                <div key={ws.id} className="flex items-center gap-4 px-5 py-4 hover:bg-gray-50 transition-colors group">
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                    {ws.name[0].toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{ws.name}</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      {ws.industry && <span className="text-xs text-gray-400">{ws.industry}</span>}
                      {ws.website && (
                        <span className="text-xs text-gray-400 flex items-center gap-0.5">
                          <Globe className="w-3 h-3" />{ws.website}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-center hidden sm:flex">
                    <div>
                      <p className="text-sm font-bold text-gray-900">{ws.member_count}</p>
                      <p className="text-[10px] text-gray-400">Members</p>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-gray-900">{ws.client_count}</p>
                      <p className="text-[10px] text-gray-400">Clients</p>
                    </div>
                  </div>
                  <Badge className={`text-[10px] capitalize ${planBadge[ws.plan] ?? planBadge.free}`}>{ws.plan}</Badge>
                  <span className="text-xs text-gray-400 hidden sm:block">
                    <Clock className="w-3 h-3 inline mr-0.5" />
                    {new Date(ws.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                  <button onClick={() => handleDelete(ws.id)} className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-md opacity-0 group-hover:opacity-100 transition-all">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
