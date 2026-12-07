import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { getRandomBytes } from 'expo-crypto';
import { supabase } from './supabase';
import { getCurrentSession } from './auth';
import type { Database } from './database.types';
import type {
  MultiplayerAction,
  MultiplayerActionResult,
  RemoteTaunt,
  RemoteTauntOpportunity,
  RemoteTurnRow,
} from './types';
import {
  scoreCategories,
  type DieValue,
  type GameState,
  type ScoreCategory,
  toDice,
  toGameState,
  toHeldDice,
} from '../game';
import { calculateSuckerActionStats, type SuckerStatAction } from '../../shared/stats';
import { reportError, reportWarning } from '../monitoring/exceptionless';
import { actionRequestStatus, slowActionDelayMs } from '../network/actionRequestStatus';
import { buildSlowActionReport, toActionAttempt, type ActionAttempt } from '../network/slowActionReport';
import {
  createOrReuseActionRequest,
  createUuidV4,
  selectActionRequestsForRecovery,
  toMultiplayerAction,
  type ActionRequest,
  type RecoveredMultiplayerAction,
} from './actionRecovery';
import { subscribeToPrivateTopic, type RealtimeStatus } from './sharedRealtime';
import { getTurnTauntScenario, isTauntId, type TauntId } from '../../shared/taunts';
import { jabCooldownMs } from './jab';
import { rageQuitSaltDurationMs, type RageQuitReplyId } from '../../shared/rageQuit';
import type { PartingShotLineId } from '../../shared/partingShots';

type GameRow = Database['public']['Tables']['games']['Row'];
type TurnRow = Database['public']['Tables']['turns']['Row'];
type TurnActionRow = Database['public']['Tables']['turn_actions']['Row'];
const pendingActionsKey = 'sucker:pending-multiplayer-actions:v2';
const seenRemoteTauntKeyPrefix = 'sucker:seen-remote-taunt:v1';
const seenRageQuitKeyPrefix = 'sucker:seen-rage-quit:v1';
const pendingActionMaxAgeMs = 5 * 60_000;
const retryDelaysMs = [350, 900];
const gameActionTimeoutMs = 12_000;
let pendingStorageOperation: Promise<unknown> = Promise.resolve();
const recoveryPromises = new Map<string, Promise<PendingActionRecovery>>();

export class PendingMultiplayerActionError extends Error {
  constructor(
    message: string,
    readonly requestId: string,
  ) {
    super(message);
    this.name = 'PendingMultiplayerActionError';
  }
}

// Declining or cancelling deletes a game, so it can vanish while a player has it open.
export class GameUnavailableError extends Error {
  constructor() {
    super('This game is no longer available.');
    this.name = 'GameUnavailableError';
  }
}

export async function listMyGames() {
  const session = await getCurrentSession();
  if (!session) throw new Error('Sign in to refresh your games.');
  const [
    { data: activeGames, error: activeError },
    { data: recentCompletedGames, error: completedError },
    unseenGameIds,
  ] = await Promise.all([
    supabase.from('games').select('*').neq('status', 'complete').order('updated_at', { ascending: false }),
    supabase
      .from('games')
      .select('*')
      .eq('status', 'complete')
      .order('completed_at', { ascending: false, nullsFirst: false })
      .order('updated_at', { ascending: false })
      .limit(25),
    loadUnseenGameIds(),
  ]);

  if (activeError) {
    throw activeError;
  }
  if (completedError) {
    throw completedError;
  }

  // A finished game stays listed until its result is seen, even if it is older
  // than the recent completed page.
  const loadedGameIds = new Set([...(activeGames ?? []), ...(recentCompletedGames ?? [])].map((game) => game.id));
  const olderUnseenGames = await loadOlderUnseenGames(
    [...unseenGameIds].filter((gameId) => !loadedGameIds.has(gameId)),
  );

  const completedGames = [...(recentCompletedGames ?? []), ...olderUnseenGames];
  const data = [...(activeGames ?? []), ...completedGames];

  const currentPlayerIds = [
    ...new Set(data.flatMap((game) => (game.current_player_id ? [game.current_player_id] : []))),
  ];
  const completedGameIds = completedGames.map((game) => game.id);
  const [lastNudges, suckerTokensSpent] = await Promise.all([
    loadLastNudges(session.user.id, currentPlayerIds),
    loadSuckerTokensSpent(completedGameIds),
  ]);
  return data.map((game) =>
    toRemoteGameRow(
      game,
      lastNudges.get(game.current_player_id ?? '') ?? null,
      suckerTokensSpent.get(game.id) ?? {},
      unseenGameIds.has(game.id),
    ),
  );
}

// Finished games from the last week that this player has not seen yet. Seen
// results are a convenience, so a failed lookup (an older backend, a flaky
// connection) must not stop the game list from loading. Finished games then
// show under Completed Games, as they did before.
async function loadUnseenGameIds() {
  const { data, error } = await supabase.rpc('get_unseen_game_results');
  if (error) {
    console.warn('Unable to load unseen game results', error);
    return new Set<string>();
  }
  const rows: { game_id: string }[] = data ?? [];
  return new Set(rows.map((row) => row.game_id));
}

async function loadOlderUnseenGames(gameIds: string[]): Promise<GameRow[]> {
  if (gameIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase.from('games').select('*').eq('status', 'complete').in('id', gameIds);
  if (error) {
    console.warn('Unable to load older unseen games', error);
    return [];
  }
  return data ?? [];
}

export async function getGame(gameId: string) {
  const { data, error } = await supabase.from('games').select('*').eq('id', gameId).maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    // Cancelled, declined and removed invites are deleted.
    throw new GameUnavailableError();
  }

  return toRemoteGameRow(data);
}

export async function getTurn(turnId: string) {
  const { data, error } = await supabase.from('turns').select('*').eq('id', turnId).single();

  if (error) {
    throw error;
  }

  return toRemoteTurnRow(data);
}

export async function getRemoteTauntOpportunity(
  gameId: string,
  actorId: string,
  turn: RemoteTurnRow,
): Promise<RemoteTauntOpportunity | null> {
  const { data, error } = await supabase
    .from('turn_actions')
    .select('action_type, actor_id, created_at, payload, turn_id')
    .eq('game_id', gameId)
    .eq('actor_id', actorId)
    .in('action_type', ['score_category', 'scratch_category', 'sucker_punch', 'taunt'])
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    throw error;
  }

  const hasTaunted = (data ?? []).some((action) => action.action_type === 'taunt' && action.turn_id === turn.id);
  for (const action of data ?? []) {
    if (action.action_type === 'taunt') {
      continue;
    }

    const payload = action.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      continue;
    }

    const values = payload as Record<string, unknown>;
    const actionTurnId = values.targetTurnId ?? values.turnId;
    if (actionTurnId !== turn.id) {
      continue;
    }

    if (action.action_type === 'sucker_punch') {
      return {
        hasTaunted,
        scenario: values.landed === false ? 'punch-missed' : 'punch-landed',
        source: 'punch',
        turnId: turn.id,
      };
    }

    if (turn.player_id !== actorId) {
      continue;
    }

    return {
      hasTaunted,
      scenario: getTurnTauntScenario({
        category: turn.category,
        dice: turn.dice,
        score: turn.score,
        scratched: action.action_type === 'scratch_category' || values.scratched === true,
      }),
      source: 'turn',
      turnId: turn.id,
    };
  }

  return null;
}

export async function getLatestRemoteBlockedSuckerPunch(
  gameId: string,
  targetPlayerId: string,
  targetTurnIndex: number,
) {
  const { data, error } = await supabase
    .from('turn_actions')
    .select('id, actor_id, created_at, payload')
    .eq('game_id', gameId)
    .eq('action_type', 'sucker_punch')
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) {
    throw error;
  }

  return (
    (data as Pick<TurnActionRow, 'actor_id' | 'created_at' | 'id' | 'payload'>[] | null)?.find((action) => {
      const payload = action.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return false;
      }

      const values = payload as Record<string, unknown>;
      return (
        values.targetPlayerId === targetPlayerId &&
        values.landed === false &&
        values.targetTurnIndex === targetTurnIndex
      );
    }) ?? null
  );
}

export async function applyMultiplayerAction(action: MultiplayerAction): Promise<MultiplayerActionResult> {
  return invokeReliableAction<MultiplayerActionResult>(action);
}

export async function removeRemoteGame(gameId: string) {
  return invokeReliableAction<{ removedGameId: string }>({ gameId, type: 'remove_game' });
}

// Cancels a game the other player has not answered yet, or declines one started
// against this player. The game is deleted for both and never counts.
export async function cancelRemoteGame(gameId: string, { blockOpponent = false } = {}) {
  return invokeReliableAction<{ removedGameId: string }>({
    gameId,
    type: 'cancel_game',
    ...(blockOpponent ? { blockOpponent } : {}),
  });
}

export function recoverPendingMultiplayerActions(actorId: string) {
  const activeRecovery = recoveryPromises.get(actorId);
  if (activeRecovery) {
    return activeRecovery;
  }

  const recovery = recoverPendingActions(actorId).finally(() => {
    recoveryPromises.delete(actorId);
  });
  recoveryPromises.set(actorId, recovery);
  return recovery;
}

export function listPendingMultiplayerActions(actorId: string) {
  return getPendingActionsForRecovery(actorId);
}

export async function hasPendingMultiplayerAction(actorId: string, requestId: string) {
  const pending = await getPendingActionsForRecovery(actorId);
  return pending.some((request) => request.requestId === requestId);
}

async function invokeReliableAction<TResult>(action: MultiplayerAction): Promise<TResult> {
  const session = await getCurrentSession();
  if (!session?.user.id) {
    throw new Error('Sign in before making a game move.');
  }

  const { hasPayloadConflict, request } = await getOrCreatePendingAction(session.user.id, action);
  if (hasPayloadConflict) {
    throw new PendingMultiplayerActionError(
      action.type === 'cancel_game'
        ? 'Still finishing your last request for this game. Try again in a moment.'
        : 'Confirming your previous move before applying new dice selections.',
      request.requestId,
    );
  }

  const attempts: ActionAttempt[] = [];
  const startedAt = Date.now();
  try {
    const result = await actionRequestStatus
      .run(() => invokeActionRequest<TResult>(request, attempts))
      .finally(() => reportSlowAction(request.type, Date.now() - startedAt, attempts));
    await removePendingAction(request.requestId);
    return result;
  } catch (error) {
    if (isRetryableActionError(error)) {
      void reportError(error, {
        ...getActionReportContext(request),
        Operation: 'MultiplayerAction',
      });
      throw new PendingMultiplayerActionError(
        'We could not confirm the move yet. It will be recovered before play continues.',
        request.requestId,
      );
    } else {
      void reportError(error, {
        ...getActionReportContext(request),
        Operation: 'MultiplayerAction',
      });
      await removePendingAction(request.requestId);
    }
    throw error;
  }
}

// Matches the server-slowness banner, so every report is a slowdown a player saw.
function reportSlowAction(actionType: string, totalMs: number, attempts: ActionAttempt[]) {
  if (totalMs < slowActionDelayMs) return;
  void (async () => {
    const state = await NetInfo.fetch().catch(() => null);
    const details = state?.details as { cellularGeneration?: string | null } | null | undefined;
    const connection = state
      ? {
          cellularGeneration: details?.cellularGeneration ?? null,
          isInternetReachable: state.isInternetReachable,
          type: state.type,
        }
      : null;
    const report = buildSlowActionReport(actionType, totalMs, attempts, connection);
    await reportWarning('SlowGameAction', report.message, report.properties);
  })().catch(() => undefined);
}

async function invokeActionRequest<TResult>(request: ActionRequest, attempts?: ActionAttempt[]): Promise<TResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    if (attempt > 0) {
      await delay(retryDelaysMs[attempt - 1]);
    }

    const { actionKey: _actionKey, actorId: _actorId, createdAt: _createdAt, ...body } = request;
    const attemptStartedAt = Date.now();
    const {
      data,
      error,
      response: invokeResponse,
    } = await supabase.functions.invoke<TResult>('game-action', {
      body,
      // Without a limit a dead connection holds the board locked until the OS
      // gives up (never, on Android). A timed-out move has no status, so it is
      // retried with the same request id and then recovered.
      timeout: gameActionTimeoutMs,
    });
    attempts?.push(toActionAttempt(Date.now() - attemptStartedAt, invokeResponse));
    if (!error && data) {
      return data;
    }

    const response = toFunctionErrorResponse(error);
    const message = error ? await toFunctionErrorMessage(error) : 'Game action returned no data.';
    lastError = new MultiplayerActionError(message, response?.status);
    if (!isRetryableActionError(lastError)) {
      throw lastError;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Unable to update game.');
}

export type PendingActionRecovery = {
  recovered: RecoveredMultiplayerAction[];
  // The last temporary failure. Those actions stay pending for a retry, so the
  // caller reports this only if retrying never succeeds.
  retryableError: unknown;
};

async function recoverPendingActions(actorId: string): Promise<PendingActionRecovery> {
  const pending = await getPendingActionsForRecovery(actorId);
  const recovered: RecoveredMultiplayerAction[] = [];
  let retryableError: unknown = null;
  for (const request of pending) {
    try {
      const result = await invokeActionRequest<MultiplayerActionResult | { removedGameId: string }>(request);
      await removePendingAction(request.requestId);
      recovered.push({
        action: toMultiplayerAction(request),
        actorId,
        requestId: request.requestId,
        result,
      });
    } catch (error) {
      if (isRetryableActionError(error)) {
        retryableError = error;
        continue;
      }
      await removePendingAction(request.requestId);
      await reportError(error, { ...getActionReportContext(request), Operation: 'RecoverPendingMultiplayerAction' });
    }
  }
  return { recovered, retryableError };
}

function getActionReportContext(request: ActionRequest) {
  return {
    ActionType: request.type,
    GameId: 'gameId' in request ? request.gameId : undefined,
    RequestId: request.requestId,
  };
}

// Realtime retries on its own, so a failing channel reports once per window
// instead of on every reconnect attempt.
function reportChannelStatus(channelName: string, status: string, error: Error | undefined) {
  if (status !== 'CHANNEL_ERROR' && status !== 'TIMED_OUT') return;
  const channelError =
    error ?? new Error(status === 'TIMED_OUT' ? 'Realtime subscription timed out' : 'Realtime channel error');
  void reportError(
    channelError,
    { Operation: `Realtime ${channelName} subscription`, RealtimeStatus: status },
    { throttleMs: 10 * 60_000 },
  );
}

function getOrCreatePendingAction(actorId: string, action: MultiplayerAction) {
  return updatePendingActions((actions) => {
    const { hasPayloadConflict, pending, request } = createOrReuseActionRequest(
      actions,
      actorId,
      action,
      Date.now(),
      () => createUuidV4(getRandomBytes(16)),
      pendingActionMaxAgeMs,
    );
    return { actions: pending, result: { hasPayloadConflict, request } };
  });
}

function getPendingActionsForRecovery(actorId: string) {
  return updatePendingActions((actions) => {
    const { pending, recoverable } = selectActionRequestsForRecovery(
      actions,
      actorId,
      Date.now(),
      pendingActionMaxAgeMs,
    );
    return { actions: pending, result: recoverable };
  });
}

function removePendingAction(requestId: string) {
  return updatePendingActions((actions) => ({
    actions: actions.filter((item) => item.requestId !== requestId),
    result: undefined,
  }));
}

function updatePendingActions<TResult>(
  update: (actions: ActionRequest[]) => { actions: ActionRequest[]; result: TResult },
) {
  const operation = pendingStorageOperation.then(async (): Promise<TResult> => {
    const actions = await loadPendingActions();
    const updated = update(actions);
    await AsyncStorage.setItem(pendingActionsKey, JSON.stringify(updated.actions));
    return updated.result;
  });
  pendingStorageOperation = operation.catch(() => undefined);
  return operation;
}

async function loadPendingActions(): Promise<ActionRequest[]> {
  try {
    const value = await AsyncStorage.getItem(pendingActionsKey);
    if (!value) {
      return [];
    }
    const actions = JSON.parse(value) as unknown;
    return Array.isArray(actions) ? (actions.filter(isActionRequest) as ActionRequest[]) : [];
  } catch (error) {
    void reportError(error, { Operation: 'LoadPendingActionStorage' });
    return [];
  }
}

function isActionRequest(value: unknown): value is ActionRequest {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as Partial<ActionRequest>).requestId === 'string' &&
    typeof (value as Partial<ActionRequest>).actionKey === 'string' &&
    typeof (value as Partial<ActionRequest>).actorId === 'string' &&
    typeof (value as Partial<ActionRequest>).createdAt === 'string' &&
    typeof (value as Partial<ActionRequest>).type === 'string',
  );
}

class MultiplayerActionError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'MultiplayerActionError';
  }
}

function isRetryableActionError(error: unknown) {
  if (!(error instanceof MultiplayerActionError)) {
    return true;
  }
  if (!error.status) {
    return true;
  }
  if (error.status === 401) {
    return true;
  }
  if (error.status === 409) {
    return error.message === 'The action is still processing.';
  }
  return error.status === 408 || error.status === 425 || error.status >= 500;
}

function delay(durationMs: number) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

async function toFunctionErrorMessage(error: unknown) {
  const response = toFunctionErrorResponse(error);
  const responseMessage = response ? await readFunctionErrorMessage(response) : null;
  if (responseMessage) {
    return responseMessage;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Unable to update game.';
}

function toFunctionErrorResponse(error: unknown): Response | null {
  if (!error || typeof error !== 'object') {
    return null;
  }

  const context = (error as { context?: unknown }).context;
  if (!context || typeof context !== 'object') {
    return null;
  }

  const response = context as Partial<Response>;
  return typeof response.json === 'function' && typeof response.text === 'function' ? (context as Response) : null;
}

async function readFunctionErrorMessage(response: Response): Promise<string | null> {
  try {
    const payload = (response.clone ? response.clone() : response) as Response;
    const body = await payload.json();
    if (body && typeof body === 'object') {
      const message = (body as { error?: unknown; message?: unknown }).error ?? (body as { message?: unknown }).message;
      if (typeof message === 'string' && message.length > 0) {
        return message;
      }
    }
  } catch {
    try {
      const message = await ((response.clone ? response.clone() : response) as Response).text();
      if (message.length > 0) {
        return message;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function createGameAgainst(opponentProfileId: string) {
  return applyMultiplayerAction({
    opponentProfileId,
    type: 'create_game',
  });
}

export async function createRematch(gameId: string) {
  return applyMultiplayerAction({
    gameId,
    type: 'rematch_game',
  });
}

export async function rollRemoteGame(gameId: string, held: GameState['held']) {
  return applyMultiplayerAction({ gameId, held, type: 'roll' });
}

export async function buyRemoteExtraRoll(gameId: string, held: GameState['held']) {
  return applyMultiplayerAction({ gameId, held, type: 'extra_roll' });
}

export async function scoreRemoteCategory(gameId: string, category: ScoreCategory, held: GameState['held']) {
  return applyMultiplayerAction({ category, gameId, held, type: 'score_category' });
}

export async function scratchRemoteCategory(gameId: string, category: ScoreCategory, held: GameState['held']) {
  return applyMultiplayerAction({ category, gameId, held, type: 'scratch_category' });
}

export async function passRemoteResponse(gameId: string) {
  return applyMultiplayerAction({ gameId, type: 'pass_response' });
}

export async function applyRemoteMulligan(gameId: string) {
  return applyMultiplayerAction({ gameId, type: 'mulligan' });
}

export async function throwRemoteSuckerPunch(gameId: string, turnId: string, chanceDie?: DieValue) {
  return applyMultiplayerAction({ chanceDie, chanceProtocol: 'prepared', gameId, turnId, type: 'sucker_punch' });
}

export async function prepareRemoteSuckerPunch(gameId: string, turnId: string) {
  return applyMultiplayerAction({ gameId, turnId, type: 'prepare_sucker_punch' });
}

export async function jabRemoteGame(gameId: string) {
  // Preserve the wire action and reminder history used by existing clients.
  return applyMultiplayerAction({ gameId, type: 'nudge_turn' });
}

export async function sendRemoteTaunt(gameId: string, tauntId: TauntId) {
  return applyMultiplayerAction({ gameId, tauntId, type: 'taunt' });
}

export async function rageQuitRemoteGame(gameId: string) {
  return applyMultiplayerAction({ gameId, type: 'rage_quit' });
}

export async function replyToRemoteRageQuit(gameId: string, replyId: RageQuitReplyId) {
  return applyMultiplayerAction({ gameId, replyId, type: 'rage_quit_reply' });
}

export async function sendRemotePartingShot(gameId: string, lineId: PartingShotLineId) {
  return applyMultiplayerAction({ gameId, lineId, type: 'parting_shot' });
}

// Latest rage quit within the public salt window, keyed by player id.
export async function getRecentRageQuits(profileIds: string[], now = Date.now()) {
  const ids = [...new Set(profileIds)].filter(Boolean);
  if (ids.length === 0) {
    return {};
  }

  const { data, error } = await supabase
    .from('rage_quits')
    .select('player_id, created_at')
    .in('player_id', ids)
    .gt('created_at', new Date(now - rageQuitSaltDurationMs).toISOString())
    .order('created_at', { ascending: false });

  if (error) {
    throw error;
  }

  // Every quit still salting each player, newest first.
  const quitTimes: Record<string, string[]> = {};
  for (const row of data ?? []) {
    (quitTimes[row.player_id] ??= []).push(row.created_at);
  }
  return quitTimes;
}

export async function getLatestRemoteTaunt(gameId: string, recipientId: string) {
  const { data, error } = await supabase
    .from('turn_actions')
    .select('id, actor_id, created_at, payload, turn_id')
    .eq('game_id', gameId)
    .eq('action_type', 'taunt')
    .neq('actor_id', recipientId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? toRemoteTaunt(data) : null;
}

export async function hasSeenRemoteTaunt(gameId: string, actorId: string, tauntId: string) {
  return (await AsyncStorage.getItem(`${seenRemoteTauntKeyPrefix}:${actorId}:${gameId}`)) === tauntId;
}

export async function markRemoteTauntSeen(gameId: string, actorId: string, tauntId: string) {
  await AsyncStorage.setItem(`${seenRemoteTauntKeyPrefix}:${actorId}:${gameId}`, tauntId);
}

// Pass the updated_at of the game the player was shown, so anything newer
// (like an insult that just landed) stays unseen.
export async function markRemoteGameResultSeen(gameId: string, seenUpdatedAt: string) {
  const { error } = await supabase.rpc('mark_game_result_seen', {
    seen_updated_at: seenUpdatedAt,
    target_game_id: gameId,
  });
  if (error) throw error;
}

// Each device plays the table flip once.
export async function hasSeenRageQuit(gameId: string) {
  return (await AsyncStorage.getItem(`${seenRageQuitKeyPrefix}:${gameId}`)) === '1';
}

export async function markRageQuitSeen(gameId: string) {
  await AsyncStorage.setItem(`${seenRageQuitKeyPrefix}:${gameId}`, '1');
}

// Game changes arrive as database broadcasts on private topics (see the
// broadcast_game_changes migration). Polling Postgres changes ran every
// listener's read policy on every write to every game.
export function subscribeToGameTaunts(
  gameId: string,
  onTaunt: (taunt: RemoteTaunt) => void,
  onStatus?: (status: RealtimeStatus) => void,
  onOpportunityAction?: () => void,
) {
  return subscribeToPrivateTopic(
    `game:${gameId}`,
    (event, payload) => {
      if (event !== 'action') return;
      const action = payload.action as TurnActionRow | undefined;
      if (!action) return;
      if (action.action_type !== 'taunt') {
        if (['score_category', 'scratch_category', 'sucker_punch'].includes(action.action_type)) {
          onOpportunityAction?.();
        }
        return;
      }

      const taunt = toRemoteTaunt(action);
      if (taunt) {
        onTaunt(taunt);
      }
    },
    (status, error) => {
      reportChannelStatus('taunts', status, error);
      onStatus?.(status);
    },
  );
}

export function subscribeToGame(
  gameId: string,
  onChange: (game: ReturnType<typeof toRemoteGameRow>) => void,
  onStatus?: (status: RealtimeStatus) => void,
) {
  return subscribeToPrivateTopic(
    `game:${gameId}`,
    (event, payload) => {
      if (event !== 'game') return;
      const game = payload.game as GameRow | undefined;
      if (game) {
        onChange(toRemoteGameRow(game));
      }
    },
    (status, error) => {
      reportChannelStatus('game', status, error);
      onStatus?.(status);
    },
  );
}

export function subscribeToGameListChanges(
  profileId: string,
  onChange: () => void,
  onStatus?: (status: RealtimeStatus) => void,
) {
  return subscribeToPrivateTopic(
    `player:${profileId}`,
    (event) => {
      if (event === 'games_changed') onChange();
    },
    (status, error) => {
      reportChannelStatus('game list', status, error);
      onStatus?.(status);
    },
  );
}

async function loadLastNudges(actorId: string, recipientIds: string[]) {
  if (recipientIds.length === 0) {
    return new Map<string, string>();
  }

  const { data, error } = await supabase
    .from('turn_actions')
    .select('payload, created_at')
    .eq('actor_id', actorId)
    .eq('action_type', 'nudge_turn')
    .in('payload->>targetPlayerId', recipientIds)
    .gte('created_at', new Date(Date.now() - jabCooldownMs).toISOString())
    .order('created_at', { ascending: false });

  if (error) {
    throw error;
  }

  const lastNudges = new Map<string, string>();
  for (const action of data ?? []) {
    const recipientId =
      action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload)
        ? action.payload.targetPlayerId
        : null;
    if (typeof recipientId === 'string' && !lastNudges.has(recipientId)) {
      lastNudges.set(recipientId, action.created_at);
    }
  }

  return lastNudges;
}

// Only the game list knows whether a result is unseen. Rows loaded for an open
// game leave it undefined, and the list keeps its own value until it refreshes.
function toRemoteGameRow(
  row: GameRow,
  lastNudgedAt: string | null = null,
  suckerTokensSpent: Record<string, number> = {},
  hasUnseenResult?: boolean,
) {
  return {
    completed_at: row.completed_at,
    created_at: row.created_at,
    created_by: row.created_by,
    current_player_id: row.current_player_id,
    from_invite: row.from_invite,
    has_unseen_result: hasUnseenResult,
    id: row.id,
    last_turn_id: row.last_turn_id,
    last_nudged_at: lastNudgedAt,
    state: toGameState(row.state),
    status: row.status,
    sucker_tokens_spent: suckerTokensSpent,
    turn_started_at: row.turn_started_at,
    updated_at: row.updated_at,
    winner_id: row.winner_id,
  };
}

// A finished game's token spending never changes, and the list refreshes on
// every game change and every 15 seconds. Read each game's actions once.
const completedGameTokensSpent = new Map<string, Record<string, number>>();

async function loadSuckerTokensSpent(gameIds: string[]) {
  const spentByGame = new Map<string, Record<string, number>>();
  const missingGameIds: string[] = [];
  for (const gameId of gameIds) {
    const cached = completedGameTokensSpent.get(gameId);
    if (cached) spentByGame.set(gameId, cached);
    else missingGameIds.push(gameId);
  }
  if (missingGameIds.length === 0) {
    return spentByGame;
  }

  const { data, error } = await supabase
    .from('turn_actions')
    .select('action_type, actor_id, game_id, payload')
    .in('game_id', missingGameIds)
    .in('action_type', ['extra_roll', 'mulligan', 'sucker_punch', 'sucker_blocker'])
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  const actionsByGame = new Map<string, SuckerStatAction[]>();
  for (const action of data ?? []) {
    const actions = actionsByGame.get(action.game_id) ?? [];
    actions.push(action as SuckerStatAction);
    actionsByGame.set(action.game_id, actions);
  }

  for (const gameId of missingGameIds) {
    const actions = actionsByGame.get(gameId) ?? [];
    const playerIds = new Set(actions.map((action) => action.actor_id));
    const spent = Object.fromEntries(
      [...playerIds].map((playerId) => [playerId, calculateSuckerActionStats(actions, playerId).sucker_tokens_spent]),
    );
    completedGameTokensSpent.set(gameId, spent);
    spentByGame.set(gameId, spent);
  }

  return spentByGame;
}

function toRemoteTurnRow(row: TurnRow): RemoteTurnRow {
  return {
    category: toScoreCategory(row.category),
    created_at: row.created_at,
    dice: toDice(row.dice),
    finalized_at: row.finalized_at,
    game_id: row.game_id,
    held: toHeldDice(row.held),
    id: row.id,
    player_id: row.player_id,
    roll_count: row.roll_count,
    score: row.score,
    // A turn that never rolled can only have been a Sucker Deal.
    scratched: row.scratched === true || row.roll_count === 0,
    spend:
      row.extra_rolls == null || row.mulligans == null
        ? null
        : { extraRolls: row.extra_rolls, mulligans: row.mulligans },
    status: row.status,
    turn_index: row.turn_index,
  };
}

function toRemoteTaunt(
  row: Pick<TurnActionRow, 'actor_id' | 'created_at' | 'id' | 'payload' | 'turn_id'>,
): RemoteTaunt | null {
  if (!row.payload || typeof row.payload !== 'object' || Array.isArray(row.payload)) {
    return null;
  }

  const tauntId = (row.payload as Record<string, unknown>).tauntId;
  if (!isTauntId(tauntId)) {
    return null;
  }

  return {
    actorId: row.actor_id,
    createdAt: row.created_at,
    id: row.id,
    tauntId,
    turnId: row.turn_id,
  };
}

function toScoreCategory(value: string): ScoreCategory {
  if (!scoreCategories.includes(value as ScoreCategory)) {
    throw new Error(`Stored turn has invalid category: ${value}`);
  }

  return value as ScoreCategory;
}
