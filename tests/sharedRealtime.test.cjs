const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(readFileSync(require.resolve('../src/multiplayer/sharedRealtime.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, os = 'ios') {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = new Set();
  const channels = [];
  const reports = [];
  const realtime = { channels: [], setAuth: t.mock.fn(async () => {}) };
  const supabase = {
    realtime,
    channel(topic) {
      assert.ok(!realtime.channels.some((channel) => channel.topic === topic), 'old channel still open');
      const channel = {
        topic,
        on(_type, _filter, handler) {
          this.message = handler;
          return this;
        },
        subscribe(handler) {
          this.status = handler;
          return this;
        },
      };
      channels.push(channel);
      realtime.channels.push(channel);
      return channel;
    },
    async removeChannel(channel) {
      realtime.channels = realtime.channels.filter((current) => channel !== current);
    },
  };
  const AppState = {
    currentState: 'active',
    addEventListener(_, listener) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  const modules = {
    'react-native': { AppState, Platform: { OS: os } },
    './supabase': { supabase },
    './sessionRecovery': { withSessionTimeout: (promise) => promise },
    '../monitoring/exceptionless': { reportError: (error, context) => reports.push({ error, context }) },
  };
  const exports = {};
  vm.runInNewContext(source, { exports, require: (key) => modules[key], setTimeout, clearTimeout, queueMicrotask });
  function change(state) {
    AppState.currentState = state;
    for (const listener of listeners) listener(state);
  }
  return { subscribe: exports.subscribeToPrivateTopic, change, channels, realtime, reports };
}

test('game and taunts rejoin together after fresh auth, ignoring suspended callbacks', async (t) => {
  const { subscribe, change, channels, realtime, reports } = setup(t);
  const statuses = [];
  const messages = [];
  const leaveGame = subscribe(
    'game:1',
    (event) => messages.push(event),
    (status) => statuses.push(status),
  );
  const leaveTaunts = subscribe('game:1', (event) => messages.push(event));
  await flush();
  const old = channels[0];
  old.status('SUBSCRIBED');
  old.status('CHANNEL_ERROR', new Error('socket closed: 1001'));
  change('background');
  t.mock.timers.tick(60000);
  const auth = Promise.withResolvers();
  realtime.setAuth.mock.mockImplementation(() => auth.promise);
  change('active');
  await flush();
  old.status('SUBSCRIBED');
  old.message({ event: 'stale' });
  assert.equal(channels.length, 1);
  assert.deepEqual(statuses, ['SUBSCRIBED', 'CHANNEL_ERROR', 'CLOSED']);
  auth.resolve();
  await flush();
  assert.equal(channels.length, 2);
  channels[1].status('SUBSCRIBED');
  channels[1].message({ event: 'action' });
  assert.deepEqual(messages, ['action', 'action']);
  assert.equal(statuses.at(-1), 'SUBSCRIBED');
  leaveGame();
  assert.equal(realtime.channels.length, 1);
  leaveTaunts();
  change('background');
  change('active');
  await flush();
  assert.equal(channels.length, 2);
  assert.deepEqual(reports, []);
});

test('a canceled join cannot reopen a channel after auth resolves', async (t) => {
  const { subscribe, channels, realtime } = setup(t);
  const auth = Promise.withResolvers();
  realtime.setAuth.mock.mockImplementation(() => auth.promise);
  const leave = subscribe('player:1', () => {});
  await flush();
  leave();
  auth.resolve();
  await flush();
  assert.equal(channels.length, 0);
});

test('web stays connected while hidden and reports persistent outages once per shared topic', async (t) => {
  const { subscribe, change, channels, reports, realtime } = setup(t, 'web');
  const statuses = [];
  subscribe(
    'player:1',
    () => {},
    (status) => statuses.push(status),
  );
  subscribe('player:1', () => {});
  await flush();
  const channel = channels[0];
  change('background');
  channel.status('CHANNEL_ERROR', new Error('InvalidJWTToken: Token has expired 877 seconds ago'));
  assert.equal(realtime.setAuth.mock.callCount(), 1);
  assert.deepEqual(statuses, ['CHANNEL_ERROR']);
  t.mock.timers.tick(9000);
  channel.status('SUBSCRIBED');
  t.mock.timers.tick(16000);
  assert.equal(reports.length, 0);
  channel.status('TIMED_OUT');
  t.mock.timers.tick(10000);
  channel.status('CHANNEL_ERROR', new Error('channel error: transport failure'));
  t.mock.timers.tick(5000);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].context.Operation, 'Realtime game list subscription');
  channel.status('SUBSCRIBED');
  channel.status('CHANNEL_ERROR', new Error('Unauthorized'));
  assert.equal(reports[1].error.message, 'Unauthorized');
});
