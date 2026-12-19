'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { SkeletonList } from '@/components/ux/skeleton';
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
  new: 'bg-primary text-primary-foreground',
  read: 'bg-info-soft text-info',
  closed: 'bg-secondary text-muted-foreground',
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
    <PageContainer className="animate-fade-up">
      <PageHeader
        icon={Mail}
        title="Contact Messages"
        description={
          <>
            Messages sent from the contact page.
            {messages.length === PAGE_SIZE && ` Showing the newest ${PAGE_SIZE}.`}
          </>
        }
        actions={
          <Button variant="outline" size="sm" onClick={loadMessages} pending={loading} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" /> Refresh
          </Button>
        }
      />

      <div className="mb-5">
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as 'all' | Status)}>
          <SelectTrigger aria-label="Filter by status" className="h-10 w-44 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All messages</SelectItem>
            <SelectItem value="new">New</SelectItem>
            <SelectItem value="read">Read</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <LoadingSwap loading={loading} skeleton={<div role="status" aria-label="Loading"><SkeletonList /></div>}>
          {loadError ? (
            <div role="alert"><ErrorState title="Could not load messages" message={loadError} onRetry={loadMessages} /></div>
          ) : messages.length === 0 ? (
            <EmptyState icon={Mail} title="No messages found." />
          ) : (
            <div className="divide-y divide-border/70">
              {messages.map((m) => (
                <div key={m.id} className="px-5 py-5 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-base font-semibold text-foreground">{m.subject}</p>
                      <p className="break-all text-xs text-muted-foreground">
                        {m.name},{' '}
                        <a href={`mailto:${encodeURIComponent(m.email)}`} className="text-primary hover:underline">{m.email}</a>
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">
                        {new Date(m.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                      <Badge className={`text-xs capitalize ${STATUS_BADGE[m.status]}`}>{m.status}</Badge>
                    </div>
                  </div>
                  <p className="mt-3 max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{m.message}</p>
                  <div className="mt-3 flex gap-2">
                    {m.status !== 'read' && (
                      <Button variant="outline" size="sm" disabled={savingId !== null} onClick={() => changeStatus(m, 'read')}>
                        {m.status === 'closed' ? 'Reopen' : 'Mark as read'}
                      </Button>
                    )}
                    {m.status !== 'closed' && (
                      <Button variant="outline" size="sm" disabled={savingId !== null} onClick={() => changeStatus(m, 'closed')}>
                        Close
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          </LoadingSwap>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
