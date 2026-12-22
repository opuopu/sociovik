// Pure helpers for @mentions in post comments. No database or React code.

export interface Mentionable { user_id: string; name: string; mine: boolean }

const QUERY_MAX = 40;

/** The "@text" being typed just before the cursor, or null. It must start the text or follow a space. */
export function mentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > QUERY_MAX || /[\n@]/.test(query)) return null;
  return { start: at, query };
}

/** Teammates whose name matches what was typed. Never the writer. Names that start with the text come first. */
export function matchMentions(people: Mentionable[], query: string, limit = 6): Mentionable[] {
  const q = query.trim().toLowerCase();
  const others = people.filter((p) => !p.mine);
  const starts = others.filter((p) => p.name.toLowerCase().startsWith(q));
  const inside = others.filter((p) => !starts.includes(p) && p.name.toLowerCase().includes(q));
  return [...starts, ...inside].slice(0, limit);
}

/** Puts "@Name " in place of the typed "@text". */
export function applyMention(text: string, start: number, cursor: number, name: string): { text: string; cursor: number } {
  const insert = `@${name} `;
  return { text: text.slice(0, start) + insert + text.slice(cursor), cursor: start + insert.length };
}

function hasMention(text: string, name: string): boolean {
  let from = 0;
  const needle = `@${name}`;
  for (;;) {
    const i = text.indexOf(needle, from);
    if (i < 0) return false;
    const next = text[i + needle.length];
    if ((i === 0 || /\s/.test(text[i - 1])) && (next === undefined || !/[\p{L}\p{N}_]/u.test(next))) return true;
    from = i + 1;
  }
}

/** Ids of the picked teammates whose "@Name" is still in the text. */
export function mentionedIds(text: string, picked: Mentionable[]): string[] {
  const ids = picked.filter((p) => !p.mine && hasMention(text, p.name)).map((p) => p.user_id);
  return Array.from(new Set(ids)).slice(0, 20);
}

/** The comment cut into plain text and "@Name" parts, so names can be shown in bold. */
export function splitMentions(body: string, names: string[]): { text: string; mention: boolean }[] {
  const known = Array.from(new Set(names.filter(Boolean))).sort((a, b) => b.length - a.length);
  const parts: { text: string; mention: boolean }[] = [];
  let plain = '';
  let i = 0;
  while (i < body.length) {
    const name = body[i] === '@' && (i === 0 || /\s/.test(body[i - 1]))
      ? known.find((n) => body.startsWith(n, i + 1) && !/[\p{L}\p{N}_]/u.test(body[i + 1 + n.length] ?? ' '))
      : undefined;
    if (name) {
      if (plain) { parts.push({ text: plain, mention: false }); plain = ''; }
      parts.push({ text: `@${name}`, mention: true });
      i += name.length + 1;
    } else {
      plain += body[i];
      i += 1;
    }
  }
  if (plain) parts.push({ text: plain, mention: false });
  return parts;
}
