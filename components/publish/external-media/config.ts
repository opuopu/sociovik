// A source is shown only when its public key is set. Server secrets are named in the task report.
export const externalSources = {
  unsplash: process.env.NEXT_PUBLIC_UNSPLASH_ENABLED === 'true',
  googleDrive: Boolean(process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID),
  dropbox: Boolean(process.env.NEXT_PUBLIC_DROPBOX_APP_KEY),
  canva: process.env.NEXT_PUBLIC_CANVA_ENABLED === 'true',
};

export const anyExternalSource = () => Object.values(externalSources).some(Boolean);

/** Loads a vendor script from its official address once. */
const loading = new Map<string, Promise<void>>();
export function loadScript(src: string, attrs: Record<string, string> = {}): Promise<void> {
  const known = loading.get(src);
  if (known) return known;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.onload = () => resolve();
    el.onerror = () => { loading.delete(src); el.remove(); reject(new Error('Could not load the picker. Check your connection.')); };
    document.head.appendChild(el);
  });
  loading.set(src, p);
  return p;
}
