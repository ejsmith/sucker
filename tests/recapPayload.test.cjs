const assert = require('node:assert/strict');
const test = require('node:test');
const { createGame } = require('../.build/shared/game');
const { toRemoteGameRecap } = require('../.build/src/multiplayer/recapPayload');

const base = createGame(['Alice in game', 'Bob in game']);
const state = {
  ...base,
  phase: 'complete',
  players: base.players.map((player, index) => ({ ...player, id: index === 0 ? 'alice' : 'bob' })),
};
const keepOwnAvatar = (url, playerId) => (url && url.includes(`/${playerId}/`) ? url : null);

function recapFrom(extra = {}) {
  return toRemoteGameRecap(
    {
      actions: [],
      game: { completed_at: '2026-12-03T12:00:00Z', id: 'game-1', state },
      players: [
        {
          avatar_url: 'https://cdn.test/avatars/alice/me.png',
          display_name: 'Alice',
          feat_keys: ['wrong_box', 'not_a_feat'],
          player_id: 'alice',
          rating_after: '1012.4',
          rating_before: 1000,
          username: 'alice',
        },
      ],
      turns: [],
      ...extra,
    },
    keepOwnAvatar,
  );
}

test('a recap keeps the feats the app knows and reads ratings as numbers', () => {
  const recap = recapFrom();

  assert.equal(recap.id, 'game-1');
  assert.equal(recap.completedAt, '2026-12-03T12:00:00Z');
  assert.deepEqual(
    recap.results.alice.feats.map((feat) => [feat.key, feat.name, feat.tone]),
    [['wrong_box', 'Wrong Box', 'defeat']],
  );
  assert.equal(recap.results.alice.ratingAfter, 1012.4);
  assert.equal(recap.results.alice.ratingBefore, 1000);
});

test('a player without a profile row keeps the name saved in the game', () => {
  const { profiles } = recapFrom();

  assert.deepEqual(profiles.alice, {
    avatarUrl: 'https://cdn.test/avatars/alice/me.png',
    id: 'alice',
    name: 'Alice',
    username: 'alice',
  });
  assert.deepEqual(profiles.bob, { avatarUrl: null, id: 'bob', name: 'Bob in game', username: null });
});

test("an avatar outside the player's own folder is dropped", () => {
  const recap = recapFrom({
    players: [
      {
        avatar_url: 'https://cdn.test/avatars/bob/me.png',
        display_name: 'Alice',
        feat_keys: null,
        player_id: 'alice',
        rating_after: null,
        rating_before: null,
        username: null,
      },
    ],
  });

  assert.equal(recap.profiles.alice.avatarUrl, null);
  assert.deepEqual(recap.results.alice, { feats: [], ratingAfter: null, ratingBefore: null });
});

test('taunts are kept only when the app can name them, and stay out of the stats', () => {
  const taunt = (tauntId, scenario) => ({
    action_type: 'taunt',
    actor_id: 'alice',
    created_at: '2026-12-03T11:00:00Z',
    payload: { scenario, tauntId },
    turn_id: 'turn-1',
  });
  const recap = recapFrom({
    actions: [
      taunt('beat-that', 'base'),
      taunt('not-a-taunt', 'base'),
      taunt('who-is-sucker', 42),
      {
        action_type: 'sucker_punch',
        actor_id: 'alice',
        created_at: '2026-12-03T11:30:00Z',
        payload: { landed: false, targetPlayerId: 'bob', tokenCost: 3 },
        turn_id: null,
      },
    ],
  });

  assert.deepEqual(recap.taunts, [
    { actorId: 'alice', createdAt: '2026-12-03T11:00:00Z', scenario: 'base', tauntId: 'beat-that', turnId: 'turn-1' },
    {
      actorId: 'alice',
      createdAt: '2026-12-03T11:00:00Z',
      scenario: null,
      tauntId: 'who-is-sucker',
      turnId: 'turn-1',
    },
  ]);
  const alice = recap.players.find((player) => player.playerId === 'alice');
  assert.equal(alice.punches.thrown, 1);
  assert.equal(alice.tokens.punches, 3);
});
