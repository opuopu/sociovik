// Rules and data calls for custom fields, mention groups and post tags (ADR-016). The database makes the real decision.

export const FIELD_VALUE_MAX = 1000;
export const TAG_NAME_MAX = 40;
export const GROUP_NAME_MAX = 100;
export const MAX_TAGS_PER_POST = 10;
export const TAG_COLOURS = ['#2563eb', '#0d9488', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777', '#7c3aed', '#475569'];

/** Who changes fields, groups and tags. Everybody with the publish right may use them. */
export function canManageSetup(role: string | null | undefined, isOwner: boolean): boolean {
  return isOwner || role === 'admin' || role === 'master_admin' || role === 'manager';
}

export function fieldKeyProblem(key: string): string | null {
  if (!key) return 'Enter a key.';
  if (!/^[a-z]/.test(key)) return 'The key must start with a letter.';
  if (!/^[a-z0-9_]+$/.test(key)) return 'Use lower-case letters, numbers and _ only.';
  if (key.length > 40) return 'The key can have 40 characters at most.';
  return null;
}

/** What somebody typed, made into a key: "Phone number" -> "phone_number". */
export function toFieldKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}

export const placeholder = (key: string) => `{{${key}}}`;

export function tagProblem(name: string, colour: string): string | null {
  const n = name.trim();
  if (!n) return 'Enter a name.';
  if (n.length > TAG_NAME_MAX) return `The name can have ${TAG_NAME_MAX} characters at most.`;
  if (!/^#[0-9a-fA-F]{6}$/.test(colour)) return 'Pick a colour.';
  return null;
}

/** Black or white text, whichever reads better on the colour. */
export function textOn(colour: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
  if (!m) return '#ffffff';
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#0f172a' : '#ffffff';
}

export type Handles = Record<string, string[]>;

/** "@a, @b  @c" -> ["@a", "@b", "@c"], no duplicates (case ignored). */
export function parseHandles(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)) {
    if (!seen.has(h.toLowerCase())) { seen.add(h.toLowerCase()); out.push(h); }
  }
  return out;
}

export function handlesProblem(handles: Handles): string | null {
  for (const [network, list] of Object.entries(handles)) {
    if (list.length > 50) return `${network}: 50 handles at most.`;
    if (list.some((h) => h.length > 100)) return `${network}: a handle is longer than 100 characters.`;
  }
  return null;
}

/** Only networks that have handles, so the saved object stays small. */
export function cleanHandles(handles: Handles): Handles {
  const out: Handles = {};
  for (const [k, v] of Object.entries(handles)) if (v.length) out[k] = v;
  return out;
}

/** Handles of a group for the chosen networks (X is stored as "twitter" by older accounts), one text, no duplicates. */
export function mentionText(group: Handles, platforms: string[]): string {
  const alias = (p: string) => (p === 'x' ? 'twitter' : p);
  const wanted = new Set(platforms.map(alias));
  const all: string[] = [];
  for (const [network, list] of Object.entries(group)) if (wanted.has(alias(network))) all.push(...list);
  return parseHandles(all.join(' ')).join(' ');
}
