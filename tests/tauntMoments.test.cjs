const assert = require('node:assert/strict');
const test = require('node:test');
const {
  findRecentTaunts,
  findTauntOpportunity,
  isTauntFresh,
  mergeTaunts,
} = require('../.build/src/multiplayer/tauntMoments');

const turn = (id, player_id, turn_index, score = 25) => ({
  category: 'chance',
  dice: [6, 6, 5, 5, 3],
  id,
  player_id,
  score,
  turn_index,
});

// A game's actions, written oldest first and returned newest first.
function history(...actions) {
  return actions
    .map(([actor_id, action_type, turnId, payload = {}], index) => ({
      action_type,
      actor_id,
      created_at: `2026-12-31T10:00:${String(index).padStart(2, '0')}Z`,
      id: `action-${index}`,
      payload: action_type === 'taunt' ? payload : { turnId, ...payload },
      turn_id: turnId,
    }))
    .reverse();
}
const punch = (turnId, targetTurnIndex, landed = true) => [
  'bob',
  'sucker_punch',
  turnId,
  { chancePercent: 20, landed, targetTurnId: turnId, targetTurnIndex },
];
const say = (actor, turnId, tauntId, scenario) => [actor, 'taunt', turnId, { scenario, tauntId }];

test('a punched player can answer, even after taunting on that same turn', () => {
  const actions = [
    ['alice', 'score_category', 't1', { score: 25 }],
    say('alice', 't1', 'punch-me', 'base'),
    punch('t1', 1),
    say('bob', 't1', 'walk-it-off', 'punch-landed'),
  ];
  const opportunity = findTauntOpportunity(history(...actions), 'alice', turn('t1', 'alice', 1));
  assert.deepEqual(opportunity, {
    erased: null,
    hasTaunted: false,
    myEarlierTauntId: 'punch-me',
    punch: { chancePercent: 20, isCounterPunch: false, isRevengePunch: false, landed: true },
    scenario: 'punched',
    source: 'punched',
    theyTaunted: true,
    turnId: 't1',
  });

  const replied = history(...actions, say('alice', 't1', 'rude', 'punched'));
  assert.equal(findTauntOpportunity(replied, 'alice', turn('t1', 'alice', 1)).hasTaunted, true);
  // The puncher's own taunt is separate.
  const theirs = findTauntOpportunity(replied, 'bob', turn('t1', 'alice', 1));
  assert.deepEqual([theirs.source, theirs.scenario, theirs.hasTaunted], ['punch', 'punch-landed', true]);
});

test('a missed punch leaves the turn standing, with nothing to answer', () => {
  const actions = history(['alice', 'score_category', 't1', { score: 25 }], punch('t1', 1, false));
  assert.equal(findTauntOpportunity(actions, 'alice', turn('t1', 'alice', 1)).source, 'turn');
  assert.equal(findTauntOpportunity(actions, 'bob', turn('t1', 'alice', 1)).scenario, 'punch-missed');
});

test('a replayed turn knows what the punch erased, and only that turn does', () => {
  const actions = [
    ['alice', 'score_category', 't1', { category: 'largeStraight', score: 40 }],
    punch('t1', 1),
    ['alice', 'score_category', 't2', { score: 12 }],
  ];
  const replay = findTauntOpportunity(history(...actions), 'alice', turn('t2', 'alice', 2, 12));
  assert.deepEqual([replay.source, replay.erased], ['turn', { category: 'largeStraight', score: 40 }]);

  actions.push(['bob', 'score_category', 't3', { score: 9 }], ['alice', 'score_category', 't4', { score: 8 }]);
  const later = findTauntOpportunity(history(...actions), 'alice', turn('t4', 'alice', 4, 8));
  assert.equal(later.erased, null);
});

test('the reader gets everything said since they last played, oldest first', () => {
  const actions = history(
    say('alice', 't0', 'beat-that', 'base'),
    ['bob', 'score_category', 't0'],
    ['alice', 'score_category', 't1'],
    punch('t1', 1),
    say('bob', 't1', 'walk-it-off', 'punch-landed'),
    say('alice', 't1', 'rude', 'punched'),
    say('alice', 't1', 'not-a-line-this-app-knows', 'punched'),
    ['alice', 'score_category', 't2'],
    say('alice', 't2', 'beat-that', 'base'),
  );
  assert.deepEqual(
    findRecentTaunts(actions, 'bob').map((taunt) => [taunt.tauntId, taunt.turnId, taunt.scenario]),
    [
      ['rude', 't1', 'punched'],
      ['beat-that', 't2', 'base'],
    ],
  );
});

test('a taunt that arrives live and in a fetch counts once, in the order sent', () => {
  // The two sources write the same time differently.
  const live = { actorId: 'bob', createdAt: '2026-12-31T10:00:02.000Z', id: 'b', tauntId: 'rude', turnId: 't1' };
  const fetched = { ...live, createdAt: '2026-12-31T10:00:02+00:00' };
  const earlier = { ...live, createdAt: '2026-12-31T10:00:01+00:00', id: 'a' };
  assert.deepEqual(
    mergeTaunts([live], [earlier, fetched]).map((taunt) => taunt.id),
    ['a', 'b'],
  );
  // A fetch that read too early does not lose it.
  assert.deepEqual(mergeTaunts([live], []), [live]);
});

test('a reply to a punch outlives the replay, and other taunts do not', () => {
  const now = { isReaderRolling: false, lastTurn: turn('t1', 'alice', 1), lastTurnId: 't1', rollNumber: 0 };
  const replaying = { ...now, rollNumber: 2 };
  const replayed = { ...now, lastTurn: turn('t2', 'alice', 2), lastTurnId: 't2' };
  const readerRolling = { ...replayed, isReaderRolling: true, rollNumber: 1 };
  const readerPlayed = { ...now, lastTurn: turn('t3', 'bob', 3), lastTurnId: 't3' };
  const moments = [now, replaying, replayed, readerRolling, readerPlayed];

  const taunt = { actorId: 'alice', createdAt: '', id: 'x', tauntId: 'rude', turnId: 't1' };
  const freshness = (scenario) => moments.map((moment) => isTauntFresh({ ...taunt, scenario }, moment));
  assert.deepEqual(freshness('punched'), [true, true, true, false, false]);
  assert.deepEqual(freshness('base'), [true, false, false, false, false]);
  // It can arrive before the turn it answers.
  assert.equal(isTauntFresh({ ...taunt, scenario: 'base', turnId: 't2' }, now), false);
  assert.equal(isTauntFresh({ ...taunt, scenario: 'punched' }, { ...replayed, lastTurn: null }), false);
});
