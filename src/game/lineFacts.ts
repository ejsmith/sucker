import type { FeatKey } from '../../shared/feats';
import {
  extraSuckerBonusPoints,
  getSuckerPunchCost,
  getTurnSpendTokens,
  isSuckerRoll,
  scoreCategories,
  totalScore,
  upperBonus,
  upperBonusPoints,
  type Dice,
  type GameState,
  type Player,
  type ScoreCategory,
  type TurnSpend,
} from '../../shared/game';
import {
  getPartingShotResult,
  getPartingShotTheme,
  hasOpponentSpoken,
  type PartingShotFact,
} from '../../shared/partingShots';
import type { RageQuitReplyFact } from '../../shared/rageQuit';
import { doesTauntInvitePunch, getTurnTauntScenario, type TauntFact, type TauntId } from '../../shared/taunts';

// What is true right now, for choosing canned lines. A line is only offered
// when every fact it lists is in here, so each fact must mean exactly what its
// comment in the line file says.

const keptTokens = 5;
const longLead = 60;
const goodScore = 24;

// The part of a loaded recap that last words draw on.
export type PartingShotRecap = {
  leadChanges: number;
  players: { playerId: string; punches: { thrown: number } }[];
  results: Record<
    string,
    { feats: { key: FeatKey }[]; ratingAfter: number | null; ratingBefore: number | null } | undefined
  >;
};

// How a finished game went for the player about to speak. Without the recap
// (still loading, or it failed) only what the final scorecards show is known.
export function getPartingShotFacts(
  game: GameState,
  playerId: string,
  recap: PartingShotRecap | null,
): Set<PartingShotFact> {
  const result = getPartingShotResult(game, playerId);
  const { me, they } = findPlayers(game, playerId);
  if (!result || !me || !they) return new Set();

  const margin = Math.abs(totalScore(me.scorecard) - totalScore(they.scorecard));
  const [winner, loser] = result === 'won' ? [me, they] : [they, me];
  const decided = result !== 'tied';
  const theirLine = game.partingShots?.find((shot) => shot.playerId === they.id);
  const theme = theirLine && getPartingShotTheme(theirLine.lineId);

  const facts = collect<PartingShotFact>({
    [result]: true,
    'by-one': margin === 1,
    'by-5-or-less': decided && margin <= 5,
    'by-30-or-more': margin >= 30,
    'by-75-or-more': margin >= 75,
    'i-scored-300': totalScore(me.scorecard) >= 300,
    'they-scored-300': totalScore(they.scorecard) >= 300,
    'i-scored-sucker': me.scorecard.sucker === 50,
    'they-scored-sucker': they.scorecard.sucker === 50,
    'i-zeroed-sucker': me.scorecard.sucker === 0,
    'they-zeroed-sucker': they.scorecard.sucker === 0,
    'i-had-no-zeros': countZeros(me) === 0,
    'i-had-4-zeros': countZeros(me) >= 4,
    'they-had-4-zeros': countZeros(they) >= 4,
    'sucker-decided-it': decided && winner.scorecard.sucker === 50 && loser.scorecard.sucker !== 50 && margin < 50,
    'bonus-decided-it':
      decided && upperBonus(winner.scorecard) > 0 && upperBonus(loser.scorecard) === 0 && margin < upperBonusPoints,
    'i-had-tokens-left': me.suckerTokens >= keptTokens,
    'they-had-tokens-left': they.suckerTokens >= keptTokens,
    'i-was-broke': me.suckerTokens === 0,
    'they-were-broke': they.suckerTokens === 0,
    'speaking-first': !theirLine,
    replying: hasOpponentSpoken(game.partingShots, me.id),
    ...(theme ? { [`they-said:${theme}`]: true } : {}),
  });
  if (!recap) return facts;

  const [mine, theirs] = [recap.results[me.id], recap.results[they.id]];
  const punchesBy = (player: Player) =>
    recap.players.find((candidate) => candidate.playerId === player.id)?.punches.thrown ?? null;
  const ratingChange =
    mine?.ratingBefore != null && mine.ratingAfter != null
      ? Math.round(mine.ratingAfter) - Math.round(mine.ratingBefore)
      : 0;
  const hasFeat = (player: Player, key: FeatKey) =>
    Boolean(recap.results[player.id]?.feats.some((feat) => feat.key === key));

  return new Set([
    ...facts,
    ...(mine?.feats ?? []).map((feat): PartingShotFact => `i:${feat.key}`),
    ...(theirs?.feats ?? []).map((feat): PartingShotFact => `they:${feat.key}`),
    ...collect<PartingShotFact>({
      'i-never-punched': punchesBy(me) === 0,
      'they-never-punched': punchesBy(they) === 0,
      'nobody-punched': punchesBy(me) === 0 && punchesBy(they) === 0,
      'lead-changed-4-times': recap.leadChanges >= 4,
      'i-gained-rating': ratingChange > 0,
      'i-lost-rating': ratingChange < 0,
      'winner-owns-loser': decided && (hasFeat(winner, 'got_your_number') || hasFeat(loser, 'pigeon')),
    }),
  ]);
}

export type TauntTurn = {
  category: ScoreCategory;
  dice: Dice;
  roll_count: number;
  score: number;
  scratched: boolean;
  spend: TurnSpend | null;
};

export type ErasedTurn = Pick<TauntTurn, 'category' | 'score'>;

export type TauntPunch = {
  chancePercent: number | null;
  isCounterPunch: boolean;
  isRevengePunch: boolean;
  landed: boolean;
};

// The moment a taunt answers: the turn this player just finished, or their
// punch at the turn the opponent just finished.
export function getTauntFacts({
  canRespond,
  erased = null,
  game,
  playerId,
  punch,
  turn,
}: {
  // The opponent may still punch the turn.
  canRespond: boolean;
  // The turn a punch erased, when this one replayed it.
  erased?: ErasedTurn | null;
  game: GameState;
  playerId: string;
  punch: TauntPunch | null;
  turn: TauntTurn;
}): Set<TauntFact> {
  const { me, they } = findPlayers(game, playerId);
  if (!me || !they) return new Set();

  const lead = totalScore(me.scorecard) - totalScore(they.scorecard);
  const theyCanPay = they.suckerTokens >= getSuckerPunchCost(game, they.id);
  const theyCanPunch = !punch && canRespond && theyCanPay;
  // My lead if they land that punch.
  const safeLead = theyCanPunch ? totalScore(withoutTurn(me, turn)) - totalScore(they.scorecard) : lead;
  const [myBoxes, theirBoxes] = [countFilled(me), countFilled(they)];
  const settledIn = myBoxes >= 3 && theirBoxes >= 3;
  const onlyTheirLastTurnLeft = myBoxes === scoreCategories.length && theirBoxes === scoreCategories.length - 1;

  return new Set([
    ...(punch ? getPunchFacts(punch, turn) : getTurnFacts(turn, me)),
    ...(punch || !erased ? [] : getReplayFacts(turn, erased, me)),
    ...collect<TauntFact>({
      'their-move': !punch || punch.landed,
      ahead: settledIn && lead >= 20,
      'way-ahead': settledIn && lead >= longLead,
      behind: settledIn && lead <= -20,
      'way-behind': settledIn && lead <= -longLead,
      'neck-and-neck': settledIn && myBoxes === theirBoxes && Math.abs(lead) <= 5,
      'my-first-turn': !punch && myBoxes === 1,
      'i-have-turns-left': myBoxes < scoreCategories.length,
      'they-have-turns-left': theirBoxes < scoreCategories.length,
      'i-can-punch-again': theirBoxes < scoreCategories.length && myBoxes + theirBoxes < 2 * scoreCategories.length - 2,
      'their-last-chance': onlyTheirLastTurnLeft && lead >= 0 && lead < longLead,
      'they-need-a-miracle': onlyTheirLastTurnLeft && safeLead >= longLead,
      'they-can-punch': theyCanPunch,
      'they-cant-punch': !punch && canRespond && !theyCanPay,
      'i-owe-a-punch': (me.revengePunchDiscount ?? 0) > 0,
      'token-rich': me.suckerTokens - they.suckerTokens >= 5,
    }),
  ]);
}

function getTurnFacts(turn: TauntTurn, me: Player): Set<TauntFact> {
  const scenario = getTurnTauntScenario(turn);
  const earnedBonus = upperBonus(me.scorecard) > 0 && upperBonus(withoutTurn(me, turn)) === 0;
  const isGood = turn.score >= goodScore || earnedBonus;
  const rolledSucker = scenario === 'sucker-roll';
  // Outside the Sucker box, only the extra +50 lifts five of a kind that high.
  const isBonus = rolledSucker && turn.category !== 'sucker' && turn.score >= extraSuckerBonusPoints;
  const scoredSucker = rolledSucker && turn.category === 'sucker' && turn.score === 50;

  return collect<TauntFact>({
    ...(scenario === 'base' ? {} : { [scenario]: true }),
    'good-score': isGood,
    'good-play': isGood,
    'so-so-score': turn.score > 0 && !isGood,
    'tiny-score': turn.score > 0 && turn.score < 10 && !isGood,
    'played-a-zero': turn.score === 0 && !turn.scratched,
    'small-straight': turn.category === 'smallStraight' && turn.score > 0 && !rolledSucker,
    'scored-the-sucker': scoredSucker,
    'sucker-bonus': isBonus,
    'first-sucker-bonus': isBonus && me.suckerBonusCategories.length === 1,
    'wasted-sucker': rolledSucker && !isGood,
    'good-on-first-roll':
      isGood && turn.roll_count === 1 && turn.spend !== null && getTurnSpendTokens(turn.spend) === 0,
    'good-after-extra-roll': isGood && (turn.spend?.extraRolls ?? 0) > 0,
    'good-after-mulligan': isGood && (turn.spend?.mulligans ?? 0) > 0,
    'paid-for-a-zero': turn.score === 0 && !turn.scratched && getTurnSpendTokens(turn.spend) > 0,
  });
}

function getPunchFacts(punch: TauntPunch, target: TauntTurn): Set<TauntFact> {
  const chance = punch.chancePercent;
  return collect<TauntFact>({
    'punch-landed': punch.landed,
    'punch-missed': !punch.landed,
    'good-play': punch.landed && target.score > 0,
    'punched-points': target.score > 0,
    'punched-25-or-more': target.score >= 25,
    'punched-a-sucker': isSuckerRoll(target.dice) && target.score >= 50,
    'punched-a-zero': target.score === 0,
    'landed-at-20-or-less': punch.landed && chance !== null && chance <= 20,
    'landed-counterpunch': punch.landed && punch.isCounterPunch,
    'landed-revenge-punch': punch.landed && punch.isRevengePunch,
    'missed-at-60-or-more': !punch.landed && chance !== null && chance >= 60,
    'missed-at-20-or-less': !punch.landed && chance !== null && chance <= 20,
  });
}

// A turn that replayed one the opponent punched. Totals are compared, so an
// upper bonus either turn earned counts.
function getReplayFacts(turn: TauntTurn, erased: ErasedTurn, me: Player): Set<TauntFact> {
  const gain = totalScore(me.scorecard) - totalScore({ ...withoutTurn(me, turn), [erased.category]: erased.score });
  return collect<TauntFact>({
    'replayed-a-punch': true,
    'replay-beat-it': gain > 0,
    'replay-fell-short': gain < 0,
    'replay-sucker-again':
      turn.category === 'sucker' && turn.score === 50 && erased.category === 'sucker' && erased.score === 50,
  });
}

// The moment after the opponent's punch erased `turn`, before its replay.
export function getPunchReplyFacts({
  game,
  myEarlierTauntId,
  playerId,
  punch,
  theyTaunted,
  turn,
}: {
  game: GameState;
  // What this player had said about the turn, if anything.
  myEarlierTauntId: TauntId | null;
  playerId: string;
  punch: TauntPunch;
  theyTaunted: boolean;
  turn: TauntTurn;
}): Set<TauntFact> {
  const { me, they } = findPlayers(game, playerId);
  if (!me || !they) return new Set();

  const before = { ...me.scorecard, [turn.category]: turn.score };
  const lead = totalScore(me.scorecard) - totalScore(they.scorecard);
  const leadBefore = totalScore(before) - totalScore(they.scorecard);
  const [myBoxes, theirBoxes] = [countFilled(me), countFilled(they)];
  const settledIn = myBoxes >= 3 && theirBoxes >= 3;
  // After my replay, theirs is a turn I may answer unless it ends the game.
  const canPunchNext = theirBoxes < scoreCategories.length && myBoxes + theirBoxes < 2 * scoreCategories.length - 2;
  const canPay = me.suckerTokens >= getSuckerPunchCost(game, me.id);
  const chance = punch.chancePercent;

  return collect<TauntFact>({
    punched: true,
    'lost-points': turn.score > 0,
    'lost-25-or-more': turn.score >= 25,
    'lost-a-sucker': isSuckerRoll(turn.dice) && turn.score >= 50,
    'lost-a-large-straight': turn.category === 'largeStraight' && turn.score === 40,
    'lost-a-full-house': turn.category === 'fullHouse' && turn.score === 25,
    'lost-my-bonus': upperBonus(before) > 0 && upperBonus(me.scorecard) === 0,
    'lost-a-zero': turn.score === 0,
    'lost-a-sucker-deal': turn.scratched,
    'hit-at-20-or-less': chance !== null && chance <= 20,
    'hit-at-60-or-more': chance !== null && chance >= 60,
    'hit-by-counterpunch': punch.isCounterPunch,
    'hit-by-revenge-punch': punch.isRevengePunch,
    'punched-again': (me.revengePunchDiscount ?? 0) >= 2,
    'was-losing-anyway': settledIn && leadBefore <= -20,
    'still-winning': settledIn && lead > 0,
    'lost-the-lead': settledIn && leadBefore > 0 && lead < 0,
    'punched-my-last-box': myBoxes === scoreCategories.length - 1,
    'they-cant-afford-another': they.suckerTokens < getSuckerPunchCost(game, they.id),
    'they-spent-their-last-token': they.suckerTokens === 0,
    'i-can-get-even': canPunchNext && canPay,
    'i-cant-get-even': canPunchNext && !canPay,
    'they-gloated': theyTaunted,
    'i-tempted-them': myEarlierTauntId !== null && doesTauntInvitePunch(myEarlierTauntId),
  });
}

// The game as a Rage Quit left it, for the player who stayed.
export function getRageQuitReplyFacts(game: GameState): Set<RageQuitReplyFact> {
  const quitterId = game.rageQuit?.playerId;
  const { me: quitter, they: stayed } = quitterId ? findPlayers(game, quitterId) : {};
  if (!quitter || !stayed) return new Set();

  const lead = totalScore(quitter.scorecard) - totalScore(stayed.scorecard);
  const boxesLeft = scoreCategories.length - countFilled(quitter);
  return collect<RageQuitReplyFact>({
    'they-were-ahead': lead > 0,
    'they-were-way-behind': lead <= -longLead,
    'they-had-tokens': quitter.suckerTokens >= keptTokens,
    'they-were-broke': quitter.suckerTokens === 0,
    'they-barely-started': countFilled(quitter) === 0 && countFilled(stayed) <= 1,
    'they-were-nearly-done': boxesLeft <= 2,
  });
}

function collect<Fact extends string>(candidates: Partial<Record<Fact, boolean>>): Set<Fact> {
  return new Set((Object.keys(candidates) as Fact[]).filter((fact) => candidates[fact]));
}

function findPlayers(game: GameState, playerId: string) {
  const me = game.players.find((player) => player.id === playerId);
  return { me, they: me && game.players.find((player) => player.id !== playerId) };
}

function withoutTurn(player: Player, turn: TauntTurn) {
  return { ...player.scorecard, [turn.category]: null };
}

function countFilled(player: Player) {
  return scoreCategories.filter((category) => player.scorecard[category] !== null).length;
}

function countZeros(player: Player) {
  return scoreCategories.filter((category) => player.scorecard[category] === 0).length;
}
