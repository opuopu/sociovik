'use client';

import { LayoutDashboard, CalendarDays, BarChart3, Inbox } from 'lucide-react';
import { DEFAULT_COLORS, normalizeHex, themeVars, type BrandingForm } from '@/lib/branding';
import { cn } from '@/lib/utils';

export type PreviewMode = 'dashboard' | 'login';

function BrandMark({ form, fallback, className }: { form: BrandingForm; fallback: string; className?: string }) {
  const name = form.brand_name?.trim() || fallback;
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      {form.logo_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={form.logo_url} alt="" className="h-6 w-auto max-w-[7rem] object-contain" />
        : <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-primary text-[10px] font-bold text-primary-foreground">{name.slice(0, 2).toUpperCase()}</span>}
      <span className="truncate text-xs font-semibold">{name}</span>
    </span>
  );
}

/** A small copy of the dashboard or login page, drawn with our own classes and the chosen colours. */
export function BrandingPreview({ form, mode, workspaceName }: { form: BrandingForm; mode: PreviewMode; workspaceName: string }) {
  const vars = themeVars(form) as React.CSSProperties;
  const loginBg = normalizeHex(form.login_bg_color) ?? DEFAULT_COLORS.loginBg;

  if (mode === 'login') {
    return (
      <div style={vars} className="grid min-h-[18rem] overflow-hidden rounded-lg border border-border bg-background text-foreground sm:grid-cols-2" aria-label="Login page preview" role="img">
        <div className="flex flex-col justify-center gap-3 p-5">
          <BrandMark form={form} fallback={workspaceName} />
          <p className="text-sm font-semibold">Log in</p>
          <div className="h-8 rounded-md border border-input bg-background" />
          <div className="h-8 rounded-md border border-input bg-background" />
          <div className="flex h-8 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">Log in</div>
          <p className="text-[11px] text-muted-foreground">
            {form.privacy_url ? 'Privacy' : ''}{form.privacy_url && form.terms_url ? ' · ' : ''}{form.terms_url ? 'Terms' : ''}
          </p>
        </div>
        <div
          className="hidden min-h-[10rem] bg-cover bg-center sm:block"
          style={{ backgroundColor: loginBg, backgroundImage: form.login_image_url ? `url("${form.login_image_url}")` : undefined }}
        />
      </div>
    );
  }

  const nav = [
    { icon: LayoutDashboard, label: 'Dashboard', active: true },
    { icon: CalendarDays, label: 'Calendar' },
    { icon: Inbox, label: 'Inbox' },
    { icon: BarChart3, label: 'Analytics' },
  ];
  return (
    <div style={vars} className="flex min-h-[18rem] overflow-hidden rounded-lg border border-border bg-muted text-foreground" aria-label="Dashboard preview" role="img">
      <div className="w-36 flex-shrink-0 space-y-1 bg-sidebar p-3 text-sidebar-foreground">
        <BrandMark form={form} fallback={workspaceName} className="mb-3 text-sidebar-foreground" />
        {nav.map((n) => (
          <div key={n.label} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px] font-medium', n.active ? 'bg-sidebar-accent text-sidebar-foreground' : 'text-sidebar-muted')}>
            <n.icon className="h-3.5 w-3.5" aria-hidden="true" />{n.label}
          </div>
        ))}
      </div>
      <div className="min-w-0 flex-1 space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold">Dashboard</p>
          <span className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">Create post</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {['Scheduled', 'Published'].map((l) => (
            <div key={l} className="rounded-md border border-border bg-background p-2.5">
              <p className="text-[11px] text-muted-foreground">{l}</p>
              <div className="mt-1 h-3 w-8 rounded bg-border" />
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 rounded-md bg-accent px-2.5 py-2 text-[11px] font-medium text-accent-foreground">
          Selected item colour
        </div>
      </div>
    </div>
  );
}
