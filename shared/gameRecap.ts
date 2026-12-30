import {
  createEmptyScorecard,
  extraSuckerBonusPoints,
  getTurnSpendTokens,
  suckerTokenCosts,
  toDice,
  toScoreCategory,
  totalScore,
  type Dice,
  type Player,
  type ScoreCategory,
  type TurnSpend,
} from './game';
import {
  calculateSuckerActionStats,
  getEffectiveStatTurns,
  legacyMulliganTokenCost,
  mulliganTokenCost,
  punchTokenCost,
  type SuckerStatAction,
  type SuckerStatTurn,
} from './stats';

export type GameRecapTurn = SuckerStatTurn & {
  dice?: number[];
  // Null on turns from before spend was kept.
  extra_rolls?: number | null;
  id: string;
  mulligans?: number | null;
  roll_count?: number;
  // A Sucker Deal, before or after rolling. Older recaps lack it.
  scratched?: boolean;
};

export type ScoredBox = { category: ScoreCategory; score: number };

// The turn a player spent the most Extra Roll and Mulligan tokens on. A
// Sucker Deal sacrificed its box; a punched turn's score was wiped.
export type Splurge = ScoredBox & { dealt: boolean; dice: Dice | null; punched: boolean; spend: TurnSpend };

export type PlayerGameRecap = {
  playerId: string;
  punches: {
    biggestHit: ScoredBox | null;
    counterpunchesLanded: number;
    landed: number;
    thrown: number;
  };
  moments: {
    bestTurn: ScoredBox | null;
    suckerDeals: number;
    // Suckers that scored: a 50 in the Sucker box and each extra +50 bonus.
    suckersScored: number;
  };
  tokens: {
    extraRolls: number;
    left: number;
    mulligans: number;
    mulligansUsed: number;
    punches: number;
    spent: number;
    // Points from turns that cost tokens, and what those turns cost. Null
    // when the game's turns predate spend tracking.
    bought: { points: number; tokens: number } | null;
    biggestSplurge: Splurge | null;
  };
};

export type GameRecap = {
  biggestLead: { playerId: string; points: number } | null;
  leadChanges: number;
  players: PlayerGameRecap[];
};

// What happened in one finished game, replayed from the same turns and actions
// that feed stats and feats.
export function buildGameRecap({
  actions,
  players,
  turns,
}: {
  actions: SuckerStatAction[];
  players: Player[];
  turns: GameRecapTurn[];
}): GameRecap {
  const turnsById = new Map(turns.map((turn) => [turn.id, turn]));
  const effectiveTurns = getEffectiveStatTurns(turns);

  return {
    ...scoreSwings(turns, players),
    players: players.map((player) => {
      const own = actions.filter((action) => action.actor_id === player.id);
      const punches = own.filter((action) => action.action_type === 'sucker_punch');
      const landed = punches.filter((action) => payloadValue(action.payload, 'landed') !== false);
      const stats = calculateSuckerActionStats(actions, player.id);
      // Tokens on punches, without the retired Sucker Blocker some old games used.
      const punchTokens = sumPunchTokens(punches);
      const extraRolls = stats.extra_rolls_used * suckerTokenCosts.extraRoll;
      const mulliganCosts = own
        .filter((action) => action.action_type === 'mulligan')
        .map((action) => mulliganTokenCost(action.payload));
      const suckerDeals = own.filter((action) => action.action_type === 'scratch_category').length;

      return {
        playerId: player.id,
        punches: {
          biggestHit: highestBox(
            landed.flatMap((action) => {
              // Older punches name their target as turnId.
              const targetId = payloadValue(action.payload, 'targetTurnId') ?? payloadValue(action.payload, 'turnId');
              const turn = turnsById.get(String(targetId));
              // A Sucker Blocker, in old games, saved the turn after the punch landed.
              return turn?.status === 'punched' ? [turn] : [];
            }),
          ),
          counterpunchesLanded: landed.filter((action) => payloadValue(action.payload, 'isCounterPunch') === true)
            .length,
          landed: landed.length,
          thrown: punches.length,
        },
        moments: {
          bestTurn: highestBox(effectiveTurns.filter((turn) => turn.player_id === player.id)),
          suckerDeals,
          suckersScored: countSuckersScored(player),
        },
        tokens: {
          extraRolls,
          left: player.suckerTokens,
          mulligans: sum(mulliganCosts),
          mulligansUsed: mulliganCosts.length,
          punches: punchTokens,
          spent: stats.sucker_tokens_spent,
          ...spendOnTurns(
            turns.filter((turn) => turn.player_id === player.id),
            mulliganCosts,
          ),
        },
      };
    }),
  };
}

// A Sucker Blocker, in old games, could wipe a box and leave it marked as
// holding a bonus. A box that holds one is always worth at least the bonus.
export function holdsSuckerBonus({ scorecard, suckerBonusCategories = [] }: Player, category: ScoreCategory) {
  return suckerBonusCategories.includes(category) && (scorecard[category] ?? 0) >= extraSuckerBonusPoints;
}

function countSuckersScored(player: Player) {
  const bonuses = (player.suckerBonusCategories ?? []).filter((category) => holdsSuckerBonus(player, category));
  return (player.scorecard.sucker === 50 ? 1 : 0) + bonuses.length;
}

// Scores are compared only at the end of a round, when both players have
// filled the same number of boxes; mid-round, whoever just played is always a
// box ahead. Lead changes count only when a different player takes a real
// lead; a tie in between does not change who led last. The game is replayed as
// it happened: a turn later punched away or Mulliganed counts until it is
// erased, which is always just before the next turn, its replay or the
// puncher's own.
function scoreSwings(turns: SuckerStatTurn[], players: Player[]) {
  const [first, second] = players;
  if (!first || !second) return { biggestLead: null, leadChanges: 0 };

  const scorecards = { [first.id]: createEmptyScorecard(), [second.id]: createEmptyScorecard() };
  let biggestLead: GameRecap['biggestLead'] = null;
  let leadChanges = 0;
  let leaderId: string | null = null;
  let erase: (() => void) | null = null;

  for (const turn of [...turns].sort((left, right) => left.turn_index - right.turn_index)) {
    erase?.();
    erase = null;
    const scorecard = scorecards[turn.player_id];
    if (!scorecard) continue;
    const category = toScoreCategory(turn.category);
    scorecard[category] = turn.score;
    if (turn.status === 'punched' || turn.status === 'mulliganed') {
      erase = () => {
        scorecard[category] = null;
      };
    }
    const filled = (playerId: string) => Object.values(scorecards[playerId]).filter((score) => score !== null).length;
    if (filled(first.id) !== filled(second.id)) continue;

    const lead = totalScore(scorecards[first.id]) - totalScore(scorecards[second.id]);
    if (lead === 0) continue;
    const nextLeaderId = lead > 0 ? first.id : second.id;
    if (leaderId && nextLeaderId !== leaderId) leadChanges += 1;
    leaderId = nextLeaderId;
    if (!biggestLead || Math.abs(lead) > biggestLead.points) {
      biggestLead = { playerId: nextLeaderId, points: Math.abs(lead) };
    }
  }

  return { biggestLead, leadChanges };
}

// A Mulligan carries a turn's spend into its replay, so only the replay counts.
// A punched turn's tokens bought nothing, so it never scores points bought, and
// it loses a tie for the biggest splurge. Any turn without a spend record (from
// before spend was kept, or underway when it shipped) leaves the totals unknown.
// Turns only count their Mulligans; mulliganCosts has each one's price in the
// order they were bought, so every turn takes the next ones.
function spendOnTurns(
  turns: GameRecapTurn[],
  mulliganCosts: number[],
): Pick<PlayerGameRecap['tokens'], 'biggestSplurge' | 'bought'> {
  if (
    turns.length === 0 ||
    turns.some((turn) => typeof turn.extra_rolls !== 'number' || typeof turn.mulligans !== 'number')
  ) {
    return { biggestSplurge: null, bought: null };
  }
  let mulligansSeen = 0;
  const tracked = [...turns]
    .sort((left, right) => left.turn_index - right.turn_index)
    .filter((turn) => turn.status !== 'mulliganed')
    .map((turn) => {
      const mulligans = turn.mulligans ?? 0;
      const costs = Array.from(
        { length: mulligans },
        (_, index) => mulliganCosts[mulligansSeen + index] ?? legacyMulliganTokenCost,
      );
      mulligansSeen += mulligans;
      return { spend: { extraRolls: turn.extra_rolls ?? 0, mulligans, mulliganTokens: sum(costs) }, turn };
    });

  const paid = tracked.filter(({ spend }) => getTurnSpendTokens(spend) > 0);
  const biggest = paid.reduce<(typeof paid)[number] | null>((top, entry) => {
    if (!top) return entry;
    const [tokens, topTokens] = [getTurnSpendTokens(entry.spend), getTurnSpendTokens(top.spend)];
    const kept = (candidate: typeof entry) => (candidate.turn.status === 'punched' ? -1 : candidate.turn.score);
    return tokens > topTokens || (tokens === topTokens && kept(entry) > kept(top)) ? entry : top;
  }, null);

  return {
    biggestSplurge: biggest
      ? {
          category: toScoreCategory(biggest.turn.category),
          dealt: isSuckerDeal(biggest.turn),
          dice: biggest.turn.dice && (biggest.turn.roll_count ?? 1) > 0 ? toDice(biggest.turn.dice) : null,
          punched: biggest.turn.status === 'punched',
          score: biggest.turn.score,
          spend: biggest.spend,
        }
      : null,
    bought: {
      points: paid.reduce((total, { turn }) => total + (turn.status === 'punched' ? 0 : turn.score), 0),
      tokens: paid.reduce((total, { spend }) => total + getTurnSpendTokens(spend), 0),
    },
  };
}

// Recaps saved before the flag can only tell a Sucker Deal that never rolled.
export function isSuckerDeal(turn: Pick<GameRecapTurn, 'roll_count' | 'scratched'>) {
  return turn.scratched ?? turn.roll_count === 0;
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function sumPunchTokens(punches: SuckerStatAction[]) {
  return punches.reduce((total, action) => total + punchTokenCost(action.payload), 0);
}

function highestBox(turns: SuckerStatTurn[]): ScoredBox | null {
  const best = turns.reduce<SuckerStatTurn | null>(
    (top, turn) => (turn.score > 0 && (!top || turn.score > top.score) ? turn : top),
    null,
  );
  return best ? { category: toScoreCategory(best.category), score: best.score } : null;
}

function payloadValue(payload: unknown, key: string) {
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>)[key] : undefined;
}
