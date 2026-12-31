const assert = require('node:assert/strict');
const test = require('node:test');
const { createGame } = require('../.build/shared/game');
const { featCatalog } = require('../.build/shared/feats');
const { getPartingShotTheme, partingShotLines } = require('../.build/shared/partingShots');
const { rageQuitReplies } = require('../.build/shared/rageQuit');
const { taunts } = require('../.build/shared/taunts');
const {
  dealPartingShots,
  dealRageQuitReplies,
  dealTaunts,
  partingShotHandSize,
  rageQuitReplyHandSize,
  tauntHandSize,
} = require('../.build/src/game/dealLines');
const {
  getPartingShotFacts,
  getPunchReplyFacts,
  getRageQuitReplyFacts,
  getTauntFacts,
} = require('../.build/src/game/lineFacts');

const catalogs = { partingShotLines, rageQuitReplies, taunts };
const everyLine = Object.values(catalogs).flat();

// ------------------------------------------------------------- The catalogs

test('every canned line fits its spot and is typed as plain text', () => {
  const longest = { partingShotLines: 36, rageQuitReplies: 24, taunts: 45 };
  for (const [name, lines] of Object.entries(catalogs)) {
    assert.deepEqual(
      lines.filter((line) => line.text.length > longest[name] || !/^[\x20-\x7e]+$/.test(line.text)),
      [],
      name,
    );
  }
});

test('no two canned lines share an id within a list, or a text anywhere', () => {
  for (const lines of Object.values(catalogs)) {
    assert.equal(new Set(lines.map((line) => line.id)).size, lines.length);
  }
  const texts = everyLine.map((line) => line.text.toLowerCase().replace(/[^a-z0-9 ]/g, ''));
  assert.deepEqual(
    texts.filter((text, index) => texts.indexOf(text) !== index),
    [],
  );
});

test('every last word belongs to one result, and to feats that result can earn', () => {
  // Feats only the winner, or only the loser, of a game can earn.
  const winnerFeats = ['iron_chin', 'penny_pincher', 'high_roller', 'comeback_kid', 'wire_to_wire', 'buzzer_beater'];
  winnerFeats.push('walk_off', 'last_gasp', 'photo_finish', 'blowout', 'giant_killer', 'hot_streak', 'on_fire');
  winnerFeats.push('rope_a_dope', 'deal_with_the_devil', 'got_your_number');
  const loserFeats = ['glass_jaw', 'choke_artist', 'walked_off', 'heartbreaker', 'blown_out', 'died_rich', 'money_pit'];
  loserFeats.push('banana_peel', 'ice_cold', 'deep_freeze', 'pigeon', 'welcome_mat');

  for (const line of partingShotLines) {
    const results = line.when.filter((fact) => ['won', 'lost', 'tied'].includes(fact));
    assert.equal(results.length, 1, line.id);

    for (const fact of line.when) {
      const [, side, feat] = /^(i|they):(.+)$/.exec(fact) ?? [];
      if (!feat) continue;
      assert.ok(feat in featCatalog, `${line.id} needs an unknown feat, ${feat}`);
      const sideWon = (side === 'i') === (results[0] === 'won');
      assert.ok(!(sideWon ? loserFeats : winnerFeats).includes(feat), `${line.id} can never be dealt`);
      assert.notEqual(results[0], 'tied', line.id);
    }
  }
});

// -------------------------------------------------------------- Last words

const lowCard = { chance: 0, fives: 0, fours: 0, fullHouse: 0, largeStraight: 0, ones: 0, sixes: 0, smallStraight: 0 };
Object.assign(lowCard, { fourOfAKind: 0, sucker: 0, threeOfAKind: 0, threes: 0, twos: 0 });

function finishedGame({ me, they, myTokens = 0, theirTokens = 0, partingShots }) {
  const game = createGame(['Me', 'They']);
  const cards = [me, they].map((card) => ({ ...lowCard, ...(typeof card === 'number' ? { chance: card } : card) }));
  return {
    ...game,
    ...(partingShots ? { partingShots } : {}),
    phase: 'complete',
    players: game.players.map((player, index) => ({
      ...player,
      id: index === 0 ? 'me' : 'they',
      scorecard: cards[index],
      suckerTokens: index === 0 ? myTokens : theirTokens,
    })),
  };
}

function recap({ feats = {}, leadChanges = 0, punches = {}, rating = {} } = {}) {
  const ids = ['me', 'they'];
  return {
    leadChanges,
    players: ids.map((playerId) => ({ playerId, punches: { thrown: punches[playerId] ?? 1 } })),
    results: Object.fromEntries(
      ids.map((id) => [
        id,
        {
          feats: (feats[id] ?? []).map((key) => ({ key })),
          ratingAfter: rating[id]?.[1] ?? null,
          ratingBefore: rating[id]?.[0] ?? null,
        },
      ]),
    ),
  };
}

// Same sequence every run.
function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function dealMany(deal, facts, count = 300) {
  return Array.from({ length: count }, (_, index) => deal(facts, { random: seededRandom(index + 1) }));
}

test('a winner is only ever offered winner lines, and a loser loser lines', () => {
  // A 256 to 237 game that ended with both players out of tokens.
  const game = finishedGame({ me: 256, they: 237 });
  for (const [playerId, result] of [
    ['me', 'won'],
    ['they', 'lost'],
  ]) {
    const facts = getPartingShotFacts(game, playerId, recap());
    for (const hand of dealMany(dealPartingShots, facts)) {
      assert.equal(hand.length, partingShotHandSize);
      assert.ok(hand.every((line) => line.when.includes(result) && !line.when.includes('retired')));
    }
  }
});

test('nobody is offered a last word they may not send', () => {
  const said = [{ lineId: 'scoreboard', playerId: 'me' }];
  const games = [
    [{ ...finishedGame({ me: 256, they: 237 }), phase: 'rolling' }, 'me'],
    [{ ...finishedGame({ me: 256, they: 237 }), rageQuit: { playerId: 'they' } }, 'me'],
    [finishedGame({ me: 256, partingShots: said, they: 237 }), 'me'],
  ];
  for (const [game, playerId] of games) assert.equal(getPartingShotFacts(game, playerId, recap()).size, 0);
});

test('margin facts hold only within their margins', () => {
  const factsAt = (me, they) => getPartingShotFacts(finishedGame({ me, they }), 'me', null);
  const cases = [
    [201, 200, ['by-one', 'by-5-or-less'], ['by-30-or-more']],
    [205, 200, ['by-5-or-less'], ['by-one']],
    [206, 200, [], ['by-5-or-less', 'by-30-or-more']],
    [230, 200, ['by-30-or-more'], ['by-75-or-more']],
    [275, 200, ['by-30-or-more', 'by-75-or-more'], ['by-5-or-less']],
    [200, 200, ['tied'], ['by-one', 'by-5-or-less', 'won', 'lost']],
  ];
  for (const [me, they, held, not] of cases) {
    const facts = factsAt(me, they);
    assert.ok(held.every((fact) => facts.has(fact)) && !not.some((fact) => facts.has(fact)), `${me} to ${they}`);
  }
});

test('what decided a game is judged by taking it away', () => {
  const sucker = { chance: 200, sucker: 50 };
  const facts = (me, they) => getPartingShotFacts(finishedGame({ me, they }), 'me', null);
  assert.ok(facts(sucker, 210).has('sucker-decided-it'));
  assert.ok(!facts(sucker, 200).has('sucker-decided-it'), 'a tie without it is not a loss');
  assert.ok(!facts(sucker, { chance: 180, sucker: 50 }).has('sucker-decided-it'));

  const bonus = { fives: 25, fours: 20, sixes: 18 };
  assert.ok(facts(bonus, 70).has('bonus-decided-it'));
  assert.ok(!facts(bonus, 60).has('bonus-decided-it'));
});

test('lines about feats, punches, and ratings wait for the recap', () => {
  const game = finishedGame({ me: 256, they: 237 });
  const loaded = recap({
    feats: { me: ['walk_off'], they: ['pigeon'] },
    leadChanges: 4,
    punches: { me: 0, they: 0 },
    rating: { me: [1200, 1212.4] },
  });
  const about = ['i:walk_off', 'they:pigeon', 'winner-owns-loser', 'nobody-punched', 'i-gained-rating'];
  about.push('lead-changed-4-times', 'i-never-punched', 'they-never-punched');
  const before = getPartingShotFacts(game, 'me', null);
  const after = getPartingShotFacts(game, 'me', loaded);
  assert.ok(about.every((fact) => !before.has(fact) && after.has(fact)));
  assert.ok(!after.has('i-lost-rating'));
  // The same recap seen from the other side.
  const theirs = getPartingShotFacts(game, 'they', loaded);
  assert.ok(theirs.has('they:walk_off') && theirs.has('i:pigeon') && theirs.has('winner-owns-loser'));
  assert.ok(!theirs.has('i-lost-rating') && !theirs.has('i-gained-rating'), 'no rating was recorded for them');
});

test('a reply answers what the opponent said', () => {
  for (const theme of ['excuse', 'foul', 'luck', 'rematch', 'threat']) {
    const lineId = partingShotLines.find((line) => line.about === theme && !line.when.includes('retired')).id;
    assert.equal(getPartingShotTheme(lineId), theme);
    const game = finishedGame({ me: 256, partingShots: [{ lineId, playerId: 'they' }], they: 237 });
    const facts = getPartingShotFacts(game, 'me', null);
    assert.ok(facts.has('replying') && !facts.has('speaking-first'));
    for (const hand of dealMany(dealPartingShots, facts, 50)) {
      assert.ok(hand[0].when.includes(`they-said:${theme}`), theme);
    }
  }
});

test('every result has enough general last words to stay fresh', () => {
  const pools = [
    [getPartingShotFacts(finishedGame({ me: 220, they: 200 }), 'me', null), 50],
    [getPartingShotFacts(finishedGame({ me: 200, they: 220 }), 'me', null), 50],
    [getPartingShotFacts(finishedGame({ me: 200, they: 200 }), 'me', null), 20],
  ];
  for (const [facts, least] of pools) {
    assert.ok(partingShotLines.filter((line) => line.when.every((fact) => facts.has(fact))).length >= least);
  }
});

// ------------------------------------------------------------------ Taunts

const noSpend = { extraRolls: 0, mulligans: 0, paidDice: 0, punches: 0 };

// Both players have filled `filled` boxes, mine ending with this turn.
function tauntFacts({
  canRespond = true,
  erased = null,
  filled = 5,
  myPoints = 0,
  punch = null,
  theirFilled = filled,
  theirPoints = 0,
  theirTokens = 10,
  myTokens = 10,
  turn = {},
} = {}) {
  const played = {
    category: 'chance',
    dice: [1, 2, 2, 5, 6],
    roll_count: 4,
    score: 16,
    scratched: false,
    spend: noSpend,
    ...turn,
  };
  const others = Object.keys(lowCard).filter((category) => category !== played.category);
  const cardOf = (categories, points) => {
    const card = Object.fromEntries(Object.keys(lowCard).map((category) => [category, null]));
    categories.forEach((category, index) => (card[category] = index === 0 ? points : 0));
    return card;
  };
  const myCard = cardOf(others.slice(0, punch ? filled : filled - 1), myPoints);
  if (!punch) myCard[played.category] = played.score;
  const game = createGame(['Me', 'They']);
  const players = game.players.map((player, index) => ({
    ...player,
    id: index === 0 ? 'me' : 'they',
    scorecard: index === 0 ? myCard : cardOf(Object.keys(lowCard).slice(0, theirFilled), theirPoints),
    suckerTokens: index === 0 ? myTokens : theirTokens,
  }));
  return getTauntFacts({ canRespond, erased, game: { ...game, players }, playerId: 'me', punch, turn: played });
}

const landed = { chancePercent: 60, isCounterPunch: false, isRevengePunch: false, landed: true };
const missed = { ...landed, landed: false };
const sucker = { category: 'sucker', dice: [4, 4, 4, 4, 4], score: 50 };

test('a taunt never brags about a bad turn or shrugs at a good one', () => {
  const zero = tauntFacts({ turn: { category: 'sucker', score: 0 } });
  const good = tauntFacts({ turn: sucker });
  const soSo = tauntFacts();
  const deal = tauntFacts({ turn: { category: 'ones', score: 0, scratched: true } });
  assert.ok(zero.has('played-a-zero') && !zero.has('good-play') && !zero.has('so-so-score'));
  assert.ok(good.has('good-score') && good.has('scored-the-sucker') && !good.has('so-so-score'));
  assert.ok(soSo.has('so-so-score') && !soSo.has('tiny-score') && !soSo.has('good-score'));
  assert.ok(deal.has('scratch') && !deal.has('played-a-zero') && !deal.has('good-play'));
});

test('the turn that earns the upper bonus counts as a good one', () => {
  const game = createGame(['Me', 'They']);
  const card = { ...lowCard, chance: null, fives: 25, fours: 20, sixes: 18 };
  const players = game.players.map((player, index) => ({
    ...player,
    id: index === 0 ? 'me' : 'they',
    scorecard: index === 0 ? card : { ...lowCard, chance: null },
  }));
  const turn = { category: 'sixes', dice: [6, 6, 6, 1, 2], roll_count: 4, score: 18, scratched: false, spend: noSpend };
  const earned = getTauntFacts({ canRespond: true, game: { ...game, players }, playerId: 'me', punch: null, turn });
  assert.ok(earned.has('good-score') && !earned.has('so-so-score'));
});

test('a Sucker is only wasted, and points only tiny, when the turn was not a good one', () => {
  const rolled = (category, score) => tauntFacts({ turn: { category, dice: [6, 6, 6, 6, 6], score } });
  assert.ok(rolled('ones', 0).has('wasted-sucker'));
  assert.ok(!rolled('sixes', 30).has('wasted-sucker'));
  assert.ok(rolled('sixes', 80).has('sucker-bonus') && !rolled('sixes', 80).has('wasted-sucker'));
  assert.ok(tauntFacts({ turn: { category: 'twos', score: 4 } }).has('tiny-score'));
});

test('nobody is told to catch up or watch for the next punch once their card is full', () => {
  const facts = tauntFacts({ filled: 12, myPoints: 100, punch: missed, theirFilled: 13 });
  assert.ok(facts.has('ahead') && !facts.has('they-have-turns-left'));
  assert.ok(!facts.has('i-can-punch-again'));

  // With 12 boxes each, I finish my card and then their last turn ends the game.
  const canPunchAgain = (filled, theirFilled) =>
    tauntFacts({ filled, punch: missed, theirFilled }).has('i-can-punch-again');
  assert.ok(!canPunchAgain(12, 12));
  assert.ok(canPunchAgain(11, 12) && canPunchAgain(11, 11) && canPunchAgain(4, 5));
});

test('after a missed punch it is not the opponent’s move', () => {
  const miss = tauntFacts({ punch: missed });
  assert.ok(miss.has('punch-missed') && !miss.has('their-move') && !miss.has('good-play'));
  const hit = tauntFacts({ punch: landed });
  assert.ok(hit.has('punch-landed') && hit.has('their-move') && hit.has('good-play'));
  const pity = tauntFacts({ punch: landed, turn: { score: 0 } });
  assert.ok(pity.has('punched-a-zero') && !pity.has('good-play'));
});

test('a comeback is only promised while there are turns left to make it', () => {
  const dealt = (facts) => taunts.filter((line) => line.when.every((fact) => facts.has(fact)));
  const isAboutTrailing = (line) => line.when.some((fact) => fact === 'behind' || fact === 'way-behind');
  assert.ok(dealt(tauntFacts({ theirPoints: 100 })).some(isAboutTrailing));
  assert.ok(!dealt(tauntFacts({ filled: 13, theirFilled: 12, theirPoints: 100 })).some(isAboutTrailing));
});

test('the last turn of a game is only teased while it can still change the result', () => {
  const lastTurn = (options) => tauntFacts({ filled: 13, theirFilled: 12, ...options });
  assert.ok(lastTurn({}).has('their-last-chance'));
  assert.ok(!lastTurn({ theirPoints: 17 }).has('their-last-chance'), 'they have already won');
  assert.ok(!lastTurn({ myPoints: 44 }).has('their-last-chance'), 'they are 60 behind');
  // They could punch the 50 away, and 60 would become 10.
  assert.ok(!lastTurn({ myPoints: 10, turn: sucker }).has('they-need-a-miracle'));
  assert.ok(lastTurn({ myPoints: 10, theirTokens: 0, turn: sucker }).has('they-need-a-miracle'));
  assert.ok(lastTurn({ myPoints: 60, turn: sucker }).has('they-need-a-miracle'));
});

test('taunts about punching me need a turn they can still punch', () => {
  assert.ok(tauntFacts().has('they-can-punch'));
  assert.ok(tauntFacts({ theirTokens: 0 }).has('they-cant-punch'));
  for (const facts of [tauntFacts({ canRespond: false, theirTokens: 0 }), tauntFacts({ canRespond: false })]) {
    assert.ok(!facts.has('they-can-punch') && !facts.has('they-cant-punch'));
  }
});

test('every play offers a full, varied hand of taunts that all fit it', () => {
  const moments = {
    deal: tauntFacts({ turn: { category: 'ones', score: 0, scratched: true } }),
    firstTurn: tauntFacts({ filled: 1, theirFilled: 0 }),
    good: tauntFacts({ turn: { category: 'fullHouse', dice: [2, 2, 3, 3, 3], score: 25 } }),
    landed: tauntFacts({ punch: landed }),
    missed: tauntFacts({ punch: missed }),
    sucker: tauntFacts({ turn: sucker }),
    zero: tauntFacts({ turn: { category: 'sucker', score: 0 } }),
  };
  for (const [name, facts] of Object.entries(moments)) {
    assert.ok(taunts.filter((line) => line.when.every((fact) => facts.has(fact))).length >= 40, name);
    for (const hand of dealMany(dealTaunts, facts, 100)) {
      assert.equal(new Set(hand.map((line) => line.id)).size, tauntHandSize, name);
      assert.ok(hand.every((line) => line.when.every((fact) => facts.has(fact) && fact !== 'retired')));
    }
  }
});

// ----------------------------------------------------------- Punch replies

// `boxes` are filled besides the one the punch emptied.
function punchReplyFacts({
  boxes = 5,
  card = {},
  discount = 1,
  myEarlierTauntId = null,
  myPoints = 0,
  myTokens = 10,
  punch = {},
  theirBoxes = 5,
  theirPoints = 0,
  theirTokens = 7,
  theyTaunted = false,
  turn = {},
} = {}) {
  const erased = { category: 'chance', dice: [1, 2, 2, 5, 6], roll_count: 4, score: 16, scratched: false, ...turn };
  const cardOf = (categories, points) => {
    const card = Object.fromEntries(Object.keys(lowCard).map((category) => [category, null]));
    categories.forEach((category, index) => (card[category] = index === 0 ? points : 0));
    return card;
  };
  const others = Object.keys(lowCard).filter((category) => category !== erased.category);
  const game = createGame(['Me', 'They']);
  const [me, they] = game.players;
  const players = [
    {
      ...me,
      id: 'me',
      revengePunchDiscount: discount,
      scorecard: { ...cardOf(others.slice(0, boxes), myPoints), ...card },
      suckerTokens: myTokens,
    },
    {
      ...they,
      id: 'they',
      scorecard: cardOf(Object.keys(lowCard).slice(0, theirBoxes), theirPoints),
      suckerTokens: theirTokens,
    },
  ];
  return getPunchReplyFacts({
    game: { ...game, players },
    myEarlierTauntId,
    playerId: 'me',
    punch: { ...landed, ...punch },
    theyTaunted,
    turn: erased,
  });
}

const factList = (facts, ...ignored) => [...facts].filter((fact) => !ignored.includes(fact)).sort();

test('a punch reply knows what the punch erased', () => {
  const base = ['punched', 'hit-at-60-or-more', 'i-can-get-even'];
  const lost = (turn, options) => factList(punchReplyFacts({ turn, ...options }), ...base);
  assert.deepEqual(lost({}), ['lost-points']);
  assert.deepEqual(lost(sucker), ['lost-25-or-more', 'lost-a-sucker', 'lost-points']);
  assert.deepEqual(lost({ category: 'sucker', score: 0 }), ['lost-a-zero']);
  assert.deepEqual(lost({ category: 'ones', score: 0, scratched: true }), ['lost-a-sucker-deal', 'lost-a-zero']);
  assert.deepEqual(lost({ category: 'largeStraight', dice: [1, 2, 3, 4, 5], score: 40 }), [
    'lost-25-or-more',
    'lost-a-large-straight',
    'lost-points',
  ]);
  const upper = punchReplyFacts({
    boxes: 12,
    card: { fives: 25, fours: 20 },
    turn: { category: 'sixes', dice: [6, 6, 6, 1, 2], score: 18 },
  });
  assert.ok(upper.has('lost-my-bonus') && upper.has('punched-my-last-box'));
});

test('a punch reply knows the standings and the odds', () => {
  const has = (fact, options) => punchReplyFacts(options).has(fact);
  assert.ok(has('was-losing-anyway', { theirPoints: 36 }));
  assert.ok(!has('was-losing-anyway', { theirPoints: 35 }), 'the erased 16 left them only 19 behind');
  assert.ok(has('lost-the-lead', { theirPoints: 10 }));
  assert.ok(has('still-winning', { myPoints: 5 }));
  assert.ok(!has('still-winning', { boxes: 2, myPoints: 5 }), 'too early to brag');
  assert.ok(has('hit-at-20-or-less', { punch: { chancePercent: 20 } }));
  assert.ok(has('punched-again', { discount: 2 }));
  assert.ok(!has('punched-again'));
  assert.ok(has('they-gloated', { theyTaunted: true }));
  assert.ok(has('i-tempted-them', { myEarlierTauntId: 'punch-me' }));
  assert.ok(!has('i-tempted-them', { myEarlierTauntId: 'beat-that' }));
});

test('a punched player only threatens a punch they could throw', () => {
  const has = (fact, options) => punchReplyFacts(options).has(fact);
  // The first hit makes revenge cost 2.
  assert.ok(has('i-can-get-even', { myTokens: 2 }));
  assert.ok(has('i-cant-get-even', { myTokens: 1 }));
  assert.ok(has('i-can-get-even', { discount: 2, myTokens: 1 }));
  // Their next turn ends the game, or they have none.
  for (const options of [
    { boxes: 12, theirBoxes: 12 },
    { boxes: 12, theirBoxes: 13 },
  ]) {
    assert.ok(!has('i-can-get-even', options) && !has('i-cant-get-even', options));
  }
  assert.ok(has('they-cant-afford-another', { theirTokens: 2 }));
  assert.ok(!has('they-cant-afford-another', { theirTokens: 3 }));
  assert.ok(has('they-spent-their-last-token', { theirTokens: 0 }));
});

test('every punch reply is about the punch, and a lost Sucker always comes up', () => {
  const moments = {
    gloated: punchReplyFacts({ theyTaunted: true }),
    sucker: punchReplyFacts({ theyTaunted: true, turn: sucker }),
    zero: punchReplyFacts({ boxes: 1, theirBoxes: 0, turn: { category: 'ones', score: 0 } }),
  };
  for (const [name, facts] of Object.entries(moments)) {
    for (const hand of dealMany(dealTaunts, facts, 100)) {
      assert.equal(new Set(hand.map((line) => line.id)).size, tauntHandSize, name);
      assert.ok(hand.every((line) => line.when.includes('punched') && line.when.every((fact) => facts.has(fact))));
      if (name === 'gloated') assert.ok(hand.some((line) => line.when.includes('they-gloated')));
      if (name === 'sucker') assert.ok(hand.some((line) => line.when.includes('lost-a-sucker')));
    }
  }
  const offTurn = tauntFacts();
  assert.ok(!taunts.some((line) => line.when.includes('punched') && line.when.every((fact) => offTurn.has(fact))));
});

test('the turn after a punch is compared with the one it erased', () => {
  const replay = (score, erased, turn = {}) =>
    factList(tauntFacts({ erased, turn: { score, ...turn } })).filter((fact) => fact.startsWith('replay'));
  const chance = (score) => ({ category: 'chance', score });
  assert.deepEqual(replay(30, chance(20)), ['replay-beat-it', 'replayed-a-punch']);
  assert.deepEqual(replay(10, chance(20)), ['replay-fell-short', 'replayed-a-punch']);
  assert.deepEqual(replay(20, chance(20)), ['replayed-a-punch']);
  assert.deepEqual(replay(50, { category: 'sucker', score: 50 }, sucker), ['replay-sucker-again', 'replayed-a-punch']);
  assert.deepEqual(replay(30, null), []);
});

test('a replay that cost the upper bonus did not beat the turn it replaced', () => {
  const game = createGame(['Me', 'They']);
  const [me, they] = game.players;
  const scorecard = { ...me.scorecard, chance: 26, fives: 25, fours: 20 };
  const facts = getTauntFacts({
    canRespond: true,
    erased: { category: 'sixes', score: 18 },
    game: { ...game, players: [{ ...me, id: 'me', scorecard }, they] },
    playerId: 'me',
    punch: null,
    turn: { category: 'chance', dice: [6, 6, 5, 5, 4], roll_count: 4, score: 26, scratched: false, spend: noSpend },
  });
  assert.ok(facts.has('replay-fell-short') && !facts.has('replay-beat-it'));
});

// --------------------------------------------------------------- Rage Quits

test('Rage Quit replies fit the game as it was left', () => {
  const quit = ({ boxes, me = 0, they = 0, tokens = 3 }) => {
    const game = finishedGame({ me, they, theirTokens: tokens });
    const blank = Object.keys(lowCard).filter((category) => category !== 'chance');
    const [stayed, quitter] = game.players;
    blank.slice(Math.max(0, boxes - 1)).forEach((category) => (quitter.scorecard[category] = null));
    if (boxes === 0) {
      quitter.scorecard.chance = null;
      Object.keys(lowCard).forEach((category) => (stayed.scorecard[category] = null));
    }
    return getRageQuitReplyFacts({ ...game, rageQuit: { playerId: 'they' } });
  };
  assert.deepEqual([...quit({ boxes: 6, they: 30 })], ['they-were-ahead']);
  assert.deepEqual([...quit({ boxes: 6, me: 60, tokens: 0 })].sort(), ['they-were-broke', 'they-were-way-behind']);
  assert.deepEqual([...quit({ boxes: 0, tokens: 10 })].sort(), ['they-barely-started', 'they-had-tokens']);
  assert.deepEqual([...quit({ boxes: 11 })], ['they-were-nearly-done']);
  assert.deepEqual([...quit({ boxes: 13 })], ['they-were-nearly-done']);
  assert.equal(getRageQuitReplyFacts(finishedGame({ me: 1, they: 2 })).size, 0);

  for (const hand of dealMany(dealRageQuitReplies, quit({ boxes: 6 }), 100)) {
    assert.equal(new Set(hand.map((line) => line.id)).size, rageQuitReplyHandSize);
  }
});

// ----------------------------------------------------------------- Dealing

test('each hand is different, and every line that fits gets its turn', () => {
  const facts = getPartingShotFacts(finishedGame({ me: 220, they: 200 }), 'me', null);
  const hands = dealMany(dealPartingShots, facts, 1000);
  const fitting = partingShotLines.filter((line) => line.when.every((fact) => facts.has(fact)));
  assert.equal(new Set(hands.flat().map((line) => line.id)).size, fitting.length);
  assert.ok(new Set(hands.map((hand) => hand.map((line) => line.id).join())).size > 900);
});

test('up to half a hand is about the moment, each line a different side of it', () => {
  const facts = tauntFacts({ filled: 8, myPoints: 100, theirTokens: 0, turn: sucker });
  const common = ['their-move', 'good-score', 'good-play', 'so-so-score', 'i-have-turns-left'];
  for (const hand of dealMany(dealTaunts, facts, 100)) {
    const topics = hand.map((line) => line.when.filter((fact) => !common.includes(fact)).join()).filter(Boolean);
    assert.equal(topics.length, tauntHandSize / 2);
    assert.equal(new Set(topics).size, topics.length);
  }
});

test('lines not offered lately come first', () => {
  const facts = tauntFacts();
  const recent = [];
  const seen = new Set();
  const rounds = 6;
  for (let round = 0; round < rounds; round += 1) {
    for (const line of dealTaunts(facts, { random: seededRandom(round + 1), recent })) {
      seen.add(line.id);
      recent.push(line.id);
    }
  }
  assert.equal(seen.size, rounds * tauntHandSize, 'no repeats while fresh lines remain');
});

test('a moment that lasts all game does not fill every hand with its few lines', () => {
  const facts = tauntFacts({ myTokens: 10, theirTokens: 4 });
  const recent = [];
  const offered = [];
  for (let round = 0; round < 8; round += 1) {
    const hand = dealTaunts(facts, { random: seededRandom(round + 1), recent });
    assert.equal(hand.length, tauntHandSize);
    recent.push(...hand.map((line) => line.id));
    offered.push(...hand.filter((line) => line.when.includes('token-rich')).map((line) => line.id));
  }
  assert.ok(offered.length > 0);
  assert.equal(new Set(offered).size, offered.length);
});
