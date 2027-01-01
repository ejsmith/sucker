import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import type { Database } from '../_shared/database.types.ts';
import { commitGameMove, planGameMove, type GameMovePlan } from '../_shared/gameMoveTransaction.ts';
import { getActionRequestFailureDisposition, isRetryableDatabaseError } from '../_shared/actionRequestFailure.ts';
import { deliverActionNotifications } from '../_shared/notificationDelivery.ts';
import { discardRequestBody } from '../_shared/discardRequestBody.ts';
import { buildScoredTurnNotification } from '../_shared/turnNotification.ts';
import { readLocalTestHook } from '../_shared/testHooks.ts';
import {
  addTurnSpend,
  createEmptyScorecard,
  applySuckerPunchOpportunity,
  clearTurnSpend,
  clearRevengePunchDiscount,
  expireCounterPunch,
  getSuckerPunchCost,
  getSuckerPunchKind,
  isReplayUntouched,
  getWinnerId,
  hasExtraSuckerBonus,
  type Dice,
  type DieValue,
  type GameState,
  isSuckerRoll,
  maxRollsPerTurn,
  mulliganCurrentTurn,
  type Player,
  rageQuitGame,
  resolveSuckerPunchOutcome,
  rollDie,
  scoreCategories,
  type ScoreCategory,
  scoreCategoryForScorecard,
  startingSuckerTokens,
  type SuckerPunchOutcome,
  suckerTokenCosts,
  timeOutGame,
  type TurnSpend,
  toDice,
  toGameState,
  toHeldDice,
  toScoreCategory,
  totalScore,
  upperBonus,
} from '../_shared/game.ts';
import {
  buildCompletedPlayerStats,
  buildExtraRollActionPayload,
  buildRollActionPayload,
  buildSuckerPunchActionPayload,
  type SuckerStatAction,
  type SuckerStatActionType,
  type SuckerStatTurn,
} from '../_shared/stats.ts';
import {
  buildCompletedPlayerFeats,
  buildRageQuitDefeats,
  buildInstantPlayerFeats,
  mayEarnInstantFeat,
  rolledSuckerThisTurn,
  suckerSpreeFeatsFor,
  suckerSpreeLookback,
  type SuckerSpreeFeatKey,
} from '../_shared/feats.ts';
import {
  getTurnTauntScenario,
  isTauntAvailableForScenario,
  isTauntId,
  type TauntId,
  type TauntScenario,
} from '../_shared/taunts.ts';
import {
  InternalServerError,
  isUnexpectedServerError,
  logServerError,
  reportServerError,
} from '../_shared/monitoring.ts';
import { getRageQuitReplyText, isRageQuitReplyId, type RageQuitReplyId } from '../_shared/rageQuit.ts';
import { getGameCancelRole } from '../_shared/gameCancellation.ts';
import {
  getPartingShotPool,
  getPartingShotText,
  hasOpponentSpoken,
  isPartingShotLineId,
  type PartingShotLineId,
} from '../_shared/partingShots.ts';
import {
  buildTurnTimeoutNotification,
  buildTurnTimeoutWarning,
  hasTurnTimedOut,
  isInactivitySweepAuthorized,
  turnTimeoutDays,
  turnTimeoutMs,
  turnTimeoutRequestId,
  turnTimeoutWarningDays,
} from '../_shared/turnTimeout.ts';

type DbClient = SupabaseClient<Database>;
type GameRow = Database['public']['Tables']['games']['Row'];
type TurnRow = Database['public']['Tables']['turns']['Row'];
type ActionType = Database['public']['Tables']['turn_actions']['Insert']['action_type'];
type ActionResult = {
  // Set when the player a game was started against declines it.
  declinedByName?: string;
  game?: GameRow;
  inviteCode?: string;
  notificationProfileIds?: string[];
  removedGameId?: string;
  suckerPunchOutcome?: SuckerPunchOutcome;
  suckerPunchChanceDie?: DieValue;
};
type NotificationContent = {
  body: string;
  // Web notifications with the same tag replace each other. Defaults to one per game.
  tag?: string;
  title: string;
};
type GameBadgeCountRow = Pick<Database['public']['Tables']['games']['Row'], 'current_player_id' | 'id' | 'status'>;
type GamePlayerBadgeRow = Pick<Database['public']['Tables']['game_players']['Row'], 'game_id' | 'player_id'>;
type PushTokenRow = Pick<Database['public']['Tables']['push_tokens']['Row'], 'expo_push_token' | 'profile_id'>;
type WebPushSubscriptionRow = Pick<
  Database['public']['Tables']['web_push_subscriptions']['Row'],
  'auth_key' | 'endpoint' | 'p256dh_key' | 'profile_id'
>;
type ActionRequestRow = Database['public']['Tables']['game_action_requests']['Row'];
type EdgeRuntimeGlobal = typeof globalThis & {
  EdgeRuntime?: {
    waitUntil: (promise: Promise<unknown>) => void;
  };
};

type ActionInput =
  | { type: 'create_game'; opponentProfileId: string }
  | { type: 'create_invite' }
  | { type: 'accept_invite'; inviteCode: string }
  | { type: 'remove_game'; gameId: string }
  | { type: 'cancel_game'; gameId: string; blockOpponent?: boolean }
  | { type: 'rematch_game'; gameId: string }
  | { type: 'nudge_turn'; gameId: string }
  | { type: 'taunt'; gameId: string; tauntId: TauntId }
  | { type: 'extra_roll'; gameId: string; held?: GameState['held'] }
  | { type: 'roll'; gameId: string; held?: GameState['held'] }
  | {
      type: 'score_category';
      category: ScoreCategory;
      gameId: string;
      held?: GameState['held'];
    }
  | {
      type: 'scratch_category';
      category: ScoreCategory;
      gameId: string;
      held?: GameState['held'];
    }
  | { type: 'pass_response'; gameId: string }
  | { type: 'mulligan'; gameId: string }
  | { type: 'prepare_sucker_punch'; gameId: string; turnId: string }
  | { type: 'sucker_punch'; chanceDie?: DieValue; chanceProtocol?: 'prepared'; gameId: string; turnId: string }
  | { type: 'sucker_blocker'; gameId: string; turnId: string }
  | { type: 'rage_quit'; gameId: string }
  | { type: 'rage_quit_reply'; gameId: string; replyId: RageQuitReplyId }
  | { type: 'parting_shot'; gameId: string; lineId: PartingShotLineId };
type Action = ActionInput & { requestId: string };
// Server-initiated: the sweep forfeits a turn left unfinished too long. Players
// can never send it.
type TurnTimeoutAction = { type: 'turn_timeout'; gameId: string; requestId: string };
type NotifiedAction = Action | TurnTimeoutAction;
type NotificationContentBuilder = (recipientId: string) => NotificationContent | null;
type GameForfeitReason = 'rage_quit' | 'timeout';
type ActionMutationState = {
  mayHaveWritten: boolean;
  plan?: GameMovePlan;
  // The game's committed stat actions, loaded once per move.
  statActions?: Promise<SuckerStatAction[]>;
};

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Origin': '*',
  // Lets web clients read timings for slow-action reports, as native already can.
  'Access-Control-Expose-Headers': 'server-timing, x-sb-edge-region, x-sucker-action-duration-ms',
};
// Time spent loading this worker's modules, charged to the first request it serves.
let pendingBootMs: number | null = performance.now();
const nudgeTurnWaitMs = readPositiveInteger(readLocalTestHook('SUCKER_E2E_NUDGE_WAIT_MS')) ?? 60 * 60 * 1_000;

Deno.serve(async (request) => {
  // A browser's CORS preflight is not an action, so leave the boot time for the
  // action that follows it.
  const bootMs = request.method === 'OPTIONS' ? null : pendingBootMs;
  if (request.method !== 'OPTIONS') pendingBootMs = null;
  const timer = new ActionTimer(bootMs);
  let actionType = 'unknown';
  let actorId: string | null = null;
  let requestId: string | null = null;
  let gameId: string | null = null;

  try {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405);
    }
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > 32_768) {
      // An unread upload can abort the Edge Runtime connection and hide the 413
      // behind a gateway timeout. Bound the discard by both size and time.
      await discardRequestBody(request.body);
      return json({ error: 'Request body is too large.' }, 413);
    }

    const body = await timer.measure('parse', () => request.json());
    if (isInactivitySweepRequest(body)) {
      actionType = body.type;
      return await runInactivitySweep(request, timer);
    }
    const action = toAction(body);
    actionType = action.type;
    requestId = action.requestId;
    gameId = 'gameId' in action ? action.gameId : null;
    const authHeader = request.headers.get('Authorization') ?? '';
    const supabaseUrl = requireEnv('SUPABASE_URL');
    const anonKey = requireEnv('SUPABASE_ANON_KEY');
    const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
    const authClient = createClient<Database>(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient<Database>(supabaseUrl, serviceRoleKey);
    // getClaims verifies the asymmetric JWT locally against the cached signing
    // keys. getUser asked the Auth server on every move, a full round trip.
    const { data: claimsData, error: claimsError } = await timer.measure('auth', () =>
      authClient.auth.getClaims(authHeader.replace(/^Bearer\s+/i, '')),
    );
    const subject = claimsData?.claims.sub;
    if (claimsError || !subject || claimsData.claims.role !== 'authenticated') {
      return json({ error: 'Unauthorized' }, 401, timer.toHeaders());
    }
    const user = { id: subject };
    actorId = user.id;

    const claim = await timer.measure('claim', () => claimActionRequest(admin, user.id, action));
    if (claim.kind === 'completed') {
      if (claim.httpStatus === 200) {
        queueActionNotifications(admin, user.id, action, claim.response as ActionResult);
      }
      return json(claim.response, claim.httpStatus, timer.toHeaders());
    }
    if (claim.kind === 'processing') {
      return json(
        {
          error: claim.isStale
            ? 'The action outcome could not be confirmed. Refresh the game before trying again.'
            : 'The action is still processing.',
          retryable: !claim.isStale,
        },
        409,
        timer.toHeaders(),
      );
    }

    let mutationState: ActionMutationState = { mayHaveWritten: false };
    try {
      let result = await timer.measure('action', () => applyAction(admin, user.id, action, mutationState));
      for (let attempt = 1; mutationState.plan; attempt += 1) {
        if (!result.game) throw new InternalServerError('A game move must return its game.');
        const plan = mutationState.plan;
        const game = result.game;
        await timer.measure('feats', () => planInstantFeats(admin, game, plan, mutationState));
        mutationState.mayHaveWritten = true;
        try {
          const plan = mutationState.plan;
          const game = result.game;
          result = await timer.measure('commit', () =>
            commitGameMove(admin, plan, user.id, action.requestId, { ...result, game }),
          );
          break;
        } catch (commitError) {
          if (isConfirmedRollback(commitError)) mutationState.mayHaveWritten = false;
          // Both players often answer the end of a game at once. Their lines
          // never conflict, so replay a parting shot against the newer game
          // instead of blaming "another device".
          if (
            action.type === 'parting_shot' &&
            attempt < maxPartingShotAttempts &&
            !mutationState.mayHaveWritten &&
            isPostgresError(commitError, 'PT409')
          ) {
            mutationState = { mayHaveWritten: false };
            result = await timer.measure('action', () => applyAction(admin, user.id, action, mutationState));
            continue;
          }
          throw commitError;
        }
      }
      if (!mutationState.plan) {
        await timer.measure('complete', () => completeActionRequest(admin, user.id, action, result, 200));
      }
      timer.logIfSlow(actionType);
      queueActionNotifications(admin, user.id, action, result);
      return json(result, 200, timer.toHeaders());
    } catch (actionError) {
      const message = toErrorMessage(actionError);
      const status = toErrorStatus(actionError);
      const disposition = getActionRequestFailureDisposition({
        actionType: action.type,
        httpStatus: status,
        mutationMayHaveWritten: mutationState.mayHaveWritten,
        persistenceFailed: actionError instanceof ActionRequestPersistenceError,
      });
      if (disposition === 'release') {
        await releaseActionRequest(admin, user.id, action);
      } else if (disposition === 'complete') {
        await completeActionRequest(admin, user.id, action, { error: message }, status);
      }
      throw actionError;
    }
  } catch (error) {
    console.error('game-action failed', error);
    const message = toErrorMessage(error);
    const status = toErrorStatus(error);
    // Game rule rejections are expected. Faults are reported with the ids the
    // app's own event carries, so the two can be linked.
    if (isUnexpectedServerError(error, status)) {
      reportServerError(error, {
        functionName: 'game-action',
        operation: actionType,
        userId: actorId,
        properties: { GameId: gameId, HttpStatus: status, RequestId: requestId },
      });
    }
    timer.logIfSlow(actionType);
    return json({ error: message }, status, timer.toHeaders());
  }
});

const maxPartingShotAttempts = 3;

async function applyAction(
  admin: DbClient,
  actorId: string,
  action: Action,
  mutationState: ActionMutationState,
): Promise<ActionResult> {
  switch (action.type) {
    case 'create_game':
      return createRemoteGame(admin, actorId, action.opponentProfileId, mutationState);
    case 'create_invite':
      return createInvite(admin, actorId, mutationState);
    case 'accept_invite':
      return acceptInvite(admin, actorId, action.inviteCode, mutationState);
    case 'remove_game':
      return removeGameFromList(admin, actorId, action.gameId, mutationState);
    case 'cancel_game':
      return cancelUnansweredGame(admin, actorId, action.gameId, action.blockOpponent === true, mutationState);
    case 'rematch_game':
      return createRematchGame(admin, actorId, action.gameId, mutationState);
    case 'nudge_turn':
      return nudgeTurn(admin, actorId, action.gameId, mutationState);
    case 'taunt':
      return sendTaunt(admin, actorId, action.gameId, action.tauntId, mutationState);
    case 'roll':
      return mutateGame(
        admin,
        actorId,
        action.gameId,
        mutationState,
        action.type,
        (state) => rollGame(state, actorId, action.held),
        (_state, nextState) => buildRollActionPayload(nextState.dice),
      );
    case 'extra_roll':
      return mutateGame(
        admin,
        actorId,
        action.gameId,
        mutationState,
        action.type,
        (state) => purchaseExtraRoll(state, actorId, action.held),
        (state) => buildExtraRollActionPayload(state, actorId),
      );
    case 'score_category':
      return scoreRemoteTurn(admin, actorId, action.gameId, action.category, mutationState, false, action.held);
    case 'scratch_category':
      return scratchRemoteScoreBox(admin, actorId, action.gameId, action.category, mutationState, action.held);
    case 'pass_response':
      return passResponse(admin, actorId, action.gameId, mutationState);
    case 'mulligan':
      return mulliganTurn(admin, actorId, action.gameId, mutationState);
    case 'sucker_punch':
      return suckerPunchTurn(
        admin,
        actorId,
        action.gameId,
        action.turnId,
        mutationState,
        action.chanceDie,
        action.chanceProtocol,
      );
    case 'prepare_sucker_punch':
      return prepareSuckerPunchChance(admin, actorId, action.gameId, action.turnId);
    case 'sucker_blocker':
      return blockSuckerPunch(admin, actorId, action.gameId, action.turnId);
    case 'rage_quit':
      return rageQuitRemoteGame(admin, actorId, action.gameId, mutationState);
    case 'rage_quit_reply':
      return replyToRageQuit(admin, actorId, action.gameId, action.replyId, mutationState);
    case 'parting_shot':
      return sendPartingShot(admin, actorId, action.gameId, action.lineId, mutationState);
    default:
      return assertNever(action);
  }
}

async function claimActionRequest(
  admin: DbClient,
  actorId: string,
  action: Action,
): Promise<
  | { kind: 'claimed' }
  | { kind: 'completed'; httpStatus: number; response: unknown }
  | { kind: 'processing'; isStale: boolean }
> {
  // One round trip: claims a new request and counts recent ones, or returns the
  // request a retry already claimed.
  const { data, error } = await admin.rpc('claim_game_action_request', {
    p_action_type: action.type,
    p_actor_id: actorId,
    p_game_id: actionGameId(action),
    p_request_id: action.requestId,
  });
  if (error) {
    throw error;
  }
  const claim = data as { claimed: true; recent_count: number } | { claimed: false; request: ActionRequestRow };
  if (claim.claimed) {
    if (claim.recent_count > 120) {
      const response = { error: 'Too many game actions. Wait a moment and try again.' };
      await completeActionRequest(admin, actorId, action, response, 429);
      return { httpStatus: 429, kind: 'completed', response };
    }
    return { kind: 'claimed' };
  }

  const request = claim.request;
  if (request.action_type !== action.type || request.game_id !== actionGameId(action)) {
    throw new Error('Request id was already used for a different action.');
  }
  if (request.status === 'completed' && request.response) {
    return {
      httpStatus: request.http_status ?? 200,
      kind: 'completed',
      response: request.response,
    };
  }

  return {
    isStale: Date.now() - new Date(request.created_at).getTime() > 120_000,
    kind: 'processing',
  };
}

async function completeActionRequest(
  admin: DbClient,
  actorId: string,
  action: Action,
  response: unknown,
  httpStatus: number,
) {
  const { error } = await admin
    .from('game_action_requests')
    .update({
      http_status: httpStatus,
      response: response as Database['public']['Tables']['game_action_requests']['Update']['response'],
      status: 'completed',
    })
    .eq('actor_id', actorId)
    .eq('request_id', action.requestId)
    .eq('status', 'processing');
  if (error) {
    throw new ActionRequestPersistenceError(error);
  }
}

async function releaseActionRequest(admin: DbClient, actorId: string, action: Pick<Action, 'requestId'>) {
  const { error } = await admin
    .from('game_action_requests')
    .delete()
    .eq('actor_id', actorId)
    .eq('request_id', action.requestId)
    .eq('status', 'processing');
  if (error) {
    throw new ActionRequestPersistenceError(error);
  }
}

function actionGameId(action: Action) {
  return 'gameId' in action ? action.gameId : null;
}

function queueActionNotifications(admin: DbClient, actorId: string, action: NotifiedAction, result: ActionResult) {
  const task = deliverActionNotifications(admin, actorId, action.requestId, () =>
    sendActionNotifications(admin, actorId, action, result),
  ).catch((notificationError) => {
    logServerError('Unable to send action notifications', notificationError, {
      functionName: 'game-action',
      operation: 'Send action notifications',
      userId: actorId,
      properties: { ActionType: action.type },
    });
  });
  const edgeRuntime = (globalThis as EdgeRuntimeGlobal).EdgeRuntime;

  if (edgeRuntime) {
    edgeRuntime.waitUntil(task);
    return;
  }

  void task;
}

async function sendActionNotifications(admin: DbClient, actorId: string, action: NotifiedAction, result: ActionResult) {
  if (action.type === 'cancel_game') {
    const starterIds = result.notificationProfileIds?.filter((profileId) => profileId !== actorId);
    if (!result.declinedByName || !starterIds?.length) return;
    // The game is gone, so the notification opens the games list. Its own tag
    // keeps two declines from replacing each other on web.
    const content = {
      body: `${result.declinedByName} declined your game.`,
      tag: `sucker-declined-${action.gameId}`,
      title: 'Game declined',
    };
    await sendGameNotifications(admin, null, starterIds, action.type, async () => () => content);
    return;
  }
  const game = result.game;
  // Nobody is told about their own move, but a timeout happens to its player.
  const profileIds =
    action.type === 'turn_timeout'
      ? result.notificationProfileIds
      : result.notificationProfileIds?.filter((profileId) => profileId !== actorId);
  if (!game || !profileIds?.length) {
    return;
  }
  // A last word has one recipient, who may have blocked its sender. The sender
  // sees the action's response, so the block is only checked here.
  if (
    (action.type === 'parting_shot' || action.type === 'rage_quit_reply') &&
    (await hasBlocked(admin, profileIds[0], actorId))
  ) {
    return;
  }

  await sendGameNotifications(admin, game.id, profileIds, action.type, async () => {
    const latestTurn = game.last_turn_id
      ? await loadTurn(admin, game.last_turn_id).catch((turnError) => {
          logServerError('Unable to load latest turn for notification', turnError, {
            functionName: 'game-action',
            operation: 'Load latest turn for notification',
          });
          return null;
        })
      : null;
    return (recipientId) => buildNotificationContent(action, result, game, latestTurn, actorId, recipientId);
  });
}

// Content is prepared only when a recipient has somewhere to receive it.
async function sendGameNotifications(
  admin: DbClient,
  gameId: string | null,
  profileIds: string[],
  actionType: string,
  loadContentBuilder: () => Promise<NotificationContentBuilder>,
) {
  const uniqueProfileIds = [...new Set(profileIds)];
  const [{ data: pushTokens, error: pushTokenError }, { data: webPushSubscriptions, error: webPushError }] =
    await Promise.all([
      admin.from('push_tokens').select('expo_push_token, profile_id').in('profile_id', uniqueProfileIds),
      admin
        .from('web_push_subscriptions')
        .select('auth_key, endpoint, p256dh_key, profile_id')
        .in('profile_id', uniqueProfileIds),
    ]);

  if (pushTokenError) {
    throw pushTokenError;
  }
  if (webPushError) {
    throw webPushError;
  }
  if (!pushTokens?.length && !webPushSubscriptions?.length) {
    return;
  }

  const contentFor = await loadContentBuilder();
  const tokens = (pushTokens ?? []) as PushTokenRow[];
  const badgeCounts = await loadBadgeCounts(admin, uniqueProfileIds);
  const messages = tokens.flatMap((pushToken) => {
    const content = contentFor(pushToken.profile_id);
    if (!content) {
      return [];
    }

    return [
      {
        badge: badgeCounts.get(pushToken.profile_id) ?? 0,
        body: content.body,
        data: {
          actionType,
          badgeCount: badgeCounts.get(pushToken.profile_id) ?? 0,
          ...(gameId ? { gameId } : {}),
          url: getGameNotificationUrl(gameId),
        },
        sound: 'default',
        title: content.title,
        to: pushToken.expo_push_token,
      },
    ];
  });

  await settleNotificationSends([
    sendExpoPushMessages(admin, messages),
    sendWebPushNotifications(
      admin,
      webPushSubscriptions as WebPushSubscriptionRow[] | null,
      actionType,
      gameId,
      contentFor,
      badgeCounts,
    ),
  ]);
}

type ExpoPushMessage = { to: string };
type ExpoPushTicket = { details?: { error?: string }; message?: string; status?: string };

async function sendExpoPushMessages(admin: DbClient, messages: ExpoPushMessage[]) {
  if (!messages.length) {
    return;
  }

  for (const chunk of chunkArray(messages, 100)) {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      body: JSON.stringify(chunk),
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });

    if (!response.ok) {
      // The body can list push tokens, so it stays in the function log only.
      console.error('Expo push send failed', response.status, await response.text());
      throw new Error(`Expo push send failed: ${response.status}`);
    }

    await handleExpoPushTickets(admin, chunk, await response.json().catch(() => null));
  }
}

// Expo accepts the request even when individual messages fail. Tickets line up
// with the messages sent. Retrying would duplicate the delivered ones, so
// failures are cleaned up or reported instead of thrown.
async function handleExpoPushTickets(admin: DbClient, chunk: ExpoPushMessage[], body: unknown) {
  const tickets = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(tickets)) return;

  const unregisteredTokens: string[] = [];
  const failures = new Map<string, number>();
  tickets.forEach((ticket: ExpoPushTicket, index) => {
    if (ticket?.status !== 'error') return;
    const reason = ticket.details?.error ?? 'Unknown';
    if (reason === 'DeviceNotRegistered' && chunk[index]?.to) {
      unregisteredTokens.push(chunk[index].to);
    } else {
      failures.set(reason, (failures.get(reason) ?? 0) + 1);
    }
  });

  if (unregisteredTokens.length) {
    const { error } = await admin.from('push_tokens').delete().in('expo_push_token', unregisteredTokens);
    if (error) {
      logServerError('Unable to remove unregistered push tokens', error, {
        functionName: 'game-action',
        operation: 'Remove unregistered push tokens',
      });
    }
  }
  for (const [reason, count] of failures) {
    logServerError('Expo rejected push messages', new Error(`Expo push ticket error: ${reason}`), {
      functionName: 'game-action',
      operation: 'Send Expo push messages',
      properties: { FailedMessages: count },
    });
  }
}

async function sendWebPushNotifications(
  admin: DbClient,
  subscriptions: WebPushSubscriptionRow[] | null,
  actionType: string,
  gameId: string | null,
  contentFor: NotificationContentBuilder,
  badgeCounts: Map<string, number>,
) {
  if (!subscriptions?.length) {
    return;
  }

  if (!configureWebPush()) {
    throw new Error('Web push subscriptions exist, but VAPID secrets are not configured.');
  }

  await settleNotificationSends(
    subscriptions.map(async (subscription) => {
      const content = contentFor(subscription.profile_id);
      if (!content) {
        return;
      }

      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              auth: subscription.auth_key,
              p256dh: subscription.p256dh_key,
            },
          },
          JSON.stringify({
            actionType,
            badgeCount: badgeCounts.get(subscription.profile_id) ?? 0,
            body: content.body,
            ...(gameId ? { gameId } : {}),
            ...(content.tag ? { tag: content.tag } : {}),
            title: content.title,
            url: getGameNotificationUrl(gameId),
          }),
        );
      } catch (pushError) {
        const statusCode = getWebPushStatusCode(pushError);
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('web_push_subscriptions').delete().eq('endpoint', subscription.endpoint);
          return;
        }

        throw pushError;
      }
    }),
  );
}

async function settleNotificationSends(sends: Promise<void>[]) {
  // Do not release the shared lease while another recipient is still sending.
  const results = await Promise.allSettled(sends);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;
}

async function loadBadgeCounts(admin: DbClient, profileIds: string[]) {
  const counts = new Map(profileIds.map((profileId) => [profileId, 0]));
  if (!profileIds.length) {
    return counts;
  }

  const { data: visiblePlayers, error: visiblePlayersError } = await admin
    .from('game_players')
    .select('game_id, player_id')
    .in('player_id', profileIds)
    .is('hidden_at', null);

  if (visiblePlayersError) {
    logServerError('Unable to load visible games for badge counts', visiblePlayersError, {
      functionName: 'game-action',
      operation: 'Load visible games for badge counts',
    });
    return counts;
  }

  const playerRows = (visiblePlayers ?? []) as GamePlayerBadgeRow[];
  const gameIds = [...new Set(playerRows.map((row) => row.game_id))];
  if (!gameIds.length) {
    return counts;
  }

  const { data: games, error: gamesError } = await admin
    .from('games')
    .select('id, current_player_id, status')
    .in('id', gameIds)
    .in('current_player_id', profileIds)
    .not('current_player_id', 'is', null)
    .neq('status', 'complete')
    .neq('status', 'inviting');

  if (gamesError) {
    logServerError('Unable to load games for badge counts', gamesError, {
      functionName: 'game-action',
      operation: 'Load games for badge counts',
    });
    return counts;
  }

  const currentPlayerByGameId = new Map(
    ((games ?? []) as GameBadgeCountRow[])
      .filter((game) => game.current_player_id && game.status !== 'complete' && game.status !== 'inviting')
      .map((game) => [game.id, game.current_player_id as string]),
  );

  for (const row of playerRows) {
    if (currentPlayerByGameId.get(row.game_id) === row.player_id) {
      counts.set(row.player_id, (counts.get(row.player_id) ?? 0) + 1);
    }
  }

  return counts;
}

function configureWebPush() {
  const publicKey = Deno.env.get('WEB_PUSH_VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('WEB_PUSH_VAPID_SUBJECT') ?? 'mailto:notifications@sucker.games';

  if (!publicKey || !privateKey) {
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

function getWebPushStatusCode(error: unknown) {
  if (!error || typeof error !== 'object') {
    return null;
  }

  const maybeStatusCode = (error as { statusCode?: unknown }).statusCode;
  return typeof maybeStatusCode === 'number' ? maybeStatusCode : null;
}

function getGameNotificationUrl(gameId: string | null) {
  return gameId ? `/?game=${encodeURIComponent(gameId)}` : '/';
}

function buildNotificationContent(
  action: NotifiedAction,
  result: ActionResult,
  game: GameRow,
  latestTurn: TurnRow | null,
  actorId: string,
  recipientId: string,
): NotificationContent | null {
  const actor = game.state.players.find((player) => player.id === actorId);
  const actorName = actor?.name ?? 'Your opponent';

  if (action.type === 'turn_timeout') {
    const opponentName = game.state.players.find((player) => player.id !== actorId)?.name ?? 'your opponent';
    return buildTurnTimeoutNotification(actorName, opponentName, recipientId === actorId);
  }
  if (action.type === 'rage_quit') {
    return {
      body: 'They rage quit. You win.',
      title: `${actorName} flipped the table!`,
    };
  }
  if (action.type === 'parting_shot') {
    // The second line answers the first.
    const answered = hasOpponentSpoken(game.state.partingShots, actorId);
    return {
      body: getPartingShotText(action.lineId),
      title: answered ? `${actorName} fired back` : `${actorName}'s last word`,
    };
  }
  if (action.type === 'rage_quit_reply') {
    return {
      body: getRageQuitReplyText(action.replyId),
      title: `${actorName} saw you rage quit`,
    };
  }
  if (game.status === 'complete') {
    return buildGameOverNotification(game, recipientId);
  }

  switch (action.type) {
    case 'create_game':
    case 'rematch_game':
      return {
        body: `${actorName} started a game with you. You go first.`,
        title: 'New Sucker! game',
      };
    case 'accept_invite':
      return {
        body: `${actorName} joined your Sucker! game.`,
        title: 'Invite accepted',
      };
    case 'score_category':
    case 'scratch_category':
      return buildTurnSubmittedNotification(action, actorName, latestTurn);
    case 'sucker_punch':
      if (result.suckerPunchOutcome?.landed === false) {
        return {
          body: `${actorName} tried to Sucker Punch you, but you blocked it.`,
          title: 'Sucker Punch blocked!',
        };
      }

      return {
        body: `${actorName} forced you to replay your last turn.`,
        title: 'You got Sucker Punched!',
      };
    case 'sucker_blocker':
      return {
        body: `${actorName} blocked your Sucker Punch.`,
        title: 'Sucker Punch blocked!',
      };
    case 'nudge_turn':
      return {
        body: `${actorName} jabbed you. It is your turn in Sucker!`,
        title: 'Your turn',
      };
    default:
      return null;
  }
}

function buildTurnSubmittedNotification(
  action: Extract<Action, { type: 'score_category' } | { type: 'scratch_category' }>,
  actorName: string,
  latestTurn: TurnRow | null,
): NotificationContent {
  return buildScoredTurnNotification(
    actorName,
    formatScoreCategory(action.category),
    action.type === 'scratch_category',
    latestTurn,
  );
}

function buildGameOverNotification(game: GameRow, recipientId: string): NotificationContent {
  const scores = game.state.players.map((player) => ({
    player,
    score: totalScore(player.scorecard),
  }));
  const topScore = Math.max(...scores.map((score) => score.score));
  const winners = scores.filter((score) => score.score === topScore);
  const recipientScore = scores.find((score) => score.player.id === recipientId)?.score ?? 0;

  if (winners.length > 1) {
    return {
      body: `Final score: ${topScore}-${topScore}.`,
      title: 'Game tied!',
    };
  }

  const winner = winners[0];
  if (winner.player.id === recipientId) {
    return {
      body: `Final score: ${winner.score}-${getOpponentScore(scores, recipientId)}.`,
      title: 'You win!',
    };
  }

  return {
    body: `Final score: ${recipientScore}-${winner.score}.`,
    title: `${winner.player.name} wins!`,
  };
}

function getOpponentScore(scores: Array<{ player: Player; score: number }>, playerId: string) {
  return scores.find((score) => score.player.id !== playerId)?.score ?? 0;
}

function formatScoreCategory(category: ScoreCategory) {
  switch (category) {
    case 'ones':
      return 'Ones';
    case 'twos':
      return 'Twos';
    case 'threes':
      return 'Threes';
    case 'fours':
      return 'Fours';
    case 'fives':
      return 'Fives';
    case 'sixes':
      return 'Sixes';
    case 'threeOfAKind':
      return '3x';
    case 'fourOfAKind':
      return '4x';
    case 'fullHouse':
      return 'Full House';
    case 'smallStraight':
      return 'Small Straight';
    case 'largeStraight':
      return 'Large Straight';
    case 'sucker':
      return 'Sucker';
    case 'chance':
      return 'Chance';
    default:
      return assertNever(category);
  }
}

function chunkArray<T>(items: T[], chunkSize: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }

  return chunks;
}

function toAction(value: unknown): Action {
  const action = toActionRecord(value);
  const type = readString(action, 'type');
  // Legacy store binaries predate request ids. Keep them functional while all
  // new clients receive replay protection.
  const requestId = action.requestId === undefined ? crypto.randomUUID() : readUuid(action, 'requestId');

  switch (type) {
    case 'create_game':
      return {
        opponentProfileId: readString(action, 'opponentProfileId'),
        requestId,
        type,
      };
    case 'create_invite':
      return { requestId, type };
    case 'accept_invite':
      return {
        inviteCode: readString(action, 'inviteCode'),
        requestId,
        type,
      };
    case 'cancel_game': {
      const blockOpponent = action.blockOpponent;
      if (blockOpponent !== undefined && typeof blockOpponent !== 'boolean') {
        throw new Error('Invalid multiplayer action field: blockOpponent.');
      }
      return { blockOpponent, gameId: readString(action, 'gameId'), requestId, type };
    }
    case 'remove_game':
    case 'rematch_game':
    case 'nudge_turn':
      return {
        gameId: readString(action, 'gameId'),
        requestId,
        type,
      };
    case 'taunt':
      return {
        gameId: readString(action, 'gameId'),
        requestId,
        tauntId: readTauntId(action),
        type,
      };
    case 'extra_roll':
    case 'roll':
      return {
        gameId: readString(action, 'gameId'),
        held: readHeld(action),
        requestId,
        type,
      };
    case 'score_category':
    case 'scratch_category':
      return {
        category: toScoreCategory(readString(action, 'category')),
        gameId: readString(action, 'gameId'),
        held: readHeld(action),
        requestId,
        type,
      };
    case 'pass_response':
    case 'mulligan':
      return {
        gameId: readString(action, 'gameId'),
        requestId,
        type,
      };
    case 'sucker_punch': {
      const chanceDie = action.chanceDie;
      if (chanceDie !== undefined && (!Number.isInteger(chanceDie) || Number(chanceDie) < 1 || Number(chanceDie) > 6)) {
        throw new Error('Invalid Sucker Punch chance die.');
      }
      const chanceProtocol = action.chanceProtocol;
      if (chanceProtocol !== undefined && chanceProtocol !== 'prepared') {
        throw new Error('Invalid Sucker Punch chance protocol.');
      }
      return {
        gameId: readString(action, 'gameId'),
        requestId,
        turnId: readString(action, 'turnId'),
        type,
        chanceDie: chanceDie as DieValue | undefined,
        chanceProtocol,
      };
    }
    case 'prepare_sucker_punch':
    case 'sucker_blocker':
      return {
        gameId: readString(action, 'gameId'),
        requestId,
        turnId: readString(action, 'turnId'),
        type,
      };
    case 'rage_quit':
      return { gameId: readString(action, 'gameId'), requestId, type };
    case 'rage_quit_reply': {
      const replyId = readString(action, 'replyId');
      if (!isRageQuitReplyId(replyId)) {
        throw new Error('Choose one of the available replies.');
      }
      return { gameId: readString(action, 'gameId'), replyId, requestId, type };
    }
    case 'parting_shot': {
      const lineId = readString(action, 'lineId');
      if (!isPartingShotLineId(lineId)) {
        throw new Error('Choose one of the available lines.');
      }
      return { gameId: readString(action, 'gameId'), lineId, requestId, type };
    }
    default:
      throw new Error('Invalid multiplayer action.');
  }
}

function toActionRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid multiplayer action.');
  }

  return value as Record<string, unknown>;
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid multiplayer action field: ${key}.`);
  }

  return value;
}

function readUuid(record: Record<string, unknown>, key: string): string {
  const value = readString(record, key);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`Invalid multiplayer action field: ${key}.`);
  }
  return value;
}

function readHeld(record: Record<string, unknown>): GameState['held'] | undefined {
  return record.held === undefined ? undefined : toHeldDice(record.held);
}

function readTauntId(record: Record<string, unknown>): TauntId {
  const tauntId = readString(record, 'tauntId');
  if (!isTauntId(tauntId)) {
    throw new Error('Choose one of the available taunts.');
  }
  return tauntId;
}

async function createRemoteGame(
  admin: DbClient,
  actorId: string,
  opponentId: string,
  mutationState: ActionMutationState,
) {
  if (actorId === opponentId) {
    throw new Error('Choose a different opponent.');
  }
  await assertPlayersCanStartGame(admin, actorId, opponentId);

  const { data: profiles, error } = await admin
    .from('profiles')
    .select('id, display_name')
    .in('id', [actorId, opponentId]);

  if (error) {
    throw error;
  }
  if (!profiles || profiles.length !== 2) {
    throw new Error('Both players need profiles before starting a game.');
  }

  const actorProfile = profiles.find((profile) => profile.id === actorId);
  const opponentProfile = profiles.find((profile) => profile.id === opponentId);
  if (!actorProfile || !opponentProfile) {
    throw new Error('Unable to load both players.');
  }

  // The challenged player goes first, so they decide whether to play before
  // seeing any of the starter's dice (see shared/gameCancellation.ts).
  const gameId = crypto.randomUUID();
  const state = createGameState(gameId, [
    { id: opponentProfile.id, name: opponentProfile.display_name },
    { id: actorProfile.id, name: actorProfile.display_name },
  ]);

  mutationState.mayHaveWritten = true;
  const { data: game, error: gameError } = await admin
    .from('games')
    .insert({
      created_by: actorId,
      current_player_id: opponentId,
      id: gameId,
      state,
      status: 'active',
    })
    .select()
    .single();

  if (gameError) {
    throw gameError;
  }

  const { error: playersError } = await admin.from('game_players').insert([
    {
      game_id: gameId,
      player_id: opponentId,
      seat_index: 0,
      sucker_tokens: startingSuckerTokens,
    },
    {
      game_id: gameId,
      player_id: actorId,
      seat_index: 1,
      sucker_tokens: startingSuckerTokens,
    },
  ]);

  if (playersError) {
    throw playersError;
  }

  await insertAction(admin, gameId, actorId, 'create_game', {
    opponentProfileId: opponentId,
  });
  return { game, notificationProfileIds: [opponentId] };
}

async function createRematchGame(
  admin: DbClient,
  actorId: string,
  originalGameId: string,
  mutationState: ActionMutationState,
) {
  const originalGame = await loadGameForActor(admin, originalGameId, actorId);
  if (originalGame.status !== 'complete') {
    throw new Error('Rematches are only available after the game is complete.');
  }

  const existingRematch = await loadExistingRematch(admin, originalGameId);
  if (existingRematch) {
    return { game: existingRematch };
  }

  const { data: gamePlayers, error: playersError } = await admin
    .from('game_players')
    .select('player_id')
    .eq('game_id', originalGameId);

  if (playersError) {
    throw playersError;
  }
  const rematchOpponentId = gamePlayers?.find((player) => player.player_id !== actorId)?.player_id;
  if (!gamePlayers || gamePlayers.length !== 2 || !rematchOpponentId) {
    throw new Error('Both players need profiles before starting a rematch.');
  }

  // Like any new game, the player who didn't ask goes first.
  const rematchPlayerIds = [rematchOpponentId, actorId];
  await assertPlayersCanStartGame(admin, actorId, rematchOpponentId);
  const { data: profiles, error: profileError } = await admin
    .from('profiles')
    .select('id, display_name')
    .in('id', rematchPlayerIds);

  if (profileError) {
    throw profileError;
  }

  const orderedProfiles = rematchPlayerIds.map((playerId) => {
    const profile = profiles?.find((candidate) => candidate.id === playerId);
    if (!profile) {
      throw new Error('Both players need profiles before starting a rematch.');
    }

    return {
      id: profile.id,
      name: profile.display_name,
    };
  });
  const gameId = crypto.randomUUID();
  const state = createGameState(gameId, orderedProfiles);

  mutationState.mayHaveWritten = true;
  const { data: game, error: gameError } = await admin
    .from('games')
    .insert({
      created_by: actorId,
      current_player_id: orderedProfiles[0].id,
      id: gameId,
      rematch_of_game_id: originalGameId,
      state,
      status: 'active',
    })
    .select()
    .single();

  if (isDuplicateRematchError(gameError)) {
    const rematch = await loadExistingRematch(admin, originalGameId);
    if (rematch) {
      return { game: rematch };
    }
  }
  if (gameError) {
    throw gameError;
  }
  if (!game) {
    throw new Error('Unable to start rematch.');
  }

  const { error: insertPlayersError } = await admin.from('game_players').insert(
    orderedProfiles.map((profile, index) => ({
      game_id: gameId,
      player_id: profile.id,
      seat_index: index,
      sucker_tokens: startingSuckerTokens,
    })),
  );

  if (insertPlayersError) {
    throw insertPlayersError;
  }

  await insertAction(admin, gameId, actorId, 'rematch_game', {
    originalGameId,
  });
  return { game, notificationProfileIds: orderedProfiles.map((profile) => profile.id) };
}

async function createInvite(admin: DbClient, actorId: string, mutationState: ActionMutationState) {
  const { data: profile, error } = await admin.from('profiles').select('id, display_name').eq('id', actorId).single();

  if (error) {
    throw error;
  }

  const gameId = crypto.randomUUID();
  const state = createGameState(gameId, [
    {
      id: profile.id,
      name: profile.display_name,
    },
  ]);
  mutationState.mayHaveWritten = true;
  const { data: game, error: gameError } = await admin
    .from('games')
    .insert({
      created_by: actorId,
      current_player_id: null,
      from_invite: true,
      id: gameId,
      state,
      status: 'inviting',
    })
    .select()
    .single();

  if (gameError) {
    throw gameError;
  }

  const { error: playerError } = await admin.from('game_players').insert({
    game_id: gameId,
    player_id: actorId,
    seat_index: 0,
    sucker_tokens: startingSuckerTokens,
  });

  if (playerError) {
    throw playerError;
  }

  const { data: invite, error: inviteError } = await admin
    .from('game_invites')
    .insert({
      game_id: gameId,
      inviter_id: actorId,
    })
    .select()
    .single();

  if (inviteError) {
    throw inviteError;
  }

  await insertAction(admin, gameId, actorId, 'create_invite', {
    inviteCode: invite.invite_code,
  });
  return { game, inviteCode: invite.invite_code };
}

async function acceptInvite(admin: DbClient, actorId: string, inviteCode: string, mutationState: ActionMutationState) {
  const normalizedInviteCode = inviteCode.trim().toUpperCase();
  const { data: invite, error: inviteError } = await admin
    .from('game_invites')
    .select('*')
    .eq('invite_code', normalizedInviteCode)
    .eq('status', 'pending')
    .maybeSingle();

  if (inviteError) {
    throw inviteError;
  }
  if (!invite) {
    throw new Error("That invite code isn't valid or was already used.");
  }
  if (invite.inviter_id === actorId) {
    throw new Error('You cannot accept your own invite.');
  }
  if (invite.invitee_id && invite.invitee_id !== actorId) {
    throw new Error('This invite is for another player.');
  }
  await assertPlayersCanStartGame(admin, actorId, invite.inviter_id);

  const { data: profiles, error: profileError } = await admin
    .from('profiles')
    .select('id, display_name')
    .in('id', [invite.inviter_id, actorId]);

  if (profileError) {
    throw profileError;
  }

  const inviter = profiles?.find((profile) => profile.id === invite.inviter_id);
  const invitee = profiles?.find((profile) => profile.id === actorId);
  if (!inviter || !invitee) {
    throw new Error('Both players need profiles before starting a game.');
  }

  const state = createGameState(invite.game_id, [
    { id: inviter.id, name: inviter.display_name },
    { id: invitee.id, name: invitee.display_name },
  ]);

  mutationState.mayHaveWritten = true;
  const { error: playerError } = await admin.from('game_players').insert({
    game_id: invite.game_id,
    player_id: actorId,
    seat_index: 1,
    sucker_tokens: startingSuckerTokens,
  });

  if (playerError) {
    throw playerError;
  }

  await admin
    .from('game_invites')
    .update({
      invitee_id: actorId,
      status: 'accepted',
    })
    .eq('id', invite.id);

  const { data: game, error: gameError } = await admin
    .from('games')
    .update({
      current_player_id: inviter.id,
      state,
      status: 'active',
    })
    .eq('id', invite.game_id)
    .select()
    .single();

  if (gameError) {
    throw gameError;
  }

  await insertAction(admin, invite.game_id, actorId, 'accept_invite', {
    inviteCode: normalizedInviteCode,
  });
  return { game, notificationProfileIds: [invite.inviter_id] };
}

async function removeGameFromList(
  admin: DbClient,
  actorId: string,
  gameId: string,
  mutationState: ActionMutationState,
) {
  const game = await loadGameForActor(admin, gameId, actorId);

  if (game.status === 'inviting') {
    if (game.created_by !== actorId) {
      throw new Error('Only the invite creator can remove this invite.');
    }

    mutationState.mayHaveWritten = true;
    const { error } = await admin.from('games').delete().eq('id', gameId);
    if (error) {
      throw error;
    }

    return { removedGameId: gameId };
  }

  mutationState.mayHaveWritten = true;
  const { error } = await admin
    .from('game_players')
    .update({ hidden_at: new Date().toISOString() })
    .eq('game_id', gameId)
    .eq('player_id', actorId);

  if (error) {
    throw error;
  }

  return { removedGameId: gameId };
}

// The player a game was started against may decline it until they move. The
// starter may cancel it only while neither player has moved. Either way it is
// deleted for both and never counts.
async function cancelUnansweredGame(
  admin: DbClient,
  actorId: string,
  gameId: string,
  blockOpponent: boolean,
  mutationState: ActionMutationState,
): Promise<ActionResult> {
  const game = await loadGameForActor(admin, gameId, actorId);
  const role = getGameCancelRole(game, actorId, startingSuckerTokens);
  if (!role) {
    throw new Error(
      game.status === 'complete'
        ? 'This game is already over.'
        : game.from_invite
          ? "Invite games can't be declined or cancelled."
          : game.created_by === actorId
            ? 'Games can only be cancelled before either player makes a move.'
            : 'Games can only be declined before either player makes a move.',
    );
  }

  // The block goes in first, so a failed block never leaves the game deleted
  // without it. If the delete then fails, a block made just now is taken back
  // so the request can be retried cleanly.
  mutationState.mayHaveWritten = true;
  const opponent = game.state.players.find((player) => player.id !== actorId);
  let createdBlock = false;
  if (blockOpponent && opponent) {
    const { data: inserted, error: blockError } = await admin
      .from('player_blocks')
      .upsert({ blocked_id: opponent.id, blocker_id: actorId }, { ignoreDuplicates: true })
      .select('blocked_id');
    if (blockError) throw blockError;
    createdBlock = Boolean(inserted?.length);
  }

  try {
    // Deleting only while the game is unchanged keeps a move committed
    // meanwhile from being thrown away.
    const { data: deleted, error } = await admin
      .from('games')
      .delete()
      .eq('id', gameId)
      .eq('updated_at', game.updated_at)
      .select('id');
    if (error) throw error;
    if (!deleted?.length) {
      throw new Error('This game just changed. Refresh and try again.');
    }
  } catch (deleteError) {
    if (createdBlock && opponent) {
      await admin.from('player_blocks').delete().eq('blocker_id', actorId).eq('blocked_id', opponent.id);
    }
    throw deleteError;
  }

  if (role === 'starter') return { removedGameId: gameId };
  const actorName = game.state.players.find((player) => player.id === actorId)?.name ?? 'Your opponent';
  return { declinedByName: actorName, notificationProfileIds: [game.created_by], removedGameId: gameId };
}

// A block on either side stops new games between two players.
async function assertPlayersCanStartGame(admin: DbClient, actorId: string, opponentId: string) {
  const { data, error } = await admin
    .from('player_blocks')
    .select('blocker_id')
    // A player cannot block themselves, so this matches only the two pairs.
    .in('blocker_id', [actorId, opponentId])
    .in('blocked_id', [actorId, opponentId]);
  if (error) throw error;
  if (!data?.length) return;
  if (data.some((block) => block.blocker_id === actorId)) {
    throw new Error('You blocked this player. Unblock them from your profile to play.');
  }
  throw new Error('This player is not accepting games from you.');
}

async function hasBlocked(admin: DbClient, blockerId: string, blockedId: string) {
  const { data, error } = await admin
    .from('player_blocks')
    .select('blocker_id')
    .eq('blocker_id', blockerId)
    .eq('blocked_id', blockedId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

async function nudgeTurn(admin: DbClient, actorId: string, gameId: string, mutationState: ActionMutationState) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status === 'inviting' || game.status === 'complete' || !game.current_player_id) {
    throw new Error('This game is not waiting on another player.');
  }
  if (game.current_player_id === actorId) {
    throw new Error('It is your turn.');
  }

  const now = Date.now();
  const turnStartedAt = new Date(game.turn_started_at).getTime();
  if (!Number.isFinite(turnStartedAt) || now - turnStartedAt < nudgeTurnWaitMs) {
    throw new Error('You can jab after it has been their turn for 1 hour.');
  }

  // The insert atomically enforces the sender/recipient cooldown across games.
  mutationState.mayHaveWritten = true;
  await insertAction(admin, gameId, actorId, 'nudge_turn', {
    targetPlayerId: game.current_player_id,
  });
  return { game, notificationProfileIds: [game.current_player_id] };
}

async function sendTaunt(
  admin: DbClient,
  actorId: string,
  gameId: string,
  tauntId: TauntId,
  mutationState: ActionMutationState,
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status === 'inviting' || game.status === 'complete') {
    throw new Error('Taunting is only available during a game.');
  }
  if (!game.last_turn_id) {
    throw new Error('Finish your turn before sending a taunt.');
  }

  const turn = await loadTurn(admin, game.last_turn_id);
  const opportunity = await loadTauntOpportunity(admin, gameId, actorId, turn);
  const gameState = toGameState(game.state);
  const isPostTurnOpportunity =
    opportunity?.source === 'turn' &&
    turn.player_id === actorId &&
    game.current_player_id !== actorId &&
    gameState.rollNumber === 0;
  const isPostPunchOpportunity =
    opportunity?.source === 'punch' && game.status === 'active' && gameState.rollNumber === 0;
  const isPunchedOpportunity =
    opportunity?.source === 'punched' &&
    game.status === 'active' &&
    game.current_player_id === actorId &&
    isReplayUntouched(gameState);
  if (
    turn.game_id !== gameId ||
    !opportunity ||
    (!isPostTurnOpportunity && !isPostPunchOpportunity && !isPunchedOpportunity)
  ) {
    throw new Error('You can only taunt after finishing your own turn.');
  }
  if (!isTauntAvailableForScenario(tauntId, opportunity.scenario)) {
    throw new Error('That taunt is not available for this play.');
  }

  mutationState.mayHaveWritten = true;
  const { data: inserted, error } = await admin.rpc('insert_taunt_if_open', {
    target_actor_id: actorId,
    target_game_id: gameId,
    target_payload: { scenario: opportunity.scenario, tauntId },
    target_source: opportunity.source,
    target_turn_id: turn.id,
  });

  if (error) {
    if (error.code === '23505') {
      throw new Error('Save some trash talk for the next turn.');
    }
    throw error;
  }
  if (!inserted) {
    throw new Error('You can only taunt after finishing your own turn.');
  }

  return { game };
}

type TauntOpportunity = {
  scenario: TauntScenario;
  source: 'punch' | 'punched' | 'turn';
};

async function loadTauntOpportunity(
  admin: DbClient,
  gameId: string,
  actorId: string,
  turn: TurnRow,
): Promise<TauntOpportunity | null> {
  if (turn.player_id === actorId && turn.status === 'punched') {
    return { scenario: 'punched', source: 'punched' };
  }

  const { data, error } = await admin
    .from('turn_actions')
    .select('action_type, payload')
    .eq('game_id', gameId)
    .eq('actor_id', actorId)
    .in('action_type', ['score_category', 'scratch_category', 'sucker_punch'])
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    throw error;
  }

  for (const action of data ?? []) {
    const payload = action.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      continue;
    }

    const values = payload as Record<string, unknown>;
    if ((values.targetTurnId ?? values.turnId) !== turn.id) {
      continue;
    }

    if (action.action_type === 'sucker_punch') {
      return {
        scenario: values.landed === false ? 'punch-missed' : 'punch-landed',
        source: 'punch',
      };
    }

    if (turn.player_id !== actorId) {
      continue;
    }

    return {
      scenario: getTurnTauntScenario({
        category: toScoreCategory(turn.category),
        dice: toDice(turn.dice),
        score: turn.score,
        scratched: action.action_type === 'scratch_category' || values.scratched === true,
      }),
      source: 'turn',
    };
  }

  return null;
}

function stageGameMove(mutationState: ActionMutationState, game: GameRow, patch: GameMovePlan['patch']): GameRow {
  mutationState.plan = planGameMove(game, patch);
  return { ...game, ...patch } as GameRow;
}

async function mutateGame(
  admin: DbClient,
  actorId: string,
  gameId: string,
  mutationState: ActionMutationState,
  actionType: ActionType,
  mutate: (state: GameState) => GameState,
  createPayload: (state: GameState, nextState: GameState) => Record<string, unknown> = () => ({}),
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  const nextState = mutate(expireCounterPunch(game.state, actorId));
  const nextPlayer = nextState.players[nextState.currentPlayerIndex];
  const data = stageGameMove(mutationState, game, {
    current_player_id: nextState.phase === 'complete' ? null : nextPlayer.id,
    state: nextState,
    status: nextState.phase === 'complete' ? 'complete' : 'active',
  });

  await Promise.all([
    syncGamePlayers(admin, gameId, nextState, nextState.phase === 'complete', mutationState.plan),
    insertAction(admin, gameId, actorId, actionType, createPayload(game.state, nextState), mutationState.plan),
  ]);
  return { game: data };
}

async function scoreRemoteTurn(
  admin: DbClient,
  actorId: string,
  gameId: string,
  category: ScoreCategory,
  mutationState: ActionMutationState,
  scratch = false,
  submittedHeld?: GameState['held'],
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  const state = game.state;
  assertCurrentPlayer(state, actorId);

  const currentPlayer = state.players[state.currentPlayerIndex];
  if ((!scratch && state.rollNumber === 0) || state.phase === 'complete') {
    throw new Error('Roll before playing a score.');
  }
  if (currentPlayer.scorecard[category] !== null) {
    throw new Error('That score box is already filled.');
  }

  const turnHeld = normalizeHeld(submittedHeld, state.held);
  const [turnIndex, rolledSucker] = await Promise.all([
    loadNextTurnIndex(admin, gameId, game.last_turn_id),
    state.rollNumber > 0 && !isSuckerRoll(state.dice)
      ? loadStatActionsOnce(admin, gameId, mutationState).then((actions) => rolledSuckerThisTurn(actions, actorId))
      : state.rollNumber > 0,
  ]);
  const turnScore = scratch ? 0 : scoreCategoryForScorecard(state.dice, category, currentPlayer.scorecard);
  const extraSuckerBonus = !scratch && hasExtraSuckerBonus(state.dice, category, currentPlayer.scorecard);
  const tokenDelta = scratch ? 1 : 0;
  const players = state.players.map((player) => {
    if (player.id !== actorId) {
      return player;
    }

    return {
      ...player,
      scorecard: {
        ...player.scorecard,
        [category]: turnScore,
      },
      suckerBonusCategories: extraSuckerBonus
        ? [...player.suckerBonusCategories, category]
        : player.suckerBonusCategories,
      suckerTokens: Math.max(0, player.suckerTokens + tokenDelta),
    };
  });
  const complete = players.every((player) =>
    scoreCategories.every((scoreCategory) => player.scorecard[scoreCategory] !== null),
  );
  const nextState: GameState = {
    ...clearTurnSpend(expireCounterPunch(state, complete ? (state.counterPunchPlayerId ?? actorId) : actorId)),
    currentPlayerIndex: complete ? state.currentPlayerIndex : (state.currentPlayerIndex + 1) % players.length,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    phase: complete ? 'complete' : 'rolling',
    players: complete ? players.map(clearRevengePunchDiscount) : players,
    rollNumber: 0,
  };
  const rankedPlayers = complete ? [...players].sort((a, b) => totalScore(b.scorecard) - totalScore(a.scorecard)) : [];
  const winner =
    rankedPlayers.length > 1 && totalScore(rankedPlayers[0].scorecard) > totalScore(rankedPlayers[1].scorecard)
      ? rankedPlayers[0]
      : null;

  // A turn already underway when spend tracking shipped may have bought Extra
  // Rolls it has no record of; its spend stays unknown rather than 0.
  const spend = state.turnSpend ?? ((state.extraRollsAvailable ?? 0) > 0 ? null : { extraRolls: 0, mulligans: 0 });
  const turn = {
    id: crypto.randomUUID(),
    category,
    dice: state.dice,
    extra_rolls: spend?.extraRolls ?? null,
    game_id: gameId,
    held: turnHeld,
    mulligans: spend?.mulligans ?? null,
    player_id: actorId,
    roll_count: state.rollNumber,
    rolled_sucker: rolledSucker,
    score: turnScore,
    scratched: scratch,
    status: complete ? 'finalized' : 'submitted',
    turn_index: turnIndex,
  };
  const updatedGame = stageGameMove(mutationState, game, {
    completed_at: complete ? new Date().toISOString() : null,
    current_player_id: complete ? null : players[nextState.currentPlayerIndex].id,
    last_turn_id: turn.id,
    state: nextState,
    status: complete ? 'complete' : 'response_window',
    winner_id: winner?.id ?? null,
  });
  mutationState.plan!.writes.push({ table: 'turns', operation: 'insert', data: turn });

  await Promise.all([
    syncGamePlayers(admin, gameId, nextState, complete, mutationState.plan),
    insertAction(
      admin,
      gameId,
      actorId,
      scratch ? 'scratch_category' : 'score_category',
      {
        category,
        scratched: scratch,
        score: turnScore,
        turnId: turn.id,
      },
      mutationState.plan,
    ),
  ]);

  if (rolledSucker) {
    await planSuckerSpreeFeats(admin, actorId, gameId, mutationState.plan!);
  }
  if (complete) {
    await planCompletedGameStats(admin, gameId, players, winner?.id ?? null, mutationState.plan!);
  }

  return {
    game: updatedGame,
    notificationProfileIds: complete ? players.map((player) => player.id) : [players[nextState.currentPlayerIndex].id],
  };
}

function scratchRemoteScoreBox(
  admin: DbClient,
  actorId: string,
  gameId: string,
  category: ScoreCategory,
  mutationState: ActionMutationState,
  held?: GameState['held'],
) {
  return scoreRemoteTurn(admin, actorId, gameId, category, mutationState, true, held);
}

async function passResponse(admin: DbClient, actorId: string, gameId: string, mutationState: ActionMutationState) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status !== 'response_window') {
    throw new Error('There is no turn response to pass.');
  }
  if (game.current_player_id !== actorId) {
    throw new Error('Only the responding player can pass.');
  }

  const updatedGame = stageGameMove(mutationState, game, {
    state: expireCounterPunch(game.state, actorId),
    status: 'active',
  });

  await insertAction(
    admin,
    gameId,
    actorId,
    'pass_response',
    {
      turnId: game.last_turn_id,
    },
    mutationState.plan,
  );
  return { game: updatedGame };
}

async function rageQuitRemoteGame(
  admin: DbClient,
  actorId: string,
  gameId: string,
  mutationState: ActionMutationState,
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status === 'inviting') {
    throw new Error('Remove the invite instead. Nobody has joined yet.');
  }
  if (game.status === 'complete' || game.state.phase === 'complete') {
    throw new Error('This game is already over.');
  }

  // Either player may quit at any moment, including on the opponent's turn.
  const nextState = rageQuitGame(game.state, actorId);
  const winnerId = getWinnerId(nextState);
  const updatedGame = stageGameMove(mutationState, game, {
    completed_at: new Date().toISOString(),
    current_player_id: null,
    state: nextState,
    status: 'complete',
    winner_id: winnerId,
  });
  mutationState.plan!.writes.push({
    table: 'rage_quits',
    operation: 'insert',
    data: { game_id: gameId, player_id: actorId },
  });

  await Promise.all([
    syncGamePlayers(admin, gameId, nextState, true, mutationState.plan),
    insertAction(admin, gameId, actorId, 'rage_quit', {}, mutationState.plan),
  ]);
  await planCompletedGameStats(admin, gameId, nextState.players, winnerId, mutationState.plan!, {
    playerId: actorId,
    reason: 'rage_quit',
  });

  return {
    game: updatedGame,
    notificationProfileIds: nextState.players.map((player) => player.id),
  };
}

async function replyToRageQuit(
  admin: DbClient,
  actorId: string,
  gameId: string,
  replyId: RageQuitReplyId,
  mutationState: ActionMutationState,
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  const rageQuit = game.state.rageQuit;
  if (game.status !== 'complete' || !rageQuit) {
    throw new Error('Nobody rage quit this game.');
  }
  if (rageQuit.playerId === actorId) {
    throw new Error('Quitters do not get the last word.');
  }
  if (rageQuit.replyId) {
    throw new Error('You already said your piece.');
  }

  // The game version check makes the single reply race-safe across devices.
  const updatedGame = stageGameMove(mutationState, game, {
    state: { ...game.state, rageQuit: { ...rageQuit, replyId } },
  });
  await stageUnseenResult(admin, mutationState, game, actorId, rageQuit.playerId);
  await insertAction(admin, gameId, actorId, 'rage_quit_reply', { replyId }, mutationState.plan);
  return { game: updatedGame, notificationProfileIds: [rageQuit.playerId] };
}

// How long an unseen result stays in the games list (get_unseen_game_results).
const unseenResultMs = 7 * 24 * 60 * 60 * 1000;

// The recipient has not seen a new last word yet, so the game goes back into
// their list. Someone they blocked can't bring it back: a result they saw stays
// seen, and one that already left the list unseen counts as seen, since this
// line restarts its 7 days. The line still shows in the finished game.
async function stageUnseenResult(
  admin: DbClient,
  mutationState: ActionMutationState,
  game: GameRow,
  senderId: string,
  recipientId: string,
) {
  const isBlocked = await hasBlocked(admin, recipientId, senderId);
  const leftList = Date.now() - new Date(game.updated_at).getTime() >= unseenResultMs;
  if (isBlocked && !leftList) return;
  mutationState.plan!.writes.push({
    table: 'game_players',
    operation: 'update',
    data: { result_seen_at: isBlocked ? new Date().toISOString() : null },
    match: { game_id: game.id, player_id: recipientId },
  });
}

async function sendPartingShot(
  admin: DbClient,
  actorId: string,
  gameId: string,
  lineId: PartingShotLineId,
  mutationState: ActionMutationState,
) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status !== 'complete') {
    throw new Error('Parting shots wait until the game is over.');
  }
  if (game.state.rageQuit) {
    throw new Error('Rage Quit games get one reply, not parting shots.');
  }
  if (game.state.timedOut) {
    throw new Error('Forfeited games get no parting shots.');
  }
  const pool = getPartingShotPool(game.state, actorId);
  if (!pool) {
    throw new Error('You already said your piece.');
  }
  if (!pool.some((line) => line.id === lineId)) {
    throw new Error('Choose one of the available lines.');
  }

  // The game version check keeps each player to one line across devices.
  const recipientId = game.state.players.find((player) => player.id !== actorId)!.id;
  const updatedGame = stageGameMove(mutationState, game, {
    state: {
      ...game.state,
      partingShots: [...(game.state.partingShots ?? []), { lineId, playerId: actorId }],
    },
  });
  await stageUnseenResult(admin, mutationState, game, actorId, recipientId);
  await insertAction(admin, gameId, actorId, 'parting_shot', { lineId }, mutationState.plan);
  return { game: updatedGame, notificationProfileIds: [recipientId] };
}

// Inactivity forfeits run hourly from pg_cron through pg_net. The request
// carries a server-only secret instead of a player's session.
const maxForfeitsPerSweep = 25;
const maxWarningsPerSweep = 100;
const unfinishedTurnStatuses: GameRow['status'][] = ['active', 'response_window'];

function isInactivitySweepRequest(body: unknown): body is { type: 'expire_inactive_games' } {
  return Boolean(body && typeof body === 'object' && (body as { type?: unknown }).type === 'expire_inactive_games');
}

async function runInactivitySweep(request: Request, timer: ActionTimer) {
  const secret = Deno.env.get('INACTIVITY_SWEEP_SECRET');
  if (!secret) {
    return json({ error: 'The inactivity sweep is not configured.' }, 503, timer.toHeaders());
  }
  if (!(await isInactivitySweepAuthorized(request.headers.get('x-inactivity-sweep-secret'), secret))) {
    return json({ error: 'Unauthorized' }, 401, timer.toHeaders());
  }

  const admin = createClient<Database>(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'));
  const forfeited = await timer.measure('forfeits', () => forfeitExpiredTurns(admin));
  const warned = await timer.measure('warnings', () => sendTurnTimeoutWarnings(admin));
  timer.logIfSlow('expire_inactive_games');
  return json({ forfeited, warned }, 200, timer.toHeaders());
}

// Hidden games are included: hiding a game never stops its clock.
async function forfeitExpiredTurns(admin: DbClient) {
  const { data, error } = await admin
    .from('games')
    .select('id')
    .in('status', unfinishedTurnStatuses)
    .not('current_player_id', 'is', null)
    .lte('turn_started_at', new Date(Date.now() - turnTimeoutMs).toISOString())
    .order('turn_started_at')
    .limit(maxForfeitsPerSweep);
  if (error) throw error;

  const forfeited: string[] = [];
  for (const { id } of data ?? []) {
    try {
      if (await forfeitExpiredTurn(admin, id)) forfeited.push(id);
    } catch (forfeitError) {
      logServerError('Unable to forfeit an expired turn', forfeitError, {
        functionName: 'game-action',
        operation: 'Forfeit expired turn',
        properties: { GameId: id },
      });
    }
  }
  return forfeited;
}

async function forfeitExpiredTurn(admin: DbClient, gameId: string) {
  const { data, error } = await admin.from('games').select('*').eq('id', gameId).single();
  if (error) throw error;
  const game: GameRow = { ...data, state: toGameState(data.state) };
  const playerId = game.current_player_id;
  if (
    !playerId ||
    !unfinishedTurnStatuses.includes(game.status) ||
    game.state.phase === 'complete' ||
    !hasTurnTimedOut(game.turn_started_at, Date.now())
  ) {
    return false;
  }

  const action: TurnTimeoutAction = {
    gameId,
    requestId: await turnTimeoutRequestId(gameId, game.turn_started_at),
    type: 'turn_timeout',
  };
  if (!(await claimTurnTimeout(admin, playerId, action))) return false;

  const mutationState: ActionMutationState = { mayHaveWritten: false };
  let result: ActionResult;
  try {
    const planned = await planTurnTimeout(admin, game, playerId, mutationState);
    mutationState.mayHaveWritten = true;
    // The version check loses to any move committed since the game was read,
    // and that move started a new turn.
    result = await commitGameMove(admin, mutationState.plan!, playerId, action.requestId, planned);
  } catch (commitError) {
    if (!mutationState.mayHaveWritten || isConfirmedRollback(commitError)) {
      await releaseActionRequest(admin, playerId, action);
    }
    if (isPostgresError(commitError, 'PT409')) return false;
    throw commitError;
  }

  await deliverActionNotifications(admin, playerId, action.requestId, () =>
    sendActionNotifications(admin, playerId, action, result),
  ).catch((notificationError) => {
    logServerError('Unable to send timeout notifications', notificationError, {
      functionName: 'game-action',
      operation: 'Send timeout notifications',
      properties: { GameId: gameId },
    });
  });
  return true;
}

// A forfeit is claimed like a player's action, as the player who timed out, so
// overlapping sweeps commit it once.
async function claimTurnTimeout(admin: DbClient, playerId: string, action: TurnTimeoutAction) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error } = await admin.rpc('claim_game_action_request', {
      p_action_type: action.type,
      p_actor_id: playerId,
      p_game_id: action.gameId,
      p_request_id: action.requestId,
    });
    if (error) throw error;
    const claim = data as { claimed: true } | { claimed: false; request: ActionRequestRow };
    if (claim.claimed) return true;
    // Another sweep finished it, or is still working on it.
    if (claim.request.status === 'completed') return false;
    if (Date.now() - new Date(claim.request.created_at).getTime() <= 120_000) return false;
    // The game is still unfinished, so the abandoned claim never committed.
    await releaseActionRequest(admin, playerId, action);
  }
  return false;
}

async function planTurnTimeout(
  admin: DbClient,
  game: GameRow,
  playerId: string,
  mutationState: ActionMutationState,
): Promise<ActionResult & { game: GameRow }> {
  const nextState = timeOutGame(game.state, playerId);
  const winnerId = getWinnerId(nextState);
  const updatedGame = stageGameMove(mutationState, game, {
    completed_at: new Date().toISOString(),
    current_player_id: null,
    state: nextState,
    status: 'complete',
    winner_id: winnerId,
  });
  mutationState.plan!.writes.push({
    table: 'timeout_forfeits',
    operation: 'insert',
    data: { game_id: game.id, player_id: playerId },
  });

  await Promise.all([
    syncGamePlayers(admin, game.id, nextState, true, mutationState.plan),
    insertAction(admin, game.id, playerId, 'turn_timeout', { turnStartedAt: game.turn_started_at }, mutationState.plan),
  ]);
  await planCompletedGameStats(admin, game.id, nextState.players, winnerId, mutationState.plan!, {
    playerId,
    reason: 'timeout',
  });

  return {
    game: updatedGame,
    notificationProfileIds: nextState.players.map((player) => player.id),
  };
}

async function sendTurnTimeoutWarnings(admin: DbClient) {
  const { data: claimed, error } = await admin.rpc('claim_turn_timeout_warnings', {
    p_limit: maxWarningsPerSweep,
    p_timeout_days: turnTimeoutDays,
    p_warning_days: [...turnTimeoutWarningDays],
  });
  if (error) throw error;
  if (!claimed?.length) return [];

  const { data: games, error: gamesError } = await admin
    .from('games')
    .select('id, state, turn_started_at')
    .in(
      'id',
      claimed.map((warning) => warning.game_id),
    );
  if (gamesError) throw gamesError;
  const gamesById = new Map((games ?? []).map((game) => [game.id, game]));

  const warned: Array<{ daysLeft: number; gameId: string }> = [];
  for (const warning of claimed) {
    const game = gamesById.get(warning.game_id);
    try {
      if (!game) throw new Error('The warned game is missing.');
      const opponentName =
        toGameState(game.state).players.find((player) => player.id !== warning.player_id)?.name ?? 'your opponent';
      const content = buildTurnTimeoutWarning(opponentName, warning.days_left);
      await sendGameNotifications(admin, warning.game_id, [warning.player_id], 'turn_timeout_warning', () =>
        Promise.resolve((recipientId) => (recipientId === warning.player_id ? content : null)),
      );
      warned.push({ daysLeft: warning.days_left, gameId: warning.game_id });
    } catch (warningError) {
      // Unclaim it so the next sweep tries again.
      if (game) {
        await admin
          .from('turn_timeout_warnings')
          .delete()
          .eq('game_id', warning.game_id)
          .eq('turn_started_at', game.turn_started_at)
          .eq('days_left', warning.days_left);
      }
      logServerError('Unable to send a turn timeout warning', warningError, {
        functionName: 'game-action',
        operation: 'Send turn timeout warning',
        properties: { DaysLeft: warning.days_left, GameId: warning.game_id },
      });
    }
  }
  return warned;
}

async function mulliganTurn(admin: DbClient, actorId: string, gameId: string, mutationState: ActionMutationState) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if ((game.status !== 'active' && game.status !== 'response_window') || game.state.phase === 'complete') {
    throw new Error('Mulligan is only available during a game.');
  }

  const state = game.state;
  let turn: TurnRow | null = null;
  if (game.current_player_id === actorId) {
    assertCurrentPlayer(state, actorId);
  } else {
    // Preserve the existing ability to undo your submitted turn while its
    // response window is still open.
    if (game.status !== 'response_window' || !game.last_turn_id) {
      throw new Error('It is not your turn.');
    }
    turn = await loadTurn(admin, game.last_turn_id);
    if (turn.player_id !== actorId || turn.status !== 'submitted') {
      throw new Error('You can only Mulligan your own latest turn.');
    }
  }

  const player = findPlayer(state, actorId);
  if (player.suckerTokens < suckerTokenCosts.mulligan) {
    throw new Error(`You need ${suckerTokenCosts.mulligan} Sucker Tokens to Mulligan.`);
  }

  const nextState = turn
    ? removeScoredTurn(
        expireCounterPunch(state, actorId),
        turn,
        actorId,
        -suckerTokenCosts.mulligan,
        addTurnSpend({ extraRolls: turn.extra_rolls ?? 0, mulligans: turn.mulligans ?? 0 }, 'mulligans'),
      )
    : mulliganCurrentTurn(state);
  const updatedGame = stageGameMove(mutationState, game, {
    current_player_id: actorId,
    state: nextState,
    status: 'active',
  });

  await Promise.all([
    ...(turn ? [updateTurnStatus(admin, turn.id, 'mulliganed', mutationState.plan)] : []),
    insertTokenEvent(
      admin,
      {
        event_type: 'mulligan',
        game_id: gameId,
        player_id: actorId,
        target_turn_id: turn?.id ?? null,
        token_delta: -suckerTokenCosts.mulligan,
      },
      mutationState.plan,
    ),
    syncGamePlayers(admin, gameId, nextState, false, mutationState.plan),
    insertAction(
      admin,
      gameId,
      actorId,
      'mulligan',
      { tokenCost: suckerTokenCosts.mulligan, ...(turn ? { turnId: turn.id } : {}) },
      mutationState.plan,
    ),
  ]);

  return { game: updatedGame };
}

async function prepareSuckerPunchChance(admin: DbClient, actorId: string, gameId: string, turnId: string) {
  const game = await loadGameForActor(admin, gameId, actorId);
  if (game.status !== 'response_window' || game.last_turn_id !== turnId) {
    throw new Error('Sucker Punch can only target the opponent’s latest submitted turn.');
  }

  const turn = await loadTurn(admin, turnId);
  if (turn.player_id === actorId) {
    throw new Error('You cannot Sucker Punch your own turn.');
  }
  if (game.current_player_id !== actorId) throw new Error('Only the responding player can Sucker Punch.');

  const state = game.state;
  const actor = findPlayer(state, actorId);
  const cost = getSuckerPunchCost(state, actorId);
  if (actor.suckerTokens < cost) {
    throw new Error(
      `You need ${cost} Sucker Token${cost === 1 ? '' : 's'} to ${getSuckerPunchKind(state, actorId) === 'counter' ? 'Counterpunch' : getSuckerPunchKind(state, actorId) === 'revenge' ? 'Revenge Punch' : 'Sucker Punch'}.`,
    );
  }

  // This insert-once chance is safe to retry. Only the game-move commit marks
  // a Punch as possibly applied; a failure here must release its request claim.
  const { error: insertError } = await admin.from('sucker_punch_attempts').upsert(
    {
      game_id: gameId,
      actor_id: actorId,
      turn_id: turnId,
      chance_die: rollDie(edgeSuckerPunchDieRandom),
    },
    { onConflict: 'game_id,actor_id,turn_id', ignoreDuplicates: true },
  );
  if (insertError) throw insertError;
  const { data: attempt, error } = await admin
    .from('sucker_punch_attempts')
    .select('chance_die')
    .eq('game_id', gameId)
    .eq('actor_id', actorId)
    .eq('turn_id', turnId)
    .single();
  if (error) throw error;
  return { game, suckerPunchChanceDie: attempt.chance_die as DieValue };
}

async function suckerPunchTurn(
  admin: DbClient,
  actorId: string,
  gameId: string,
  turnId: string,
  mutationState: ActionMutationState,
  displayedChanceDie?: DieValue,
  chanceProtocol?: 'prepared',
) {
  // Updated clients require server preparation. App Store 1.1.0 threw with a
  // locally rolled chance, which let any client choose its own odds; that
  // protocol is retired. A client die only confirms a chance the server saved.
  const { data: existingChance, error: chanceError } = await admin
    .from('sucker_punch_attempts')
    .select('chance_die')
    .eq('game_id', gameId)
    .eq('actor_id', actorId)
    .eq('turn_id', turnId)
    .maybeSingle();
  if (chanceError) throw chanceError;
  if (!existingChance && chanceProtocol === 'prepared') {
    throw new Error('Roll the Sucker Punch chance before throwing.');
  }
  if (!existingChance && displayedChanceDie !== undefined) {
    throw new Error('Update Sucker! to throw a Sucker Punch.');
  }
  const prepared = await prepareSuckerPunchChance(admin, actorId, gameId, turnId);
  // The first stored chance wins, including when an old throw races preparation
  // on another device. Never charge tokens for odds different from those shown.
  if (displayedChanceDie !== undefined && displayedChanceDie !== prepared.suckerPunchChanceDie) {
    throw new Error('The Sucker Punch chance changed. Reopen Sucker Punch to see the saved chance.');
  }
  const game = prepared.game;
  const state = game.state;
  const turn = await loadTurn(admin, turnId);
  const chanceDie = prepared.suckerPunchChanceDie;
  const cost = getSuckerPunchCost(state, actorId);
  const outcome = {
    ...resolveSuckerPunchOutcome(chanceDie, edgeSuckerPunchOutcomeRandom),
    isCounterPunch: getSuckerPunchKind(state, actorId) === 'counter',
    isRevengePunch: getSuckerPunchKind(state, actorId) === 'revenge',
    tokenCost: cost,
  };
  let nextState = updatePlayerTokens(
    applySuckerPunchOpportunity(state, actorId, turn.player_id, outcome),
    actorId,
    -cost,
  );
  if (outcome.landed) {
    nextState = removeScoredTurn(nextState, turn, turn.player_id, 0);
  }
  const nextPlayerId = outcome.landed ? turn.player_id : actorId;

  const updatedGame = stageGameMove(mutationState, game, {
    current_player_id: nextPlayerId,
    state: nextState,
    status: 'active',
  });

  await Promise.all([
    outcome.landed ? updateTurnStatus(admin, turn.id, 'punched', mutationState.plan) : Promise.resolve(),
    insertTokenEvent(
      admin,
      {
        event_type: 'sucker_punch',
        game_id: gameId,
        player_id: actorId,
        target_turn_id: turn.id,
        token_delta: -cost,
      },
      mutationState.plan,
    ),
    syncGamePlayers(admin, gameId, nextState, false, mutationState.plan),
    insertAction(
      admin,
      gameId,
      actorId,
      'sucker_punch',
      {
        ...buildSuckerPunchActionPayload(turn.player_id, outcome, {
          id: turn.id,
          turnIndex: turn.turn_index,
        }),
      },
      mutationState.plan,
    ),
  ]);

  return { game: updatedGame, notificationProfileIds: [turn.player_id], suckerPunchOutcome: outcome };
}

async function blockSuckerPunch(
  admin: DbClient,
  actorId: string,
  gameId: string,
  turnId: string,
): Promise<ActionResult> {
  await loadGameForActor(admin, gameId, actorId);
  await loadTurn(admin, turnId);
  throw new Error('Sucker Blocker has been retired.');
}

async function loadGameForActor(admin: DbClient, gameId: string, actorId: string): Promise<GameRow> {
  const [{ data: participant, error: participantError }, { data: game, error }] = await Promise.all([
    admin
      .from('game_players')
      .select('game_id')
      .eq('game_id', gameId)
      .eq('player_id', actorId)
      .is('hidden_at', null)
      .maybeSingle(),
    admin.from('games').select('*').eq('id', gameId).single(),
  ]);

  if (participantError) {
    throw participantError;
  }
  if (!participant) {
    throw new Error('You are not a player in this game.');
  }

  if (error) {
    throw error;
  }

  return { ...game, state: toGameState(game.state) };
}

async function loadExistingRematch(admin: DbClient, originalGameId: string): Promise<GameRow | null> {
  const { data: game, error } = await admin
    .from('games')
    .select('*')
    .eq('rematch_of_game_id', originalGameId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return game ? { ...game, state: toGameState(game.state) } : null;
}

async function loadTurn(admin: DbClient, turnId: string): Promise<TurnRow> {
  const { data: turn, error } = await admin.from('turns').select('*').eq('id', turnId).single();
  if (error) {
    throw error;
  }

  return turn;
}

async function loadNextTurnIndex(admin: DbClient, gameId: string, lastTurnId: string | null) {
  const [{ data: latestTurn, error }, lastTurn] = await Promise.all([
    admin
      .from('turns')
      .select('turn_index')
      .eq('game_id', gameId)
      .order('turn_index', { ascending: false })
      .limit(1)
      .maybeSingle(),
    lastTurnId ? loadTurn(admin, lastTurnId) : Promise.resolve(null),
  ]);

  if (error) {
    throw error;
  }

  return Math.max(latestTurn?.turn_index ?? 0, lastTurn?.turn_index ?? 0) + 1;
}

async function syncGamePlayers(
  admin: DbClient,
  gameId: string,
  state: GameState,
  complete: boolean,
  plan?: GameMovePlan,
) {
  if (plan) {
    for (const player of state.players) {
      plan.writes.push({
        table: 'game_players',
        operation: 'update',
        match: { game_id: gameId, player_id: player.id },
        data: {
          final_score: complete ? totalScore(player.scorecard) : null,
          sucker_tokens: player.suckerTokens,
          upper_bonus_awarded: upperBonus(player.scorecard) > 0,
        },
      });
    }
    return;
  }
  const results = await Promise.all(
    state.players.map((player) =>
      admin
        .from('game_players')
        .update({
          final_score: complete ? totalScore(player.scorecard) : null,
          sucker_tokens: player.suckerTokens,
          upper_bonus_awarded: upperBonus(player.scorecard) > 0,
        })
        .eq('game_id', gameId)
        .eq('player_id', player.id),
    ),
  );

  const error = results.find((result) => result.error)?.error;
  if (error) {
    throw error;
  }
}
function findPlayer(state: GameState, playerId: string): Player {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player) {
    throw new Error('Player is not in this game.');
  }

  return player;
}

// A Mulligan replays the turn with what it already cost; a punched turn
// replays from nothing.
function removeScoredTurn(
  state: GameState,
  turn: TurnRow,
  playerId: string,
  tokenDelta: number,
  turnSpend?: TurnSpend,
): GameState {
  const category = toScoreCategory(turn.category);
  const playerIndex = state.players.findIndex((player) => player.id === playerId);
  if (playerIndex < 0) {
    throw new Error('Turn player is not in this game.');
  }

  const players = state.players.map((player) => {
    if (player.id !== playerId) {
      return player;
    }

    return {
      ...player,
      scorecard: {
        ...player.scorecard,
        [category]: null,
      },
      suckerBonusCategories: player.suckerBonusCategories.filter((bonusCategory) => bonusCategory !== category),
      suckerTokens: Math.max(0, player.suckerTokens + tokenDelta),
    };
  });

  return {
    ...clearTurnSpend(state),
    ...(turnSpend ? { turnSpend } : {}),
    currentPlayerIndex: playerIndex,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    phase: 'rolling',
    players,
    rollNumber: 0,
  };
}

function restoreScoredTurn(state: GameState, turn: TurnRow, tokenDelta: number): GameState {
  const category = toScoreCategory(turn.category);
  const hasBonus = turn.roll_count > 0 && category !== 'sucker' && isSuckerRoll(toDice(turn.dice));
  const players = state.players.map((player) => {
    if (player.id !== turn.player_id) {
      return player;
    }

    return {
      ...player,
      scorecard: {
        ...player.scorecard,
        [category]: turn.score,
      },
      suckerBonusCategories:
        hasBonus && !player.suckerBonusCategories.includes(category)
          ? [...player.suckerBonusCategories, category]
          : player.suckerBonusCategories,
      suckerTokens: Math.max(0, player.suckerTokens + tokenDelta),
    };
  });

  return {
    ...state,
    players,
  };
}

function updatePlayerTokens(state: GameState, playerId: string, tokenDelta: number): GameState {
  return {
    ...state,
    players: state.players.map((player) =>
      player.id === playerId
        ? {
            ...player,
            suckerTokens: Math.max(0, player.suckerTokens + tokenDelta),
          }
        : player,
    ),
  };
}

function createGameState(gameId: string, profiles: Array<{ id: string; name: string }>): GameState {
  return {
    currentPlayerIndex: 0,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    id: gameId,
    phase: 'rolling',
    players: profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      scorecard: createEmptyScorecard(),
      suckerBonusCategories: [],
      suckerTokens: startingSuckerTokens,
    })),
    rollNumber: 0,
  };
}

function rollGame(state: GameState, actorId: string, submittedHeld?: GameState['held']): GameState {
  assertCurrentPlayer(state, actorId);
  if (state.phase === 'complete' || state.rollNumber >= maxAvailableRolls(state)) {
    throw new Error('No rolls remaining.');
  }

  const held =
    state.rollNumber === 0
      ? ([false, false, false, false, false] as GameState['held'])
      : normalizeHeld(submittedHeld, state.held);

  return {
    ...state,
    held,
    dice: state.dice.map((die, index) => (held[index] ? die : rollDie(edgeRollRandom))) as Dice,
    phase: 'scoring',
    rollNumber: state.rollNumber + 1,
  };
}

function purchaseExtraRoll(state: GameState, actorId: string, submittedHeld?: GameState['held']): GameState {
  assertCurrentPlayer(state, actorId);
  const player = findPlayer(state, actorId);
  if (state.phase === 'complete') {
    throw new Error('Extra Roll is not available after the game is complete.');
  }
  if (player.suckerTokens < suckerTokenCosts.extraRoll) {
    throw new Error(`You need ${suckerTokenCosts.extraRoll} Sucker Token to buy an Extra Roll.`);
  }

  return {
    ...updatePlayerTokens(state, actorId, -suckerTokenCosts.extraRoll),
    extraRollsAvailable: Math.max(0, state.extraRollsAvailable ?? 0) + 1,
    held: normalizeHeld(submittedHeld, state.held),
    turnSpend: addTurnSpend(state.turnSpend, 'extraRolls'),
  };
}

function maxAvailableRolls(state: Pick<GameState, 'extraRollsAvailable'>): number {
  return maxRollsPerTurn + Math.max(0, state.extraRollsAvailable ?? 0);
}

function normalizeHeld(submittedHeld: GameState['held'] | undefined, fallback: GameState['held']): GameState['held'] {
  if (!submittedHeld) {
    return fallback;
  }
  if (submittedHeld.length !== 5 || submittedHeld.some((held) => typeof held !== 'boolean')) {
    throw new Error('Invalid held dice.');
  }

  return [...submittedHeld] as GameState['held'];
}

function cryptoRandom(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] / (0xffffffff + 1);
}

function edgeRollRandom(): number {
  const fixedDie = Number(readLocalTestHook('SUCKER_E2E_FIXED_DIE'));
  if (Number.isInteger(fixedDie) && fixedDie >= 1 && fixedDie <= 6) {
    return (fixedDie - 1) / 6;
  }

  return cryptoRandom();
}

function edgeSuckerPunchDieRandom(): number {
  const fixedDie = Number(readLocalTestHook('SUCKER_E2E_SUCKER_PUNCH_DIE'));
  if (Number.isInteger(fixedDie) && fixedDie >= 1 && fixedDie <= 6) {
    return (fixedDie - 1) / 6;
  }

  return cryptoRandom();
}

function edgeSuckerPunchOutcomeRandom(): number {
  const fixedRoll = Number(readLocalTestHook('SUCKER_E2E_SUCKER_PUNCH_ROLL'));
  if (Number.isInteger(fixedRoll) && fixedRoll >= 1 && fixedRoll <= 100) {
    return (fixedRoll - 1) / 100;
  }

  return cryptoRandom();
}

function isDuplicateRematchError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const postgrestError = error as { code?: unknown; details?: unknown; message?: unknown };
  return (
    postgrestError.code === '23505' &&
    ((typeof postgrestError.details === 'string' && postgrestError.details.includes('(rematch_of_game_id)')) ||
      (typeof postgrestError.message === 'string' && postgrestError.message.includes('games_rematch_of_game_id_key')))
  );
}

function assertCurrentPlayer(state: GameState, actorId: string) {
  if (state.players[state.currentPlayerIndex]?.id !== actorId) {
    throw new Error('It is not your turn.');
  }
}

async function planCompletedGameStats(
  admin: DbClient,
  gameId: string,
  players: Player[],
  winnerId: string | null,
  plan: GameMovePlan,
  forfeit?: { playerId: string; reason: GameForfeitReason },
) {
  const [{ actions, turns }, awardedFeats] = await Promise.all([
    loadCompletedGameHistory(admin, gameId, plan),
    loadAwardedFeats(admin, gameId),
  ]);
  for (const player of [...players].sort((left, right) => left.id.localeCompare(right.id))) {
    const opponent = players.find((candidate) => candidate.id !== player.id)!;
    const result = buildCompletedPlayerStats({ actions, gameId, opponent, player, players, turns, winnerId });
    const lost = winnerId !== null && !result.won;
    if (forfeit) {
      // A forfeit counts toward the record only. Its partial scores and plays
      // never reach averages, highs, rates, or score-based achievements.
      // rage_quit_games counts every forfeit; only a rage quit is a quit.
      plan.writes.push({
        table: 'game_player_results',
        operation: 'upsert',
        data: { ...result, blowout_loss: 0, blowout_win: 0, buzzer_beater_win: 0, comeback_win: 0 },
      });
      plan.writes.push({
        table: 'head_to_head_stats',
        operation: 'increment',
        data: {
          player_id: player.id,
          opponent_id: opponent.id,
          games_played: 1,
          wins: result.won ? 1 : 0,
          losses: lost ? 1 : 0,
          rage_quit_games: 1,
          rage_quits: forfeit.reason === 'rage_quit' && player.id === forfeit.playerId ? 1 : 0,
        },
      });
      // The quitter's only per-game feats are the rage-quit defeats.
      if (forfeit.reason === 'rage_quit' && player.id === forfeit.playerId) {
        planGameFeats(plan, gameId, player.id, buildRageQuitDefeats({ actions, opponent, player }), awardedFeats);
      }
      continue;
    }
    plan.writes.push({ table: 'game_player_results', operation: 'upsert', data: result });
    planGameFeats(
      plan,
      gameId,
      player.id,
      buildCompletedPlayerFeats({ actions, opponent, player, result, turns, winnerId }),
      awardedFeats,
    );
    const statsDelta = {
      player_id: player.id,
      opponent_id: opponent.id,
      games_played: 1,
      wins: result.won ? 1 : 0,
      losses: lost ? 1 : 0,
      highest_score: result.final_score,
      total_score: result.final_score,
      average_score: result.final_score,
      upper_bonus_games: result.upper_bonus_awarded ? 1 : 0,
      sucker_games: result.sucker_count > 0 ? 1 : 0,
      three_of_a_kind_games: result.three_of_a_kind_count > 0 ? 1 : 0,
      four_of_a_kind_games: result.four_of_a_kind_count > 0 ? 1 : 0,
      full_house_games: result.full_house_count > 0 ? 1 : 0,
      small_straight_games: result.small_straight_count > 0 ? 1 : 0,
      large_straight_games: result.large_straight_count > 0 ? 1 : 0,
      blowout_losses: result.blowout_loss,
      blowout_wins: result.blowout_win,
      buzzer_beater_wins: result.buzzer_beater_win,
      comeback_wins: result.comeback_win,
      extra_rolls_used: result.extra_rolls_used,
      mulligans_used: result.mulligans_used,
      sucker_hunt_misses: result.sucker_hunt_misses,
      sucker_hunts: result.sucker_hunts,
      sucker_punches_landed: result.sucker_punches_landed,
      sucker_punches_used: result.sucker_punches_used,
      sucker_punches_received: result.sucker_punches_received,
      sucker_blockers_used: result.sucker_blockers_used,
      forced_rerolls: result.forced_rerolls,
      sucker_tokens_spent: result.sucker_tokens_spent,
      average_sucker_tokens_spent: result.sucker_tokens_spent,
      sucker_tokens_leftover: result.sucker_tokens_leftover,
      average_sucker_tokens_leftover: result.sucker_tokens_leftover,
    };
    plan.writes.push({ table: 'head_to_head_stats', operation: 'increment', data: statsDelta });
  }
}

function planGameFeats(
  plan: GameMovePlan,
  gameId: string,
  playerId: string,
  featKeys: string[],
  awardedFeats: Set<string>,
) {
  for (const featKey of featKeys) {
    if (awardedFeats.has(awardedFeatId(playerId, featKey))) continue;
    plan.writes.push({
      table: 'player_feats',
      operation: 'insert',
      data: { feat_key: featKey, game_id: gameId, player_id: playerId },
    });
  }
}

const statActionTypes: SuckerStatActionType[] = [
  'extra_roll',
  'roll',
  'mulligan',
  'sucker_punch',
  'sucker_blocker',
  'score_category',
  'scratch_category',
];

async function loadCompletedGameHistory(admin: DbClient, gameId: string, plan: GameMovePlan) {
  const [actions, turns] = await Promise.all([
    loadSuckerStatActions(admin, gameId),
    loadSuckerStatTurns(admin, gameId),
  ]);
  // The final turn and its submission are part of this transaction and are not
  // in the database yet.
  for (const write of plan.writes) {
    if (write.operation === 'insert' && write.table === 'turns') turns.push(write.data as unknown as SuckerStatTurn);
  }

  return { actions: [...actions, ...plannedStatActions(plan)], turns };
}

function plannedStatActions(plan: GameMovePlan) {
  return plan.writes.flatMap((write) =>
    write.operation === 'insert' &&
    write.table === 'turn_actions' &&
    statActionTypes.includes(write.data.action_type as SuckerStatActionType)
      ? [write.data as unknown as SuckerStatAction]
      : [],
  );
}

// Feats that cannot depend on the result are awarded on the move that earns
// them. A completing move leaves every feat to planCompletedGameStats, and a
// Rage Quit awards only the rage-quit defeats, but feats earned before it stand.
async function planInstantFeats(
  admin: DbClient,
  game: GameRow,
  plan: GameMovePlan,
  mutationState: ActionMutationState,
) {
  if (
    game.status === 'complete' ||
    !plannedStatActions(plan).some((action) => mayEarnInstantFeat(action, game.state.rollNumber))
  )
    return;

  const [storedActions, awardedFeats] = await Promise.all([
    loadStatActionsOnce(admin, game.id, mutationState),
    loadAwardedFeats(admin, game.id),
  ]);
  const actions = [...storedActions, ...plannedStatActions(plan)];
  for (const player of game.state.players) {
    const opponent = game.state.players.find((candidate) => candidate.id !== player.id);
    if (!opponent) continue;
    for (const featKey of buildInstantPlayerFeats({ actions, opponentId: opponent.id, playerId: player.id })) {
      if (awardedFeats.has(awardedFeatId(player.id, featKey))) continue;
      plan.writes.push({
        table: 'player_feats',
        operation: 'insert',
        data: { feat_key: featKey, game_id: game.id, player_id: player.id },
      });
    }
  }
}

// A Sucker turn extends the player's streak across all their games: kept
// turns in the order they were submitted, so a punched or Mulliganed turn
// gives way to its replay. Only Spree feats earned since the streak's last
// break, or already in this game, can stop a tier, so read just those.
async function planSuckerSpreeFeats(admin: DbClient, playerId: string, gameId: string, plan: GameMovePlan) {
  const keptTurns = () =>
    admin
      .from('turns')
      .select('created_at, rolled_sucker')
      .eq('player_id', playerId)
      .in('status', ['submitted', 'blocked', 'finalized'])
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });
  const [earlierTurns, streakBreak] = await Promise.all([
    keptTurns().limit(suckerSpreeLookback),
    keptTurns().eq('rolled_sucker', false).limit(1).maybeSingle(),
  ]);
  if (earlierTurns.error) throw earlierTurns.error;
  if (streakBreak.error) throw streakBreak.error;
  const earlier = (earlierTurns.data ?? []).map((turn) => turn.rolled_sucker);
  if (!earlier[0] || !earlier[1]) return;

  const streakBrokenAt = streakBreak.data?.created_at ?? null;
  const spreeFeats = () =>
    admin
      .from('player_feats')
      .select('earned_at, feat_key, game_id')
      .eq('player_id', playerId)
      .like('feat_key', 'sucker_spree_%');
  const [sinceBreak, inGame] = await Promise.all([
    streakBrokenAt === null ? spreeFeats() : spreeFeats().gt('earned_at', streakBrokenAt),
    spreeFeats().eq('game_id', gameId),
  ]);
  if (sinceBreak.error) throw sinceBreak.error;
  if (inGame.error) throw inGame.error;

  const featKeys = suckerSpreeFeatsFor({
    awarded: [...(sinceBreak.data ?? []), ...(inGame.data ?? [])].map((feat) => ({
      ...feat,
      featKey: feat.feat_key as SuckerSpreeFeatKey,
    })),
    earlierTurns: earlier,
    gameId,
    streakBrokenAt,
  });
  for (const featKey of featKeys) {
    plan.writes.push({
      table: 'player_feats',
      operation: 'insert',
      data: { feat_key: featKey, game_id: gameId, player_id: playerId },
    });
  }
}

async function loadAwardedFeats(admin: DbClient, gameId: string) {
  const { data, error } = await admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId);
  if (error) {
    throw error;
  }

  return new Set((data ?? []).map((feat) => awardedFeatId(feat.player_id, feat.feat_key)));
}

function awardedFeatId(playerId: string, featKey: string) {
  return `${playerId}:${featKey}`;
}

async function loadSuckerStatTurns(admin: DbClient, gameId: string) {
  const { data: turns, error } = await admin
    .from('turns')
    .select('category, player_id, score, status, turn_index')
    .eq('game_id', gameId)
    .order('turn_index', { ascending: true });

  if (error) {
    throw error;
  }

  return (turns ?? []) as SuckerStatTurn[];
}

function loadStatActionsOnce(admin: DbClient, gameId: string, mutationState: ActionMutationState) {
  mutationState.statActions ??= loadSuckerStatActions(admin, gameId);
  return mutationState.statActions;
}

async function loadSuckerStatActions(admin: DbClient, gameId: string) {
  const { data: actions, error } = await admin
    .from('turn_actions')
    .select('action_type, actor_id, payload')
    .eq('game_id', gameId)
    .in('action_type', statActionTypes)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (actions ?? []) as SuckerStatAction[];
}

async function insertAction(
  admin: DbClient,
  gameId: string,
  actorId: string,
  actionType: ActionType,
  payload: Record<string, unknown>,
  plan?: GameMovePlan,
) {
  if (plan) {
    plan.writes.push({
      table: 'turn_actions',
      operation: 'insert',
      data: { action_type: actionType, actor_id: actorId, game_id: gameId, payload },
    });
    return;
  }
  const { error } = await admin.from('turn_actions').insert({
    action_type: actionType,
    actor_id: actorId,
    game_id: gameId,
    payload,
  });

  if (error) {
    throw error;
  }
}

async function updateTurnStatus(admin: DbClient, turnId: string, status: TurnRow['status'], plan?: GameMovePlan) {
  if (plan) {
    plan.writes.push({
      table: 'turns',
      operation: 'update',
      data: { status },
      match: { id: turnId, game_id: plan.original.id },
    });
    return;
  }
  const { error } = await admin.from('turns').update({ status }).eq('id', turnId);
  if (error) {
    throw error;
  }
}

async function insertTokenEvent(
  admin: DbClient,
  event: Database['public']['Tables']['token_events']['Insert'],
  plan?: GameMovePlan,
) {
  if (plan) {
    plan.writes.push({ table: 'token_events', operation: 'insert', data: event });
    return;
  }
  const { error } = await admin.from('token_events').insert(event);
  if (error) {
    throw error;
  }
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new InternalServerError(`${name} is not configured.`);
  }
  return value;
}

function readPositiveInteger(text: string | undefined): number | null {
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof ActionRequestPersistenceError) {
    return 'Unable to confirm the game action. Refresh the game before trying again.';
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string' && error.length > 0) {
    return error;
  }
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) {
      return message;
    }

    const details = (error as { details?: unknown }).details;
    if (typeof details === 'string' && details.length > 0) {
      return details;
    }
  }

  return 'Unexpected multiplayer error';
}

function toErrorStatus(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'PT409') return 409;
  if (error instanceof ActionRequestPersistenceError) {
    return 503;
  }
  if (isRetryableDatabaseError(error)) {
    return 503;
  }
  return 400;
}

function isPostgresError(error: unknown, code: string) {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code);
}

// A PostgreSQL error confirms rollback. A transport error can hide a successful
// commit, so that request stays pending for reconciliation.
function isConfirmedRollback(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    /^[0-9A-Z]{5}$/.test(String(error.code)) &&
    !String(error.code).startsWith('08')
  );
}

class ActionRequestPersistenceError extends Error {
  constructor(readonly originalError: unknown) {
    super('Unable to persist the game action outcome.');
    this.name = 'ActionRequestPersistenceError';
  }
}

class ActionTimer {
  private readonly marks: Array<{ durationMs: number; name: string }> = [];
  private readonly startedAt = performance.now();

  constructor(private readonly bootMs: number | null) {}

  async measure<T>(name: string, task: () => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    try {
      return await task();
    } finally {
      this.marks.push({
        durationMs: performance.now() - startedAt,
        name,
      });
    }
  }

  toHeaders() {
    const totalMs = performance.now() - this.startedAt;
    const timings = [
      `total;dur=${formatDuration(totalMs)}`,
      ...(this.bootMs === null ? [] : [`boot;dur=${formatDuration(this.bootMs)}`]),
      ...this.marks.map((mark) => `${mark.name};dur=${formatDuration(mark.durationMs)}`),
    ];

    return {
      'Server-Timing': timings.join(', '),
      'X-Sucker-Action-Duration-Ms': formatDuration(totalMs),
    };
  }

  logIfSlow(actionType: string) {
    const totalMs = performance.now() - this.startedAt;
    const isSlow = totalMs >= 750;
    if (!isSlow && this.bootMs === null) {
      return;
    }

    console.info(isSlow ? 'slow game-action' : 'cold game-action', {
      actionType,
      bootMs: this.bootMs === null ? null : formatDuration(this.bootMs),
      coldStart: this.bootMs !== null,
      marks: this.marks.map((mark) => ({
        durationMs: formatDuration(mark.durationMs),
        name: mark.name,
      })),
      totalMs: formatDuration(totalMs),
    });
  }
}

function formatDuration(durationMs: number) {
  return (Math.round(durationMs * 10) / 10).toFixed(1);
}

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, ...extraHeaders, 'Content-Type': 'application/json' },
    status,
  });
}

function assertNever(value: never): never {
  throw new InternalServerError(`Unhandled value: ${JSON.stringify(value)}`);
}
