'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Mail, RefreshCw } from 'lucide-react';

type Status = 'new' | 'read' | 'closed';

interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: Status;
  created_at: string;
}

const PAGE_SIZE = 200;

const STATUS_BADGE: Record<Status, string> = {
  new: 'bg-blue-600 text-white',
  read: 'bg-blue-50 text-blue-700',
  closed: 'bg-gray-100 text-gray-600',
};

export default function AdminMessagesPage() {
  const { toast } = useToast();
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | Status>('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const latestRequest = useRef(0);

  const loadMessages = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    let query = supabase
      .from('contact_messages')
      .select('id, name, email, subject, message, status, created_at')
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (statusFilter !== 'all') query = query.eq('status', statusFilter);
    const { data, error } = await query;
    // A newer request (for example another filter) replaces this one.
    if (request !== latestRequest.current) return;
    setLoadError(error ? error.message : null);
    setMessages(error ? [] : ((data ?? []) as ContactMessage[]));
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => { loadMessages(); }, [loadMessages]);

  const changeStatus = async (target: ContactMessage, status: Status) => {
    setSavingId(target.id);
    const { data, error } = await supabase
      .from('contact_messages')
      .update({ status })
      .eq('id', target.id)
      .select('id');
    setSavingId(null);
    // Without access the update matches no rows and returns no error.
    if (error || !data?.length) {
      toast({
        title: 'Could not update message',
        description: error?.message ?? 'The message was not found or you do not have access.',
        variant: 'destructive',
      });
      return;
    }
    loadMessages();
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Mail className="w-6 h-6 text-amber-600" /> Contact Messages
          </h1>
          <p className="text-gray-500 mt-1 text-sm">
            Messages sent from the contact page.
            {messages.length === PAGE_SIZE && ` Showing the newest ${PAGE_SIZE}.`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadMessages} disabled={loading} className="h-9 border-gray-200">
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      <div className="mb-5">
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | Status)}>
          <SelectTrigger aria-label="Filter by status" className="h-9 border-gray-200 w-40 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All messages</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="read">Read</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="border-gray-100 shadow-none">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : loadError ? (
            <div role="alert" className="py-16 px-5 text-center">
              <p className="text-sm font-semibold text-red-700">Could not load messages</p>
              <p className="text-sm text-gray-500 mt-1">{loadError}</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Mail className="w-10 h-10 text-gray-200 mb-3" />
              <p className="text-sm text-gray-500">No messages found.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {messages.map((m) => (
                <div key={m.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 break-words">{m.subject}</p>
                      <p className="text-xs text-gray-500 break-all">
                        {m.name},{' '}
                        <a href={`mailto:${encodeURIComponent(m.email)}`} className="text-blue-600 hover:underline">{m.email}</a>
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-gray-400">
                        {new Date(m.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                      <Badge className={`text-[10px] capitalize ${STATUS_BADGE[m.status]}`}>{m.status}</Badge>
                    </div>
                  </div>
                  <p className="text-sm text-gray-700 mt-3 whitespace-pre-wrap break-words">{m.message}</p>
                  <div className="flex gap-2 mt-3">
                    {m.status !== 'read' && (
                      <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" disabled={savingId !== null} onClick={() => changeStatus(m, 'read')}>
                        {m.status === 'closed' ? 'Reopen' : 'Mark as read'}
                      </Button>
                    )}
                    {m.status !== 'closed' && (
                      <Button variant="outline" size="sm" className="h-8 border-gray-200 text-xs" disabled={savingId !== null} onClick={() => changeStatus(m, 'closed')}>
                        Close
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
