/**
 * Support chat (tawk.to). Starts the widget, tells it who is signed in, and removes that again.
 * No imports from the app, so it can be tested on its own. Docs: https://developer.tawk.to/jsapi/
 */

export interface ChatConfig { propertyId: string; widgetId: string }

/** Made by our server: `hash` is the signature of `email`. */
export interface ChatIdentity { email: string; hash: string; name?: string }

type Done = (error?: unknown) => void;

export interface TawkApi {
  customStyle?: unknown;
  onLoad?: () => void;
  onChatMaximized?: () => void;
  onChatMinimized?: () => void;
  onChatMessageAgent?: () => void;
  login?: (data: Record<string, string>, done: Done) => void;
  logout?: (done: Done) => void;
  start?: () => void;
  shutdown?: () => void;
  showWidget?: () => void;
  hideWidget?: () => void;
  maximize?: () => void;
  isChatMaximized?: () => boolean;
}

/** What the chat needs from the browser. Replaced by fakes in the tests. */
export interface ChatBrowser {
  /** Creates the global object that the widget script reads. */
  createApi: () => TawkApi;
  loadScript: (src: string) => Promise<void>;
  /** Whose chat is stored in this browser: a user id, 'visitor', or null when unknown. */
  getOwner: () => string | null;
  setOwner: (owner: string | null) => void;
  /** Deletes what the widget stored about the visitor in this browser. */
  clearVisitor: () => void;
}

export interface SupportChatOptions {
  config: ChatConfig | null;
  browser: ChatBrowser;
  /** The signed identity of the signed-in user, or null when it cannot be made. */
  getIdentity: () => Promise<ChatIdentity | null>;
  /** How long to wait for an answer from the widget. */
  timeoutMs?: number;
}

export interface SupportChat {
  /** Shows the chat for this user, or for a visitor who is not signed in (null). */
  enter: (userId: string | null) => Promise<void>;
  /** Hides the chat and removes the visitor's identity. */
  leave: () => Promise<void>;
  /** Small screens: no floating bubble, the page has its own button. */
  setCompact: (compact: boolean) => void;
  open: () => void;
  isReady: () => boolean;
  subscribe: (listener: () => void) => () => void;
  onReply: (listener: () => void) => () => void;
}

/** Null when an id is missing or is not a plain id. Then nothing is loaded. */
export function readChatConfig(propertyId?: string, widgetId?: string): ChatConfig | null {
  const property = propertyId?.trim() ?? '';
  const widget = widgetId?.trim() ?? '';
  const plain = /^[A-Za-z0-9_-]+$/;
  return plain.test(property) && plain.test(widget) ? { propertyId: property, widgetId: widget } : null;
}

/** Noted as the owner of a chat when nobody is signed in. */
const VISITOR = 'visitor';

export const isTawkKey = (name: string) => /^(twk_|tawk)/i.test(name);

/** The bubble floats above the bottom button bar of a page. */
const OFFSET = { position: 'br', xOffset: 20, yOffset: 96 };
/**
 * Large screens: below the dialogs and the menu (z-50). Small screens have no bubble, and the
 * open chat fills the screen, so it goes above the page header.
 */
const customStyle = (compact: boolean) => ({
  zIndex: compact ? 1000 : 45,
  visibility: { desktop: OFFSET, mobile: OFFSET },
});

export function createSupportChat({ config, browser, getIdentity, timeoutMs = 3000 }: SupportChatOptions): SupportChat {
  type Target = { userId: string | null };
  let wanted: Target | null = null;
  let current: Target | null = null;
  let running: Promise<void> | null = null;

  let api: TawkApi | null = null;
  let loaded = false;
  let compact = false;
  /** The signed-in user of our site who is using the widget now, with or without a signed identity. */
  let usedBy: string | null = null;
  /** The widget knows the user through login(), so logout() can remove them. */
  let identified = false;
  /** The widget may still hold this user's chat. Nobody else may see it until the page is loaded again. */
  let heldFor: string | null = null;

  const listeners = new Set<() => void>();
  const replyListeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  const ready = () => loaded && !!current && !!wanted && current.userId === wanted.userId && !isBlocked(current);
  const isBlocked = (target: Target) => heldFor !== null && heldFor !== target.userId;

  /** Calls a widget method that answers through a callback. */
  const ask = (call: (done: Done) => void) =>
    new Promise<'ok' | 'error' | 'timeout'>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), timeoutMs);
      const finish = (result: 'ok' | 'error') => { clearTimeout(timer); resolve(result); };
      try {
        call((error) => finish(error ? 'error' : 'ok'));
      } catch {
        finish('error');
      }
    });

  const attempt = (action: () => void) => { try { action(); } catch { /* the widget is not usable right now */ } };

  function applyVisibility() {
    if (!api || !loaded) return;
    const chat = api;
    attempt(() => {
      if (!ready()) chat.hideWidget?.();
      else if (!compact) chat.showWidget?.();
      else if (!chat.isChatMaximized?.()) chat.hideWidget?.();
    });
  }

  async function load(target: ChatConfig) {
    const chat = browser.createApi();
    api = chat;
    chat.customStyle = customStyle(compact);
    chat.onChatMinimized = applyVisibility;
    chat.onChatMessageAgent = () => {
      if (ready() && compact && !chat.isChatMaximized?.()) replyListeners.forEach((listener) => listener());
    };
    const rendered = new Promise<void>((resolve) => { chat.onLoad = () => resolve(); });
    await browser.loadScript(`https://embed.tawk.to/${target.propertyId}/${target.widgetId}`);
    await rendered;
    loaded = true;
    applyVisibility(); // stays hidden until the visitor is known
  }

  async function connect(target: Target) {
    if (!config || isBlocked(target)) return;

    const identity = target.userId ? await getIdentity().catch(() => null) : null;
    if (!wanted || wanted.userId !== target.userId) return; // left while waiting

    // A browser closed during a chat was never cleaned up. Anything not known to be this person's
    // is deleted, and the owner is noted before loading, whether or not the identity could be made.
    const owner = target.userId ?? VISITOR;
    if (browser.getOwner() !== owner) {
      browser.clearVisitor();
      browser.setOwner(owner);
    }

    if (!loaded) await load(config);
    else attempt(() => api?.start?.());

    usedBy = target.userId;
    const chat = api;
    if (target.userId && identity?.email && identity.hash && chat?.login) {
      // Noted first: without an answer the login may still have worked.
      identified = true;
      // The email is also the user id, so one signature covers both.
      const data: Record<string, string> = { userId: identity.email, email: identity.email, hash: identity.hash };
      if (identity.name) data.name = identity.name;
      const result = await ask((done) => chat.login!(data, done));
      if (result === 'error') identified = false;
    }
  }

  async function disconnect() {
    const chat = api;
    if (!chat || !loaded) return;
    attempt(() => chat.hideWidget?.());
    if (usedBy) {
      // Without an identity there is nothing to log out, so the widget keeps the chat in memory.
      const result = identified && chat.logout ? await ask((done) => chat.logout!(done)) : 'error';
      heldFor = result === 'ok' ? null : usedBy;
      usedBy = null;
      identified = false;
    }
    attempt(() => chat.shutdown?.());
    browser.clearVisitor();
    browser.setOwner(null);
  }

  async function run() {
    await Promise.resolve(); // moving between two pages with chat is leave + enter: no work then
    while ((wanted?.userId !== current?.userId) || (!wanted !== !current)) {
      if (current) {
        await disconnect();
        current = null;
      } else {
        const target = wanted!;
        try {
          await connect(target);
        } catch {
          // Blocked by the browser or offline. Tried again on the next page with chat.
          if (wanted === target) wanted = null;
          continue;
        }
        current = target;
      }
      applyVisibility();
      notify();
    }
    running = null; // in the same step as the last check, so no later call is missed
  }

  function sync(): Promise<void> {
    if (!config) return Promise.resolve();
    running ??= run();
    return running;
  }

  const listen = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => { set.delete(listener); };
  };

  return {
    enter(userId) {
      wanted = { userId };
      return sync();
    },
    leave() {
      wanted = null;
      if (loaded) applyVisibility();
      notify();
      return sync();
    },
    setCompact(next) {
      compact = next;
      applyVisibility();
    },
    open() {
      if (!ready()) return;
      attempt(() => { api?.showWidget?.(); api?.maximize?.(); });
    },
    isReady: ready,
    subscribe: listen(listeners),
    onReply: listen(replyListeners),
  };
}

const OWNER_KEY = 'support-chat-owner';

/** The real browser. Storage can be blocked, so every access may fail. */
export const pageBrowser: ChatBrowser = {
  createApi() {
    const page = window as unknown as { Tawk_API?: TawkApi; Tawk_LoadStart?: Date };
    page.Tawk_API = page.Tawk_API || {};
    page.Tawk_LoadStart = new Date();
    return page.Tawk_API;
  },
  loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.src = src;
      script.charset = 'UTF-8';
      script.setAttribute('crossorigin', '*');
      script.onload = () => resolve();
      script.onerror = () => { script.remove(); reject(new Error('Support chat could not be loaded')); };
      document.head.appendChild(script);
    });
  },
  getOwner() {
    try { return localStorage.getItem(OWNER_KEY); } catch { return null; }
  },
  setOwner(userId) {
    try {
      if (userId) localStorage.setItem(OWNER_KEY, userId);
      else localStorage.removeItem(OWNER_KEY);
    } catch { /* storage is blocked */ }
  },
  clearVisitor() {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      try {
        const store = window[name];
        Object.keys(store).filter(isTawkKey).forEach((key) => store.removeItem(key));
      } catch { /* storage is blocked */ }
    }
    // The widget may set its cookies for the whole domain, so each parent domain is tried too.
    const parts = location.hostname.split('.');
    const domains = ['', ...parts.map((_, i) => `; domain=.${parts.slice(i).join('.')}`)];
    document.cookie.split(';').map((cookie) => cookie.split('=')[0].trim()).filter(isTawkKey).forEach((name) => {
      domains.forEach((domain) => { document.cookie = `${name}=; path=/; max-age=0${domain}`; });
    });
  },
};
