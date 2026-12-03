const assert = require('node:assert/strict');
const test = require('node:test');
const { getNextTurnGames } = require('../.build/src/multiplayer/nextTurnGames');

function game(id, overrides = {}) {
  return {
    id,
    status: 'active',
    current_player_id: 'me',
    turn_started_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-03T12:00:00Z',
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
