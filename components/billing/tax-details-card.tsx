'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { GST_STATES, normaliseGstin, stateFromGstin, validateBuyerTax } from '@/lib/gst-states';
import { FileText } from 'lucide-react';

// Radix Select cannot hold an empty value, so "no state" has its own item.
const NO_STATE = '__none__';

/** State and optional GSTIN printed on the buyer's tax invoices. Saved on the user's own profile row. */
export function TaxDetailsCard({ userId }: { userId: string }) {
  const { toast } = useToast();
  const [state, setState] = useState('');
  const [gstin, setGstin] = useState('');
  const [saved, setSaved] = useState({ state: '', gstin: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    supabase.from('users_profile').select('billing_state, billing_gstin').eq('id', userId).maybeSingle()
      .then(({ data }) => {
        if (!live) return;
        const next = { state: (data as any)?.billing_state ?? '', gstin: (data as any)?.billing_gstin ?? '' };
        setState(next.state);
        setGstin(next.gstin);
        setSaved(next);
        setLoading(false);
      });
    return () => { live = false; };
  }, [userId]);

  const onGstinChange = (value: string) => {
    const clean = normaliseGstin(value).slice(0, 15);
    setGstin(clean);
    setError(null);
    const fromCode = clean.length >= 2 ? stateFromGstin(clean) : null;
    if (fromCode) setState(fromCode);
  };

  const dirty = state !== saved.state || gstin !== saved.gstin;

  const save = async () => {
    const result = validateBuyerTax(state, gstin);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    const { error: dbError } = await supabase.from('users_profile')
      .update({ billing_state: result.state, billing_gstin: result.gstin } as any)
      .eq('id', userId);
    setSaving(false);
    if (dbError) {
      toast({ title: 'Could not save billing details', description: dbError.message, variant: 'destructive' });
      return;
    }
    const next = { state: result.state ?? '', gstin: result.gstin ?? '' };
    setState(next.state);
    setGstin(next.gstin);
    setSaved(next);
    toast({ title: 'Billing details saved', description: 'They will appear on your next tax invoice.', variant: 'success' });
  };

  return (
    <Card className="mb-6">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2.5">
          <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />Billing details for invoices
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Your state decides the GST shown on your invoice. Add a GSTIN if you buy for a registered business.
        </p>
      </CardHeader>
      <CardContent>
        <form
          className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => { e.preventDefault(); save(); }}
        >
          <div className="space-y-2">
            <Label htmlFor="billing-state">State or union territory</Label>
            <Select
              value={state}
              onValueChange={(v) => {
                setError(null);
                // Clearing the state also clears the GSTIN, which would set the state again.
                if (v === NO_STATE) { setState(''); setGstin(''); } else setState(v);
              }}
              disabled={loading || saving}
            >
              <SelectTrigger id="billing-state" aria-invalid={!!error}>
                <SelectValue placeholder="Choose your state" />
              </SelectTrigger>
              <SelectContent>
                {state && <SelectItem value={NO_STATE} className="text-muted-foreground">Not set</SelectItem>}
                {GST_STATES.map((s) => (
                  <SelectItem key={s.code} value={s.name}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="billing-gstin">GSTIN <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input
              id="billing-gstin"
              value={gstin}
              onChange={(e) => onGstinChange(e.target.value)}
              placeholder="e.g. 06ABCDE1234F1Z5"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={15}
              disabled={loading || saving}
              aria-invalid={!!error}
              aria-describedby={error ? 'billing-tax-error' : undefined}
              className="font-mono uppercase tracking-wide"
            />
          </div>
          <Button type="submit" className="w-full sm:w-auto" pending={saving} disabled={loading || saving || !dirty}>
            Save
          </Button>
        </form>
        {error && (
          <p id="billing-tax-error" role="alert" className="mt-2 text-sm text-destructive">{error}</p>
        )}
      </CardContent>
    </Card>
  );
}
