// @ts-nocheck -- runs under Deno: deno test lib/support-chat_test.ts
import assert from 'node:assert/strict';
import { createSupportChat, isTawkKey, readChatConfig } from './support-chat.ts';

const ann = { email: 'ann@example.com', hash: 'signed', name: 'Ann' };

function setup({ identity = async () => ann, config = { propertyId: 'p1', widgetId: 'w1' }, logout = (done) => done(), login = (_d, done) => done(), owner = null, loadScript } = {}) {
  const log = [];
  const state = { owner, visible: true, maximized: false, compact: false };
  const api = {
    login: (data, done) => { log.push(['login', data]); login(data, done); },
    logout: (done) => { log.push(['logout']); logout(done); },
    start: () => log.push(['start']),
    shutdown: () => log.push(['shutdown']),
    showWidget: () => { state.visible = true; },
    hideWidget: () => { state.visible = false; },
    maximize: () => { state.maximized = true; },
    isChatMaximized: () => state.maximized,
  };
  const browser = {
    createApi: () => api,
    loadScript: loadScript ?? (async (src) => { log.push(['load', src]); setTimeout(() => api.onLoad(), 0); }),
    getOwner: () => state.owner,
    setOwner: (id) => { state.owner = id; },
    clearVisitor: () => log.push(['clear']),
  };
  const chat = createSupportChat({ config, browser, getIdentity: identity, timeoutMs: 20 });
  return { chat, api, log, state, names: () => log.map((entry) => entry[0]) };
}

Deno.test('settings: both ids are needed and must be plain ids', () => {
  assert.equal(readChatConfig(undefined, undefined), null);
  assert.equal(readChatConfig('abc', ''), null);
  assert.equal(readChatConfig('', 'abc'), null);
  assert.equal(readChatConfig('abc/../x', 'def'), null);
  assert.deepEqual(readChatConfig(' abc ', 'default'), { propertyId: 'abc', widgetId: 'default' });
});

Deno.test('without settings nothing loads and nothing breaks', async () => {
  let asked = 0;
  const { chat, log } = setup({ config: null, identity: async () => { asked++; return ann; } });
  await chat.enter('u1');
  chat.setCompact(true);
  chat.open();
  await chat.leave();
  assert.deepEqual(log, []);
  assert.equal(asked, 0);
  assert.equal(chat.isReady(), false);
});

Deno.test('signed-in user: loads once and signs in with the signed email', async () => {
  const { chat, log, state } = setup();
  await chat.enter('u1');
  assert.deepEqual(log, [
    ['clear'],
    ['load', 'https://embed.tawk.to/p1/w1'],
    ['login', { userId: 'ann@example.com', email: 'ann@example.com', hash: 'signed', name: 'Ann' }],
  ]);
  assert.equal(state.owner, 'u1');
  assert.equal(chat.isReady(), true);
  assert.equal(state.visible, true);
});

Deno.test('signing failed: chat works, no name or email is sent', async () => {
  const cases = [async () => null, async () => { throw new Error('offline'); }, async () => ({ error: 'x' }), async () => ({ email: 'a@b.c', hash: '' })];
  for (const identity of cases) {
    const { chat, names } = setup({ identity });
    await chat.enter('u1');
    assert.deepEqual(names(), ['clear', 'load']);
    assert.equal(chat.isReady(), true);
  }
});

Deno.test('a visitor who is not signed in is never identified', async () => {
  let asked = 0;
  const { chat, names } = setup({ identity: async () => { asked++; return ann; } });
  await chat.enter(null);
  assert.deepEqual(names(), ['clear', 'load']);
  assert.equal(asked, 0);
});

Deno.test('sign-out: logs out, disconnects, clears the browser and hides', async () => {
  const { chat, names, state } = setup();
  await chat.enter('u1');
  await chat.leave();
  assert.deepEqual(names(), ['clear', 'load', 'login', 'logout', 'shutdown', 'clear']);
  assert.equal(state.owner, null);
  assert.equal(state.visible, false);
  assert.equal(chat.isReady(), false);
});

Deno.test('next user on the same page: the old one is logged out before the new one signs in', async () => {
  const { chat, names } = setup();
  await chat.enter('u1');
  await chat.enter('u2');
  assert.deepEqual(names(), ['clear', 'load', 'login', 'logout', 'shutdown', 'clear', 'clear', 'start', 'login']);
});

Deno.test('logout without a clear answer: nobody else sees the chat, the same user does', async () => {
  for (const logout of [(done) => done(new Error('failed')), () => {}]) {
    const { chat, names, state } = setup({ logout });
    await chat.enter('u1');
    await chat.leave();
    await chat.enter(null);
    assert.equal(chat.isReady(), false);
    assert.equal(state.visible, false);
    await chat.enter('u2');
    assert.equal(chat.isReady(), false);
    assert.equal(names().filter((name) => name === 'login').length, 1);
    await chat.enter('u1');
    assert.equal(chat.isReady(), true);
  }
});

Deno.test('login without an answer still gets a logout', async () => {
  const { chat, names } = setup({ login: () => {} });
  await chat.enter('u1');
  await chat.leave();
  assert.ok(names().includes('logout'));
});

Deno.test('leaving while the signature is on its way: nothing loads', async () => {
  let answer;
  const { chat, log } = setup({ identity: () => new Promise((resolve) => { answer = resolve; }) });
  const entering = chat.enter('u1');
  await new Promise((resolve) => setTimeout(resolve, 0));
  chat.leave();
  answer(ann);
  await entering;
  assert.equal(log.some(([name]) => name === 'load' || name === 'login'), false);
});

Deno.test('leave and enter in the same moment does no work', async () => {
  const { chat, names } = setup();
  await chat.enter('u1');
  chat.leave();
  await chat.enter('u1');
  assert.deepEqual(names(), ['clear', 'load', 'login']);
  assert.equal(chat.isReady(), true);
});

Deno.test('chat of an earlier user left in the browser is cleared before loading', async () => {
  const other = setup({ owner: 'u1' });
  await other.chat.enter(null);
  assert.deepEqual(other.names(), ['clear', 'load']);
  const same = setup({ owner: 'u1' });
  await same.chat.enter('u1');
  assert.deepEqual(same.names(), ['load', 'login']);
});

Deno.test('no identity, browser closed: the owner is noted before loading, so the next person starts clean', async () => {
  for (const identity of [async () => null, async () => { throw new Error('offline'); }]) {
    let ownerAtLoad;
    const a = setup({ identity, loadScript: async () => { ownerAtLoad = a.state.owner; setTimeout(() => a.api.onLoad(), 0); } });
    await a.chat.enter('u1');
    assert.equal(ownerAtLoad, 'u1');
    for (const next of ['u2', null]) {
      const b = setup({ owner: a.state.owner, identity });
      await b.chat.enter(next);
      assert.deepEqual(b.names(), ['clear', 'load']);
    }
    const again = setup({ owner: a.state.owner, identity });
    await again.chat.enter('u1');
    assert.deepEqual(again.names(), ['load']);
  }
});

Deno.test('a visitor keeps the chat after a reload, a user who signs in later does not get it', async () => {
  const visitor = setup();
  await visitor.chat.enter(null);
  const reload = setup({ owner: visitor.state.owner });
  await reload.chat.enter(null);
  assert.deepEqual(reload.names(), ['load']);
  const user = setup({ owner: visitor.state.owner });
  await user.chat.enter('u1');
  assert.deepEqual(user.names(), ['clear', 'load', 'login']);
});

Deno.test('signed-in user leaves, then a signed-out visitor opens the contact page in the same tab', async () => {
  const known = setup();
  await known.chat.enter('u1');
  await known.chat.leave();
  await known.chat.enter(null);
  assert.ok(known.names().includes('logout'));
  assert.equal(known.chat.isReady(), true);

  // Without a login there is no logout, or the login was refused: the widget still holds the chat.
  for (const options of [{ identity: async () => null }, { login: (_d, done) => done(new Error('401')) }]) {
    const { chat, state } = setup(options);
    await chat.enter('u1');
    await chat.leave();
    for (const next of [null, 'u2']) {
      await chat.enter(next);
      assert.equal(chat.isReady(), false);
      assert.equal(state.visible, false);
    }
    await chat.enter('u1');
    assert.equal(chat.isReady(), true);
  }
});

Deno.test('script blocked: no error, tried again on the next page', async () => {
  let tries = 0;
  const { chat } = setup({ loadScript: async () => { tries++; throw new Error('blocked'); } });
  await chat.enter('u1');
  assert.equal(chat.isReady(), false);
  await chat.leave();
  await chat.enter('u1');
  assert.equal(tries, 2);
});

Deno.test('small screen: no bubble, opens from the page, tells about a reply', async () => {
  const { chat, api, state } = setup();
  let replies = 0;
  chat.onReply(() => { replies++; });
  chat.setCompact(true);
  await chat.enter('u1');
  assert.equal(state.visible, false);
  api.onChatMessageAgent();
  assert.equal(replies, 1);
  chat.open();
  assert.equal(state.visible && state.maximized, true);
  api.onChatMessageAgent();
  assert.equal(replies, 1);
  state.maximized = false;
  api.onChatMinimized();
  assert.equal(state.visible, false);
  chat.setCompact(false);
  assert.equal(state.visible, true);
});

Deno.test('the script fails while the user changes: the new user still gets the chat', async () => {
  let fail;
  let tries = 0;
  const box = {};
  const { chat, api } = setup({
    loadScript: () => {
      tries++;
      if (tries === 1) return new Promise((_, reject) => { fail = reject; });
      setTimeout(() => box.api.onLoad(), 0);
      return Promise.resolve();
    },
  });
  box.api = api;
  const first = chat.enter('u1');
  await new Promise((resolve) => setTimeout(resolve, 0));
  chat.enter('u2');
  fail(new Error('blocked'));
  await first;
  assert.equal(tries, 2);
  assert.equal(chat.isReady(), true);
});

Deno.test('only keys of the chat are cleared', () => {
  assert.deepEqual(['twk_uuid_1', 'TawkConnectionTime', 'sb-auth-token', 'support-chat-owner'].map(isTawkKey), [true, true, false, false]);
});
