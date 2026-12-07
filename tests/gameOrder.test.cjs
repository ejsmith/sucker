const assert = require('node:assert/strict');
const test = require('node:test');
const { getNextTurnGames, getWaitStartedAt, sortActiveGames } = require('../.build/src/multiplayer/gameOrder');

function game(id, overrides = {}) {
  return {
    id,
    status: 'active',
    current_player_id: 'me',
    turn_started_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-03T12:00:00Z',
    completed_at: null,
    ...overrides,
  };
}

test('games waiting longest on my turn come first', () => {
  const games = [
    game('newest', { turn_started_at: '2026-12-03T09:00:00Z' }),
    game('oldest', { turn_started_at: '2026-11-20T09:00:00Z', updated_at: '2026-12-03T11:59:00Z' }),
    game('middle', { turn_started_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z' }),
  ];

  assert.deepEqual(
    getNextTurnGames(games, 'me', 'current').map(({ id }) => id),
    ['oldest', 'middle', 'newest'],
  );
});

test('games without a turn start fall back to their last update', () => {
  const games = [
    game('started', { turn_started_at: '2026-12-02T00:00:00Z' }),
    game('legacy', { turn_started_at: undefined, updated_at: '2026-12-01T00:00:00Z' }),
  ];

  assert.deepEqual(
    getNextTurnGames(games, 'me', 'current').map(({ id }) => id),
    ['legacy', 'started'],
  );
});

test('only other active games on my turn are offered', () => {
  const games = [
    game('current'),
    game('theirs', { current_player_id: 'opponent' }),
    game('complete', { status: 'complete' }),
    game('inviting', { status: 'inviting' }),
    game('mine'),
  ];

  assert.deepEqual(
    getNextTurnGames(games, 'me', 'current').map(({ id }) => id),
    ['mine'],
  );
});

test('the games list puts my longest waits first, then their most recent turns', () => {
  const games = [
    game('their-new', { current_player_id: 'opponent', turn_started_at: '2026-12-03T11:00:00Z' }),
    game('mine-new', { turn_started_at: '2026-12-03T11:00:00Z' }),
    game('their-old', {
      current_player_id: 'opponent',
      turn_started_at: '2026-12-02T11:00:00Z',
      updated_at: '2026-12-03T11:59:00Z',
    }),
    game('result', {
      status: 'complete',
      current_player_id: null,
      completed_at: '2026-12-02T12:00:00Z',
      updated_at: '2026-12-03T12:00:00Z',
    }),
    game('mine-old', { turn_started_at: '2026-11-30T11:00:00Z', updated_at: '2026-12-03T11:59:00Z' }),
  ];

  assert.deepEqual(
    sortActiveGames(games, 'me').map(({ id }) => id),
    ['mine-old', 'result', 'mine-new', 'their-new', 'their-old'],
  );
});

test('wait time starts with the turn, the result, or the invite', () => {
  assert.equal(getWaitStartedAt(game('turn')), '2026-12-01T12:00:00Z');
  assert.equal(
    getWaitStartedAt(game('result', { status: 'complete', completed_at: '2026-12-02T00:00:00Z' })),
    '2026-12-02T00:00:00Z',
  );
  assert.equal(getWaitStartedAt(game('invite', { status: 'inviting' })), '2026-12-03T12:00:00Z');
});
