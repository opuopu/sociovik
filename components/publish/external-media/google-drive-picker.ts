import { externalSources, loadScript } from './config';
import type { ImportItem } from './import-client';

/* Minimal shapes of the vendor objects (no extra packages). */
interface PickerDoc { id: string; name: string; mimeType: string }
interface GoogleGlobal {
  accounts: { oauth2: { initTokenClient(c: { client_id: string; scope: string; callback: (r: { access_token?: string; error?: string }) => void; error_callback?: () => void }): { requestAccessToken(): void } } };
  picker: {
    ViewId: { DOCS: string };
    Action: { PICKED: string };
    PickerBuilder: new () => {
      addView(v: unknown): unknown; setOAuthToken(t: string): unknown; setDeveloperKey(k: string): unknown;
      setCallback(cb: (d: { action: string; docs?: PickerDoc[] }) => void): unknown; enableFeature(f: string): unknown; build(): { setVisible(v: boolean): void };
    };
    DocsView: new (id: string) => { setMimeTypes(m: string): unknown };
    Feature: { MULTISELECT_ENABLED: string };
  };
}
declare global { interface Window { google?: GoogleGlobal; gapi?: { load(n: string, o: { callback: () => void; onerror: () => void }): void } } }

export const googleDriveAvailable = () => externalSources.googleDrive;

/** Opens the Drive picker (drive.file scope: only files the person picks). Resolves with the chosen files, or [] when closed. */
export async function pickFromGoogleDrive(): Promise<ImportItem[]> {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY!;
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID!;
  await Promise.all([loadScript('https://apis.google.com/js/api.js'), loadScript('https://accounts.google.com/gsi/client')]);
  await new Promise<void>((ok, fail) => window.gapi!.load('picker', { callback: ok, onerror: () => fail(new Error('Could not load Google Drive.')) }));
  const g = window.google!;
  const token = await new Promise<string>((ok, fail) => {
    g.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => (r.access_token ? ok(r.access_token) : fail(new Error('Google Drive access was not given.'))),
      error_callback: () => fail(new Error('The Google sign-in window was closed.')),
    }).requestAccessToken();
  });
  return new Promise<ImportItem[]>((resolve) => {
    const view = new g.picker.DocsView(g.picker.ViewId.DOCS);
    view.setMimeTypes('image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime');
    const picker = new g.picker.PickerBuilder();
    picker.addView(view); picker.setOAuthToken(token); picker.setDeveloperKey(apiKey);
    picker.enableFeature(g.picker.Feature.MULTISELECT_ENABLED);
    picker.setCallback((d) => {
      if (d.action === g.picker.Action.PICKED) {
        resolve((d.docs ?? []).map((f) => ({
          url: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`,
          name: f.name, source: 'google_drive' as const, bearerToken: token,
        })));
      } else if (d.action === 'cancel') resolve([]);
    });
    (picker as unknown as { build(): { setVisible(v: boolean): void } }).build().setVisible(true);
  });
}
