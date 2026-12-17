// Accepts only a path on this site. Anything that could resolve to another
// origin ("//host", "/\host", "https://...") returns null.
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/')) return null;
  try {
    const base = 'http://return-path.invalid';
    const url = new URL(raw, base);
    if (url.origin !== base || url.pathname.startsWith('//')) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
