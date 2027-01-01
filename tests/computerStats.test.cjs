const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadComputerStats({ session = null, sessionError = null, stats = null } = {}) {
  const source = readFileSync(require.resolve('../src/multiplayer/computerStats.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const queriedProfiles = [];
  const query = {
    select: () => query,
    eq: (_column, profileId) => {
      queriedProfiles.push(profileId);
      return query;
    },
    maybeSingle: async () => ({ data: stats, error: null }),
  };
  const modules = {
    '../game': {},
    '../../shared/stats': {},
    './computerResultQueue': {},
    './supabase': {
      isMultiplayerConfigured: true,
      supabase: {
        auth: { getSession: async () => ({ data: { session }, error: sessionError }) },
        from: () => query,
      },
    },
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    require: (name) => {
      assert.ok(modules[name], `Unexpected dependency ${name}`);
      return modules[name];
    },
  });
  return { getComputerStats: exports.getComputerStats, queriedProfiles };
}

test('signed-out players have no computer stats, which is not an error', async () => {
  const { getComputerStats, queriedProfiles } = loadComputerStats();
  assert.equal(await getComputerStats(), null);
  assert.deepEqual(queriedProfiles, []);
});

test('signed-in players load their own computer stats', async () => {
  const stats = { games_played: 3 };
  const { getComputerStats, queriedProfiles } = loadComputerStats({ session: { user: { id: 'player' } }, stats });
  assert.equal(await getComputerStats(), stats);
  assert.deepEqual(queriedProfiles, ['player']);
});

test('a session that cannot be read is still an error', async () => {
  const sessionError = new Error('fetch failed');
  const { getComputerStats } = loadComputerStats({ sessionError });
  await assert.rejects(getComputerStats(), (error) => error === sessionError);
});
