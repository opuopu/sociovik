/** Calls a server function that works without signing in. Errors come back as text for the visitor. */
export async function publicCall<T>(path: string, body: unknown, signal?: AbortSignal): Promise<Partial<T> & { error?: string }> {
  try {
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Apikey: key },
      body: JSON.stringify(body),
      signal,
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json && typeof json === 'object') return json;
    return { error: typeof json?.error === 'string' ? json.error : 'Something went wrong. Please try again.' } as Partial<T> & { error: string };
  } catch {
    return { error: 'No connection. Please check your internet and try again.' } as Partial<T> & { error: string };
  }
}
