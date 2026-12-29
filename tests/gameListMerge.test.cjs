const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const exported = {};
vm.runInNewContext(
  ts.transpileModule(readFileSync(require.resolve('../src/multiplayer/gameListMerge.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports: exported },
);
const { restoreSavedGames } = exported;
const game = (id, day, extra) => ({ id, updated_at: `2026-01-0${day}T00:00:00Z`, ...extra });
const ids = (list) => Array.from(list.games, ({ id }) => id);

test('a game loaded before the saved list keeps its newer copy without dropping the other games', () => {
  const saved = { profileId: 'me', games: [game('b', 2), game('a', 1, { turn: 'old' })] };
  const restored = restoreSavedGames({ profileId: 'me', games: [game('a', 3, { turn: 'new' })] }, saved);
  assert.deepEqual(ids(restored), ['a', 'b']);
  assert.equal(restored.games[0].turn, 'new');
});

test('the saved list is used as is when nothing has loaded, and never mixes accounts', () => {
  const saved = { profileId: 'me', games: [game('a', 1)] };
  assert.equal(restoreSavedGames({ profileId: null, games: [] }, saved), saved);
  const other = { profileId: 'other', games: [game('z', 1)] };
  assert.equal(restoreSavedGames(other, saved), other);
});
