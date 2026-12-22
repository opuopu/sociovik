import { NextResponse, type NextRequest } from 'next/server';
import { countryFromHeaders, isValidCode, referrerHost, safeTarget } from '@/lib/short-links';

export const dynamic = 'force-dynamic';

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link not found</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Montserrat,system-ui,sans-serif;background:#0b1f24;color:#e8f1f2;text-align:center;padding:24px}h1{font-size:1.5rem;margin:0 0 8px}p{margin:0 0 20px;color:#a8bcc0}a{display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600}</style></head><body><main><h1>This link does not exist</h1><p>It may have been deleted, or the address is not complete.</p><a href="/">Go to SocioVik</a></main></body></html>`;

function notFound(): Response {
  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}

/** Counts the click and sends the visitor on. The database returns only the target address. */
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = params.code;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isValidCode(code)) return notFound();
  if (!url || !key) return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });

  let target: string | null = null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/resolve_short_link`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_code: code,
        p_referrer_host: referrerHost(req.headers.get('referer')),
        p_country: countryFromHeaders((n) => req.headers.get(n)),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
    target = safeTarget(await res.json());
  } catch {
    return new Response('Service unavailable', { status: 503, headers: { 'cache-control': 'no-store' } });
  }
  if (!target) return notFound();
  return NextResponse.redirect(target, {
    status: 302,
    headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}
