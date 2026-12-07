const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createOrReuseActionRequest,
  createUuidV4,
  getActionKey,
  latestRecoveredGameAction,
  mergeRecoveredActions,
  selectActionRequestsForRecovery,
} = require('../.build/src/multiplayer/actionRecovery');

test('recovering a prepared chance cannot replace a newer game with its old response-window snapshot', () => {
  const latest = { action: { type: 'roll' }, result: { game: { status: 'active', version: 8 } } };
  const delayed = {
    action: { type: 'prepare_sucker_punch' },
    result: { game: { status: 'response_window', version: 7 } },
  };
  assert.equal(latestRecoveredGameAction([latest, delayed]), latest);
  assert.equal(latestRecoveredGameAction([delayed]), undefined);
});

test('createUuidV4 builds a standards-compliant UUID without crypto.randomUUID', () => {
  const uuid = createUuidV4(Uint8Array.from({ length: 16 }, (_, index) => index));

  assert.equal(uuid, '00010203-0405-4607-8809-0a0b0c0d0e0f');
  assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

const now = Date.parse('2026-07-14T12:00:00.000Z');
const maxAgeMs = 5 * 60_000;

test('manual retries reuse the pending request ID for the same account and action', () => {
  const first = createOrReuseActionRequest([], 'alice', { type: 'create_invite' }, now, () => 'request-1', maxAgeMs);
  const retried = createOrReuseActionRequest(
    first.pending,
    'alice',
    { type: 'create_invite' },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );

  assert.equal(retried.request.requestId, 'request-1');
  assert.equal(retried.pending.length, 1);
});

test('roll retries keep the original request but flag changed held dice as a conflict', () => {
  const first = createOrReuseActionRequest(
    [],
    'alice',
    { gameId: 'game-1', held: [true, false, false, false, false], type: 'roll' },
    now,
    () => 'request-1',
    maxAgeMs,
  );
  const retried = createOrReuseActionRequest(
    first.pending,
    'alice',
    { gameId: 'game-1', held: [false, true, false, false, false], type: 'roll' },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );

  assert.equal(retried.request.requestId, 'request-1');
  assert.deepEqual(retried.request.held, [true, false, false, false, false]);
  assert.equal(retried.hasPayloadConflict, true);
  assert.equal(retried.pending.length, 1);
});

test('taunt retries reuse exact payloads and reject a changed taunt while pending', () => {
  const first = createOrReuseActionRequest(
    [],
    'alice',
    { gameId: 'game-1', tauntId: 'sucker', type: 'taunt' },
    now,
    () => 'request-1',
    maxAgeMs,
  );
  const exactRetry = createOrReuseActionRequest(
    first.pending,
    'alice',
    { gameId: 'game-1', tauntId: 'sucker', type: 'taunt' },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );
  const changedRetry = createOrReuseActionRequest(
    first.pending,
    'alice',
    { gameId: 'game-1', tauntId: 'beat-that', type: 'taunt' },
    now + 2_000,
    () => 'request-3',
    maxAgeMs,
  );

  assert.equal(exactRetry.request.requestId, 'request-1');
  assert.equal(exactRetry.hasPayloadConflict, false);
  assert.equal(changedRetry.request.requestId, 'request-1');
  assert.equal(changedRetry.hasPayloadConflict, true);
});

test('a pending decline is not reused for Decline & Block', () => {
  const first = createOrReuseActionRequest(
    [],
    'alice',
    { gameId: 'game-1', type: 'cancel_game' },
    now,
    () => 'request-1',
    maxAgeMs,
  );
  const exactRetry = createOrReuseActionRequest(
    first.pending,
    'alice',
    { gameId: 'game-1', type: 'cancel_game' },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );
  const withBlock = createOrReuseActionRequest(
    first.pending,
    'alice',
    { blockOpponent: true, gameId: 'game-1', type: 'cancel_game' },
    now + 2_000,
    () => 'request-3',
    maxAgeMs,
  );

  assert.equal(exactRetry.hasPayloadConflict, false);
  assert.equal(withBlock.request.requestId, 'request-1');
  assert.equal(withBlock.hasPayloadConflict, true);
});

test('score retries keep the original request but flag changed held dice as a conflict', () => {
  const first = createOrReuseActionRequest(
    [],
    'alice',
    {
      category: 'chance',
      gameId: 'game-1',
      held: [true, false, false, false, false],
      type: 'score_category',
    },
    now,
    () => 'request-1',
    maxAgeMs,
  );
  const retried = createOrReuseActionRequest(
    first.pending,
    'alice',
    {
      category: 'chance',
      gameId: 'game-1',
      held: [false, true, false, false, false],
      type: 'score_category',
    },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );

  assert.equal(retried.request.requestId, 'request-1');
  assert.deepEqual(retried.request.held, [true, false, false, false, false]);
  assert.equal(retried.hasPayloadConflict, true);
  assert.equal(retried.pending.length, 1);
});

test('an exact roll retry safely reuses the pending request', () => {
  const held = [true, false, true, false, false];
  const first = createOrReuseActionRequest(
    [],
    'alice',
    { gameId: 'game-1', held, type: 'roll' },
    now,
    () => 'request-1',
    maxAgeMs,
  );
  const retried = createOrReuseActionRequest(
    first.pending,
    'alice',
    { gameId: 'game-1', held: [...held], type: 'roll' },
    now + 1_000,
    () => 'request-2',
    maxAgeMs,
  );

  assert.equal(retried.request.requestId, 'request-1');
  assert.equal(retried.hasPayloadConflict, false);
});

test('pending requests and recovery are scoped to the signed-in account', () => {
  const alice = createOrReuseActionRequest([], 'alice', { type: 'create_invite' }, now, () => 'alice-1', maxAgeMs);
  const bob = createOrReuseActionRequest(
    alice.pending,
    'bob',
    { type: 'create_invite' },
    now + 1_000,
    () => 'bob-1',
    maxAgeMs,
  );
  const selected = selectActionRequestsForRecovery(bob.pending, 'bob', now + 2_000, maxAgeMs);

  assert.equal(bob.request.requestId, 'bob-1');
  assert.deepEqual(
    selected.recoverable.map((request) => request.requestId),
    ['bob-1'],
  );
  assert.deepEqual(
    selected.pending.map((request) => request.requestId),
    ['alice-1', 'bob-1'],
  );
});

test('expired requests are discarded before retry or recovery', () => {
  const expired = createOrReuseActionRequest(
    [],
    'alice',
    { gameId: 'game-1', type: 'roll' },
    now,
    () => 'expired',
    maxAgeMs,
  );
  const replacement = createOrReuseActionRequest(
    expired.pending,
    'alice',
    { gameId: 'game-1', type: 'roll' },
    now + maxAgeMs + 1,
    () => 'replacement',
    maxAgeMs,
  );

  assert.equal(replacement.request.requestId, 'replacement');
  assert.deepEqual(
    replacement.pending.map((request) => request.requestId),
    ['replacement'],
  );
});

test('action keys normalize invite codes and keep one gameplay mutation in flight per target', () => {
  assert.equal(
    getActionKey({ inviteCode: ' ab12cd34 ', type: 'accept_invite' }),
    getActionKey({ inviteCode: 'AB12CD34', type: 'accept_invite' }),
  );
  assert.equal(
    getActionKey({ gameId: 'game-1', held: [true, false, false, false, false], type: 'roll' }),
    getActionKey({ gameId: 'game-1', held: [false, true, false, false, false], type: 'roll' }),
  );
  assert.equal(
    getActionKey({ gameId: 'game-1', held: [true, false, false, false, false], type: 'extra_roll' }),
    getActionKey({ gameId: 'game-1', held: [false, true, false, false, false], type: 'extra_roll' }),
  );
  assert.notEqual(
    getActionKey({ gameId: 'game-1', type: 'roll' }),
    getActionKey({ gameId: 'game-1', type: 'extra_roll' }),
  );
  assert.equal(
    getActionKey({
      category: 'chance',
      gameId: 'game-1',
      held: [true, false, false, false, false],
      type: 'score_category',
    }),
    getActionKey({
      category: 'chance',
      gameId: 'game-1',
      held: [false, true, false, false, false],
      type: 'score_category',
    }),
  );
  assert.notEqual(
    getActionKey({ category: 'chance', gameId: 'game-1', type: 'score_category' }),
    getActionKey({ category: 'ones', gameId: 'game-1', type: 'score_category' }),
  );
});

test('recovered results preserve invite codes and deduplicate repeated delivery', () => {
  const recovered = {
    action: { type: 'create_invite' },
    actorId: 'alice',
    requestId: 'request-1',
    result: { inviteCode: 'AB12CD34' },
  };
  const merged = mergeRecoveredActions([recovered], [{ ...recovered, result: { inviteCode: 'EF56AB78' } }]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].result.inviteCode, 'EF56AB78');
});
