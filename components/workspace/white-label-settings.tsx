'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Save, Trash2, Upload, AlertTriangle, Info } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/hooks/use-toast';
import { useBranding } from '@/lib/use-branding';
import {
  BRANDING_BUCKET, BRANDING_EVENT, DEFAULT_COLORS, EMPTY_FORM, IMAGE_HEAD_BYTES, IMAGE_RULES, brandingPath, checkImage,
  colorWarning, dnsRecords, domainStatusFor, normalizeDomain, normalizeHex, statusLabel, type ColorKind, toRow, validateForm,
  type Branding, type BrandingForm, type ImageKind,
} from '@/lib/branding';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented, segmentItem } from '@/components/ux/segmented';
import { Spinner } from '@/components/ux/spinner';
import { BrandingPreview, type PreviewMode } from '@/components/workspace/branding-preview';

type Section = 'branding' | 'domain' | 'integrations';
const LABEL = 'mb-1.5 block text-sm font-medium text-foreground';
const HELP = 'mt-1.5 text-xs text-muted-foreground';
const ERROR = 'mt-1.5 text-xs text-destructive';

function formFrom(row: Branding | null): BrandingForm {
  if (!row) return EMPTY_FORM;
  const { workspace_id: _w, domain_status: _d, ...rest } = row;
  return rest;
}

function ColorField({ id, kind, label, value, fallback, disabled, error, onChange }: {
  id: string; kind: ColorKind; label: string; value: string | null; fallback: string; disabled: boolean; error?: string; onChange: (v: string | null) => void;
}) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);
  const [badText, setBadText] = useState(false);
  const warning = colorWarning(kind, label, value);
  const shownError = error ?? (badText ? 'Use a hex colour such as #1d5fc4.' : undefined);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="color" aria-label={`${label} picker`} value={normalizeHex(value) ?? fallback} disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-10 flex-shrink-0 cursor-pointer rounded-lg border border-input bg-background p-1 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <Input
          id={id} value={text} disabled={disabled} placeholder={fallback} maxLength={7} aria-invalid={!!shownError}
          onChange={(e) => {
            setText(e.target.value);
            setBadText(false);
            const hex = normalizeHex(e.target.value);
            if (hex) onChange(hex); else if (e.target.value.trim() === '') onChange(null);
          }}
          onBlur={() => { if (text.trim() !== '' && !normalizeHex(text)) setBadText(true); else setText(value ?? ''); }}
          className="font-mono"
        />
        {value && !disabled && (
          <Button type="button" variant="outline" onClick={() => onChange(null)} aria-label={`Reset ${label}`}>Reset</Button>
        )}
      </div>
      {shownError && <p className={ERROR}>{shownError}</p>}
      {!value && !shownError && <p className={HELP}>Using our default colour.</p>}
      {warning && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-warning" role="status">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />{warning}
        </p>
      )}
    </div>
  );
}

function ImageField({ kind, workspaceId, value, disabled, onChange }: {
  kind: ImageKind; workspaceId: string; value: string | null; disabled: boolean; onChange: (url: string | null) => void;
}) {
  const rule = IMAGE_RULES[kind];
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `wl-${kind}`;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const head = new Uint8Array(await file.slice(0, IMAGE_HEAD_BYTES).arrayBuffer());
    const check = checkImage(kind, file.size, head);
    if (!check.ok) { setError(check.error); if (inputRef.current) inputRef.current.value = ''; return; }
    setBusy(true);
    const path = brandingPath(workspaceId, kind, crypto.randomUUID(), check.ext);
    // The stored type is the detected one, never the one the browser claimed.
    const { error: upErr } = await supabase.storage.from(BRANDING_BUCKET)
      .upload(path, file.slice(0, file.size, check.mime), { contentType: check.mime, upsert: false });
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
    if (upErr) {
      setError(/bucket not found/i.test(upErr.message) ? 'Uploads are not set up on the server yet.'
        : /row-level security|unauthorized/i.test(upErr.message) ? 'Only the owner and admins can upload.' : upErr.message);
      return;
    }
    onChange(supabase.storage.from(BRANDING_BUCKET).getPublicUrl(path).data.publicUrl);
  };

  return (
    <div>
      <label htmlFor={id} className={LABEL}>{rule.label}</label>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value ? <img src={value} alt={`${rule.label} preview`} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">None</span>}
        </div>
        <input
          id={id} ref={inputRef} type="file" className="sr-only" disabled={disabled || busy}
          accept={rule.mimes.join(',') + (kind === 'favicon' ? ',.ico' : '')}
          onChange={(e) => pick(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" disabled={disabled} pending={busy} onClick={() => inputRef.current?.click()}>
          <Upload className="mr-2 h-4 w-4" aria-hidden="true" />{value ? 'Replace' : 'Upload'}
        </Button>
        {value && !disabled && (
          <Button type="button" variant="outline" onClick={() => onChange(null)}>
            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />Remove
          </Button>
        )}
      </div>
      <p className={HELP}>{rule.hint}</p>
      {error && <p className={ERROR} role="alert">{error}</p>}
    </div>
  );
}

function TextField({ id, label, value, placeholder, help, error, disabled, type, onChange, onBlur }: {
  id: string; label: string; value: string | null; placeholder?: string; help?: string; error?: string; disabled: boolean; type?: string;
  onChange: (v: string | null) => void; onBlur?: () => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <Input id={id} type={type} inputMode={type === 'email' ? 'email' : undefined} onBlur={onBlur} value={value ?? ''} placeholder={placeholder} disabled={disabled} aria-invalid={!!error}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} />
      {error ? <p className={ERROR}>{error}</p> : help ? <p className={HELP}>{help}</p> : null}
    </div>
  );
}

export function WhiteLabelSettings({ workspaceId, workspaceName, canEdit }: { workspaceId: string; workspaceName: string; canEdit: boolean }) {
  const { toast } = useToast();
  const { branding, loading, error: loadError, reload } = useBranding(workspaceId);
  const [section, setSection] = useState<Section>('branding');
  const [mode, setMode] = useState<PreviewMode>('dashboard');
  const [form, setForm] = useState<BrandingForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const touch = (k: keyof BrandingForm) => () => setTouched((t) => ({ ...t, [k]: true }));

  useEffect(() => { setForm(formFrom(branding)); setTouched({}); }, [branding]);

  const set = <K extends keyof BrandingForm>(key: K, value: BrandingForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const errors = useMemo(() => validateForm(form), [form]);
  const err = (k: keyof BrandingForm) => (showErrors || touched[k] ? errors[k] : undefined);
  const dirty = JSON.stringify(toRowSafe(form)) !== JSON.stringify(toRowSafe(formFrom(branding)));
  const records = dnsRecords(form.custom_domain, form.sender_email);
  const domainSaved = !!branding?.custom_domain && branding.custom_domain === normalizeDomain(form.custom_domain);

  const save = async () => {
    setShowErrors(true);
    if (Object.keys(errors).length) {
      toast({ title: 'Check the highlighted fields', description: 'Some values are not valid yet.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const row = toRow(form);
    const query = branding
      ? supabase.from('workspace_branding').update(row).eq('workspace_id', workspaceId)
      : supabase.from('workspace_branding').insert({ workspace_id: workspaceId, ...row });
    const { data, error } = await query.select('*').maybeSingle();
    setSaving(false);
    if (error || !data) {
      toast({ title: 'Could not save changes', description: error?.message ?? 'Only the owner and admins can change white label settings.', variant: 'destructive' });
      return;
    }
    window.dispatchEvent(new CustomEvent(BRANDING_EVENT, { detail: data }));
    setSaved(true);
    setShowErrors(false);
    setTouched({});
    await reload();
    setTimeout(() => setSaved(false), 2500);
  };

  if (loading && !branding) return <div className="flex justify-center p-12"><Spinner label="Loading white label settings" /></div>;

  const off = !canEdit;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (canEdit && !saving) void save(); }} className="space-y-6">
      {loadError && <p className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive" role="alert">{loadError}</p>}
      {off && <p className="flex items-center gap-2 rounded-lg bg-info-soft p-3 text-sm text-info"><Info className="h-4 w-4 flex-shrink-0" aria-hidden="true" />Only the owner and admins can change these settings.</p>}

      <Segmented label="White label section">
        {([['branding', 'Branding'], ['domain', 'Domain & email'], ['integrations', 'Integrations']] as [Section, string][]).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)} className={segmentItem(section === id)}>{label}</button>
        ))}
      </Segmented>

      {section === 'branding' && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <Card>
            <CardHeader className="pb-4"><CardTitle>Branding</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <TextField id="wl-name" label="Brand name" value={form.brand_name} disabled={off} placeholder={workspaceName}
                help="Shown in the page title and the sidebar." error={err('brand_name')} onChange={(v) => set('brand_name', v)} onBlur={touch('brand_name')} />
              <div className="grid gap-5 sm:grid-cols-2">
                <ColorField id="wl-primary" kind="primary" label="Primary colour" value={form.primary_color} fallback={DEFAULT_COLORS.primary} disabled={off} error={err('primary_color')} onChange={(v) => set('primary_color', v)} />
                <ColorField id="wl-secondary" kind="secondary" label="Secondary colour" value={form.secondary_color} fallback={DEFAULT_COLORS.secondary} disabled={off} error={err('secondary_color')} onChange={(v) => set('secondary_color', v)} />
                <ColorField id="wl-sidebar" kind="sidebar" label="Sidebar colour" value={form.sidebar_color} fallback={DEFAULT_COLORS.sidebar} disabled={off} error={err('sidebar_color')} onChange={(v) => set('sidebar_color', v)} />
                <ColorField id="wl-loginbg" kind="login" label="Login background colour" value={form.login_bg_color} fallback={DEFAULT_COLORS.loginBg} disabled={off} error={err('login_bg_color')} onChange={(v) => set('login_bg_color', v)} />
              </div>
              <div className="grid gap-5 border-t border-border/70 pt-5 sm:grid-cols-2">
                <ImageField kind="logo" workspaceId={workspaceId} value={form.logo_url} disabled={off} onChange={(v) => set('logo_url', v)} />
                <ImageField kind="favicon" workspaceId={workspaceId} value={form.favicon_url} disabled={off} onChange={(v) => set('favicon_url', v)} />
                <ImageField kind="login" workspaceId={workspaceId} value={form.login_image_url} disabled={off} onChange={(v) => set('login_image_url', v)} />
              </div>
            </CardContent>
          </Card>
          <Card className="self-start">
            <CardHeader className="pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle>Preview</CardTitle>
                <Segmented label="Preview page">
                  <button type="button" aria-pressed={mode === 'dashboard'} onClick={() => setMode('dashboard')} className={segmentItem(mode === 'dashboard')}>Dashboard</button>
                  <button type="button" aria-pressed={mode === 'login'} onClick={() => setMode('login')} className={segmentItem(mode === 'login')}>Login page</button>
                </Segmented>
              </div>
            </CardHeader>
            <CardContent>
              <BrandingPreview form={form} mode={mode} workspaceName={workspaceName} />
              <p className={HELP}>Updates as you type. Nothing changes for your team until you save.</p>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'domain' && (
        <Card>
          <CardHeader className="pb-4"><CardTitle>Domain & email</CardTitle></CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField id="wl-domain" label="Custom domain" value={form.custom_domain} disabled={off} placeholder="app.yourbrand.com"
                help="Use a subdomain you own." error={err('custom_domain')} onChange={(v) => set('custom_domain', v)} onBlur={touch('custom_domain')} />
              <TextField id="wl-sender" type="text" label="Sender email" value={form.sender_email} disabled={off} placeholder="hello@yourbrand.com"
                help="Emails to your team and clients come from this address." error={err('sender_email')} onChange={(v) => set('sender_email', v)} onBlur={touch('sender_email')} />
              <TextField id="wl-privacy" label="Privacy policy link" value={form.privacy_url} disabled={off} placeholder="https://yourbrand.com/privacy" error={err('privacy_url')} onChange={(v) => set('privacy_url', v)} onBlur={touch('privacy_url')} />
              <TextField id="wl-terms" label="Terms link" value={form.terms_url} disabled={off} placeholder="https://yourbrand.com/terms" error={err('terms_url')} onChange={(v) => set('terms_url', v)} onBlur={touch('terms_url')} />
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-4">
              <p className="text-sm font-medium text-foreground">Domain status</p>
              <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${domainStatusFor(branding, form.custom_domain) === 'verified' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                {statusLabel(domainStatusFor(branding, form.custom_domain))}
              </span>
              <p className="text-xs text-muted-foreground">Saved as pending. We check the DNS records after you add them.</p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-foreground">How to connect your domain</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>Enter your domain and sender email above, then save.</li>
                <li>Open the DNS settings at the company where you bought the domain.</li>
                <li>Add the records listed below, exactly as shown.</li>
                <li>Wait up to 48 hours for DNS to update. The status stays &quot;Not verified&quot; until the records are checked.</li>
              </ol>
              {records.length > 0 ? (
                <>
                {!domainSaved && <p className="mt-4 text-xs font-medium text-muted-foreground">Add these records after saving</p>}
                <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[32rem] text-left text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Value</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {records.map((r) => (
                        <tr key={r.type + r.name}>
                          <td className="px-3 py-2 font-semibold">{r.type}</td>
                          <td className="px-3 py-2 font-mono text-xs">{r.name}</td>
                          <td className="px-3 py-2 font-mono text-xs break-all">{r.value}<span className="block font-sans text-muted-foreground">{r.note}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              ) : <p className={HELP}>Enter a domain or sender email to see the records you need.</p>}
            </div>
          </CardContent>
        </Card>
      )}

      {section === 'integrations' && (
        <Card>
          <CardHeader className="pb-4"><CardTitle>Integrations</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="max-w-md">
              <TextField id="wl-gtm" label="Google Tag Manager container id" value={form.gtm_id} disabled={off} placeholder="GTM-XXXXXXX"
                help="Found in Tag Manager next to your container name. It loads only for your workspace members." error={err('gtm_id')} onChange={(v) => set('gtm_id', v)} onBlur={touch('gtm_id')} />
            </div>
          </CardContent>
        </Card>
      )}

      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          {dirty && !saving && <p className="text-xs text-muted-foreground">You have unsaved changes.</p>}
          <Button type="button" className="w-full sm:w-auto sm:min-w-[10rem]" pending={saving} disabled={saving || (!dirty && !saved)} onClick={save}>
            {saved ? <><Check className="mr-2 h-4 w-4 animate-pop" />Saved</> : <><Save className="mr-2 h-4 w-4" />Save changes</>}
          </Button>
        </div>
      )}
    </form>
  );
}

// Comparison form that ignores invalid text, so typing a half colour does not break the dirty check.
function toRowSafe(f: BrandingForm): BrandingForm {
  return toRow(f);
}
