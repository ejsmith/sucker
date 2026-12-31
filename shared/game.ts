export type DieValue = 1 | 2 | 3 | 4 | 5 | 6;

export type Dice = [DieValue, DieValue, DieValue, DieValue, DieValue];

export type ScoreCategory =
  | 'ones'
  | 'twos'
  | 'threes'
  | 'fours'
  | 'fives'
  | 'sixes'
  | 'threeOfAKind'
  | 'fourOfAKind'
  | 'fullHouse'
  | 'smallStraight'
  | 'largeStraight'
  | 'sucker'
  | 'chance';

export type Scorecard = Record<ScoreCategory, number | null>;

export type Player = {
  id: string;
  name: string;
  suckerTokens: number;
  // Successful hits received since this player's last punch attempt, capped at two.
  revengePunchDiscount?: 1 | 2;
  suckerBonusCategories: ScoreCategory[];
  scorecard: Scorecard;
};

export type GamePhase = 'rolling' | 'scoring' | 'complete';

// A forfeit. The other player wins no matter the score.
export type RageQuit = {
  playerId: string;
  // The winner's one canned reply.
  replyId?: string;
};

// Canned end-game trash talk, in the order sent. Each player gets one line.
// Lines are cataloged in partingShots.ts.
export type PartingShot = {
  lineId: string;
  playerId: string;
};

// A forfeit by inactivity: this player let their turn run out. Not a rage quit.
export type TimedOut = {
  playerId: string;
};

// What the current player has bought so far this turn. Cleared when the turn
// is scored; mulliganing a scored turn carries its spend into the replay.
export type TurnSpend = {
  extraRolls: number;
  mulligans: number;
  // What those Mulligans cost, when it may differ from today's price.
  mulliganTokens?: number;
};

export type GameState = {
  id: string;
  // Set after any punch misses; expires when this player starts their next turn.
  counterPunchPlayerId?: string;
  counterPunchCost?: 1 | 2;
  players: Player[];
  currentPlayerIndex: number;
  dice: Dice;
  extraRollsAvailable: number;
  held: [boolean, boolean, boolean, boolean, boolean];
  rollNumber: number;
  phase: GamePhase;
  rageQuit?: RageQuit;
  partingShots?: PartingShot[];
  timedOut?: TimedOut;
  turnSpend?: TurnSpend;
};

export const scoreCategories: ScoreCategory[] = [
  'ones',
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'threeOfAKind',
  'fourOfAKind',
  'fullHouse',
  'smallStraight',
  'largeStraight',
  'sucker',
  'chance',
];

export const categoryLabels: Record<ScoreCategory, string> = {
  ones: 'Ones',
  twos: 'Twos',
  threes: 'Threes',
  fours: 'Fours',
  fives: 'Fives',
  sixes: 'Sixes',
  threeOfAKind: '3 of a kind',
  fourOfAKind: '4 of a kind',
  fullHouse: 'Full house',
  smallStraight: 'Small straight',
  largeStraight: 'Large straight',
  sucker: 'Sucker',
  chance: 'Chance',
};

export const maxRollsPerTurn = 4;
export const startingSuckerTokens = 10;
export const extraSuckerBonusPoints = 50;
export const suckerTokenCosts = {
  extraRoll: 1,
  mulligan: 2,
  suckerPunch: 3,
  counterPunch: 2,
} as const;

export const suckerPunchChanceByDie = {
  1: 10,
  2: 20,
  3: 30,
  4: 45,
  5: 60,
  6: 75,
} as const satisfies Record<DieValue, number>;

export type SuckerPunchOutcome = {
  chanceDie: DieValue;
  chancePercent: number;
  landed: boolean;
  rollPercent: number;
  isCounterPunch?: boolean;
  isRevengePunch?: boolean;
  tokenCost?: number;
};

export type SuckerPunchKind = 'regular' | 'counter' | 'revenge';

function getCounterPunchCost(game: GameState, playerId: string): number {
  return game.counterPunchPlayerId === playerId &&
    game.players[game.currentPlayerIndex]?.id === playerId &&
    game.phase === 'rolling' &&
    game.rollNumber === 0
    ? (game.counterPunchCost ?? suckerTokenCosts.counterPunch)
    : suckerTokenCosts.suckerPunch;
}

function getRevengePunchCost(game: GameState, playerId: string): number {
  const discount =
    game.phase === 'complete' ? 0 : (game.players.find((player) => player.id === playerId)?.revengePunchDiscount ?? 0);
  return suckerTokenCosts.suckerPunch - discount;
}

export function getSuckerPunchCost(game: GameState, playerId: string): number {
  return Math.min(getCounterPunchCost(game, playerId), getRevengePunchCost(game, playerId));
}

export function getSuckerPunchKind(game: GameState, playerId: string): SuckerPunchKind {
  const counterCost = getCounterPunchCost(game, playerId);
  if (getRevengePunchCost(game, playerId) < counterCost) return 'revenge';
  return counterCost < suckerTokenCosts.suckerPunch ? 'counter' : 'regular';
}

export function clearRevengePunchDiscount(player: Player): Player {
  const { revengePunchDiscount: _expired, ...nextPlayer } = player;
  return nextPlayer;
}

export function expireCounterPunch(game: GameState, playerId: string): GameState {
  if (game.counterPunchPlayerId !== playerId) {
    return game;
  }

  const { counterPunchPlayerId: _expired, counterPunchCost: _expiredCost, ...nextGame } = game;
  return nextGame;
}

export function rageQuitGame(game: GameState, playerId: string): GameState {
  if (game.phase === 'complete') {
    throw new Error('This game is already over.');
  }
  if (!game.players.some((player) => player.id === playerId)) {
    throw new Error('Player is not in this game.');
  }

  // Unused counterpunches and revenge discounts expire like any game end.
  const { counterPunchPlayerId: _counter, counterPunchCost: _counterCost, ...nextGame } = game;
  return {
    ...nextGame,
    phase: 'complete',
    players: game.players.map(clearRevengePunchDiscount),
    rageQuit: { playerId },
  };
}

// The server ends a game this way when the current player's turn runs out.
export function timeOutGame(game: GameState, playerId: string): GameState {
  if (game.phase === 'complete') {
    throw new Error('This game is already over.');
  }
  if (!game.players.some((player) => player.id === playerId)) {
    throw new Error('Player is not in this game.');
  }

  const { counterPunchPlayerId: _counter, counterPunchCost: _counterCost, ...nextGame } = game;
  return {
    ...nextGame,
    phase: 'complete',
    players: game.players.map(clearRevengePunchDiscount),
    timedOut: { playerId },
  };
}

export function getForfeiterId(game: GameState): string | null {
  return game.rageQuit?.playerId ?? game.timedOut?.playerId ?? null;
}

export function getWinnerId(game: GameState): string | null {
  const forfeiterId = getForfeiterId(game);
  if (forfeiterId) {
    return game.players.find((player) => player.id !== forfeiterId)?.id ?? null;
  }

  const [first, second] = [...game.players].sort(
    (left, right) => totalScore(right.scorecard) - totalScore(left.scorecard),
  );
  return first && second && totalScore(first.scorecard) > totalScore(second.scorecard) ? first.id : null;
}

export function applySuckerPunchOpportunity(
  game: GameState,
  actorPlayerId: string,
  targetPlayerId: string,
  outcome: SuckerPunchOutcome,
): GameState {
  const { counterPunchPlayerId: _previous, counterPunchCost: _previousCost, ...nextGame } = game;
  // Revenge pricing must not accelerate the separate consecutive-miss chain.
  const counterCost = getCounterPunchCost(game, actorPlayerId);
  nextGame.players = game.players.map((player) => {
    if (player.id === actorPlayerId) return clearRevengePunchDiscount(player);
    if (player.id === targetPlayerId && outcome.landed) {
      return { ...player, revengePunchDiscount: Math.min(2, (player.revengePunchDiscount ?? 0) + 1) as 1 | 2 };
    }
    return player;
  });
  return outcome.landed
    ? nextGame
    : {
        ...nextGame,
        counterPunchPlayerId: targetPlayerId,
        counterPunchCost: counterCost === suckerTokenCosts.suckerPunch ? 2 : 1,
      };
}

const upperValues = {
  ones: 1,
  twos: 2,
  threes: 3,
  fours: 4,
  fives: 5,
  sixes: 6,
} satisfies Record<UpperCategory, DieValue>;

type UpperCategory = Extract<ScoreCategory, 'ones' | 'twos' | 'threes' | 'fours' | 'fives' | 'sixes'>;

export function createEmptyScorecard(): Scorecard {
  return scoreCategories.reduce((scorecard, category) => {
    scorecard[category] = null;
    return scorecard;
  }, {} as Scorecard);
}

export function createGame(playerNames: string[]): GameState {
  const players: Player[] = playerNames.map((name, index) => ({
    id: `player-${index + 1}`,
    name,
    suckerTokens: startingSuckerTokens,
    suckerBonusCategories: [],
    scorecard: createEmptyScorecard(),
  }));

  return {
    id: `local-${Date.now()}`,
    players,
    currentPlayerIndex: 0,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    rollNumber: 0,
    phase: 'rolling',
  };
}

export function availableCategories(scorecard: Scorecard): ScoreCategory[] {
  return scoreCategories.filter((category) => scorecard[category] === null);
}

export function rollCurrentDice(game: GameState, random = Math.random): GameState {
  if (game.phase === 'complete' || game.rollNumber >= maxAvailableRolls(game)) {
    return game;
  }

  const dice = game.dice.map((die, index) => (game.held[index] ? die : rollDie(random))) as Dice;

  return {
    ...expireCounterPunch(game, game.players[game.currentPlayerIndex].id),
    dice,
    rollNumber: game.rollNumber + 1,
    phase: 'scoring',
  };
}

export function toggleHold(game: GameState, index: number): GameState {
  if (game.rollNumber === 0 || game.phase === 'complete') {
    return game;
  }

  const held = [...game.held] as GameState['held'];
  held[index] = !held[index];
  return { ...game, held };
}

export function scoreTurn(game: GameState, category: ScoreCategory): GameState {
  const currentPlayer = game.players[game.currentPlayerIndex];
  if (currentPlayer.scorecard[category] !== null || game.rollNumber === 0 || game.phase === 'complete') {
    return game;
  }

  const turnScore = scoreCategoryForScorecard(game.dice, category, currentPlayer.scorecard);
  const extraSuckerBonus = hasExtraSuckerBonus(game.dice, category, currentPlayer.scorecard);
  return applyScore(game, category, turnScore, extraSuckerBonus, 0);
}

export function scratchScoreBox(game: GameState, category: ScoreCategory): GameState {
  const currentPlayer = game.players[game.currentPlayerIndex];
  if (currentPlayer.scorecard[category] !== null || game.phase === 'complete') {
    return game;
  }

  return applyScore(game, category, 0, false, 1);
}

export function maxAvailableRolls(game: Pick<GameState, 'extraRollsAvailable'>): number {
  return maxRollsPerTurn + Math.max(0, game.extraRollsAvailable ?? 0);
}

export function rollsRemaining(game: Pick<GameState, 'extraRollsAvailable' | 'rollNumber'>): number {
  return Math.max(0, maxAvailableRolls(game) - game.rollNumber);
}

export function purchaseExtraRoll(game: GameState): GameState {
  const currentPlayer = game.players[game.currentPlayerIndex];
  if (game.phase === 'complete' || !currentPlayer || currentPlayer.suckerTokens < suckerTokenCosts.extraRoll) {
    return game;
  }

  return {
    ...expireCounterPunch(game, currentPlayer.id),
    extraRollsAvailable: Math.max(0, game.extraRollsAvailable ?? 0) + 1,
    players: updateCurrentPlayerTokens(game, -suckerTokenCosts.extraRoll),
    turnSpend: addTurnSpend(game.turnSpend, 'extraRolls'),
  };
}

export function mulliganCurrentTurn(game: GameState): GameState {
  const currentPlayer = game.players[game.currentPlayerIndex];
  if (game.phase === 'complete' || !currentPlayer || currentPlayer.suckerTokens < suckerTokenCosts.mulligan) {
    return game;
  }

  return {
    ...expireCounterPunch(game, currentPlayer.id),
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    phase: 'rolling',
    players: updateCurrentPlayerTokens(game, -suckerTokenCosts.mulligan),
    rollNumber: 0,
    turnSpend: addTurnSpend(game.turnSpend, 'mulligans'),
  };
}

export function addTurnSpend(spend: TurnSpend | undefined, item: 'extraRolls' | 'mulligans'): TurnSpend {
  const current = spend ?? { extraRolls: 0, mulligans: 0 };
  return { ...current, [item]: current[item] + 1 };
}

// Whether a player told to replay a punched turn has yet to start on it. A
// Mulligan goes back to roll 0, but by then they have rolled.
export function isReplayUntouched(game: Pick<GameState, 'rollNumber' | 'turnSpend'>): boolean {
  return game.rollNumber === 0 && !game.turnSpend?.mulligans;
}

export function getTurnSpendTokens(spend: TurnSpend | null | undefined): number {
  if (!spend) return 0;
  return (
    spend.extraRolls * suckerTokenCosts.extraRoll +
    (spend.mulliganTokens ?? spend.mulligans * suckerTokenCosts.mulligan)
  );
}

// The next turn starts with nothing bought.
export function clearTurnSpend(game: GameState): GameState {
  if (!game.turnSpend) return game;
  const next = { ...game };
  delete next.turnSpend;
  return next;
}

export function scoreCategory(dice: Dice, category: ScoreCategory): number {
  const counts = countDice(dice);
  const total = sumDice(dice);

  switch (category) {
    case 'ones':
    case 'twos':
    case 'threes':
    case 'fours':
    case 'fives':
    case 'sixes':
      return scoreUpperCategory(counts, category);
    case 'threeOfAKind':
      return hasOfAKind(counts, 3) ? total : 0;
    case 'fourOfAKind':
      return hasOfAKind(counts, 4) ? total : 0;
    case 'fullHouse':
      return hasFullHouse(counts) ? 25 : 0;
    case 'smallStraight':
      return hasStraight(dice, 4) ? 30 : 0;
    case 'largeStraight':
      return hasStraight(dice, 5) ? 40 : 0;
    case 'sucker':
      return hasOfAKind(counts, 5) ? 50 : 0;
    case 'chance':
      return total;
    default:
      return assertNever(category);
  }
}

export function scoreCategoryForScorecard(dice: Dice, category: ScoreCategory, scorecard: Scorecard): number {
  return scoreCategory(dice, category) + (hasExtraSuckerBonus(dice, category, scorecard) ? extraSuckerBonusPoints : 0);
}

export function totalScore(scorecard: Scorecard): number {
  return scoreCategories.reduce((total, category) => total + (scorecard[category] ?? 0), 0) + upperBonus(scorecard);
}

// The top six boxes earn a bonus once they reach the target.
export const upperBonusTarget = 63;
export const upperBonusPoints = 35;

export function upperBonus(scorecard: Scorecard): number {
  return upperSectionBaseScore(scorecard) >= upperBonusTarget ? upperBonusPoints : 0;
}

export function upperSectionBaseScore(scorecard: Scorecard): number {
  return (['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'] as const).reduce((total, category) => {
    const storedScore = scorecard[category] ?? 0;
    const baseScore = storedScore >= extraSuckerBonusPoints ? storedScore - extraSuckerBonusPoints : storedScore;
    return total + baseScore;
  }, 0);
}

export function rollDie(random: () => number = Math.random): DieValue {
  return (Math.floor(random() * 6) + 1) as DieValue;
}

export function rollSuckerPunchOutcome(random: () => number = Math.random): SuckerPunchOutcome {
  return resolveSuckerPunchOutcome(rollDie(random), random);
}

export function resolveSuckerPunchOutcome(chanceDie: DieValue, random: () => number = Math.random): SuckerPunchOutcome {
  const chancePercent = suckerPunchChanceByDie[chanceDie];
  const rollPercent = Math.floor(random() * 100) + 1;

  return {
    chanceDie,
    chancePercent,
    landed: rollPercent <= chancePercent,
    rollPercent,
  };
}

export function isSuckerRoll(dice: Dice): boolean {
  return dice.every((die) => die === dice[0]);
}

export function toDice(values: unknown): Dice {
  if (!Array.isArray(values) || values.length !== 5 || values.some((value) => !isDieValue(value))) {
    throw new Error('Stored turn has invalid dice.');
  }

  return values as Dice;
}

export function toHeldDice(values: unknown): GameState['held'] {
  if (!Array.isArray(values) || values.length !== 5 || values.some((value) => typeof value !== 'boolean')) {
    throw new Error('Stored game has invalid held dice.');
  }

  return values as GameState['held'];
}

export function toScoreCategory(value: string): ScoreCategory {
  if (!scoreCategories.includes(value as ScoreCategory)) {
    throw new Error(`Stored turn has invalid category: ${value}`);
  }

  return value as ScoreCategory;
}

export function toGameState(value: unknown): GameState {
  const game = toRecord(value, 'Stored game state is invalid.');
  const players = toArray(game.players, 'Stored game has invalid players.').map(toPlayer);
  const currentPlayerIndex = toNonNegativeInteger(game.currentPlayerIndex, 'Stored game has invalid current player.');

  if (players.length === 0 || currentPlayerIndex >= players.length) {
    throw new Error('Stored game has invalid current player.');
  }

  const counterPunchPlayerId = game.counterPunchPlayerId;
  if (counterPunchPlayerId !== undefined && !players.some((player) => player.id === counterPunchPlayerId)) {
    throw new Error('Stored game has invalid counterpunch player.');
  }
  const counterPunchCost = game.counterPunchCost;
  if (
    counterPunchCost !== undefined &&
    (counterPunchPlayerId === undefined || (counterPunchCost !== 1 && counterPunchCost !== 2))
  ) {
    throw new Error('Stored game has invalid counterpunch cost.');
  }
  const rageQuit = game.rageQuit === undefined ? undefined : toRageQuit(game.rageQuit, players);
  const partingShots = game.partingShots === undefined ? undefined : toPartingShots(game.partingShots, players);
  const timedOut = game.timedOut === undefined ? undefined : toTimedOut(game.timedOut, players);
  const turnSpend = game.turnSpend === undefined ? undefined : toTurnSpend(game.turnSpend);

  return {
    ...(typeof counterPunchPlayerId === 'string' ? { counterPunchPlayerId } : {}),
    ...(counterPunchCost === 1 || counterPunchCost === 2 ? { counterPunchCost } : {}),
    ...(rageQuit ? { rageQuit } : {}),
    ...(partingShots ? { partingShots } : {}),
    ...(timedOut ? { timedOut } : {}),
    ...(turnSpend ? { turnSpend } : {}),
    currentPlayerIndex,
    dice: toDice(game.dice),
    extraRollsAvailable: toOptionalNonNegativeInteger(
      game.extraRollsAvailable,
      0,
      'Stored game has invalid extra rolls.',
    ),
    held: toHeldDice(game.held),
    id: toString(game.id, 'Stored game has invalid id.'),
    phase: toGamePhase(game.phase),
    players,
    rollNumber: toNonNegativeInteger(game.rollNumber, 'Stored game has invalid roll number.'),
  };
}

function applyScore(
  game: GameState,
  category: ScoreCategory,
  turnScore: number,
  extraSuckerBonus: boolean,
  tokenDelta: number,
): GameState {
  const players = game.players.map((player, index) => {
    if (index !== game.currentPlayerIndex) {
      return player;
    }

    return {
      ...player,
      suckerBonusCategories: extraSuckerBonus
        ? [...(player.suckerBonusCategories ?? []), category]
        : (player.suckerBonusCategories ?? []),
      suckerTokens: Math.max(0, player.suckerTokens + tokenDelta),
      scorecard: {
        ...player.scorecard,
        [category]: turnScore,
      },
    };
  });

  const complete = players.every((player) => availableCategories(player.scorecard).length === 0);
  const nextGame = expireCounterPunch(game, game.players[game.currentPlayerIndex].id);

  return {
    ...clearTurnSpend(
      complete && nextGame.counterPunchPlayerId
        ? expireCounterPunch(nextGame, nextGame.counterPunchPlayerId)
        : nextGame,
    ),
    players: complete ? players.map(clearRevengePunchDiscount) : players,
    currentPlayerIndex: complete ? game.currentPlayerIndex : (game.currentPlayerIndex + 1) % game.players.length,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    rollNumber: 0,
    phase: complete ? 'complete' : 'rolling',
  };
}

function updateCurrentPlayerTokens(game: GameState, delta: number): Player[] {
  return game.players.map((player, index) =>
    index === game.currentPlayerIndex
      ? {
          ...player,
          suckerTokens: Math.max(0, player.suckerTokens + delta),
        }
      : player,
  );
}

function countDice(dice: Dice): Record<DieValue, number> {
  return dice.reduce(
    (counts, die) => {
      counts[die] += 1;
      return counts;
    },
    { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 } as Record<DieValue, number>,
  );
}

function hasOfAKind(counts: Record<DieValue, number>, size: number): boolean {
  return Object.values(counts).some((count) => count >= size);
}

export function hasExtraSuckerBonus(dice: Dice, category: ScoreCategory, scorecard: Scorecard): boolean {
  return category !== 'sucker' && (scorecard.sucker ?? 0) > 0 && isSuckerRoll(dice);
}

function scoreUpperCategory(counts: Record<DieValue, number>, category: UpperCategory): number {
  const face = upperValues[category];
  return counts[face] * face;
}

function hasFullHouse(counts: Record<DieValue, number>): boolean {
  const values = Object.values(counts);
  return values.includes(3) && values.includes(2);
}

function hasStraight(dice: Dice, length: 4 | 5): boolean {
  const faces = [...new Set(dice)].sort().join('');
  const runs = length === 4 ? ['1234', '2345', '3456'] : ['12345', '23456'];
  return runs.some((run) => faces.includes(run));
}

function sumDice(dice: Dice): number {
  return dice.reduce((sum, die) => sum + die, 0);
}

function toPlayer(value: unknown): Player {
  const player = toRecord(value, 'Stored game has invalid player.');
  const revengePunchDiscount = player.revengePunchDiscount;
  if (revengePunchDiscount !== undefined && revengePunchDiscount !== 1 && revengePunchDiscount !== 2) {
    throw new Error('Stored game has invalid revenge punch discount.');
  }

  return {
    ...(revengePunchDiscount === 1 || revengePunchDiscount === 2 ? { revengePunchDiscount } : {}),
    id: toString(player.id, 'Stored game has invalid player id.'),
    name: toString(player.name, 'Stored game has invalid player name.'),
    scorecard: toScorecard(player.scorecard),
    suckerBonusCategories: toArray(player.suckerBonusCategories, 'Stored game has invalid sucker bonuses.').map(
      (category) => toScoreCategory(toString(category, 'Stored game has invalid sucker bonus category.')),
    ),
    suckerTokens: toNonNegativeInteger(player.suckerTokens, 'Stored game has invalid token count.'),
  };
}

function toRageQuit(value: unknown, players: Player[]): RageQuit {
  const rageQuit = toRecord(value, 'Stored game has invalid rage quit.');
  const playerId = toString(rageQuit.playerId, 'Stored game has invalid rage quit player.');
  if (!players.some((player) => player.id === playerId)) {
    throw new Error('Stored game has invalid rage quit player.');
  }
  const replyId = rageQuit.replyId;
  if (replyId !== undefined && typeof replyId !== 'string') {
    throw new Error('Stored game has invalid rage quit reply.');
  }

  return {
    playerId,
    ...(typeof replyId === 'string' ? { replyId } : {}),
  };
}

function toPartingShots(value: unknown, players: Player[]): PartingShot[] {
  return toArray(value, 'Stored game has invalid parting shots.').map((item) => {
    const shot = toRecord(item, 'Stored game has invalid parting shot.');
    const playerId = toString(shot.playerId, 'Stored game has invalid parting shot player.');
    if (!players.some((player) => player.id === playerId)) {
      throw new Error('Stored game has invalid parting shot player.');
    }

    return { lineId: toString(shot.lineId, 'Stored game has invalid parting shot line.'), playerId };
  });
}

function toTimedOut(value: unknown, players: Player[]): TimedOut {
  const timedOut = toRecord(value, 'Stored game has invalid timeout.');
  const playerId = toString(timedOut.playerId, 'Stored game has invalid timeout player.');
  if (!players.some((player) => player.id === playerId)) {
    throw new Error('Stored game has invalid timeout player.');
  }

  return { playerId };
}

function toTurnSpend(value: unknown): TurnSpend {
  const spend = toRecord(value, 'Stored game has invalid turn spend.');
  return {
    extraRolls: toNonNegativeInteger(spend.extraRolls, 'Stored game has invalid turn spend.'),
    mulligans: toNonNegativeInteger(spend.mulligans, 'Stored game has invalid turn spend.'),
  };
}

function toScorecard(value: unknown): Scorecard {
  const storedScorecard = toRecord(value, 'Stored game has invalid scorecard.');
  const scorecard = createEmptyScorecard();

  for (const category of scoreCategories) {
    const score = storedScorecard[category];
    if (score !== null && (typeof score !== 'number' || !Number.isInteger(score) || score < 0)) {
      throw new Error(`Stored game has invalid score for ${category}.`);
    }
    scorecard[category] = score;
  }

  return scorecard;
}

function toGamePhase(value: unknown): GamePhase {
  if (value !== 'rolling' && value !== 'scoring' && value !== 'complete') {
    throw new Error('Stored game has invalid phase.');
  }

  return value;
}

function toRecord(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(message);
  }

  return value as Record<string, unknown>;
}

function toArray(value: unknown, message: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(message);
  }

  return value;
}

function toString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(message);
  }

  return value;
}

function toNonNegativeInteger(value: unknown, message: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(message);
  }

  return value;
}

function toOptionalNonNegativeInteger(value: unknown, fallback: number, message: string): number {
  if (value === undefined || value === null) {
    return fallback;
  }

  return toNonNegativeInteger(value, message);
}

function isDieValue(value: unknown): value is DieValue {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled score category: ${value}`);
}
