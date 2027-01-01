import { getTurnTauntScenario, isTauntId, type TauntScenario } from '../../shared/taunts';
import { scoreCategories, type ScoreCategory } from '../../shared/game';
import type { ErasedTurn, TauntPunch } from '../game/lineFacts';
import type { RemoteTaunt, RemoteTauntOpportunity, RemoteTurnRow } from './types';

// A game's moves and taunts, as stored.
export type TauntActionRow = {
  action_type: string;
  actor_id: string;
  created_at: string;
  id: string;
  payload: unknown;
  turn_id: string | null;
};

// Everything either player could taunt about, plus the taunts themselves.
export const tauntActionTypes = ['score_category', 'scratch_category', 'sucker_punch', 'taunt'] as const;

// What a player could taunt about after the latest turn: their punch at it, the
// punch that just erased it, or the turn itself. `actions` are both players',
// newest first.
export function findTauntOpportunity(
  actions: readonly TauntActionRow[],
  actorId: string,
  turn: RemoteTurnRow,
): RemoteTauntOpportunity | null {
  const isMyTurn = turn.player_id === actorId;
  const onTurn = actions.filter((action) => getActionTurnId(action) === turn.id);
  const punch = onTurn.find(
    (action) =>
      action.action_type === 'sucker_punch' && (isMyTurn ? action.actor_id !== actorId : action.actor_id === actorId),
  );
  // A punch that missed my turn leaves it standing.
  const wasPunched = isMyTurn && punch !== undefined && didLand(punch);
  const score = onTurn.find((action) => isScore(action) && action.actor_id === actorId);
  const source = wasPunched ? 'punched' : !isMyTurn && punch ? 'punch' : isMyTurn && score ? 'turn' : null;
  if (!source) return null;

  const scenario: TauntScenario =
    source === 'punched'
      ? 'punched'
      : source === 'punch'
        ? punch && didLand(punch)
          ? 'punch-landed'
          : 'punch-missed'
        : getTurnTauntScenario({
            category: turn.category,
            dice: turn.dice,
            score: turn.score,
            scratched: score?.action_type === 'scratch_category' || readPayload(score).scratched === true,
          });
  const taunts = onTurn.filter((action) => action.action_type === 'taunt');
  const myTaunts = taunts.filter((action) => action.actor_id === actorId);
  const isReply = (action: TauntActionRow) => readPayload(action).scenario === 'punched';

  return {
    erased: source === 'turn' ? findErasedTurn(actions, actorId, turn) : null,
    hasTaunted: myTaunts.some((action) => isReply(action) === (source === 'punched')),
    myEarlierTauntId: source === 'punched' ? readTauntId(myTaunts.find((action) => !isReply(action))) : null,
    punch: source !== 'turn' && punch ? toTauntPunch(punch) : null,
    scenario,
    source,
    theyTaunted: taunts.some((action) => action.actor_id !== actorId),
    turnId: turn.id,
  };
}

// The opponent's taunts since this player last finished a turn, oldest first.
// Anything older has been overtaken. `actions` are both players', newest first.
export function findRecentTaunts(actions: readonly TauntActionRow[], recipientId: string): RemoteTaunt[] {
  const myLastScore = actions.findIndex((action) => isScore(action) && action.actor_id === recipientId);
  return actions
    .slice(0, myLastScore < 0 ? undefined : myLastScore)
    .filter((action) => action.action_type === 'taunt' && action.actor_id !== recipientId)
    .flatMap((action) => toRemoteTaunt(action) ?? [])
    .reverse();
}

// A taunt can arrive live and in a fetch, in either order.
export function mergeTaunts(current: readonly RemoteTaunt[], incoming: readonly RemoteTaunt[]): RemoteTaunt[] {
  const byId = new Map([...current, ...incoming].map((taunt) => [taunt.id, taunt]));
  return [...byId.values()].sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
}

export function toRemoteTaunt(row: Omit<TauntActionRow, 'action_type'>): RemoteTaunt | null {
  const { scenario, tauntId } = readPayload(row);
  if (!isTauntId(tauntId)) return null;
  return {
    actorId: row.actor_id,
    createdAt: row.created_at,
    id: row.id,
    scenario: typeof scenario === 'string' ? (scenario as TauntScenario) : null,
    tauntId,
    turnId: row.turn_id,
  };
}

// Where the reader's copy of the game stands.
export type TauntMoment = {
  isReaderRolling: boolean;
  lastTurn: Pick<RemoteTurnRow, 'id' | 'player_id'> | null;
  lastTurnId: string | null;
  rollNumber: number;
};

// Whether a taunt is worth showing now. Most fade once the next roll starts.
// One about a punch is sent just before its sender plays, so the reader often
// only opens the game after that turn: it lasts until the reader rolls.
export function isTauntFresh(taunt: RemoteTaunt, moment: TauntMoment) {
  const { isReaderRolling, lastTurn, lastTurnId, rollNumber } = moment;
  if (isReaderRolling) return false;
  if (taunt.turnId === lastTurnId) return rollNumber === 0 || isAboutPunch(taunt);
  return isAboutPunch(taunt) && lastTurn?.id === lastTurnId && lastTurn?.player_id === taunt.actorId;
}

export function isAboutPunch(taunt: Pick<RemoteTaunt, 'scenario'>) {
  return taunt.scenario === 'punched' || taunt.scenario === 'punch-missed';
}

// The turn a punch erased, when `turn` replayed it.
function findErasedTurn(actions: readonly TauntActionRow[], actorId: string, turn: RemoteTurnRow): ErasedTurn | null {
  const punch = actions.find(
    (action) =>
      action.action_type === 'sucker_punch' &&
      action.actor_id !== actorId &&
      didLand(action) &&
      readPayload(action).targetTurnIndex === turn.turn_index - 1,
  );
  const scored =
    punch &&
    actions.find(
      (action) => isScore(action) && action.actor_id === actorId && getActionTurnId(action) === getActionTurnId(punch),
    );
  const { category, score } = readPayload(scored);
  return typeof score === 'number' && scoreCategories.includes(category as ScoreCategory)
    ? { category: category as ScoreCategory, score }
    : null;
}

function toTauntPunch(punch: TauntActionRow): TauntPunch {
  const { chancePercent, isCounterPunch, isRevengePunch } = readPayload(punch);
  return {
    chancePercent: typeof chancePercent === 'number' ? chancePercent : null,
    isCounterPunch: isCounterPunch === true,
    isRevengePunch: isRevengePunch === true,
    landed: didLand(punch),
  };
}

function isScore(action: TauntActionRow) {
  return action.action_type === 'score_category' || action.action_type === 'scratch_category';
}

function didLand(punch: TauntActionRow) {
  return readPayload(punch).landed !== false;
}

function getActionTurnId(action: TauntActionRow) {
  const { targetTurnId, turnId } = readPayload(action);
  return action.action_type === 'taunt' ? action.turn_id : (targetTurnId ?? turnId);
}

function readTauntId(action: TauntActionRow | undefined) {
  const { tauntId } = readPayload(action);
  return isTauntId(tauntId) ? tauntId : null;
}

function readPayload(action: { payload: unknown } | undefined): Record<string, unknown> {
  const payload = action?.payload;
  return payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
}
