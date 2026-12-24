/**
 * The support assistant's chat window: what is sent to the server and where the bubble shows.
 * No imports from the app, so it can be tested on its own. The server checks everything again.
 */

export const BOT_MAX_MESSAGES = 10;
export const BOT_MAX_CHARS = 1000;
export const OPEN_BOT_EVENT = 'sociovik:open-assistant';

export interface BotMessage {
  role: 'user' | 'assistant';
  content: string;
}

const cut = (text: string) => Array.from(text).slice(0, BOT_MAX_CHARS).join('');

/** The last turns that fit the server's limits. Starts with a visitor turn and ends with the newest one. */
export function historyFor(messages: BotMessage[]): BotMessage[] {
  const turns = messages
    .map((m) => ({ role: m.role, content: cut(m.content.trim()) }))
    .filter((m) => m.content)
    .slice(-BOT_MAX_MESSAGES);
  while (turns.length && turns[0].role !== 'user') turns.shift();
  return turns;
}

export type BotAnswer = { reply: string } | { error: string };

const FAILED = 'The assistant could not answer. Please try again, or talk to a person.';

/** Asks the server for the next reply. Never throws. */
export async function askBot(
  messages: BotMessage[],
  options: { url: string; anonKey: string; fetch?: typeof fetch; timeoutMs?: number },
): Promise<BotAnswer> {
  const send = options.fetch ?? fetch;
  try {
    const res = await send(options.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: options.anonKey, Authorization: `Bearer ${options.anonKey}` },
      body: JSON.stringify({ messages: historyFor(messages) }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
    const data: unknown = await res.json().catch(() => null);
    const field = (key: string) => {
      const value = data && typeof data === 'object' ? (data as Record<string, unknown>)[key] : null;
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    };
    if (res.ok && field('reply')) return { reply: field('reply')! };
    // Our own function writes plain sentences. Anything else (a gateway page, for example) is not shown.
    return { error: !res.ok && field('error') && field('code') ? field('error')! : FAILED };
  } catch {
    return { error: FAILED };
  }
}

// Pages with one job (signing in, approving a post, the admin area): no bubble there.
const QUIET = ['/login', '/signup', '/forgot-password', '/reset-password', '/oauth', '/approve', '/s', '/invite', '/unsubscribe', '/canva', '/onboarding', '/admin'];
// Pages that load the live chat widget when it is set up.
const LIVE_CHAT = ['/contact', '/dashboard'];

const under = (path: string, roots: string[]) => roots.some((root) => path === root || path.startsWith(`${root}/`));

/** Whether the assistant shows on a page. Where the live chat widget is set up, that one is kept instead. */
export function showBotOn(pathname: string | null, liveChatSetUp: boolean): boolean {
  const path = pathname || '/';
  if (under(path, QUIET)) return false;
  return !(liveChatSetUp && under(path, LIVE_CHAT));
}

export type ReplyPart = { text: string; href?: string };

// Only pages of our own site, by their path. Nothing a reply says can make a link to another site.
const PAGE = /(^|[\s(])(\/(?:dashboard|pricing|contact|billing|help|features|request-demo|refund|signup|settings)(?:\/[a-z0-9-]+)*)(?=$|[\s).,;:!?])/g;

/** Splits a reply into plain text and links to our own pages. */
export function replyParts(text: string): ReplyPart[] {
  const parts: ReplyPart[] = [];
  let at = 0;
  for (const match of Array.from(text.matchAll(PAGE))) {
    const start = match.index! + match[1].length;
    if (start > at) parts.push({ text: text.slice(at, start) });
    parts.push({ text: match[2], href: match[2] });
    at = start + match[2].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
