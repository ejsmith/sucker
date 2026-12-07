const assert = require('node:assert/strict');
const test = require('node:test');
const { createGame, rollCurrentDice, scratchScoreBox, startingSuckerTokens } = require('../.build/src/game');
const { getGameCancelRole } = require('../.build/shared/gameCancellation');

const starterId = 'player-1';
const recipientId = 'player-2';

function startedGame(state = createGame(['Starter', 'Recipient'])) {
  return { created_by: starterId, from_invite: false, state, status: 'active' };
}

function roleFor(game, profileId) {
  return getGameCancelRole(game, profileId, startingSuckerTokens);
}

test('Before anyone moves, the starter can cancel and the recipient can decline', () => {
  const game = startedGame();
  assert.equal(roleFor(game, starterId), 'starter');
  assert.equal(roleFor(game, recipientId), 'recipient');
  assert.equal(roleFor(game, 'stranger'), null);
});

// Older games had the starter go first. Seeing their roll must not let the
// recipient back out.
test('Once the starter has moved, neither player can back out', () => {
  const rolled = startedGame(rollCurrentDice(createGame(['Starter', 'Recipient'])));
  assert.equal(roleFor(rolled, starterId), null);
  assert.equal(roleFor(rolled, recipientId), null);

  const state = createGame(['Starter', 'Recipient']);
  const scored = startedGame({
    ...state,
    currentPlayerIndex: 1,
    players: [{ ...state.players[0], scorecard: { ...state.players[0].scorecard, ones: 3 } }, state.players[1]],
  });
  assert.equal(roleFor(scored, starterId), null);
  assert.equal(roleFor(scored, recipientId), null);
});

test('Any recipient move answers the game for both players', () => {
  const state = { ...createGame(['Starter', 'Recipient']), currentPlayerIndex: 1 };
  const rolling = startedGame({ ...state, rollNumber: 1 });
  const spentTokens = startedGame({
    ...state,
    players: [state.players[0], { ...state.players[1], suckerTokens: startingSuckerTokens - 3 }],
  });
  const scratched = startedGame(scratchScoreBox({ ...state, phase: 'scoring', rollNumber: 1 }, 'ones'));

  for (const game of [rolling, spentTokens, scratched]) {
    assert.equal(roleFor(game, starterId), null);
    assert.equal(roleFor(game, recipientId), null);
  }
});

test('Open invites, joined invites and finished games are never cancelled this way', () => {
  const state = createGame(['Starter', 'Recipient']);
  const joinedInvite = { ...startedGame(state), from_invite: true };
  assert.equal(roleFor(joinedInvite, starterId), null);
  assert.equal(roleFor(joinedInvite, recipientId), null);
  assert.equal(roleFor({ ...startedGame(state), status: 'inviting' }, starterId), null);
  assert.equal(roleFor({ ...startedGame(state), status: 'complete' }, recipientId), null);
  assert.equal(roleFor(startedGame({ ...state, rageQuit: { playerId: recipientId } }), recipientId), null);
});
