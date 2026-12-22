import { supabase } from '@/lib/supabase';
import type { ImportItem } from './import-client';

const KEY = 'canva_session';
interface Session { token: string; expires: number }

const b64url = (b: ArrayBuffer | Uint8Array) => btoa(Array.from(new Uint8Array(b), (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('canva-auth', { body });
  if (error || !data || data.error) {
    const res = (error as { context?: Response } | null)?.context;
    const msg = data?.error ?? (res && (await res.json().catch(() => null))?.error) ?? 'Canva is not available right now.';
    throw new Error(String(msg));
  }
  return data as T;
}

function saved(): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
    return s && s.expires > Date.now() + 60_000 ? s.token : null;
  } catch { return null; }
}

/** Connect to Canva in a popup (OAuth with PKCE). The token stays in this tab only. */
export async function connectCanva(): Promise<string> {
  const known = saved();
  if (known) return known;
  const verifier = rand(48);
  const state = rand(24);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const { url } = await call<{ url: string }>({ action: 'start', code_challenge: challenge, state });
  const popup = window.open(url, 'canva-connect', 'width=520,height=720');
  if (!popup) throw new Error('Allow pop-ups for this site, then try again.');
  // The /canva/callback page posts { type: 'canva-code', code, state } back to this window.
  const code = await new Promise<string>((ok, fail) => {
    const done = () => { window.removeEventListener('message', onMsg); clearInterval(timer); };
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'canva-code') return;
      done();
      if (e.data.state !== state || !e.data.code) fail(new Error('Canva sign-in failed. Try again.'));
      else ok(String(e.data.code));
    };
    const timer = setInterval(() => { if (popup.closed) { done(); fail(new Error('The Canva window was closed.')); } }, 500);
    window.addEventListener('message', onMsg);
  });
  const t = await call<{ access_token: string; expires_in: number }>({ action: 'exchange', code, code_verifier: verifier });
  sessionStorage.setItem(KEY, JSON.stringify({ token: t.access_token, expires: Date.now() + t.expires_in * 1000 } satisfies Session));
  return t.access_token;
}

/** Creates a blank design and opens it in Canva. Returns the design id to export later. */
export async function startCanvaDesign(token: string, width = 1080, height = 1080): Promise<string> {
  const d = await call<{ design_id: string; edit_url: string }>({ action: 'create_design', access_token: token, title: 'SocioVik design', width, height });
  window.open(d.edit_url, '_blank', 'noopener');
  return d.design_id;
}

/** Exports the finished design; the links are then copied by media-import. */
export async function exportCanvaDesign(token: string, designId: string, format: 'png' | 'jpg' | 'mp4' = 'png'): Promise<ImportItem[]> {
  const r = await call<{ urls: string[] }>({ action: 'export', access_token: token, design_id: designId, format });
  return r.urls.map((url, i) => ({ url, name: `Canva design ${i + 1}`, source: 'canva' as const }));
}
