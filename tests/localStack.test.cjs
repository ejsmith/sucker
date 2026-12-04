const assert = require('node:assert/strict');
const test = require('node:test');
const {
  allocateSlot,
  buildProjectId,
  buildSlotStack,
  buildSupabaseEnv,
  isLocalCommand,
  slotCount,
  upsertManagedBlock,
} = require('../scripts/local-stack.cjs');

test('a worktree keeps its preferred slot and skips slots other worktrees hold', () => {
  const root = '/worktrees/sucker/feature-a';
  const preferred = allocateSlot(root, new Set());
  assert.equal(allocateSlot(root, new Set()), preferred);
  assert.equal(allocateSlot(root, new Set([preferred])), (preferred + 1) % slotCount);
  assert.throws(
    () => allocateSlot(root, new Set(Array.from({ length: slotCount }, (_, slot) => slot))),
    /All 400 local stack slots are taken/,
  );
});

test('slots never share a port, and stay clear of the primary checkout', () => {
  const seen = new Map();
  for (let slot = 0; slot < slotCount; slot += 1) {
    const stack = buildSlotStack(slot, `sucker-${slot}`);
    for (const port of [...Object.values(stack.supabasePorts), stack.webPort, stack.e2eWebPort]) {
      assert.equal(seen.has(port), false, `slot ${slot} reuses port ${port} from slot ${seen.get(port)}`);
      seen.set(port, slot);
      assert.ok(port < 54_320 || port > 54_329, `slot ${slot} uses primary Supabase port ${port}`);
      assert.ok(![8081, 8082, 8083].includes(port), `slot ${slot} uses primary port ${port}`);
      assert.ok(port < 65_536);
    }
  }
});

test("project ids are named after git's worktree name and stay docker-safe", () => {
  assert.equal(buildProjectId('t3-0ae4aad0-c642664f188693d9'), 'sucker-t3-0ae4aad0-c642664f188693d9');
  assert.equal(buildProjectId('T3 Feature_Branch!!'), 'sucker-t3-feature-branch');
  assert.match(buildProjectId('!!!'), /^sucker-[0-9a-f]{6}$/);
  // Names that clean up the same way still get distinct hashed ids.
  assert.notEqual(buildProjectId('Foo_Bar', { withHash: true }), buildProjectId('foo-bar', { withHash: true }));
  assert.match(buildProjectId('foo-bar', { withHash: true }), /^sucker-foo-bar-[0-9a-f]{6}$/);

  const long = buildProjectId('a'.repeat(80));
  assert.ok(long.length <= 'sucker-'.length + 48);
  assert.match(long, /-[0-9a-f]{6}$/);
  assert.notEqual(long, buildProjectId(`${'a'.repeat(79)}b`));
});

test('the CLI env names every port override', () => {
  const env = buildSupabaseEnv(buildSlotStack(3, 'sucker-x'));
  assert.equal(env.SUPABASE_PROJECT_ID, 'sucker-x');
  assert.equal(env.SUPABASE_API_PORT, '55030');
  assert.equal(env.SUPABASE_DB_PORT, '55031');
  assert.equal(env.SUPABASE_LOCAL_SMTP_PORT, '55034');
  // Studio would otherwise call the primary checkout's API.
  assert.equal(env.SUPABASE_STUDIO_API_URL, 'http://127.0.0.1:55030');
  assert.equal(Object.keys(env).length, 12);
});

test('the generated block is replaced in place and keeps other settings', () => {
  const first = upsertManagedBlock('', { A: '1' });
  assert.equal(first.split('\n').filter((line) => line === 'A=1').length, 1);

  const withOwnSetting = `MY_SECRET=keep\n\n${first}`;
  const updated = upsertManagedBlock(withOwnSetting, { A: '2' });
  assert.match(updated, /^MY_SECRET=keep\n/);
  assert.match(updated, /\nA=2\n/);
  assert.doesNotMatch(updated, /A=1/);
  assert.equal(upsertManagedBlock(updated, { A: '2' }), updated);
});

test('a stray end marker before the block never makes the file grow', () => {
  const broken = `# <<< sucker local stack\n${upsertManagedBlock('', { A: '1' })}`;
  const fixed = upsertManagedBlock(broken, { A: '2' });
  assert.equal(upsertManagedBlock(fixed, { A: '2' }), fixed);
  assert.equal(fixed.split('\n').filter((line) => line.startsWith('A=')).length, 1);
});

test('the wrapper runs local stack commands and refuses hosted ones', () => {
  for (const args of [
    ['start'],
    ['stop', '--no-backup'],
    ['status', '-o', 'env'],
    ['db', 'reset', '--no-seed'],
    ['functions', 'serve', '--no-verify-jwt'],
    ['migration', 'list', '--local'],
    ['--help'],
  ]) {
    assert.equal(isLocalCommand(args), true, args.join(' '));
  }
  for (const args of [
    ['link', '--project-ref', 'abc'],
    ['db', 'push'],
    ['db', 'reset', '--linked'],
    ['functions', 'deploy', 'game-action'],
    ['secrets', 'set', 'A=1'],
    ['migration', 'list'],
  ]) {
    assert.equal(isLocalCommand(args), false, args.join(' '));
  }
});
