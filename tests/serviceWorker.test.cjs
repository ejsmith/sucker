const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/service-worker.js'), 'utf8');

async function showPush(payload) {
  const listeners = {};
  const shown = [];
  const self = {
    addEventListener: (type, listener) => (listeners[type] = listener),
    registration: { showNotification: async (title, options) => shown.push({ options, title }) },
  };
  vm.runInNewContext(source, { self, URL });
  let pending;
  listeners.push({ data: { json: () => payload }, waitUntil: (promise) => (pending = promise) });
  await pending;
  return shown[0];
}

test('web pushes for a game share one notification, but each decline gets its own', async () => {
  assert.equal((await showPush({ gameId: 'game-1', title: 'Your turn' })).options.tag, 'sucker-game-game-1');
  assert.equal((await showPush({ title: 'Your turn' })).options.tag, 'sucker-turn');
  const declined = await showPush({ tag: 'sucker-declined-game-2', title: 'Game declined', url: '/' });
  assert.equal(declined.options.tag, 'sucker-declined-game-2');
  assert.equal(declined.options.data.url, '/');
});
