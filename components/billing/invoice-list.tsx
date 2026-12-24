'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { planDisplayName } from '@/lib/pricing';
import { SkeletonList } from '@/components/ux/skeleton';
import { EmptyState, ErrorState } from '@/components/ux/states';
import { LoadingSwap } from '@/components/ux/loading-swap';
import { Download, FileText } from 'lucide-react';

interface InvoiceRow {
  id: string;
  invoice_number: string;
  issued_at: string;
  plan: string;
  billing_cycle: string;
  amount: number;
}

const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }).format(paise / 100);

/** The user's own tax invoices. The database shows a person only their own rows, and the server builds each PDF. */
export function InvoiceList({ userId }: { userId: string }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [downloading, setDownloading] = useState<string | null>(null);

  const load = async () => {
    setState('loading');
    const { data, error } = await supabase
      .from('tax_invoices')
      .select('id, invoice_number, issued_at, plan, billing_cycle, amount')
      .eq('user_id', userId)
      .order('issued_at', { ascending: false })
      .limit(50);
    if (error) return setState('error');
    setRows((data ?? []) as InvoiceRow[]);
    setState('ready');
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const download = async (row: InvoiceRow) => {
    if (downloading) return;
    setDownloading(row.id);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Your session has expired. Please sign in again.');
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/razorpay-payments/invoice-pdf/${row.id}`, {
        headers: { Authorization: `Bearer ${session.access_token}`, Apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
      });
      if (!res.ok || !res.headers.get('content-type')?.includes('application/pdf')) {
        const body: any = await res.json().catch(() => null);
        throw new Error(body?.error ?? 'The invoice could not be downloaded. Please try again.');
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `SocioVik-invoice-${row.invoice_number.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: any) {
      toast({ title: 'Could not download the invoice', description: err.message, variant: 'destructive' });
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2.5">
          <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Invoices
        </CardTitle>
      </CardHeader>
      <CardContent>
        <LoadingSwap loading={state === 'loading'} skeleton={<div role="status" aria-label="Loading invoices"><SkeletonList count={2} /></div>}>
          {state === 'error' ? (
            <div role="alert">
              <ErrorState title="Could not load invoices" message="Check your connection and try again." onRetry={load} />
            </div>
          ) : rows.length === 0 ? (
            <EmptyState icon={FileText} title="No invoices yet" description="A tax invoice appears here after each payment. It is also sent to you by email." />
          ) : (
            <ul className="divide-y">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div>
                    <p className="text-sm font-semibold tabular-nums text-foreground">{row.invoice_number}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {new Date(row.issued_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                      {' · '}{planDisplayName(row.plan)} plan, {row.billing_cycle === 'yearly' ? 'yearly' : 'monthly'}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-right">
                      <span className="block text-sm font-semibold tabular-nums text-foreground">{rupees(row.amount)}</span>
                      <span className="block text-xs text-muted-foreground">GST included</span>
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => download(row)}
                      pending={downloading === row.id}
                      disabled={downloading !== null}
                      aria-label={`Download invoice ${row.invoice_number} as PDF`}
                    >
                      <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />Download PDF
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </LoadingSwap>
      </CardContent>
    </Card>
  );
}
