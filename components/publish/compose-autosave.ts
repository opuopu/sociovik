// Autosave of the unsent composer text in localStorage, one entry per user and workspace.
// Uploaded files are not part of it: only text, hashtags, link, chosen accounts and time.

export interface ComposeSnapshot {
  content: string;
  hashtags: string;
  linkUrl: string;
  accountIds: string[];
  scheduleMode: 'now' | 'schedule' | 'queue' | 'draft';
  scheduledAt: string;
  savedAt: number;
}

export const autosaveKey = (userId: string, workspaceId: string) => `sociovik:compose:${userId}:${workspaceId}`;

/** The composer is mounted with this as its React key, so a change of user or workspace starts it again from nothing. */
export const composerInstanceKey = (userId: string | null | undefined, workspaceId: string | null | undefined) =>
  `${userId ?? 'none'}:${workspaceId ?? 'none'}`;

const MODES = ['now', 'schedule', 'queue', 'draft'];

/** Nothing worth saving when the person has typed nothing. Accounts and time alone are not kept. */
export const isEmptySnapshot = (s: Pick<ComposeSnapshot, 'content' | 'hashtags' | 'linkUrl'>): boolean =>
  !s.content.trim() && !s.hashtags.trim() && !s.linkUrl.trim();

/** Reads a stored value and refuses anything of the wrong shape. */
export function parseSnapshot(raw: string | null): ComposeSnapshot | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    const str = (x: unknown) => (typeof x === 'string' ? x : '');
    const snap: ComposeSnapshot = {
      content: str(v.content), hashtags: str(v.hashtags), linkUrl: str(v.linkUrl),
      accountIds: Array.isArray(v.accountIds) ? v.accountIds.filter((x: unknown): x is string => typeof x === 'string') : [],
      scheduleMode: MODES.includes(v.scheduleMode) ? v.scheduleMode : 'now',
      scheduledAt: str(v.scheduledAt),
      savedAt: typeof v.savedAt === 'number' ? v.savedAt : 0,
    };
    return isEmptySnapshot(snap) ? null : snap;
  } catch {
    return null;
  }
}

export function loadSnapshot(key: string): ComposeSnapshot | null {
  try { return parseSnapshot(window.localStorage.getItem(key)); } catch { return null; }
}

export function saveSnapshot(key: string, snap: ComposeSnapshot): void {
  try {
    if (isEmptySnapshot(snap)) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(snap));
  } catch { /* storage full or blocked: autosave is a convenience only */ }
}

export function clearSnapshot(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}
