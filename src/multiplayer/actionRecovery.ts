import type { MultiplayerAction, MultiplayerActionResult, RemoveGameActionResult } from './types';

type HeldDice = Extract<MultiplayerAction, { type: 'roll' }>['held'];

export type ActionRequest = MultiplayerAction & {
  actionKey: string;
  actorId: string;
  createdAt: string;
  requestId: string;
};

export type RecoveredMultiplayerAction = {
  action: MultiplayerAction;
  actorId: string;
  requestId: string;
  result: MultiplayerActionResult | RemoveGameActionResult;
};

export function latestRecoveredGameAction(recovered: RecoveredMultiplayerAction[]) {
  return [...recovered]
    .reverse()
    .find(
      (item) =>
        item.action.type !== 'taunt' &&
        item.action.type !== 'prepare_sucker_punch' &&
        'game' in item.result &&
        Boolean(item.result.game),
    );
}

export function createUuidV4(randomBytes: Uint8Array) {
  if (randomBytes.length !== 16) {
    throw new Error('UUID generation requires exactly 16 random bytes.');
  }

  const bytes = Uint8Array.from(randomBytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createOrReuseActionRequest(
  actions: ActionRequest[],
  actorId: string,
  action: MultiplayerAction,
  now: number,
  createRequestId: () => string,
  maxAgeMs: number,
) {
  const pending = actions.filter((request) => isFreshActionRequest(request, now, maxAgeMs));
  const actionKey = getActionKey(action);
  const existing = pending.find((request) => request.actorId === actorId && request.actionKey === actionKey);
  if (existing) {
    return {
      hasPayloadConflict: !hasMatchingActionPayload(existing, action),
      pending,
      request: existing,
    };
  }

  const request = {
    ...action,
    actionKey,
    actorId,
    createdAt: new Date(now).toISOString(),
    requestId: createRequestId(),
  } as ActionRequest;
  return { hasPayloadConflict: false, pending: [...pending, request], request };
}

export function selectActionRequestsForRecovery(
  actions: ActionRequest[],
  actorId: string,
  now: number,
  maxAgeMs: number,
) {
  const pending = actions.filter((request) => isFreshActionRequest(request, now, maxAgeMs));
  return {
    pending,
    recoverable: pending.filter((request) => request.actorId === actorId),
  };
}

export function mergeRecoveredActions(current: RecoveredMultiplayerAction[], incoming: RecoveredMultiplayerAction[]) {
  const merged = new Map(current.map((item) => [item.requestId, item]));
  for (const item of incoming) {
    merged.set(item.requestId, item);
  }
  return [...merged.values()];
}

export function toMultiplayerAction(request: ActionRequest): MultiplayerAction {
  const { actionKey: _actionKey, actorId: _actorId, createdAt: _createdAt, requestId: _requestId, ...action } = request;
  return action as MultiplayerAction;
}

export function getActionKey(action: MultiplayerAction) {
  switch (action.type) {
    case 'create_game':
      return JSON.stringify([action.type, action.opponentProfileId]);
    case 'create_invite':
      return JSON.stringify([action.type]);
    case 'accept_invite':
      return JSON.stringify([action.type, action.inviteCode.trim().toUpperCase()]);
    case 'remove_game':
    case 'cancel_game':
    case 'rematch_game':
    case 'nudge_turn':
    case 'taunt':
    case 'pass_response':
    case 'mulligan':
    case 'rage_quit':
    case 'rage_quit_reply':
    case 'parting_shot':
      return JSON.stringify([action.type, action.gameId]);
    case 'extra_roll':
    case 'roll':
      return JSON.stringify([action.type, action.gameId]);
    case 'score_category':
    case 'scratch_category':
      return JSON.stringify([action.type, action.gameId, action.category]);
    case 'sucker_punch':
      return JSON.stringify([action.type, action.gameId, action.turnId, action.chanceDie ?? null]);
    case 'prepare_sucker_punch':
      return JSON.stringify([action.type, action.gameId, action.turnId]);
  }
}

function hasMatchingActionPayload(existing: MultiplayerAction, incoming: MultiplayerAction) {
  if (existing.type !== incoming.type) {
    return false;
  }

  switch (existing.type) {
    case 'extra_roll':
    case 'roll':
      return incoming.type === existing.type && heldDiceMatch(existing.held, incoming.held);
    case 'score_category':
    case 'scratch_category':
      return (
        incoming.type === existing.type &&
        existing.category === incoming.category &&
        heldDiceMatch(existing.held, incoming.held)
      );
    case 'taunt':
      return incoming.type === 'taunt' && existing.tauntId === incoming.tauntId;
    case 'rage_quit_reply':
      return incoming.type === 'rage_quit_reply' && existing.replyId === incoming.replyId;
    case 'parting_shot':
      return incoming.type === 'parting_shot' && existing.lineId === incoming.lineId;
    case 'cancel_game':
      // A pending plain Decline must not stand in for Decline & Block.
      return incoming.type === 'cancel_game' && Boolean(existing.blockOpponent) === Boolean(incoming.blockOpponent);
    default:
      return true;
  }
}

function heldDiceMatch(left: HeldDice, right: HeldDice) {
  if (!left || !right) {
    return left === right;
  }
  return left.every((held, index) => held === right[index]);
}

function isFreshActionRequest(request: ActionRequest, now: number, maxAgeMs: number) {
  const createdAt = new Date(request.createdAt).getTime();
  const age = now - createdAt;
  return Number.isFinite(age) && age >= 0 && age <= maxAgeMs;
}
