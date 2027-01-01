const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createGame } = require('../.build/shared/game');
const {
  getPartingShotPool,
  getPartingShotText,
  getPartingShotTheme,
  isPartingShotLineId,
} = require('../.build/shared/partingShots');

const root = path.resolve(__dirname, '..');

function finishedGame({ alice = 50, bob = 20, partingShots, rageQuit, timedOut } = {}) {
  const game = createGame(['Alice', 'Bob']);
  const players = game.players.map((player, index) => ({
    ...player,
    id: index === 0 ? 'alice' : 'bob',
    scorecard: { ...player.scorecard, chance: index === 0 ? alice : bob },
  }));
  return {
    ...game,
    phase: 'complete',
    players,
    ...(partingShots ? { partingShots } : {}),
    ...(rageQuit ? { rageQuit } : {}),
    ...(timedOut ? { timedOut } : {}),
  };
}

test('the Edge Function parting shots module mirrors shared/partingShots.ts apart from import specifiers', () => {
  const appSource = fs.readFileSync(path.join(root, 'shared/partingShots.ts'), 'utf8');
  const edgeSource = fs.readFileSync(path.join(root, 'supabase/functions/_shared/partingShots.ts'), 'utf8');

  assert.equal(edgeSource.replace(/from '(\.\/\w+)\.ts'/g, "from '$1'"), appSource);
});

test('line ids are canned, never free text, and unknown ones still read as something', () => {
  assert.equal(isPartingShotLineId('scoreboard'), true);
  assert.equal(isPartingShotLineId('Scoreboard, Sucker.'), false);
  assert.equal(getPartingShotText('scoreboard'), 'Scoreboard, Sucker.');
  assert.equal(getPartingShotText('from-a-newer-release'), 'Sucker!');
  assert.equal(getPartingShotTheme('loaded-dice'), 'luck');
  assert.equal(getPartingShotTheme('from-a-newer-release'), undefined);
});

test('the server takes any line for the player’s result, and no other', () => {
  const idsFor = (game, playerId) => getPartingShotPool(game, playerId).map((line) => line.id);
  assert.equal(getPartingShotPool({ ...finishedGame(), phase: 'rolling' }, 'alice'), null);
  assert.equal(getPartingShotPool(finishedGame(), 'charlie'), null);

  const won = idsFor(finishedGame(), 'alice');
  const lost = idsFor(finishedGame(), 'bob');
  const tied = idsFor(finishedGame({ bob: 50 }), 'bob');
  assert.ok(won.includes('scoreboard') && !won.includes('recount') && !won.includes('dead-even'));
  assert.ok(lost.includes('recount') && !lost.includes('scoreboard') && !lost.includes('dead-even'));
  assert.ok(tied.includes('dead-even') && !tied.includes('scoreboard') && !tied.includes('recount'));
  // Lines the app stopped dealing can still come from an older one.
  assert.ok(won.includes('could-win-asleep'));
});

test('each player gets one last word, whatever the other player does', () => {
  const said = { lineId: 'scoreboard', playerId: 'alice' };
  const onlyAlice = finishedGame({ partingShots: [said] });
  assert.equal(getPartingShotPool(onlyAlice, 'alice'), null);
  assert.ok(getPartingShotPool(onlyAlice, 'bob').length > 0);

  const both = finishedGame({ partingShots: [said, { lineId: 'recount', playerId: 'bob' }] });
  assert.equal(getPartingShotPool(both, 'alice'), null);
  assert.equal(getPartingShotPool(both, 'bob'), null);
});

test('forfeits get no parting shots: Rage Quit keeps its single reply, and timeouts get nothing', () => {
  const quit = finishedGame({ rageQuit: { playerId: 'bob' } });
  assert.equal(getPartingShotPool(quit, 'alice'), null);
  assert.equal(getPartingShotPool(quit, 'bob'), null);
  const timedOut = finishedGame({ timedOut: { playerId: 'alice' } });
  assert.equal(getPartingShotPool(timedOut, 'alice'), null);
  assert.equal(getPartingShotPool(timedOut, 'bob'), null);
});
