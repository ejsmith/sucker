const assert = require('node:assert/strict');
const test = require('node:test');
const { createGame } = require('../.build/shared/game');
const { buildGameRecap, holdsSuckerBonus } = require('../.build/shared/gameRecap');

const game = createGame(['Alice', 'Bob']);
const players = game.players.map((player, index) => ({
  ...player,
  id: index === 0 ? 'alice' : 'bob',
  suckerTokens: index === 0 ? 4 : 9,
}));

function turn(id, turnIndex, playerId, category, score, status = 'submitted') {
  return { category, id, player_id: playerId, score, status, turn_index: turnIndex };
}

test('the recap tallies punches, moments, and the token ledger for each player', () => {
  const recap = buildGameRecap({
    players,
    turns: [
      turn('t1', 1, 'alice', 'chance', 20),
      turn('t2', 2, 'bob', 'sucker', 50, 'punched'),
      turn('t3', 3, 'bob', 'ones', 0),
      turn('t4', 4, 'alice', 'sucker', 50),
    ],
    actions: [
      { action_type: 'roll', actor_id: 'alice', payload: { dice: [2, 2, 2, 2, 2] } },
      { action_type: 'extra_roll', actor_id: 'alice', payload: { suckerHunt: false } },
      { action_type: 'mulligan', actor_id: 'alice', payload: {} },
      { action_type: 'roll', actor_id: 'bob', payload: { dice: [6, 6, 6, 6, 6] } },
      {
        action_type: 'sucker_punch',
        actor_id: 'alice',
        payload: { landed: true, targetPlayerId: 'bob', targetTurnId: 't2', tokenCost: 3 },
      },
      {
        action_type: 'sucker_punch',
        actor_id: 'bob',
        payload: { landed: false, targetPlayerId: 'alice', targetTurnId: 't4', tokenCost: 3 },
      },
      {
        action_type: 'sucker_punch',
        actor_id: 'alice',
        payload: { isCounterPunch: true, landed: true, targetPlayerId: 'bob', targetTurnId: 't3', tokenCost: 2 },
      },
      { action_type: 'scratch_category', actor_id: 'bob', payload: { category: 'ones' } },
    ],
  });
  const [alice, bob] = recap.players;

  assert.deepEqual(alice.punches, {
    biggestHit: { category: 'sucker', score: 50 },
    counterpunchesLanded: 1,
    landed: 2,
    thrown: 2,
  });
  assert.deepEqual(bob.punches, { biggestHit: null, counterpunchesLanded: 0, landed: 0, thrown: 1 });
  // A punched turn never counts as anyone's best turn.
  assert.deepEqual(bob.moments, { bestTurn: null, suckerDeals: 1, suckersScored: 0 });
  assert.deepEqual(alice.moments, {
    bestTurn: { category: 'sucker', score: 50 },
    suckerDeals: 0,
    suckersScored: 0,
  });
  // These turns predate per-turn spend, so there is no splurge to tell.
  assert.deepEqual(alice.tokens, {
    biggestSplurge: null,
    bought: null,
    extraRolls: 1,
    left: 4,
    mulligans: 3,
    mulligansUsed: 1,
    punches: 5,
    spent: 9,
  });
  assert.deepEqual(bob.tokens, {
    biggestSplurge: null,
    bought: null,
    extraRolls: 0,
    left: 9,
    mulligans: 0,
    mulligansUsed: 0,
    punches: 3,
    spent: 3,
  });
});

test("the recap finds each player's biggest splurge and what their paid turns scored", () => {
  const spent = (id, turnIndex, playerId, category, score, spend, extra = {}) => ({
    ...turn(id, turnIndex, playerId, category, score, extra.status),
    dice: extra.dice ?? [1, 2, 3, 4, 6],
    extra_rolls: spend[0],
    mulligans: spend[1],
    roll_count: extra.rollCount ?? 4,
  });
  const recap = buildGameRecap({
    actions: [],
    players,
    turns: [
      spent('t1', 1, 'alice', 'chance', 22, [2, 0]),
      // Mulliganed, then replayed with its spend carried forward.
      spent('t2', 2, 'bob', 'sucker', 0, [3, 0], { status: 'mulliganed' }),
      spent('t3', 3, 'bob', 'sucker', 50, [3, 1], { dice: [4, 4, 4, 4, 4] }),
      spent('t4', 4, 'alice', 'fullHouse', 25, [0, 1], { status: 'punched' }),
      spent('t5', 5, 'alice', 'ones', 3, [0, 0]),
      // A Sucker Deal after a Mulligan never rolled.
      spent('t6', 6, 'bob', 'fours', 0, [0, 1], { rollCount: 0 }),
    ],
  });
  const [alice, bob] = recap.players;

  // The punched Full House cost the most, and says it was punched.
  assert.deepEqual(alice.tokens.biggestSplurge, {
    category: 'fullHouse',
    dealt: false,
    dice: [1, 2, 3, 4, 6],
    punched: true,
    score: 25,
    spend: { extraRolls: 0, mulligans: 1, mulliganTokens: 3 },
  });
  // It bought nothing.
  assert.deepEqual(alice.tokens.bought, { points: 22, tokens: 5 });
  assert.deepEqual(bob.tokens.biggestSplurge, {
    category: 'sucker',
    dealt: false,
    dice: [4, 4, 4, 4, 4],
    punched: false,
    score: 50,
    spend: { extraRolls: 3, mulligans: 1, mulliganTokens: 3 },
  });
  assert.deepEqual(bob.tokens.bought, { points: 50, tokens: 9 });
});

test('each Mulligan counts at the price it was bought for', () => {
  const spent = (id, turnIndex, category, score, mulligans, status) => ({
    ...turn(id, turnIndex, 'alice', category, score, status),
    extra_rolls: 0,
    mulligans,
  });
  const mulligan = (payload) => ({ action_type: 'mulligan', actor_id: 'alice', payload });
  const [alice] = buildGameRecap({
    // The first was bought before Mulligans kept their price.
    actions: [mulligan({}), mulligan({ tokenCost: 2 }), mulligan({ tokenCost: 2, turnId: 't2' })],
    players,
    turns: [
      spent('t1', 1, 'ones', 3, 1),
      spent('t2', 2, 'chance', 9, 1, 'mulliganed'),
      // Carries the Mulliganed turn's spend.
      spent('t3', 3, 'chance', 25, 2),
    ],
  }).players;

  assert.equal(alice.tokens.mulligans, 7);
  assert.equal(alice.tokens.mulligansUsed, 3);
  assert.equal(alice.tokens.spent, 7);
  assert.deepEqual(alice.tokens.bought, { points: 28, tokens: 7 });
  assert.deepEqual(alice.tokens.biggestSplurge.spend, { extraRolls: 0, mulligans: 2, mulliganTokens: 4 });
});

test('a splurge tie goes to the turn whose score stood', () => {
  const spent = (id, turnIndex, category, score, status, rollCount = 4) => ({
    ...turn(id, turnIndex, 'alice', category, score, status),
    dice: [1, 2, 3, 4, 6],
    extra_rolls: 3,
    mulligans: 0,
    roll_count: rollCount,
  });
  const [alice] = buildGameRecap({
    actions: [],
    players,
    turns: [
      spent('t1', 1, 'fullHouse', 25, 'punched'),
      spent('t2', 2, 'chance', 9, 'submitted'),
      spent('t3', 3, 'ones', 0, 'submitted', 0),
    ],
  }).players;

  assert.equal(alice.tokens.biggestSplurge.category, 'chance');
  assert.equal(alice.tokens.biggestSplurge.punched, false);
});

test('Suckers scored counts a 50 in the Sucker box and each extra bonus, not Suckers played elsewhere', () => {
  const [scorer, waster] = buildGameRecap({
    actions: [],
    players: [
      {
        ...players[0],
        scorecard: { ...players[0].scorecard, fours: 70, sixes: 80, sucker: 50 },
        suckerBonusCategories: ['fours', 'sixes'],
      },
      // A Sucker in Twos before the Sucker box was filled, which was later dealt away.
      { ...players[1], scorecard: { ...players[1].scorecard, sucker: 0, twos: 10 } },
    ],
    turns: [],
  }).players;

  assert.equal(scorer.moments.suckersScored, 3);
  assert.equal(waster.moments.suckersScored, 0);
});

test('games with the retired Sucker Blocker count only what stood', () => {
  const [alice, bob] = buildGameRecap({
    actions: [
      { action_type: 'sucker_punch', actor_id: 'alice', payload: { landed: true, turnId: 't1' } },
      { action_type: 'sucker_punch', actor_id: 'alice', payload: { landed: true, turnId: 't2' } },
    ],
    players: [
      players[0],
      // The bonus box was wiped, but its mark stayed.
      { ...players[1], scorecard: { ...players[1].scorecard, fours: 0 }, suckerBonusCategories: ['fours'] },
    ],
    // The blocker saved the 50, so the 21 is the biggest hit.
    turns: [turn('t1', 1, 'bob', 'sucker', 50, 'blocked'), turn('t2', 2, 'bob', 'chance', 21, 'punched')],
  }).players;

  assert.deepEqual(alice.punches.biggestHit, { category: 'chance', score: 21 });
  assert.equal(bob.moments.suckersScored, 0);
  const wiped = { ...players[1], scorecard: { ...players[1].scorecard, fours: 0 }, suckerBonusCategories: ['fours'] };
  assert.equal(holdsSuckerBonus(wiped, 'fours'), false);
  assert.equal(holdsSuckerBonus({ ...wiped, scorecard: { ...wiped.scorecard, fours: 70 } }, 'fours'), true);
});

test('lead changes and the biggest lead are measured at the end of each round', () => {
  const recap = buildGameRecap({
    actions: [],
    players,
    turns: [
      // Mid-round, Alice's opening Sucker is not a 50-point lead.
      turn('t1', 1, 'alice', 'sucker', 50),
      turn('t2', 2, 'bob', 'chance', 20),
      turn('t3', 3, 'alice', 'ones', 3),
      // A tie at the end of a round doesn't change who led last.
      turn('t4', 4, 'bob', 'fullHouse', 33),
      turn('t5', 5, 'alice', 'twos', 4),
      turn('t6', 6, 'bob', 'threes', 9),
      turn('t7', 7, 'alice', 'threes', 3),
      // A punched turn counts until it is erased, then its replay does.
      turn('t8', 8, 'bob', 'fours', 40, 'punched'),
      turn('t9', 9, 'bob', 'fours', 8),
    ],
  });

  // Alice by 30, a tie at 53, Bob by 5, Bob by 42 until the punch, Bob by 10.
  assert.equal(recap.leadChanges, 1);
  assert.deepEqual(recap.biggestLead, { playerId: 'bob', points: 42 });
});

test('a lead that was punched or Mulliganed away still counts as a lead change', () => {
  const swings = (turns) => {
    const { biggestLead, leadChanges } = buildGameRecap({ actions: [], players, turns });
    return { biggestLead, leadChanges };
  };

  // Bob leads by 30 until Alice punches his 50 away, then trails on the replay.
  assert.deepEqual(
    swings([
      turn('t1', 1, 'alice', 'chance', 20),
      turn('t2', 2, 'bob', 'sucker', 50, 'punched'),
      turn('t3', 3, 'bob', 'ones', 2),
      turn('t4', 4, 'alice', 'twos', 4),
      turn('t5', 5, 'bob', 'threes', 9),
    ]),
    { biggestLead: { playerId: 'bob', points: 30 }, leadChanges: 1 },
  );
  // A Mulligan of a submitted turn erases it the same way.
  assert.deepEqual(
    swings([
      turn('t1', 1, 'alice', 'chance', 20),
      turn('t2', 2, 'bob', 'chance', 25, 'mulliganed'),
      turn('t3', 3, 'bob', 'chance', 10),
    ]),
    { biggestLead: { playerId: 'alice', points: 10 }, leadChanges: 1 },
  );
});

test('a game with no turns has no swings', () => {
  const recap = buildGameRecap({ actions: [], players, turns: [] });
  assert.equal(recap.leadChanges, 0);
  assert.equal(recap.biggestLead, null);
});

test('a Sucker Deal is named whether or not it rolled first', () => {
  const spent = (id, turnIndex, extra) => ({
    ...turn(id, turnIndex, 'alice', 'largeStraight', 0),
    dice: [1, 1, 2, 3, 5],
    extra_rolls: 2,
    mulligans: 0,
    roll_count: 4,
    ...extra,
  });
  const deal = (turns) => buildGameRecap({ actions: [], players, turns }).players[0].tokens.biggestSplurge.dealt;

  assert.equal(deal([spent('t1', 1, { scratched: true })]), true);
  assert.equal(deal([spent('t1', 1, { scratched: false })]), false);
  // Recaps from before the flag can only tell a Deal that never rolled.
  assert.equal(deal([spent('t1', 1, { roll_count: 0 })]), true);
  assert.equal(deal([spent('t1', 1, {})]), false);
});

test('spend totals stay unknown while any turn lacks a spend record', () => {
  const spent = (id, turnIndex, extraRolls, extra = {}) => ({
    ...turn(id, turnIndex, 'alice', 'chance', 20, extra.status),
    extra_rolls: extraRolls,
    mulligans: extraRolls === null ? null : 0,
    roll_count: 4,
  });
  const tokens = (turns) => buildGameRecap({ actions: [], players, turns }).players[0].tokens;

  assert.deepEqual(tokens([spent('t1', 1, 2), spent('t2', 2, 0)]).bought, { points: 20, tokens: 2 });
  // A turn underway when spend tracking shipped, or a Mulligan of an older one.
  const partial = tokens([spent('t1', 1, 2), spent('t2', 2, null)]);
  assert.equal(partial.bought, null);
  assert.equal(partial.biggestSplurge, null);
  assert.equal(tokens([spent('t1', 1, null, { status: 'mulliganed' }), spent('t2', 2, 1)]).bought, null);
});

test('punch tokens come from the punches alone, old and new', () => {
  const [alice] = buildGameRecap({
    actions: [
      // Older punches name their target as turnId and may lack landed or tokenCost.
      { action_type: 'sucker_punch', actor_id: 'alice', payload: { turnId: 't2' } },
      { action_type: 'sucker_punch', actor_id: 'alice', payload: { isCounterPunch: true, landed: false } },
      { action_type: 'sucker_punch', actor_id: 'alice', payload: { landed: true, tokenCost: 1, targetTurnId: 't3' } },
      // The retired Sucker Blocker cost tokens, but not on punches.
      { action_type: 'sucker_blocker', actor_id: 'alice', payload: {} },
    ],
    players,
    turns: [turn('t2', 2, 'bob', 'sucker', 50, 'punched'), turn('t3', 3, 'bob', 'chance', 21, 'punched')],
  }).players;

  assert.deepEqual(alice.punches, {
    biggestHit: { category: 'sucker', score: 50 },
    counterpunchesLanded: 0,
    landed: 2,
    thrown: 3,
  });
  assert.equal(alice.tokens.punches, 3 + 2 + 1);
  assert.equal(alice.tokens.spent, 3 + 2 + 1 + 3);
});
