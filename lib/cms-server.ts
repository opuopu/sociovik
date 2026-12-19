/** Public website text edited in Admin > CMS. */
export type CmsContent = Record<string, unknown>;

/**
 * Loads published CMS text on the server, so the page arrives with its final text
 * instead of swapping it after load. Cached for a minute. On any failure the page
 * uses its built-in text.
 */
export async function getCmsContent(slug: string): Promise<CmsContent> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return {};
  try {
    const query = new URLSearchParams({ select: 'content', slug: `eq.${slug}`, is_published: 'eq.true', limit: '1' });
    const res = await fetch(`${url}/rest/v1/cms_pages?${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return {};
    const rows = await res.json();
    const content = Array.isArray(rows) ? rows[0]?.content : null;
    return content && typeof content === 'object' && !Array.isArray(content) ? (content as CmsContent) : {};
  } catch {
    return {};
  }
}
