'use client';

import { useEffect } from 'react';
import { useWorkspace } from '@/lib/workspace-context';
import { useBranding } from '@/lib/use-branding';
import { useConsent } from '@/components/consent/cookie-consent';
import { isGtmId, themeVars } from '@/lib/branding';

const DEFAULT_NAME = 'SocioVik';

/**
 * Applies the white label settings of the current workspace to the page: colours, favicon, title and the
 * Tag Manager script. Renders nothing. With no settings the default theme stays untouched.
 */
export function BrandingApplier() {
  const { workspace } = useWorkspace();
  const { branding } = useBranding(workspace?.id);

  const vars = themeVars(branding);
  const varsKey = JSON.stringify(vars);
  useEffect(() => {
    const root = document.documentElement;
    const entries = Object.entries(JSON.parse(varsKey) as Record<string, string>);
    entries.forEach(([k, v]) => root.style.setProperty(k, v, 'important'));
    return () => entries.forEach(([k]) => root.style.removeProperty(k));
  }, [varsKey]);

  const favicon = branding?.favicon_url ?? null;
  useEffect(() => {
    if (!favicon) return;
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = favicon;
    link.setAttribute('data-branding', 'favicon');
    document.head.appendChild(link);
    return () => link.remove();
  }, [favicon]);

  const brandName = branding?.brand_name?.trim() || null;
  useEffect(() => {
    if (!brandName) return;
    const apply = () => {
      if (document.title.includes(DEFAULT_NAME)) document.title = document.title.split(DEFAULT_NAME).join(brandName);
    };
    apply();
    const titleEl = document.querySelector('title');
    if (!titleEl) return;
    const observer = new MutationObserver(apply);
    observer.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [brandName]);

  const analytics = useConsent()?.analytics === true;
  const gtm = analytics && branding?.gtm_id && isGtmId(branding.gtm_id) ? branding.gtm_id : null;
  useEffect(() => {
    if (!gtm) return;
    const w = window as unknown as { dataLayer?: unknown[] };
    w.dataLayer = w.dataLayer ?? [];
    w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`;
    script.setAttribute('data-branding', 'gtm');
    document.head.appendChild(script);
    return () => script.remove();
  }, [gtm]);

  return null;
}
