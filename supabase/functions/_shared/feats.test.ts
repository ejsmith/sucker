import { createGame, scoreCategories, type Player } from './game.ts';
import {
  buildCompletedPlayerFeats,
  buildInstantPlayerFeats,
  buildRageQuitDefeats,
  featCatalog,
  featKeys,
  instantFeatKeys,
  mayEarnInstantFeat,
  rolledSuckerThisTurn,
  suckerSpreeFeatsFor,
  suckerSpreeLookback,
  type SuckerSpreeAward,
  type SuckerSpreeFeatKey,
} from './feats.ts';
import { buildCompletedPlayerStats, type SuckerStatAction, type SuckerStatTurn } from './stats.ts';

Deno.test('landed punch feats read chance, revenge, and counterpunch cost', () => {
  const feats = featsFor('player', [
    punch('player', { landed: true, chanceDie: 1, tokenCost: 3 }),
    punch('player', { landed: true, chanceDie: 4, isRevengePunch: true, tokenCost: 2 }),
    punch('player', { landed: true, chanceDie: 5, isCounterPunch: true, tokenCost: 1 }),
  ]);

  assertEquals(feats.includes('one_inch_punch'), true);
  assertEquals(feats.includes('revenge_is_sweet'), true);
  assertEquals(feats.includes('counter_culture'), true);
});

Deno.test('missed punches and opponent punches never award punch feats', () => {
  const feats = featsFor('player', [
    punch('player', { landed: false, chanceDie: 1, isRevengePunch: true }),
    punch('player', { landed: true, chanceDie: 5, isCounterPunch: true, tokenCost: 2 }),
    punch('opponent', { landed: true, chanceDie: 1, targetPlayerId: 'player' }),
  ]);

  assertEquals(feats.includes('one_inch_punch'), false);
  assertEquals(feats.includes('revenge_is_sweet'), false);
  assertEquals(feats.includes('counter_culture'), false);
});

Deno.test('Natural counts only the first roll since the last submission, Mulligan, or landed punch', () => {
  const sucker = [6, 6, 6, 6, 6];
  assertEquals(featsFor('player', [roll('player', sucker)]).includes('natural'), true);
  assertEquals(
    featsFor('player', [roll('player', [1, 2, 3, 4, 5]), roll('player', sucker)]).includes('natural'),
    false,
  );
  assertEquals(
    featsFor('player', [
      roll('player', [1, 2, 3, 4, 5]),
      { action_type: 'mulligan', actor_id: 'player' },
      roll('player', sucker),
    ]).includes('natural'),
    true,
  );
  assertEquals(
    featsFor('player', [
      roll('player', [1, 2, 3, 4, 5]),
      { action_type: 'score_category', actor_id: 'player' },
      punch('opponent', { landed: true, targetPlayerId: 'player' }),
      roll('player', sucker),
    ]).includes('natural'),
    true,
  );
  assertEquals(
    featsFor('player', [
      roll('opponent', [1, 1, 1, 1, 2]),
      roll('player', [1, 1, 1, 1, 2]),
      roll('opponent', sucker),
    ]).includes('natural'),
    false,
  );
});

Deno.test('Bought It needs five of a kind on the Extra Roll your last token bought', () => {
  const miss = roll('player', [1, 2, 3, 4, 6]);
  const sucker = roll('player', [2, 2, 2, 2, 2]);
  const extra: SuckerStatAction = { action_type: 'extra_roll', actor_id: 'player' };
  const chase = (extraRolls: number) => [
    ...Array<SuckerStatAction>(4).fill(miss),
    ...Array.from({ length: extraRolls - 1 }, () => [extra, miss]).flat(),
    extra,
    sucker,
  ];
  const boughtIt = (actions: SuckerStatAction[]) => featsFor('player', actions).includes('bought_it');
  assertEquals(boughtIt(chase(10)), true);
  assertEquals(boughtIt(chase(9)), false);
  // Punches are paid from the same tokens.
  assertEquals(boughtIt([punch('player', { landed: false, tokenCost: 3 }), ...chase(7)]), true);
  assertEquals(boughtIt([punch('player', { landed: false, tokenCost: 3 }), ...chase(6)]), false);
  // So are Mulligans, at the price each one recorded, or 3 before prices were.
  const mulligan = (payload?: unknown): SuckerStatAction => ({ action_type: 'mulligan', actor_id: 'player', payload });
  assertEquals(boughtIt([mulligan({ tokenCost: 2 }), ...chase(8)]), true);
  assertEquals(boughtIt([mulligan({ tokenCost: 2 }), ...chase(7)]), false);
  assertEquals(boughtIt([mulligan(), ...chase(7)]), true);
  // Being broke is not enough: the Sucker has to come on the roll it bought.
  const broke = [...chase(10), scored('player')];
  assertEquals(boughtIt([...chase(10).slice(0, -1), miss, scored('player'), sucker]), false);
  assertEquals(boughtIt([...broke, miss, sucker]), true);
  const allUpFront = [miss, miss, miss, miss, ...Array<SuckerStatAction>(10).fill(extra)];
  assertEquals(boughtIt([...allUpFront, sucker]), false);
});

Deno.test('winning feats require a win and read the final scorecard and spending', () => {
  const winner = featsFor('player', [], { winnerId: 'player', scorecard: { sucker: 0 } });
  assertEquals(winner.includes('penny_pincher'), true);
  assertEquals(winner.includes('deal_with_the_devil'), true);

  const loser = featsFor('player', [], { winnerId: 'opponent', scorecard: { sucker: 0 } });
  assertEquals(loser.includes('penny_pincher'), false);
  assertEquals(loser.includes('deal_with_the_devil'), false);

  const extraRolls = Array.from({ length: 10 }, () => ({ action_type: 'extra_roll' as const, actor_id: 'player' }));
  const spender = featsFor('player', extraRolls, { winnerId: 'player' });
  assertEquals(spender.includes('high_roller'), false);
  assertEquals(spender.includes('penny_pincher'), false);
  const bigSpender = [...extraRolls, ...extraRolls.slice(0, 2)];
  assertEquals(featsFor('player', bigSpender, { winnerId: 'player' }).includes('high_roller'), true);
  assertEquals(featsFor('player', bigSpender, { winnerId: 'opponent' }).includes('money_pit'), true);
  assertEquals(featsFor('player', bigSpender.slice(1), { winnerId: 'opponent' }).includes('money_pit'), false);

  const chin = featsFor(
    'player',
    [
      punch('opponent', { landed: true, targetPlayerId: 'player' }),
      punch('opponent', { landed: true, targetPlayerId: 'player' }),
    ],
    { winnerId: 'player' },
  );
  assertEquals(chin.includes('iron_chin'), true);
});

Deno.test('Upper Crust and Sucker Supreme read base upper scores and bonus categories', () => {
  const feats = featsFor('player', [], {
    scorecard: { ones: 3, twos: 6, threes: 9, fours: 12, fives: 65, sixes: 18 },
    suckerBonusCategories: ['fives', 'chance'],
  });
  assertEquals(feats.includes('upper_crust'), true);
  assertEquals(feats.includes('sucker_supreme'), true);

  const short = featsFor('player', [], {
    scorecard: { ones: 2, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 },
    suckerBonusCategories: ['fives'],
  });
  assertEquals(short.includes('upper_crust'), false);
  assertEquals(short.includes('sucker_supreme'), false);
});

Deno.test('Walk-Off and Last Gasp need the game-ending turn to turn a deficit into a win', () => {
  const turns = [turn(1, 'player', 'ones', 3), turn(2, 'opponent', 'chance', 30), turn(3, 'player', 'chance', 28)];
  const board = { opponentScorecard: { chance: 30 }, scorecard: { ones: 3, chance: 28 }, turns };
  const fourRolls = [1, 2, 3, 4].map(() => roll('player', [1, 2, 3, 4, 6]));
  const rolledOut = featsFor('player', [roll('player', [1, 1, 1, 2, 3]), scored('player', 'ones'), ...fourRolls], {
    ...board,
    winnerId: 'player',
  });
  assertEquals(rolledOut.includes('walk_off'), true);
  assertEquals(rolledOut.includes('last_gasp'), true);
  assertEquals(rolledOut.includes('photo_finish'), true);

  // The same, with the game-ending submission included as the Edge Function now loads it.
  const submitted = featsFor(
    'player',
    [roll('player', [1, 1, 1, 2, 3]), scored('player', 'ones'), ...fourRolls, scored('player', 'chance')],
    { ...board, winnerId: 'player' },
  );
  assertEquals(submitted.includes('last_gasp'), true);

  const early = featsFor('player', [roll('player', [1, 2, 3, 4, 6]), roll('player', [1, 2, 3, 4, 6])], {
    ...board,
    winnerId: 'player',
  });
  assertEquals(early.includes('walk_off'), true);
  assertEquals(early.includes('last_gasp'), false);

  // The mirror image for the player who was walked off.
  const victim = featsFor('opponent', [], {
    opponentScorecard: { ones: 3, chance: 28 },
    scorecard: { chance: 30 },
    turns,
    winnerId: 'player',
  });
  assertEquals(victim.includes('walked_off'), true);
  assertEquals(victim.includes('heartbreaker'), true);
});

Deno.test('Comeback Kid and Choke Artist need a 100-point swing, more than one Sucker', () => {
  const turns = [
    turn(1, 'opponent', 'sucker', 50),
    turn(2, 'player', 'ones', 0),
    turn(3, 'opponent', 'fourOfAKind', 30),
    turn(4, 'player', 'twos', 0),
    turn(5, 'opponent', 'chance', 25),
    turn(6, 'player', 'largeStraight', 40),
    turn(7, 'player', 'smallStraight', 30),
    turn(8, 'player', 'fullHouse', 25),
    turn(9, 'player', 'sucker', 50),
  ];
  const playerCard = { ones: 0, twos: 0, largeStraight: 40, smallStraight: 30, fullHouse: 25, sucker: 50 };
  const opponentCard = { sucker: 50, fourOfAKind: 30, chance: 25 };
  const winner = featsFor('player', [], {
    opponentScorecard: opponentCard,
    scorecard: playerCard,
    turns,
    winnerId: 'player',
  });
  assertEquals(winner.includes('comeback_kid'), true);
  const choker = featsFor('opponent', [], {
    opponentScorecard: playerCard,
    scorecard: opponentCard,
    turns,
    winnerId: 'player',
  });
  assertEquals(choker.includes('choke_artist'), true);

  // Trailing by one Sucker and change is not a comeback.
  const smallTurns = [
    turn(1, 'opponent', 'sucker', 50),
    turn(2, 'player', 'chance', 25),
    turn(3, 'player', 'sucker', 50),
  ];
  const small = featsFor('player', [], {
    opponentScorecard: { sucker: 50 },
    scorecard: { chance: 25, sucker: 50 },
    turns: smallTurns,
    winnerId: 'player',
  });
  assertEquals(small.includes('comeback_kid'), false);
});

Deno.test('Sucker chases reward landing it and shame missing, especially when it empties the bank', () => {
  const miss = [1, 2, 3, 4, 5].map(() => roll('player', [6, 6, 6, 6, 1]));
  const chase = [hunt('player'), miss[0], hunt('player'), miss[1], hunt('player'), miss[2]];
  const missed = featsFor('player', [...chase, scored('player', 'fourOfAKind')]);
  assertEquals(missed.includes('sucker_born_every_minute'), true);
  assertEquals(missed.includes('all_in_all_gone'), false);

  const landed = featsFor('player', [
    ...chase,
    hunt('player'),
    roll('player', [6, 6, 6, 6, 6]),
    scored('player', 'sucker'),
  ]);
  assertEquals(landed.includes('worth_every_penny'), true);
  assertEquals(landed.includes('sucker_born_every_minute'), false);

  // Two Mulligans at the old price of 3 leave 4 tokens; four hunts spend the rest.
  const mulligan: SuckerStatAction = { action_type: 'mulligan', actor_id: 'player' };
  const broke = featsFor('player', [mulligan, mulligan, ...chase, hunt('player'), miss[3], scored('player', 'chance')]);
  assertEquals(broke.includes('all_in_all_gone'), true);
  assertEquals(broke.includes('sucker_born_every_minute'), true);

  // A Mulligan starts the dice over, so a later Sucker does not rescue the earlier chase.
  const restarted = featsFor('player', [
    ...chase,
    mulligan,
    roll('player', [6, 6, 6, 6, 6]),
    scored('player', 'sucker'),
  ]);
  assertEquals(restarted.includes('sucker_born_every_minute'), true);
  assertEquals(restarted.includes('worth_every_penny'), false);

  // Two hunts are a normal gamble, not a defeat.
  const modest = featsFor('player', [hunt('player'), miss[0], hunt('player'), miss[1], scored('player')]);
  assertEquals(modest.includes('sucker_born_every_minute'), false);
});

Deno.test('Bought a Goose Egg needs 3+ tokens spent in one turn and a zero to show for it', () => {
  const extraRoll: SuckerStatAction = { action_type: 'extra_roll', actor_id: 'player' };
  const mulligan: SuckerStatAction = { action_type: 'mulligan', actor_id: 'player' };
  const zero: SuckerStatAction = {
    action_type: 'score_category',
    actor_id: 'player',
    payload: { category: 'sucker', score: 0 },
  };
  const paid: SuckerStatAction = {
    action_type: 'score_category',
    actor_id: 'player',
    payload: { category: 'chance', score: 22 },
  };

  assertEquals(featsFor('player', [extraRoll, extraRoll, extraRoll, zero]).includes('bought_a_goose_egg'), true);
  assertEquals(featsFor('player', [mulligan, scratched('player', 'ones')]).includes('bought_a_goose_egg'), true);
  assertEquals(featsFor('player', [extraRoll, extraRoll, extraRoll, paid]).includes('bought_a_goose_egg'), false);
  assertEquals(featsFor('player', [extraRoll, extraRoll, zero]).includes('bought_a_goose_egg'), false);
  // Spending in an earlier turn does not carry over.
  assertEquals(featsFor('player', [extraRoll, extraRoll, paid, extraRoll, zero]).includes('bought_a_goose_egg'), false);

  // The game-ending turn's zero comes from its turn row.
  const finalZero = featsFor('player', [mulligan], {
    turns: [turn(1, 'opponent', 'chance', 20), turn(2, 'player', 'sucker', 0)],
  });
  assertEquals(finalZero.includes('bought_a_goose_egg'), true);
});

Deno.test('punch defeats cover whiffs, sure-thing misses, and counterpunch boomerangs', () => {
  const whiffs = featsFor('player', [
    punch('player', { landed: false, chanceDie: 2 }),
    punch('player', { landed: false, chanceDie: 6 }),
    punch('player', { landed: false, chanceDie: 3 }),
  ]);
  assertEquals(whiffs.includes('whiff_city'), true);
  assertEquals(whiffs.includes('cant_miss_missed'), true);

  const boomerang = featsFor('player', [
    punch('player', { landed: false, chanceDie: 4 }),
    punch('opponent', { landed: true, isCounterPunch: true, targetPlayerId: 'player' }),
  ]);
  assertEquals(boomerang.includes('boomerang'), true);
  assertEquals(boomerang.includes('whiff_city'), false);

  const dodged = featsFor('player', [
    punch('player', { landed: false, chanceDie: 4 }),
    punch('opponent', { landed: false, isCounterPunch: true, targetPlayerId: 'player' }),
  ]);
  assertEquals(dodged.includes('boomerang'), false);
});

Deno.test('scorecard defeats read the final card and the Sucker Deal history', () => {
  const remorse = featsFor('player', [scratched('player', 'sucker'), roll('player', [3, 3, 3, 3, 3])]);
  assertEquals(remorse.includes('buyers_remorse'), true);
  const luckyFirst = featsFor('player', [roll('player', [3, 3, 3, 3, 3]), scratched('player', 'sucker')]);
  assertEquals(luckyFirst.includes('buyers_remorse'), false);

  const close = featsFor('player', [], { scorecard: { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 16 } });
  assertEquals(close.includes('so_close'), true);

  const scratches = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'].map((category) =>
    scratched('player', category),
  );
  assertEquals(featsFor('player', scratches).includes('scratch_fever'), true);
  assertEquals(featsFor('player', scratches.slice(1)).includes('scratch_fever'), false);
});

Deno.test('losing defeats need a loss, and ties award neither feats nor defeats for the result', () => {
  const blowout = { opponentScorecard: { chance: 101, sucker: 50 }, scorecard: { ones: 1 } };
  const loser = featsFor('player', [], { ...blowout, winnerId: 'opponent' });
  assertEquals(loser.includes('blown_out'), true);
  assertEquals(loser.includes('died_rich'), true);
  const close = { opponentScorecard: { chance: 100, sucker: 50 }, scorecard: { ones: 1 } };
  assertEquals(featsFor('player', [], { ...close, winnerId: 'opponent' }).includes('blown_out'), false);
  const winner = { opponentScorecard: blowout.scorecard, scorecard: blowout.opponentScorecard };
  assertEquals(featsFor('player', [], { ...winner, winnerId: 'player' }).includes('blowout'), true);

  const tie = featsFor('player', [], { winnerId: null });
  assertEquals(tie.includes('heartbreaker'), false);
  assertEquals(tie.includes('photo_finish'), false);
  assertEquals(tie.includes('died_rich'), false);
});

Deno.test('instant feats are awarded mid-game, before anyone wins', () => {
  const instant = buildInstantPlayerFeats({
    actions: [punch('player', { landed: true, chanceDie: 1, tokenCost: 3 }), roll('player', [4, 4, 4, 4, 4])],
    opponentId: 'opponent',
    playerId: 'player',
  });
  assertEquals(instant.join(), 'one_inch_punch,natural');
  assertEquals(
    buildInstantPlayerFeats({
      actions: [punch('player', { landed: false, chanceDie: 4 })],
      opponentId: 'player',
      playerId: 'opponent',
    }).length,
    0,
  );
});

Deno.test('instant feats leave a turn in progress unsettled until it is submitted', () => {
  const miss = roll('player', [6, 6, 6, 6, 1]);
  const chase = [hunt('player'), miss, hunt('player'), miss, hunt('player'), miss];
  const instantFor = (actions: SuckerStatAction[]) =>
    buildInstantPlayerFeats({ actions, opponentId: 'opponent', playerId: 'player' });

  assertEquals(instantFor(chase).includes('sucker_born_every_minute'), false);
  assertEquals(instantFor([...chase, roll('player', [6, 6, 6, 6, 6])]).includes('worth_every_penny'), false);
  assertEquals(instantFor([...chase, scored('player', 'fourOfAKind')]).includes('sucker_born_every_minute'), true);
  assertEquals(
    instantFor([...chase, roll('player', [6, 6, 6, 6, 6]), scored('player', 'sucker')]).includes('worth_every_penny'),
    true,
  );
});

Deno.test('instant feats match what completion awards for the same history', () => {
  const miss = roll('player', [6, 6, 6, 6, 1]);
  const actions = [
    ...['ones', 'twos', 'threes', 'fours', 'fives', 'sucker'].map((category) => scratched('player', category)),
    roll('player', [2, 2, 2, 2, 2]),
    hunt('player'),
    miss,
    hunt('player'),
    miss,
    hunt('player'),
    miss,
    scored('player', 'chance'),
    punch('player', { landed: false, chanceDie: 6 }),
    punch('opponent', { landed: true, isCounterPunch: true, tokenCost: 1, targetPlayerId: 'player' }),
    punch('player', { landed: true, chanceDie: 1, isRevengePunch: true, tokenCost: 2 }),
  ];
  const instant = buildInstantPlayerFeats({ actions, opponentId: 'opponent', playerId: 'player' });
  const completed = featsFor('player', actions, { winnerId: 'player' }).filter((key) => instantFeatKeys.has(key));

  assertEquals(instant.join(), completed.join());
  assertEquals(instant.length >= 6, true, instant.join());
});

Deno.test('only punches, submissions, Mulligans, five of a kind, and first-roll patterns replay the game', () => {
  assertEquals(mayEarnInstantFeat(roll('player', [5, 5, 5, 5, 5]), 3), true);
  assertEquals(mayEarnInstantFeat(roll('player', [5, 5, 5, 5, 1]), 3), false);
  assertEquals(mayEarnInstantFeat(roll('player', [5, 5, 5, 5, 1]), 1), true);
  assertEquals(mayEarnInstantFeat(roll('player', [2, 3, 4, 5, 6]), 1), true);
  assertEquals(mayEarnInstantFeat(roll('player', [2, 3, 4, 5, 6]), 2), false);
  assertEquals(mayEarnInstantFeat(roll('player', [1, 2, 3, 4, 6]), 1), false);
  assertEquals(mayEarnInstantFeat(hunt('player'), 1), false);
  assertEquals(mayEarnInstantFeat(punch('player', { landed: false }), 0), true);
  assertEquals(mayEarnInstantFeat(scored('player'), 0), true);
  assertEquals(mayEarnInstantFeat(scratched('player', 'ones'), 0), true);
  assertEquals(mayEarnInstantFeat({ action_type: 'mulligan', actor_id: 'player' }, 0), true);
});

Deno.test('Sucker tiers count each run of rolls once, so a 6-Sucker game earns every tier up to Six Pack', () => {
  const sucker = (face: number) => roll('player', [face, face, face, face, face]);
  const sixSuckers = [1, 2, 3, 4, 5, 6].flatMap((face) => [sucker(face), scored('player')]);
  const six = featsFor('player', sixSuckers);
  for (const key of ['four_score', 'high_five', 'six_pack'] as const) {
    assertEquals(six.includes(key), true, key);
  }
  assertEquals(six.includes('lucky_seven'), false);

  // Rolling again with all five held, or buying another roll, is the same Sucker.
  const heldReroll = featsFor('player', [
    ...sixSuckers.slice(0, 4),
    sucker(6),
    sucker(6),
    { action_type: 'extra_roll', actor_id: 'player' },
    sucker(6),
    scored('player'),
  ]);
  assertEquals(heldReroll.includes('four_score'), false);

  // A Mulligan starts the dice over, so a second Sucker after it counts.
  const mulligan: SuckerStatAction = { action_type: 'mulligan', actor_id: 'player' };
  assertEquals(
    featsFor('player', [...sixSuckers.slice(0, 4), sucker(6), mulligan, sucker(3)]).includes('four_score'),
    true,
  );

  // The opponent's Suckers are theirs.
  const shared = featsFor('player', [...sixSuckers.slice(0, 6), roll('opponent', [2, 2, 2, 2, 2])]);
  assertEquals(shared.includes('four_score'), false);

  // The tiers are awarded mid-game, the moment the Sucker lands.
  const eight = buildInstantPlayerFeats({
    actions: [1, 2, 3, 4, 5, 6, 1, 2].flatMap((face) => [sucker(face), scored('player')]).slice(0, -1),
    opponentId: 'opponent',
    playerId: 'player',
  });
  assertEquals(eight.includes('crazy_eights'), true);
});

Deno.test('Back-to-Back and Anything You Can Do read the turn before', () => {
  const sucker = (actorId: string) => roll(actorId, [4, 4, 4, 4, 4]);
  const miss = (actorId: string) => roll(actorId, [4, 4, 4, 4, 1]);

  const streak = featsFor('player', [
    sucker('player'),
    scored('player'),
    miss('opponent'),
    scored('opponent'),
    sucker('player'),
  ]);
  assertEquals(streak.includes('back_to_back'), true);
  assertEquals(streak.includes('anything_you_can_do'), false);

  const gap = featsFor('player', [
    sucker('player'),
    scored('player'),
    miss('player'),
    scored('player'),
    sucker('player'),
  ]);
  assertEquals(gap.includes('back_to_back'), false);

  const answered = featsFor('player', [sucker('opponent'), scored('opponent'), miss('player'), sucker('player')]);
  assertEquals(answered.includes('anything_you_can_do'), true);
  assertEquals(answered.includes('back_to_back'), false);

  // Punching away the opponent's Sucker turn leaves their replay as the turn before.
  const erased = featsFor('player', [
    sucker('opponent'),
    scored('opponent', 'sucker'),
    punch('player', { landed: true }),
    miss('opponent'),
    scored('opponent'),
    sucker('player'),
  ]);
  assertEquals(erased.includes('anything_you_can_do'), false);

  // Mulliganing a submitted turn discards it, so its replay is the same turn again.
  const redone = buildInstantPlayerFeats({
    actions: [
      sucker('player'),
      scored('player', 'sucker'),
      { action_type: 'mulligan', actor_id: 'player', payload: { turnId: 'turn' } },
      sucker('player'),
    ],
    opponentId: 'opponent',
    playerId: 'player',
  });
  assertEquals(redone.includes('back_to_back'), false);
  const theirs = featsFor('player', [
    sucker('opponent'),
    scored('opponent', 'sucker'),
    { action_type: 'mulligan', actor_id: 'opponent', payload: { turnId: 'turn' } },
    miss('opponent'),
    scored('opponent'),
    sucker('player'),
  ]);
  assertEquals(theirs.includes('anything_you_can_do'), false);

  // Mulliganing a Sucker mid-turn discards it, so the submitted turn has none.
  const thrownAway = [
    sucker('player'),
    { action_type: 'mulligan', actor_id: 'player' } as SuckerStatAction,
    miss('player'),
    scored('player'),
  ];
  assertEquals(featsFor('player', [...thrownAway, sucker('player')]).includes('back_to_back'), false);
  assertEquals(featsFor('opponent', [...thrownAway, sucker('opponent')]).includes('anything_you_can_do'), false);
});

Deno.test('Sucker streak tiers count your turns in a row with a Sucker', () => {
  const sucker = (actorId: string) => roll(actorId, [5, 5, 5, 5, 5]);
  const miss = (actorId: string) => roll(actorId, [5, 5, 5, 5, 1]);
  const streakTiers = [
    'back_to_back',
    'three_peat',
    'on_a_roll',
    'five_alarm_fire',
    'cant_stop',
    'seventh_heaven',
    'unstoppable',
    'cloud_nine',
    'perfect_ten',
  ];
  const run = (length: number) =>
    Array.from({ length }, () => [sucker('player'), scored('player'), miss('opponent'), scored('opponent')]).flat();
  const earned = (feats: string[]) => streakTiers.filter((key) => feats.includes(key)).join(', ');

  // Each tier is awarded mid-game, the moment the streak's Sucker lands.
  const ten = buildInstantPlayerFeats({
    actions: run(10).slice(0, -3),
    opponentId: 'opponent',
    playerId: 'player',
  });
  assertEquals(earned(ten), streakTiers.join(', '));
  assertEquals(earned(featsFor('player', run(3))), 'back_to_back, three_peat');

  // A turn without a Sucker starts the streak over.
  const broken = featsFor('player', [
    ...run(2),
    miss('player'),
    scored('player'),
    miss('opponent'),
    scored('opponent'),
    ...run(2),
  ]);
  assertEquals(earned(broken), 'back_to_back');

  // A punched-away turn is replaced by its replay, so a Sucker on the replay
  // keeps the streak going.
  const replayed = featsFor('player', [
    ...run(1),
    miss('player'),
    scored('player'),
    punch('opponent', { landed: true }),
    ...run(2),
  ]);
  assertEquals(earned(replayed), 'back_to_back, three_peat');
});

Deno.test('a turn rolled a Sucker when any roll since its last Mulligan did', () => {
  const sucker = roll('player', [3, 3, 3, 3, 3]);
  const miss = roll('player', [3, 3, 3, 3, 1]);
  const mulligan: SuckerStatAction = { action_type: 'mulligan', actor_id: 'player' };

  assertEquals(rolledSuckerThisTurn([sucker, miss], 'player'), true);
  assertEquals(rolledSuckerThisTurn([sucker, mulligan, miss], 'player'), false);
  assertEquals(rolledSuckerThisTurn([sucker, scored('player'), miss], 'player'), false);
  assertEquals(rolledSuckerThisTurn([roll('opponent', [3, 3, 3, 3, 3]), miss], 'player'), false);
});

Deno.test('Sucker Spree tiers are earned once per streak, catching up after erased turns', () => {
  const at = (minute: number) => `2026-11-20T10:${String(minute).padStart(2, '0')}:00.123456+00:00`;
  const award = (featKey: SuckerSpreeFeatKey, minute: number, gameId = 'other') => ({
    earned_at: at(minute),
    featKey,
    game_id: gameId,
  });
  // Earlier kept turns newest first, and the minute of the latest one without a Sucker.
  const spree = (earlierTurns: boolean[], brokenAt: number | null, awarded: SuckerSpreeAward[] = []) =>
    suckerSpreeFeatsFor({
      awarded,
      earlierTurns,
      gameId: 'game',
      streakBrokenAt: brokenAt === null ? null : at(brokenAt),
    }).join(', ');
  const tiers = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => `sucker_spree_${from + index}`).join(', ');

  assertEquals(spree([], null), '');
  assertEquals(spree([true, false], 1), '');
  assertEquals(spree([true, true], null), 'sucker_spree_3');
  assertEquals(spree([true, true, false, true], 1), 'sucker_spree_3');
  assertEquals(spree([true, false, true, true], 3), '');

  // The next Sucker earns only the next tier.
  assertEquals(spree([true, true, true], null, [award('sucker_spree_3', 3)]), 'sucker_spree_4');

  // A turn erased between two streaks joins them; the merged streak catches up
  // on the tiers neither half reached.
  assertEquals(spree([true, true, true, true, false], 0), tiers(3, 5));

  // A streak shortened by an erased turn does not earn its tiers again.
  assertEquals(spree([true, true, false], 0, [award('sucker_spree_3', 3)]), '');

  // A tier from an earlier streak counts again, unless it is already in this game.
  assertEquals(spree([true, true, false], 7, [award('sucker_spree_3', 3)]), 'sucker_spree_3');
  assertEquals(spree([true, true, false], 7, [award('sucker_spree_3', 3, 'game')]), '');

  // Every tier through Supernova, then nothing more as the streak runs on.
  const allTrue = Array<boolean>(suckerSpreeLookback).fill(true);
  assertEquals(spree(allTrue, null), tiers(3, 10));
  const earnedAll = [3, 4, 5, 6, 7, 8, 9, 10].map((turns) =>
    award(`sucker_spree_${turns}` as SuckerSpreeFeatKey, 20 + turns),
  );
  assertEquals(spree(allTrue, 1, earnedAll), '');

  // Two streaks of five merged into eleven still catch up on tiers 6 through 10.
  const halves = [3, 4, 5].flatMap((turns) => [
    award(`sucker_spree_${turns}` as SuckerSpreeFeatKey, turns),
    award(`sucker_spree_${turns}` as SuckerSpreeFeatKey, 20 + turns, `game-${turns}`),
  ]);
  assertEquals(spree(allTrue, 0, halves), tiers(6, 10));
});

Deno.test('punching away a scored Sucker robs it, and a Sucker on the replay strikes twice', () => {
  const sucker = (actorId: string) => roll(actorId, [6, 6, 6, 6, 6]);
  const robbery = [
    sucker('opponent'),
    scored('opponent', 'sucker'),
    punch('player', { landed: true, chanceDie: 3 }),
    sucker('opponent'),
    scored('opponent', 'sucker'),
  ];
  assertEquals(featsFor('player', robbery).includes('daylight_robbery'), true);
  const victim = featsFor('opponent', robbery);
  assertEquals(victim.includes('sucker_punched'), true);
  assertEquals(victim.includes('lightning_strikes_twice'), true);
  // The replay is the same turn again, not a second turn in a row.
  assertEquals(victim.includes('back_to_back'), false);

  // At better than 30% odds the robbery is routine.
  const likely = robbery.map((action) =>
    action.action_type === 'sucker_punch' ? punch('player', { landed: true, chanceDie: 4 }) : action,
  );
  assertEquals(featsFor('player', likely).includes('daylight_robbery'), false);
  assertEquals(featsFor('opponent', likely).includes('sucker_punched'), false);
  assertEquals(featsFor('opponent', likely).includes('lightning_strikes_twice'), true);

  // A missed punch, a scratched Sucker, or a later turn's Sucker does not count.
  const missed = [sucker('opponent'), scored('opponent', 'sucker'), punch('player', { landed: false, chanceDie: 1 })];
  assertEquals(featsFor('player', missed).includes('daylight_robbery'), false);
  assertEquals(featsFor('opponent', missed).includes('sucker_punched'), false);
  const scratchedSucker = [
    sucker('opponent'),
    scratched('opponent', 'sucker'),
    punch('player', { landed: true, chanceDie: 1 }),
  ];
  assertEquals(featsFor('player', scratchedSucker).includes('daylight_robbery'), false);
  const later = featsFor('opponent', [
    sucker('opponent'),
    scored('opponent', 'sucker'),
    punch('player', { landed: true, chanceDie: 1 }),
    roll('opponent', [1, 2, 3, 4, 6]),
    scored('opponent'),
    sucker('opponent'),
  ]);
  assertEquals(later.includes('sucker_punched'), true);
  assertEquals(later.includes('lightning_strikes_twice'), false);
});

Deno.test('Straight Out the Gate needs two first-roll large straights, and Four on the Floor one first roll', () => {
  const straight = [roll('player', [3, 5, 2, 6, 4]), scored('player')];
  const gate = (actions: SuckerStatAction[]) => featsFor('player', actions).includes('straight_out_the_gate');
  assertEquals(gate(straight), false);
  assertEquals(gate([...straight, roll('player', [1, 2, 3, 4, 5])]), true);
  assertEquals(gate([...straight, roll('player', [1, 2, 3, 4, 4]), roll('player', [1, 2, 3, 4, 5])]), false);
  assertEquals(gate([...straight, roll('opponent', [2, 3, 4, 5, 6])]), false);
  // A Mulligan or a new turn starts the count over.
  assertEquals(
    gate([
      ...straight,
      roll('player', [2, 2, 5, 3, 2]),
      { action_type: 'mulligan', actor_id: 'player' },
      roll('player', [2, 3, 4, 5, 6]),
    ]),
    true,
  );
  assertEquals(featsFor('player', [roll('player', [2, 2, 5, 2, 2])]).includes('four_on_the_floor'), true);
  assertEquals(featsFor('player', [roll('player', [2, 2, 2, 2, 2])]).includes('four_on_the_floor'), false);
  assertEquals(
    featsFor('player', [roll('player', [2, 2, 5, 3, 2]), roll('player', [2, 2, 5, 2, 2])]).includes(
      'four_on_the_floor',
    ),
    false,
  );
});

Deno.test('Flurry needs 3 landed punches, and Rope-a-Dope a win after dodging 3', () => {
  const landed = punch('player', { landed: true, chanceDie: 4 });
  const missed = punch('player', { landed: false, chanceDie: 4 });
  assertEquals(featsFor('player', [landed, landed, landed]).includes('flurry'), true);
  assertEquals(featsFor('player', [landed, landed, missed]).includes('flurry'), false);
  assertEquals(
    buildInstantPlayerFeats({ actions: [landed, landed, landed], opponentId: 'opponent', playerId: 'player' }).includes(
      'flurry',
    ),
    true,
  );

  const dodged = [1, 2, 3].map(() => punch('opponent', { landed: false, chanceDie: 5 }));
  assertEquals(featsFor('player', dodged, { winnerId: 'player' }).includes('rope_a_dope'), true);
  assertEquals(featsFor('player', dodged, { winnerId: 'opponent' }).includes('rope_a_dope'), false);
  assertEquals(featsFor('player', dodged.slice(1), { winnerId: 'player' }).includes('rope_a_dope'), false);
  const hit = [...dodged.slice(1), punch('opponent', { landed: true, targetPlayerId: 'player' })];
  assertEquals(featsFor('player', hit, { winnerId: 'player' }).includes('rope_a_dope'), false);
});

Deno.test('Wire to Wire needs the lead after every turn from your first one', () => {
  const card = { ones: 3, chance: 25, sucker: 50 };
  const wire = featsFor('player', [], {
    opponentScorecard: { chance: 20, twos: 4 },
    scorecard: card,
    turns: [
      turn(1, 'opponent', 'chance', 20),
      turn(2, 'player', 'chance', 25),
      turn(3, 'opponent', 'twos', 4),
      turn(4, 'player', 'ones', 3),
      turn(5, 'player', 'sucker', 50),
    ],
    winnerId: 'player',
  });
  assertEquals(wire.includes('wire_to_wire'), true);

  // Trailing after any later turn, even one, breaks it.
  const caught = featsFor('player', [], {
    opponentScorecard: { chance: 20, fullHouse: 25 },
    scorecard: card,
    turns: [
      turn(1, 'opponent', 'chance', 20),
      turn(2, 'player', 'chance', 25),
      turn(3, 'opponent', 'fullHouse', 25),
      turn(4, 'player', 'ones', 3),
      turn(5, 'player', 'sucker', 50),
    ],
    winnerId: 'player',
  });
  assertEquals(caught.includes('wire_to_wire'), false);
});

Deno.test('Wrong Box catches a Sucker played elsewhere while the Sucker box is empty', () => {
  const sucker = [4, 4, 4, 4, 4];
  const wrongBox = (actions: SuckerStatAction[], playerId = 'player') =>
    featsFor(playerId, actions).includes('wrong_box');

  assertEquals(wrongBox([roll('player', sucker), scored('player', 'fours', 20)]), true);
  assertEquals(wrongBox([roll('player', sucker), scratched('player', 'ones')]), true, 'Sucker Deal');
  assertEquals(
    wrongBox([
      roll('player', sucker),
      scored('player', 'sucker', 50),
      roll('player', sucker),
      scored('player', 'fours'),
    ]),
    false,
    'after a 50',
  );
  assertEquals(
    wrongBox([scratched('player', 'sucker'), roll('player', sucker), scored('player', 'fours')]),
    false,
    'after dealing the Sucker box away',
  );
  assertEquals(wrongBox([roll('player', sucker), scored('player', 'sucker', 50)]), false, 'in the Sucker box');
  assertEquals(
    wrongBox([roll('player', sucker), scratched('player', 'sucker'), scratched('player', 'ones')]),
    false,
    'a later Sucker Deal before rolling',
  );
  assertEquals(
    wrongBox([roll('player', sucker), roll('player', [4, 4, 4, 4, 1]), scored('player', 'fours', 16)]),
    false,
    'rolled away',
  );
  assertEquals(wrongBox([roll('opponent', sucker), scored('opponent', 'fours', 20)]), false, "opponent's");
  assertEquals(
    wrongBox([
      roll('player', sucker),
      scored('player', 'sucker', 50),
      punch('opponent', { landed: true }),
      roll('player', sucker),
      scored('player', 'fours', 20),
    ]),
    true,
    'after the 50 was punched away',
  );
  assertEquals(instantFeatKeys.has('wrong_box'), true);
  assertEquals(
    buildInstantPlayerFeats({
      actions: [roll('player', sucker), scored('player', 'fours', 20)],
      opponentId: 'opponent',
      playerId: 'player',
    }).includes('wrong_box'),
    true,
  );
});

Deno.test('punched replays that score more backfire on the puncher', () => {
  const backfire = [
    scored('opponent', 'chance', 12),
    punch('player', { landed: true, chanceDie: 4 }),
    scored('opponent', 'fullHouse', 25),
  ];
  assertEquals(featsFor('player', backfire).includes('backfire'), true);
  assertEquals(featsFor('opponent', backfire).includes('thanks_i_needed_that'), true);
  assertEquals(featsFor('opponent', backfire).includes('backfire'), false);

  // A replay that scores the same or less is the punch working.
  const worked = [...backfire.slice(0, 2), scored('opponent', 'ones', 3)];
  assertEquals(featsFor('player', worked).includes('backfire'), false);
  assertEquals(featsFor('opponent', worked).includes('thanks_i_needed_that'), false);

  // A scratched turn counts as zero, so any points on the replay backfire.
  const scratchedTurn = [
    scratched('opponent', 'largeStraight'),
    punch('player', { landed: true }),
    scored('opponent', 'ones', 2),
  ];
  assertEquals(featsFor('player', scratchedTurn).includes('backfire'), true);

  // Misses erase nothing.
  const missed = [
    scored('opponent', 'chance', 12),
    punch('player', { landed: false }),
    scored('opponent', 'sucker', 50),
  ];
  assertEquals(featsFor('player', missed).includes('backfire'), false);
});

Deno.test('Mulliganing a submitted turn is a Do-Over when it pays and a defeat when it costs', () => {
  const redo = (score: number) =>
    buildInstantPlayerFeats({
      actions: [
        scored('player', 'chance', 12),
        { action_type: 'mulligan', actor_id: 'player', payload: { turnId: 'turn' } },
        roll('player', [1, 2, 3, 4, 6]),
        scored('player', 'smallStraight', score),
      ],
      opponentId: 'opponent',
      playerId: 'player',
    });
  assertEquals(redo(32).includes('do_over'), true);
  assertEquals(redo(31).includes('do_over'), false);
  assertEquals(redo(12).includes('shouldve_kept_it'), false);
  assertEquals(redo(0).includes('shouldve_kept_it'), true);

  // Mulliganing the turn in progress has no score to compare.
  const current = featsFor('player', [
    roll('player', [1, 2, 3, 4, 6]),
    { action_type: 'mulligan', actor_id: 'player' },
    scored('player', 'sucker', 50),
  ]);
  assertEquals(current.includes('do_over'), false);
});

Deno.test('final card feats read the total and the tie', () => {
  const full = (score: number) => Object.fromEntries(scoreCategories.map((category) => [category, score]));
  const big = featsFor('player', [], { scorecard: full(31), winnerId: 'player' });
  assertEquals(big.includes('club_400'), true);
  assertEquals(big.includes('club_500'), false);
  assertEquals(featsFor('player', [], { scorecard: full(38) }).includes('club_500'), true);
  assertEquals(featsFor('player', [], { scorecard: full(25) }).includes('club_400'), false);

  const low = featsFor('player', [], { scorecard: full(7), winnerId: 'opponent' });
  assertEquals(low.includes('double_digits'), true);
  assertEquals(low.includes('dead_heat'), false);
  assertEquals(featsFor('player', [], { scorecard: full(8), winnerId: 'player' }).includes('double_digits'), false);

  assertEquals(featsFor('player', [], { winnerId: null }).includes('dead_heat'), true);
});

Deno.test('rage-quit defeats read the tokens, the score, and the turn the quitter walked out on', () => {
  const quit = (
    actions: SuckerStatAction[],
    {
      scorecard = {},
      opponentScorecard = {},
      suckerTokens = 0,
    }: {
      opponentScorecard?: Partial<Player['scorecard']>;
      scorecard?: Partial<Player['scorecard']>;
      suckerTokens?: number;
    } = {},
  ) => {
    const [base, opponentBase] = createGame(['Player', 'Opponent']).players;
    const player = { ...base, id: 'player', scorecard: { ...base.scorecard, ...scorecard }, suckerTokens };
    const opponent = {
      ...opponentBase,
      id: 'opponent',
      scorecard: { ...opponentBase.scorecard, ...opponentScorecard },
    };
    return buildRageQuitDefeats({ actions, opponent, player });
  };
  const played = [scored('player'), scored('opponent')];

  assertEquals(quit(played, { suckerTokens: 10 }).includes('big_bang'), true);
  assertEquals(quit(played, { suckerTokens: 9 }).includes('big_bang'), false);

  assertEquals(
    quit(played, { scorecard: { chance: 20 }, opponentScorecard: { chance: 19 } }).includes('flipped_a_winner'),
    true,
  );
  assertEquals(
    quit(played, { scorecard: { chance: 20 }, opponentScorecard: { chance: 20 } }).includes('flipped_a_winner'),
    false,
  );

  // Quitting on the opponent's first turn, or mid-roll on your own, is Cold Feet.
  assertEquals(quit([]).includes('cold_feet'), true);
  assertEquals(quit([scored('opponent'), roll('player', [1, 2, 3, 4, 5])]).includes('cold_feet'), true);
  assertEquals(quit(played).includes('cold_feet'), false);
  // A Sucker Deal is a scratch, so it finishes the turn.
  assertEquals(quit([scratched('player', 'sucker')]).includes('cold_feet'), false);

  const hit = punch('opponent', { landed: true });
  assertEquals(quit([...played, hit]).includes('cant_take_a_punch'), true);
  assertEquals(quit([...played, hit, roll('player', [1, 2, 3, 4, 5])]).includes('cant_take_a_punch'), true);
  assertEquals(quit([...played, hit, scored('player')]).includes('cant_take_a_punch'), false);
  assertEquals(quit([...played, punch('opponent', { landed: false })]).includes('cant_take_a_punch'), false);
  assertEquals(quit([...played, punch('player', { landed: true })]).includes('cant_take_a_punch'), false);
});

Deno.test('every feat and defeat has a name, a tone, and a database-safe key', () => {
  for (const key of featKeys) {
    assertEquals(/^[a-z0-9_]{1,40}$/.test(key), true, key);
    assertEquals(featCatalog[key].name.length > 0, true, key);
    assertEquals(['feat', 'defeat'].includes(featCatalog[key].tone), true, key);
  }
});

function featsFor(
  playerId: string,
  actions: SuckerStatAction[],
  {
    opponentScorecard = {},
    scorecard = {},
    suckerBonusCategories = [],
    turns = [],
    winnerId = null,
  }: {
    opponentScorecard?: Partial<Player['scorecard']>;
    scorecard?: Partial<Player['scorecard']>;
    suckerBonusCategories?: Player['suckerBonusCategories'];
    turns?: SuckerStatTurn[];
    winnerId?: string | null;
  } = {},
) {
  const game = createGame(['Player', 'Opponent']);
  const players: Player[] = game.players.map((player, index) => ({
    ...player,
    id: index === 0 ? 'player' : 'opponent',
  }));
  const player = {
    ...players.find((candidate) => candidate.id === playerId)!,
    scorecard: { ...players[0].scorecard, ...scorecard },
    suckerBonusCategories,
  };
  const opponentBase = players.find((candidate) => candidate.id !== playerId)!;
  const opponent = { ...opponentBase, scorecard: { ...opponentBase.scorecard, ...opponentScorecard } };
  const result = buildCompletedPlayerStats({
    actions,
    gameId: 'game',
    opponent,
    player,
    players: [player, opponent],
    turns,
    winnerId,
  });
  return buildCompletedPlayerFeats({ actions, opponent, player, result, turns, winnerId });
}

function turn(turnIndex: number, playerId: string, category: string, score: number): SuckerStatTurn {
  return { category, player_id: playerId, score, status: 'submitted', turn_index: turnIndex };
}

function scored(actorId: string, category = 'chance', score?: number): SuckerStatAction {
  return { action_type: 'score_category', actor_id: actorId, payload: { category, scratched: false, score } };
}

function scratched(actorId: string, category: string): SuckerStatAction {
  return { action_type: 'scratch_category', actor_id: actorId, payload: { category, scratched: true } };
}

function hunt(actorId: string): SuckerStatAction {
  return { action_type: 'extra_roll', actor_id: actorId, payload: { suckerHunt: true } };
}

function punch(actorId: string, payload: Record<string, unknown>): SuckerStatAction {
  return {
    action_type: 'sucker_punch',
    actor_id: actorId,
    payload: { targetPlayerId: actorId === 'player' ? 'opponent' : 'player', ...payload },
  };
}

function roll(actorId: string, dice: number[]): SuckerStatAction {
  return { action_type: 'roll', actor_id: actorId, payload: { dice } };
}

function assertEquals<T>(actual: T, expected: T, label = '') {
  if (actual !== expected) {
    throw new Error(`${label ? `${label}: ` : ''}Expected ${String(expected)}, received ${String(actual)}`);
  }
}
