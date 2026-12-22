'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type WaTemplate, templatePreview, templateValueProblem } from '@/lib/inbox';
import { listTemplates } from './api';
import { Send } from 'lucide-react';

const FIELD = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Props {
  accountId: string;
  busy: boolean;
  error: string | null;
  onSend: (template: WaTemplate, values: Record<string, string>) => void;
}

/** WhatsApp: choose an approved template and fill its values (ADR-013). */
export function TemplatePicker({ accountId, busy, error, onSend }: Props) {
  const [templates, setTemplates] = useState<WaTemplate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setTemplates(null);
    setLoadError(null);
    listTemplates(accountId).then((res) => {
      if (!live) return;
      if (res.error) setLoadError(res.error);
      else setTemplates(res.data ?? []);
    });
    return () => { live = false; };
  }, [accountId, attempt]);

  const chosen = templates?.find((t) => `${t.name}|${t.language}` === key) ?? null;
  const problems = chosen ? chosen.params.map((p) => templateValueProblem(values[p] ?? '')) : [];
  const ready = !!chosen && problems.every((p) => p === null);

  if (loadError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{loadError}</p>
        <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
      </div>
    );
  }
  if (!templates) return <p className="text-sm text-muted-foreground" role="status">Loading templates…</p>;
  if (templates.length === 0) {
    return <p className="text-sm text-muted-foreground">No approved templates with text values. Create one in WhatsApp Manager and wait for Meta to approve it.</p>;
  }

  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor="wa-template" className="mb-1.5 block text-sm font-medium text-foreground">Template</Label>
        <select id="wa-template" className={FIELD} value={key} onChange={(e) => { setKey(e.target.value); setValues({}); }}>
          <option value="">Choose a template</option>
          {templates.map((t) => (
            <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language}{t.category ? `, ${t.category.toLowerCase()}` : ''})</option>
          ))}
        </select>
      </div>
      {chosen && chosen.params.map((p, i) => (
        <div key={p}>
          <Label htmlFor={`wa-value-${p}`} className="mb-1.5 block text-sm font-medium text-foreground">{chosen.named ? p : `Value ${p}`}</Label>
          <Input id={`wa-value-${p}`} value={values[p] ?? ''} maxLength={1024} className="h-10"
            aria-invalid={!!values[p] && !!problems[i]} aria-describedby={problems[i] && values[p] ? `wa-value-${p}-error` : undefined}
            onChange={(e) => setValues((v) => ({ ...v, [p]: e.target.value }))} />
          {values[p] && problems[i] && <p id={`wa-value-${p}-error`} className="mt-1 text-xs text-destructive">{problems[i]}</p>}
        </div>
      ))}
      {chosen && (
        <div className="rounded-lg border border-border bg-muted/60 p-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Preview</p>
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">{templatePreview(chosen, values)}</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button pending={busy} disabled={!ready || busy} onClick={() => chosen && onSend(chosen, values)}>
          <Send className="mr-1.5 h-4 w-4" aria-hidden="true" />{error ? 'Try again' : 'Send template'}
        </Button>
      </div>
    </div>
  );
}
