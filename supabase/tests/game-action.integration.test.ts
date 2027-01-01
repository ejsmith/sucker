import { Client as PostgresClient } from 'jsr:@db/postgres@0.19.5';
import { createClient, type Session, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { Database } from '../functions/_shared/database.types.ts';
import { deliverActionNotifications } from '../functions/_shared/notificationDelivery.ts';
import {
  scoreCategories,
  startingSuckerTokens,
  suckerTokenCosts,
  type GameState,
  type ScoreCategory,
} from '../functions/_shared/game.ts';

type DbClient = SupabaseClient<Database>;
type GameRow = Database['public']['Tables']['games']['Row'];
type TurnRow = Database['public']['Tables']['turns']['Row'];
type ActionRow = Database['public']['Tables']['turn_actions']['Row'];
type TokenEventRow = Database['public']['Tables']['token_events']['Row'];
type GamePlayerTokenRow = Pick<Database['public']['Tables']['game_players']['Row'], 'player_id' | 'sucker_tokens'>;
type GamePlayerResultRow = Database['public']['Tables']['game_player_results']['Row'];
type HeadToHeadStatsRow = Database['public']['Tables']['head_to_head_stats']['Row'];
type ProfileStatsRow = Database['public']['Functions']['get_profile_stat_rates']['Returns'][number];
type TestUser = {
  client: DbClient;
  email: string;
  id: string;
  session: Session;
};

const supabaseUrl = requireEnv('SUPABASE_URL');
const anonKey = requireEnv('SUPABASE_ANON_KEY');
const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
const functionUrl = `${supabaseUrl}/functions/v1/game-action`;
const sweepSecret = requireEnv('INACTIVITY_SWEEP_SECRET');
const admin = createClient<Database>(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const supabaseClients: DbClient[] = [admin];
const falseHeld = [false, false, false, false, false] as GameState['held'];

Deno.test('computer result receipts deduplicate concurrent retries and enforce account ownership', async () => {
  const [alice, bob] = await createUsers('computer-result-receipts', ['Alice', 'Bob']);
  const args = {
    p_owner_id: alice.id,
    p_game_id: 'local-' + crypto.randomUUID(),
    p_result: {
      player_score: 120,
      computer_score: 100,
      upper_bonus_awarded: false,
      scored_sucker: false,
      scored_three_of_a_kind: false,
      scored_four_of_a_kind: false,
      scored_full_house: false,
      scored_small_straight: false,
      scored_large_straight: false,
      computer_upper_bonus_awarded: false,
      computer_scored_sucker: false,
      computer_scored_three_of_a_kind: false,
      computer_scored_four_of_a_kind: false,
      computer_scored_full_house: false,
      computer_scored_small_straight: false,
      computer_scored_large_straight: false,
      buzzer_beater_wins: 0,
      comeback_wins: 0,
      extra_rolls_used: 0,
      mulligans_used: 0,
      sucker_hunts: 0,
      sucker_hunt_misses: 0,
      sucker_punches_landed: 0,
      sucker_punches_used: 0,
      sucker_blockers_used: 0,
      sucker_tokens_spent: 0,
      sucker_tokens_leftover: 0,
    },
  };
  const responses = await Promise.all([
    alice.client.rpc('record_computer_game_result_once', args),
    alice.client.rpc('record_computer_game_result_once', args),
  ]);
  for (const response of responses) {
    assertNoError(response.error);
    assertEquals(response.data?.games_played, 1);
    assertEquals(response.data?.total_score, 120);
    assertEquals(response.data?.wins, 1);
  }
  const replay = await alice.client.rpc('record_computer_game_result_once', {
    ...args,
    p_result: { ...args.p_result, player_score: 999 },
  });
  assertNoError(replay.error);
  assertEquals(replay.data?.games_played, 1);
  assertEquals(replay.data?.total_score, 120);
  const wrongAccount = await bob.client.rpc('record_computer_game_result_once', args);
  assertEquals(wrongAccount.error?.code, '42501');
  const ownReceipt = await alice.client.from('computer_game_results').select('game_id').eq('game_id', args.p_game_id);
  assertNoError(ownReceipt.error);
  assertEquals(ownReceipt.data?.length, 1);
  const hiddenReceipt = await bob.client.from('computer_game_results').select('game_id').eq('game_id', args.p_game_id);
  assertNoError(hiddenReceipt.error);
  assertEquals(hiddenReceipt.data?.length, 0);
  const forgedReceipt = await alice.client
    .from('computer_game_results')
    .insert({ profile_id: alice.id, game_id: 'forged', result: {} });
  if (!forgedReceipt.error) throw new Error('Receipts must only be created by the recording RPC.');
});

Deno.test('avatar storage limits writes and deletes to the owning profile folder', async () => {
  const [alice, bob] = await createUsers('avatar-storage', ['Alice', 'Bob']);
  const path = `${alice.id}/rls-test.jpg`;
  const upload = await alice.client.storage.from('avatars').upload(path, new Uint8Array([255, 216, 255, 217]), {
    contentType: 'image/jpeg',
  });
  assertNoError(upload.error);

  const forbiddenDelete = await bob.client.storage.from('avatars').remove([path]);
  assertEquals(forbiddenDelete.data?.length ?? 0, 0);
  const stored = await admin.storage.from('avatars').list(alice.id, { search: 'rls-test.jpg' });
  assertNoError(stored.error);
  assertEquals(stored.data?.length ?? 0, 1);

  const ownerDelete = await alice.client.storage.from('avatars').remove([path]);
  assertNoError(ownerDelete.error);
  const removed = await admin.storage.from('avatars').list(alice.id, { search: 'rls-test.jpg' });
  assertNoError(removed.error);
  assertEquals(removed.data?.length ?? 0, 0);
});

Deno.test('game-action invite flow enforces auth, RLS, and turn ownership', async () => {
  const [alice, bob, charlie] = await createUsers('invite-flow', ['Alice', 'Bob', 'Charlie']);

  const unauthorized = await invokeWithoutAuth({ type: 'create_invite' });
  assertEquals(unauthorized.status, 401);
  assertEquals(unauthorized.body.error, 'Unauthorized');

  const legacyInvite = await invokeGameAction(alice, { type: 'create_invite' }, 200, false);
  assertString(legacyInvite.inviteCode);

  const invite = await invokeGameAction(alice, { type: 'create_invite' });
  assertString(invite.inviteCode);

  const accepted = await invokeGameAction(bob, { inviteCode: invite.inviteCode, type: 'accept_invite' });
  const game = accepted.game as GameRow;
  assertEquals(game.status, 'active');
  assertEquals(game.current_player_id, alice.id);

  const wrongTurn = await invokeGameAction(bob, { gameId: game.id, type: 'roll' }, 400);
  assertEquals(wrongTurn.error, 'It is not your turn.');

  const visibleToAlice = await selectSingle<{ id: string }>(
    alice.client.from('games').select('id').eq('id', game.id).single(),
  );
  assertEquals(visibleToAlice.id, game.id);

  const hiddenFromCharlie = await selectMaybe<{ id: string }>(
    charlie.client.from('games').select('id').eq('id', game.id).maybeSingle(),
  );
  assertEquals(hiddenFromCharlie, null);

  const alicePlayers = await selectMany(alice.client.from('game_players').select('game_id').eq('game_id', game.id));
  assertEquals(alicePlayers.length, 2);
  const aliceActions = await selectMany(alice.client.from('turn_actions').select('game_id').eq('game_id', game.id));
  assertEquals(aliceActions.length > 0, true);
  for (const table of ['game_players', 'turns', 'turn_actions', 'token_events'] as const) {
    assertEquals(
      await selectMany<{ game_id: string }>(charlie.client.from(table).select('game_id').eq('game_id', game.id)),
      [],
    );
  }
  const aliceGameIds = await selectMany<string>(alice.client.rpc('my_visible_game_ids'));
  assertEquals(aliceGameIds.includes(game.id), true);
  assertEquals((await selectMany<string>(charlie.client.rpc('my_visible_game_ids'))).includes(game.id), false);

  const players = await selectMany<GamePlayerTokenRow>(
    admin.from('game_players').select('player_id, sucker_tokens').eq('game_id', game.id).order('seat_index'),
  );
  assertEquals(players.length, 2);
  assertEquals(players[0].sucker_tokens, startingSuckerTokens);
  assertEquals(players[1].sucker_tokens, startingSuckerTokens);

  const actions = await loadActions(game.id);
  assertEquals(
    actions.map((action) => action.action_type),
    ['create_invite', 'accept_invite'],
  );
});

Deno.test('open invite codes stay private while deliberate code redemption works', async () => {
  const [alice, bob, charlie] = await createUsers('private-invite', ['Alice', 'Bob', 'Charlie']);
  const invite = await invokeGameAction(alice, { type: 'create_invite' });
  const game = invite.game as GameRow;

  const readInvite = (user: TestUser) =>
    selectMany<{ invite_code: string }>(user.client.from('game_invites').select('invite_code').eq('game_id', game.id));

  assertEquals(await readInvite(alice), [{ invite_code: invite.inviteCode }]);
  assertEquals(await readInvite(charlie), []);
  assertEquals(await readInvite(bob), []);

  const accepted = await invokeGameAction(bob, { inviteCode: invite.inviteCode, type: 'accept_invite' });
  assertEquals((accepted.game as GameRow).id, game.id);
  assertEquals(await readInvite(bob), [{ invite_code: invite.inviteCode }]);
  assertEquals(await readInvite(charlie), []);
  const reused = await invokeGameAction(charlie, { inviteCode: invite.inviteCode, type: 'accept_invite' }, 400);
  assertEquals(reused.error, "That invite code isn't valid or was already used.");

  const targeted = await invokeGameAction(alice, { type: 'create_invite' });
  const targetedGame = targeted.game as GameRow;
  assertNoError((await admin.from('game_invites').update({ invitee_id: bob.id }).eq('game_id', targetedGame.id)).error);
  const recipientInvite = await selectMany<{ invite_code: string }>(
    bob.client.from('game_invites').select('invite_code').eq('game_id', targetedGame.id),
  );
  assertEquals(recipientInvite, [{ invite_code: targeted.inviteCode }]);
  const unrelatedInvite = await selectMany<{ invite_code: string }>(
    charlie.client.from('game_invites').select('invite_code').eq('game_id', targetedGame.id),
  );
  assertEquals(unrelatedInvite, []);
});

Deno.test('both players can take a first-turn Sucker Deal without rolling and earn one token each', async () => {
  const [alice, bob] = await createUsers('pre-roll-deal', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { category: 'ones', gameId: game.id, type: 'score_category' }, 400);
  const action = { category: 'sucker', gameId: game.id, requestId: crypto.randomUUID(), type: 'scratch_category' };
  const scored = (await invokeGameAction(alice, action)).game as GameRow;
  assertEquals(scored.state.players[0].scorecard.sucker, 0);
  assertEquals(scored.state.players[0].suckerTokens, startingSuckerTokens + 1);
  assertEquals(scored.current_player_id, bob.id);
  const turn = await loadTurn(scored.last_turn_id);
  assertEquals(turn.roll_count, 0);
  assertEquals(turn.score, 0);
  const replay = (await invokeGameAction(alice, action)).game as GameRow;
  assertEquals(replay.last_turn_id, scored.last_turn_id);
  assertEquals(replay.state.players[0].suckerTokens, startingSuckerTokens + 1);
  const bobAction = { category: 'chance', gameId: game.id, requestId: crypto.randomUUID(), type: 'scratch_category' };
  const bobScored = (await invokeGameAction(bob, bobAction)).game as GameRow;
  assertEquals(bobScored.state.players[1].scorecard.chance, 0);
  assertEquals(bobScored.state.players[1].suckerTokens, startingSuckerTokens + 1);
  assertEquals(bobScored.current_player_id, alice.id);
  const bobReplay = (await invokeGameAction(bob, bobAction)).game as GameRow;
  assertEquals(bobReplay.last_turn_id, bobScored.last_turn_id);
  assertEquals(bobReplay.state.players[1].suckerTokens, startingSuckerTokens + 1);
  const turns = await selectMany<TurnRow>(admin.from('turns').select('*').eq('game_id', game.id).order('turn_index'));
  assertEquals(
    turns.map(({ category, player_id, roll_count, score }) => ({ category, player_id, roll_count, score })),
    [
      { category: 'sucker', player_id: alice.id, roll_count: 0, score: 0 },
      { category: 'chance', player_id: bob.id, roll_count: 0, score: 0 },
    ],
  );
  const invalidTurn = {
    category: 'twos',
    dice: turn.dice,
    game_id: game.id,
    held: turn.held,
    player_id: alice.id,
    roll_count: 0,
    score: 0,
    turn_index: 3,
  };
  const invalidScore = await admin.from('turns').insert({ ...invalidTurn, score: 1 });
  assertEquals(invalidScore.error?.code, '23514');
  const invalidRolls = await admin.from('turns').insert({ ...invalidTurn, roll_count: -1 });
  assertEquals(invalidRolls.error?.code, '23514');
});

Deno.test('profile stats aggregate every matchup and are visible to signed-in players', async () => {
  const [alice, bob, charlie] = await createUsers('profile-stats', ['Alice', 'Bob', 'Charlie']);
  await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' });

  const inserted = await Promise.all([
    admin.from('head_to_head_stats').insert({
      games_played: 1,
      highest_score: 120,
      losses: 1,
      opponent_id: bob.id,
      player_id: alice.id,
      total_score: 120,
    }),
    admin.from('head_to_head_stats').insert({
      blowout_wins: 1,
      games_played: 2,
      highest_score: 200,
      losses: 1,
      opponent_id: alice.id,
      player_id: bob.id,
      sucker_punches_landed: 1,
      sucker_punches_used: 2,
      sucker_tokens_leftover: 16,
      sucker_tokens_spent: 4,
      total_score: 300,
      upper_bonus_games: 1,
      wins: 1,
    }),
    admin.from('head_to_head_stats').insert({
      blowout_wins: 2,
      games_played: 3,
      highest_score: 300,
      losses: 1,
      opponent_id: charlie.id,
      player_id: bob.id,
      sucker_punches_landed: 2,
      sucker_punches_used: 3,
      sucker_tokens_leftover: 24,
      sucker_tokens_spent: 11,
      total_score: 750,
      upper_bonus_games: 2,
      wins: 2,
    }),
  ]);
  inserted.forEach((result) => assertNoError(result.error));

  const [bobOverall] = await selectMany<ProfileStatsRow>(
    alice.client.rpc('get_profile_stat_rates', { target_profile_id: bob.id }),
  );
  assertEquals(bobOverall.games_played, 5);
  assertEquals(bobOverall.wins, 3);
  assertEquals(bobOverall.losses, 2);
  assertEquals(bobOverall.highest_score, 300);
  assertEquals(bobOverall.average_score, 210);
  assertEquals(bobOverall.blowout_wins, 3);
  assertEquals(bobOverall.upper_bonus_pct, 60);
  assertEquals(bobOverall.sucker_punch_landed_pct, 60);
  assertEquals(bobOverall.average_sucker_tokens_spent, 3);
  assertEquals(bobOverall.average_sucker_tokens_leftover, 8);

  const [aliceOverall] = await selectMany<ProfileStatsRow>(
    alice.client.rpc('get_profile_stat_rates', { target_profile_id: alice.id }),
  );
  assertEquals(aliceOverall.games_played, 1);
  assertEquals(aliceOverall.average_score, 120);

  const charlieStats = await alice.client.rpc('get_profile_stat_rates', { target_profile_id: charlie.id });
  assertNoError(charlieStats.error);
  assertEquals(charlieStats.data?.length, 0);
});

Deno.test('matchup rates are readable only by the two players and never writable', async () => {
  const [alice, bob, outsider] = await createUsers('matchup-privacy', ['Alice', 'Bob', 'Outsider']);
  assertNoError(
    (
      await admin
        .from('head_to_head_stats')
        .insert({ games_played: 3, opponent_id: bob.id, player_id: alice.id, wins: 1 })
    ).error,
  );
  const matchup = (client: SupabaseClient<Database>) =>
    client.from('head_to_head_stat_rates').select('wins').eq('player_id', alice.id).eq('opponent_id', bob.id);

  for (const player of [alice, bob]) {
    const visible = await matchup(player.client);
    assertNoError(visible.error);
    assertEquals(visible.data, [{ wins: 1 }]);
  }
  const hidden = await matchup(outsider.client);
  assertNoError(hidden.error);
  assertEquals(hidden.data, []);

  for (const player of [alice, bob, outsider]) {
    const rewritten = await player.client
      .from('head_to_head_stat_rates')
      .update({ wins: 999 } as never)
      .eq('player_id', alice.id);
    assertEquals(Boolean(rewritten.error), true);
  }
  const stored = await selectSingle<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').eq('player_id', alice.id).eq('opponent_id', bob.id).single(),
  );
  assertEquals(stored.wins, 1);
});

Deno.test('confirming an email discards a password chosen before confirmation', async () => {
  const email = `unconfirmed-${Date.now()}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const claimedPassword = 'Password1!';
  // This is the account an attacker's signUp leaves behind when Confirm email is on.
  const created = await admin.auth.admin.createUser({ email, email_confirm: false, password: claimedPassword });
  assertNoError(created.error);
  const userId = created.data.user!.id;
  assertNoError((await admin.auth.admin.updateUserById(userId, { email_confirm: true })).error);
  const client = createClient<Database>(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  supabaseClients.push(client);
  const claimed = await client.auth.signInWithPassword({ email, password: claimedPassword });
  assertEquals(Boolean(claimed.error), true);
  assertEquals(claimed.data.session, null);

  // A password set after confirmation still works.
  const ownerPassword = 'OwnerPassword1!';
  assertNoError((await admin.auth.admin.updateUserById(userId, { password: ownerPassword })).error);
  const owner = await client.auth.signInWithPassword({ email, password: ownerPassword });
  assertNoError(owner.error);
});

Deno.test('completed request replay recovers notifications without replaying the move', async () => {
  const [alice, bob] = await createUsers('notification-recovery', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const requestId = crypto.randomUUID();
  // This is the database state after commit_game_move succeeds but its HTTP
  // response is lost before the Edge Function reaches notification dispatch.
  assertNoError(
    (
      await admin.from('game_action_requests').insert({
        actor_id: alice.id,
        request_id: requestId,
        game_id: game.id,
        action_type: 'roll',
        status: 'completed',
        http_status: 200,
        response: {
          game,
          notificationProfileIds: [bob.id],
        } as unknown as Database['public']['Tables']['game_action_requests']['Insert']['response'],
      })
    ).error,
  );
  const action = { gameId: game.id, held: falseHeld, requestId, type: 'roll' };
  const replay = await invokeGameAction(alice, action);
  assertEquals((replay.game as GameRow).state, game.state);
  let sentAt: string | null = null;
  for (let attempt = 0; attempt < 40 && !sentAt; attempt += 1) {
    const row = await selectSingle<{ notification_sent_at: string | null }>(
      admin
        .from('game_action_requests')
        .select('notification_sent_at')
        .eq('actor_id', alice.id)
        .eq('request_id', requestId)
        .single(),
    );
    sentAt = row.notification_sent_at;
    if (!sentAt) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!sentAt) throw new Error('Completed replay skipped pending notification delivery');
  assertEquals((await loadActions(game.id)).filter((item) => item.action_type === 'roll').length, 0);

  let deliveries = 0;
  await deliverActionNotifications(admin, alice.id, requestId, async () => {
    deliveries += 1;
  });
  assertEquals(deliveries, 0);
  assertNoError(
    (
      await admin
        .from('game_action_requests')
        .update({ notification_sent_at: null, notification_claimed_at: null })
        .eq('actor_id', alice.id)
        .eq('request_id', requestId)
    ).error,
  );
  await Promise.all(
    Array.from({ length: 4 }, () =>
      deliverActionNotifications(admin, alice.id, requestId, async () => {
        deliveries += 1;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }),
    ),
  );
  assertEquals(deliveries, 1);

  assertNoError(
    (
      await admin
        .from('game_action_requests')
        .update({ notification_sent_at: null, notification_claimed_at: null })
        .eq('actor_id', alice.id)
        .eq('request_id', requestId)
    ).error,
  );
  try {
    await deliverActionNotifications(admin, alice.id, requestId, async () => {
      throw new Error('provider unavailable');
    });
    throw new Error('Expected delivery failure');
  } catch (error) {
    assertEquals((error as Error).message, 'provider unavailable');
  }
  await deliverActionNotifications(admin, alice.id, requestId, async () => {
    deliveries += 1;
  });
  assertEquals(deliveries, 2);
});

Deno.test('concurrent first matchup completions accumulate both games atomically', async () => {
  const [alice, bob] = await createUsers('first-matchup-race', ['Alice', 'Bob']);
  const requests = [];
  for (let index = 0; index < 2; index += 1) {
    const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    const requestId = crypto.randomUUID();
    assertNoError(
      (
        await admin.from('game_action_requests').insert({
          actor_id: alice.id,
          request_id: requestId,
          game_id: game.id,
          action_type: 'score_category',
        })
      ).error,
    );
    // Both old planners saw no matchup row. These are their independent first
    // completion inserts, prepared before either transaction commits.
    requests.push({
      p_actor_id: alice.id,
      p_request_id: requestId,
      p_game_id: game.id,
      p_expected_updated_at: game.updated_at,
      p_game_patch: { status: 'complete', winner_id: null },
      p_writes: [alice, bob].map((player) => ({
        table: 'head_to_head_stats',
        operation: 'insert',
        data: {
          player_id: player.id,
          opponent_id: player.id === alice.id ? bob.id : alice.id,
          games_played: 1,
          wins: 0,
          losses: 0,
          total_score: 10 + index * 10,
          highest_score: 10 + index * 10,
          average_score: 10 + index * 10,
          sucker_tokens_spent: 3 + index,
          average_sucker_tokens_spent: 3 + index,
          sucker_tokens_leftover: 7 - index,
          average_sucker_tokens_leftover: 7 - index,
        },
      })),
      p_result: { game },
    });
  }
  const results = await Promise.all(requests.map((request) => admin.rpc('commit_game_move', request)));
  for (const result of results) assertNoError(result.error);
  const stats = await selectMany<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(stats.length, 2);
  for (const row of stats) {
    assertEquals(row.games_played, 2);
    assertEquals(row.total_score, 30);
    assertEquals(row.highest_score, 20);
    assertEquals(Number(row.average_score), 15);
    assertEquals(row.sucker_tokens_spent, 7);
    assertEquals(Number(row.average_sucker_tokens_spent), 3.5);
    assertEquals(row.sucker_tokens_leftover, 13);
    assertEquals(Number(row.average_sucker_tokens_leftover), 6.5);
  }
  for (const request of requests) assertNoError((await admin.rpc('commit_game_move', request)).error);
  const replayed = await selectMany<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(
    replayed.every((row) => row.games_played === 2),
    true,
  );
});

Deno.test('week-old completed action requests are deleted and recent ones kept', async () => {
  const [alice] = await createUsers('expire-requests', ['Alice']);
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const rows = [
    { created_at: eightDaysAgo, status: 'completed' as const },
    { created_at: eightDaysAgo, status: 'processing' as const },
    { created_at: new Date().toISOString(), status: 'completed' as const },
  ].map((row) => ({ ...row, action_type: 'roll', actor_id: alice.id, request_id: crypto.randomUUID() }));
  assertNoError((await admin.from('game_action_requests').insert(rows)).error);

  const { data: deleted, error } = await admin.rpc('delete_old_game_action_requests');
  assertNoError(error);
  assertEquals((deleted ?? 0) >= 1, true);

  const remaining = await selectMany<{ request_id: string }>(
    admin.from('game_action_requests').select('request_id').eq('actor_id', alice.id),
  );
  assertEquals(remaining.map((row) => row.request_id).sort(), [rows[1].request_id, rows[2].request_id].sort());
});

Deno.test('game-action request ids prevent replayed mutations and remain private', async () => {
  const [alice, bob] = await createUsers('idempotent-actions', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const requestId = crypto.randomUUID();
  const action = { gameId: game.id, held: falseHeld, requestId, type: 'roll' };

  const first = (await invokeGameAction(alice, action)).game as GameRow;
  const replay = (await invokeGameAction(alice, action)).game as GameRow;
  assertEquals(replay.state, first.state);

  const rollActions = (await loadActions(game.id)).filter((item) => item.action_type === 'roll');
  assertEquals(rollActions.length, 1);

  const mismatchedReplay = await invokeGameAction(alice, { gameId: game.id, requestId, type: 'pass_response' }, 400);
  assertEquals(mismatchedReplay.error, 'Request id was already used for a different action.');

  const privateRequest = await alice.client
    .from('game_action_requests')
    .select('request_id')
    .eq('request_id', requestId)
    .maybeSingle();
  if (!privateRequest.error) {
    throw new Error('Expected the internal action request ledger to be inaccessible to authenticated clients.');
  }

  const malformed = await invokeGameAction(alice, { gameId: game.id, requestId: 'not-a-uuid', type: 'roll' }, 400);
  assertEquals(malformed.error, 'Invalid multiplayer action field: requestId.');

  const invalidInviteRequestId = crypto.randomUUID();
  const invalidInviteAction = {
    inviteCode: 'MISSING',
    requestId: invalidInviteRequestId,
    type: 'accept_invite',
  };
  const invalidInvite = await invokeGameAction(bob, invalidInviteAction, 400);
  assertEquals(invalidInvite.error, "That invite code isn't valid or was already used.");
  const replayedInvalidInvite = await invokeGameAction(bob, invalidInviteAction, 400);
  assertEquals(replayedInvalidInvite.error, invalidInvite.error);

  const terminalRequest = await selectSingle<{ http_status: number; status: string }>(
    admin.from('game_action_requests').select('http_status, status').eq('request_id', invalidInviteRequestId).single(),
  );
  assertEquals(terminalRequest, { http_status: 400, status: 'completed' });
});

Deno.test('atomic move commits reject stale writes and roll back failed child records', async () => {
  const [alice, bob] = await createUsers('atomic-moves', ['Alice', 'Bob']);
  const original = (await invokeGameAction(alice, { type: 'create_game', opponentProfileId: bob.id })).game as GameRow;
  const claim = async () => {
    const requestId = crypto.randomUUID();
    const inserted = await admin.from('game_action_requests').insert({
      actor_id: alice.id,
      request_id: requestId,
      action_type: 'roll',
      game_id: original.id,
      status: 'processing',
    });
    assertNoError(inserted.error);
    return requestId;
  };
  const requestId = await claim();
  const nextState = { ...original.state, rollNumber: 1, phase: 'scoring' as const };
  const args = {
    p_actor_id: alice.id,
    p_request_id: requestId,
    p_game_id: original.id,
    p_expected_updated_at: original.updated_at,
    p_game_patch: { state: nextState },
    p_writes: [
      {
        table: 'turn_actions',
        operation: 'insert',
        data: {
          actor_id: alice.id,
          game_id: original.id,
          action_type: 'roll',
          payload: {},
        },
      },
    ],
    p_result: { game: original },
  } as unknown as Database['public']['Functions']['commit_game_move']['Args'];
  const denied = await alice.client.rpc('commit_game_move', args);
  if (!denied.error) throw new Error('Authenticated clients must not commit prepared moves directly.');
  const invalid = await admin.rpc('commit_game_move', {
    ...args,
    p_writes: [
      ...(args.p_writes as Array<Record<string, unknown>>),
      {
        table: 'token_events',
        operation: 'insert',
        data: { game_id: original.id, player_id: alice.id, event_type: 'invalid-test-event', token_delta: -3 },
      },
    ] as never,
  });
  if (!invalid.error) throw new Error('Invalid child record must fail the transaction.');
  const afterFailure = await admin.from('games').select('*').eq('id', original.id).single();
  assertEquals(afterFailure.data?.state, original.state);
  assertEquals((await loadActions(original.id)).filter((action) => action.action_type === 'roll').length, 0);
  const request = await admin
    .from('game_action_requests')
    .select('status')
    .eq('actor_id', alice.id)
    .eq('request_id', requestId)
    .single();
  assertEquals(request.data?.status, 'processing');
  const otherId = await claim();
  const commits = await Promise.all([
    admin.rpc('commit_game_move', args),
    admin.rpc('commit_game_move', { ...args, p_request_id: otherId }),
  ]);
  assertEquals(commits.filter((result) => !result.error).length, 1);
  assertEquals(commits.find((result) => result.error)?.error?.code, 'PT409');
  assertEquals((await loadActions(original.id)).filter((action) => action.action_type === 'roll').length, 1);
  const winnerId = commits[0].error ? otherId : requestId;
  const replay = await admin.rpc('commit_game_move', { ...args, p_request_id: winnerId });
  assertNoError(replay.error);
  assertEquals(replay.data, commits.find((result) => !result.error)?.data);
  assertEquals((await loadActions(original.id)).filter((action) => action.action_type === 'roll').length, 1);
});

Deno.test('taunts are available only after the sender finishes the latest turn', async () => {
  const [alice, bob] = await createUsers('post-turn-taunts', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  const beforeTurn = await invokeGameAction(alice, { gameId: game.id, tauntId: 'sucker', type: 'taunt' }, 400);
  assertEquals(beforeTurn.error, 'Finish your turn before sending a taunt.');

  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  await invokeGameAction(alice, { category: 'ones', gameId: game.id, held: falseHeld, type: 'score_category' });

  const opponentTaunt = await invokeGameAction(bob, { gameId: game.id, tauntId: 'sucker', type: 'taunt' }, 400);
  assertEquals(opponentTaunt.error, 'You can only taunt after finishing your own turn.');

  const lockedScenarioTaunt = await invokeGameAction(
    alice,
    { gameId: game.id, tauntId: 'sucker-punched', type: 'taunt' },
    400,
  );
  assertEquals(lockedScenarioTaunt.error, 'That taunt is not available for this play.');

  await invokeGameAction(alice, { gameId: game.id, tauntId: 'beat-that', type: 'taunt' });
  const duplicate = await invokeGameAction(alice, { gameId: game.id, tauntId: 'all-that', type: 'taunt' }, 400);
  assertEquals(duplicate.error, 'Save some trash talk for the next turn.');

  const taunts = (await loadActions(game.id)).filter((action) => action.action_type === 'taunt');
  assertEquals(taunts.length, 1);
  assertEquals(taunts[0]?.actor_id, alice.id);
});

Deno.test('post-turn taunts expire when the recipient starts rolling', async () => {
  const [alice, bob] = await createUsers('expired-post-turn-taunts', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  await scratchAndPass(game.id, alice, bob, 'ones');
  await invokeGameAction(bob, { gameId: game.id, held: falseHeld, type: 'roll' });

  const lateTaunt = await invokeGameAction(alice, { gameId: game.id, tauntId: 'beat-that', type: 'taunt' }, 400);
  assertEquals(lateTaunt.error, 'You can only taunt after finishing your own turn.');
});

Deno.test('a missed-punch taunt remains available when the puncher is the active player', async () => {
  const [alice, bob] = await createUsers('missed-punch-taunts', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const afterTurn = await scratchAndPass(game.id, alice, bob, 'ones');
  assertString(afterTurn.last_turn_id);

  const { error } = await admin.from('turn_actions').insert({
    action_type: 'sucker_punch',
    actor_id: bob.id,
    game_id: game.id,
    payload: { landed: false, targetTurnId: afterTurn.last_turn_id },
    turn_id: afterTurn.last_turn_id,
  });
  assertNoError(error);

  await invokeGameAction(bob, { gameId: game.id, tauntId: 'disrespect-didnt', type: 'taunt' });
  const taunts = (await loadActions(game.id)).filter((action) => action.action_type === 'taunt');
  assertEquals(taunts.length, 1);
  assertEquals(taunts[0]?.actor_id, bob.id);
});

Deno.test('a punched player can answer once before the replay, even after taunting on that turn', async () => {
  const [alice, bob] = await createUsers('punch-replies', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const playOnesAndGetPunched = async () => {
    await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
    const scored = (await invokeGameAction(alice, { category: 'ones', gameId: game.id, type: 'score_category' }))
      .game as GameRow;
    assertString(scored.last_turn_id);
    return { punch: { gameId: game.id, turnId: scored.last_turn_id }, turnId: scored.last_turn_id };
  };
  const reply = { gameId: game.id, tauntId: 'rude', type: 'taunt' };

  const first = await playOnesAndGetPunched();
  await invokeGameAction(alice, { gameId: game.id, tauntId: 'beat-that', type: 'taunt' });
  const notPunched = await invokeGameAction(alice, reply, 400);
  assertEquals(notPunched.error, 'That taunt is not available for this play.');
  await invokeGameAction(bob, { ...first.punch, type: 'prepare_sucker_punch' });
  await invokeGameAction(bob, { ...first.punch, type: 'sucker_punch' });

  const fromPuncher = await invokeGameAction(bob, reply, 400);
  assertEquals(fromPuncher.error, 'That taunt is not available for this play.');
  const aboutMyPunch = await invokeGameAction(alice, { ...reply, tauntId: 'sucker-punched' }, 400);
  assertEquals(aboutMyPunch.error, 'That taunt is not available for this play.');
  // An ordinary taunt sent just before the punch landed must not use up the reply.
  const crossed = await invokeGameAction(alice, { ...reply, tauntId: 'beat-that' }, 400);
  assertEquals(crossed.error, 'That taunt is not available for this play.');
  await invokeGameAction(alice, reply);
  const second = await invokeGameAction(alice, { ...reply, tauntId: 'oh-its-on' }, 400);
  assertEquals(second.error, 'Save some trash talk for the next turn.');
  // The puncher still has their own.
  await invokeGameAction(bob, { gameId: game.id, tauntId: 'sucker-punched', type: 'taunt' });

  const taunts = (await loadActions(game.id)).filter((action) => action.action_type === 'taunt');
  assertEquals(
    taunts.map((action) => [action.actor_id, action.turn_id, (action.payload as { scenario: string }).scenario]),
    [
      [alice.id, first.turnId, 'sucker-roll'],
      [alice.id, first.turnId, 'punched'],
      [bob.id, first.turnId, 'punch-landed'],
    ],
  );

  // Rolling the replay closes the moment.
  const next = await playOnesAndGetPunched();
  await invokeGameAction(bob, { ...next.punch, type: 'prepare_sucker_punch' });
  await invokeGameAction(bob, { ...next.punch, type: 'sucker_punch' });
  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  const late = await invokeGameAction(alice, reply, 400);
  assertEquals(late.error, 'You can only taunt after finishing your own turn.');
  await invokeGameAction(alice, { gameId: game.id, type: 'mulligan' });
  const afterMulligan = await invokeGameAction(alice, reply, 400);
  assertEquals(afterMulligan.error, 'You can only taunt after finishing your own turn.');
});

Deno.test('game-action rejects direct writes, token spoofing, and action floods', async () => {
  const [alice, bob] = await createUsers('action-abuse', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  const directGameWrite = await alice.client.from('games').update({ status: 'complete' }).eq('id', game.id);
  assertNoError(directGameWrite.error);
  const unchangedGame = await selectSingle<{ status: string }>(
    admin.from('games').select('status').eq('id', game.id).single(),
  );
  assertEquals(unchangedGame.status, 'active');

  const spoofedPushToken = await alice.client.from('push_tokens').insert({
    expo_push_token: `ExponentPushToken[${crypto.randomUUID()}]`,
    platform: 'ios',
    profile_id: bob.id,
  });
  if (!spoofedPushToken.error) {
    throw new Error('Expected users to be unable to register push tokens for another profile.');
  }

  const ownWebPush = await alice.client.from('web_push_subscriptions').insert({
    auth_key: 'test-auth',
    endpoint: `https://push.example.test/${crypto.randomUUID()}`,
    p256dh_key: 'test-p256dh',
    profile_id: alice.id,
  });
  assertNoError(ownWebPush.error);

  const floodRows = Array.from({ length: 120 }, () => ({
    action_type: 'abuse-test',
    actor_id: alice.id,
    http_status: 200,
    request_id: crypto.randomUUID(),
    response: {},
    status: 'completed' as const,
  }));
  assertNoError((await admin.from('game_action_requests').insert(floodRows)).error);
  const rateLimited = await invokeGameAction(alice, { type: 'create_invite' }, 429);
  assertEquals(rateLimited.error, 'Too many game actions. Wait a moment and try again.');
});

Deno.test('game-action returns oversized-body errors promptly without claiming actions', async () => {
  const [alice] = await createUsers('oversized-actions', ['Alice']);

  for (const paddingLength of [33_000, 256_000, 33_000]) {
    const oversized = await fetch(functionUrl, {
      body: JSON.stringify({
        padding: 'x'.repeat(paddingLength),
        requestId: crypto.randomUUID(),
        type: 'create_invite',
      }),
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${alice.session.access_token}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
    });
    const body = await oversized.text();
    assertEquals(oversized.status, 413);
    assertEquals(JSON.parse(body), { error: 'Request body is too large.' });
  }

  const requests = await admin.from('game_action_requests').select('request_id').eq('actor_id', alice.id);
  assertNoError(requests.error);
  assertEquals(requests.data, []);

  const invite = await invokeGameAction(alice, { type: 'create_invite' });
  assertString(invite.inviteCode);
});

Deno.test('game-action removes open invites and hides started games from the actor', async () => {
  const [alice, bob] = await createUsers('remove-games', ['Alice', 'Bob']);

  const invite = await invokeGameAction(alice, { type: 'create_invite' });
  const inviteGameId = (invite.game as GameRow).id;
  const removeInviteRequestId = crypto.randomUUID();
  const removeInviteAction = { gameId: inviteGameId, requestId: removeInviteRequestId, type: 'remove_game' };
  const removedInvite = await invokeGameAction(alice, removeInviteAction);
  assertEquals(removedInvite.removedGameId, inviteGameId);
  const replayedRemoval = await invokeGameAction(alice, removeInviteAction);
  assertEquals(replayedRemoval.removedGameId, inviteGameId);

  const retainedRemovalRequest = await selectSingle<{ game_id: string; status: string }>(
    admin.from('game_action_requests').select('game_id, status').eq('request_id', removeInviteRequestId).single(),
  );
  assertEquals(retainedRemovalRequest, { game_id: inviteGameId, status: 'completed' });

  const deletedGame = await selectMaybe<{ id: string }>(
    admin.from('games').select('id').eq('id', inviteGameId).maybeSingle(),
  );
  assertEquals(deletedGame, null);
  const deletedInvite = await selectMaybe<{ game_id: string }>(
    admin.from('game_invites').select('game_id').eq('game_id', inviteGameId).maybeSingle(),
  );
  assertEquals(deletedInvite, null);

  const activeGame = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' }))
    .game as GameRow;
  const removedGame = await invokeGameAction(alice, { gameId: activeGame.id, type: 'remove_game' });
  assertEquals(removedGame.removedGameId, activeGame.id);

  const hiddenFromAlice = await selectMaybe<{ id: string }>(
    alice.client.from('games').select('id').eq('id', activeGame.id).maybeSingle(),
  );
  assertEquals(hiddenFromAlice, null);

  const visibleToBob = await selectSingle<{ id: string }>(
    bob.client.from('games').select('id').eq('id', activeGame.id).single(),
  );
  assertEquals(visibleToBob.id, activeGame.id);

  const alicePlayer = await selectSingle<{ hidden_at: string | null }>(
    admin.from('game_players').select('hidden_at').eq('game_id', activeGame.id).eq('player_id', alice.id).single(),
  );
  assertString(alicePlayer.hidden_at);

  const hiddenPlayerAction = await invokeGameAction(alice, { gameId: activeGame.id, type: 'roll' }, 400);
  assertEquals(hiddenPlayerAction.error, 'You are not a player in this game.');
});

Deno.test('an unanswered game can be cancelled by its starter or declined by its recipient', async () => {
  const [alice, bob] = await createUsers('cancel-games', ['Alice', 'Bob']);

  // The challenged player goes first, so they decide before seeing any dice.
  const unplayed = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' })).game as GameRow;
  assertEquals(unplayed.current_player_id, bob.id);
  const cancelled = await invokeGameAction(alice, { gameId: unplayed.id, type: 'cancel_game' });
  assertEquals(cancelled.removedGameId, unplayed.id);
  assertEquals(cancelled.notificationProfileIds, undefined);
  assertEquals(await selectMaybe(admin.from('games').select('id').eq('id', unplayed.id).maybeSingle()), null);

  const declinedGame = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' }))
    .game as GameRow;
  const declined = await invokeGameAction(bob, { gameId: declinedGame.id, type: 'cancel_game' });
  assertEquals(declined.removedGameId, declinedGame.id);
  assertEquals(declined.declinedByName, 'Bob');
  assertEquals(declined.notificationProfileIds, [alice.id]);
  assertEquals(await selectMaybe(admin.from('games').select('id').eq('id', declinedGame.id).maybeSingle()), null);
  assertEquals(await selectMany(admin.from('player_blocks').select('blocker_id').eq('blocker_id', bob.id)), []);

  // Once the recipient moves, the game is underway for both players.
  const starterMoved = 'Games can only be cancelled before either player makes a move.';
  const recipientMoved = 'Games can only be declined before either player makes a move.';
  const answered = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(bob, { gameId: answered.id, held: falseHeld, type: 'roll' });
  assertEquals((await invokeGameAction(alice, { gameId: answered.id, type: 'cancel_game' }, 400)).error, starterMoved);
  assertEquals((await invokeGameAction(bob, { gameId: answered.id, type: 'cancel_game' }, 400)).error, recipientMoved);
  assertEquals((await loadGameRow(answered.id)).id, answered.id);

  // Games from before the challenged player went first had the starter play
  // turn one. Once the starter has moved, the recipient can't back out.
  const legacy = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' })).game as GameRow;
  const starterSeat = legacy.state.players.find((player) => player.id === alice.id)!;
  starterSeat.scorecard.ones = 3;
  assertNoError((await admin.from('games').update({ state: legacy.state }).eq('id', legacy.id)).error);
  assertEquals((await invokeGameAction(bob, { gameId: legacy.id, type: 'cancel_game' }, 400)).error, recipientMoved);
  assertEquals((await invokeGameAction(alice, { gameId: legacy.id, type: 'cancel_game' }, 400)).error, starterMoved);

  // Open invites are removed with remove_game instead.
  const invite = await invokeGameAction(alice, { type: 'create_invite' });
  const openInvite = await invokeGameAction(alice, { gameId: (invite.game as GameRow).id, type: 'cancel_game' }, 400);
  assertEquals(openInvite.error, "Invite games can't be declined or cancelled.");

  // Whoever joins an invite chose to play, so neither side can back out.
  const accepted = (await invokeGameAction(bob, { inviteCode: invite.inviteCode, type: 'accept_invite' }))
    .game as GameRow;
  assertEquals(accepted.from_invite, true);
  for (const player of [alice, bob]) {
    assertEquals(
      (await invokeGameAction(player, { gameId: accepted.id, type: 'cancel_game' }, 400)).error,
      "Invite games can't be declined or cancelled.",
    );
  }
});

Deno.test('declining with a block stops new games both ways until the blocker unblocks', async () => {
  const [alice, bob, charlie] = await createUsers('block-games', ['Alice', 'Bob', 'Charlie']);
  const original = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' })).game as GameRow;
  const underway = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' })).game as GameRow;
  await scratchAndPass(underway.id, bob, alice, 'ones');

  const declined = await invokeGameAction(bob, { blockOpponent: true, gameId: original.id, type: 'cancel_game' });
  assertEquals(declined.removedGameId, original.id);

  const blockedByBob = 'This player is not accepting games from you.';
  const bobBlocked = 'You blocked this player. Unblock them from your profile to play.';
  assertEquals(
    (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' }, 400)).error,
    blockedByBob,
  );
  assertEquals(
    (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' }, 400)).error,
    bobBlocked,
  );
  const aliceInvite = await invokeGameAction(alice, { type: 'create_invite' });
  assertEquals(
    (await invokeGameAction(bob, { inviteCode: aliceInvite.inviteCode, type: 'accept_invite' }, 400)).error,
    bobBlocked,
  );
  // Others are unaffected, and so is the game already underway.
  await invokeGameAction(charlie, { inviteCode: aliceInvite.inviteCode, type: 'accept_invite' });
  await invokeGameAction(alice, { gameId: underway.id, held: falseHeld, type: 'roll' });

  // Only the blocker can see or remove the block, and nobody can block for someone else.
  assertEquals(await selectMany(bob.client.from('player_blocks').select('blocked_id')), [{ blocked_id: alice.id }]);
  assertEquals(await selectMany(alice.client.from('player_blocks').select('blocked_id')), []);
  const { error: spoofError } = await alice.client
    .from('player_blocks')
    .insert({ blocked_id: charlie.id, blocker_id: bob.id });
  assertEquals(Boolean(spoofError), true);
  await alice.client.from('player_blocks').delete().eq('blocker_id', bob.id);
  assertEquals((await selectMany(admin.from('player_blocks').select('blocker_id').eq('blocker_id', bob.id))).length, 1);

  const { error: unblockError } = await bob.client
    .from('player_blocks')
    .delete()
    .eq('blocker_id', bob.id)
    .eq('blocked_id', alice.id);
  assertNoError(unblockError);
  const rematchable = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' }))
    .game as GameRow;
  assertEquals(rematchable.created_by, alice.id);
});

Deno.test('game-action jabs the current player only after the wait window and cooldown', async () => {
  const [alice, bob] = await createUsers('nudge-turn', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  const currentPlayerNudge = await invokeGameAction(alice, { gameId: game.id, type: 'nudge_turn' }, 400);
  assertEquals(currentPlayerNudge.error, 'It is your turn.');

  const earlyNudge = await invokeGameAction(bob, { gameId: game.id, type: 'nudge_turn' }, 400);
  assertEquals(earlyNudge.error, 'You can jab after it has been their turn for 1 hour.');

  await delay(1_100);

  const nudge = await invokeGameAction(bob, { gameId: game.id, type: 'nudge_turn' });
  assertEquals((nudge.game as GameRow).id, game.id);
  assertEquals(nudge.notificationProfileIds, [alice.id]);

  const repeatNudge = await invokeGameAction(bob, { gameId: game.id, type: 'nudge_turn' }, 400);
  assertEquals(repeatNudge.error, 'You can jab this player again 8 hours after your last jab.');

  const actions = await loadActions(game.id);
  assertEquals(
    actions.filter((action) => action.action_type === 'nudge_turn').map((action) => action.actor_id),
    [bob.id],
  );
});

Deno.test('Jab cooldown is atomic across games and remains scoped to the sender and recipient', async () => {
  const [alice, bob, charlie] = await createUsers('jab-recipient', ['Alice', 'Bob', 'Charlie']);
  const games: GameRow[] = [];
  for (let index = 0; index < 3; index++) {
    games.push((await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow);
  }
  const otherOpponentGame = (await invokeGameAction(bob, { opponentProfileId: charlie.id, type: 'create_game' }))
    .game as GameRow;
  const reverseGame = (await invokeGameAction(alice, { opponentProfileId: bob.id, type: 'create_game' }))
    .game as GameRow;
  await delay(1_100);

  const attempts = await Promise.all(
    games.map(async (game) => {
      const action = { gameId: game.id, type: 'nudge_turn', requestId: crypto.randomUUID() };
      const response = await fetch(functionUrl, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${bob.session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(action),
      });
      return { action, status: response.status, body: await response.json() };
    }),
  );
  const accepted = attempts.filter((attempt) => attempt.status === 200);
  assertEquals(accepted.length, 1);
  for (const rejected of attempts.filter((attempt) => attempt.status !== 200)) {
    assertEquals(rejected.status, 400);
    assertEquals(rejected.body.error, 'You can jab this player again 8 hours after your last jab.');
  }
  assertEquals(accepted[0].body.notificationProfileIds, [alice.id]);
  const replay = await invokeGameAction(bob, accepted[0].action);
  assertEquals(replay, accepted[0].body);

  const sentJabs = () =>
    bob.client
      .from('turn_actions')
      .select('id, game_id, created_at, payload')
      .eq('actor_id', bob.id)
      .eq('action_type', 'nudge_turn')
      .eq('payload->>targetPlayerId', alice.id);
  const history = await sentJabs();
  assertNoError(history.error);
  assertEquals(history.data?.length, 1);

  // A different recipient and the reverse direction have independent cooldowns.
  const otherJab = await invokeGameAction(bob, { gameId: otherOpponentGame.id, type: 'nudge_turn' });
  assertEquals(otherJab.notificationProfileIds, [charlie.id]);
  const reverseJab = await invokeGameAction(alice, { gameId: reverseGame.id, type: 'nudge_turn' });
  assertEquals(reverseJab.notificationProfileIds, [bob.id]);

  // Hidden games no longer appear through game RLS, but the sender must still
  // be able to load that reminder when rendering a different game with Alice.
  await invokeGameAction(bob, { gameId: accepted[0].action.gameId, type: 'remove_game' });
  const afterHiding = await sentJabs();
  assertNoError(afterHiding.error);
  assertEquals(afterHiding.data, history.data);
  const otherGame = games.find((game) => game.id !== accepted[0].action.gameId)!;
  const blocked = await invokeGameAction(bob, { gameId: otherGame.id, type: 'nudge_turn' }, 400);
  assertEquals(blocked.error, 'You can jab this player again 8 hours after your last jab.');
  const outsiderHistory = await charlie.client.from('turn_actions').select('id').eq('id', history.data![0].id);
  assertNoError(outsiderHistory.error);
  assertEquals(outsiderHistory.data, []);
  const forbiddenInsert = await bob.client.from('turn_actions').insert({
    game_id: otherGame.id,
    actor_id: bob.id,
    action_type: 'nudge_turn',
    payload: { targetPlayerId: alice.id },
  });
  assertEquals(Boolean(forbiddenInsert.error), true);

  // Age only the persisted reminder. Production clients cannot update actions.
  const expired = await admin
    .from('turn_actions')
    .update({ created_at: new Date(Date.now() - 8 * 60 * 60 * 1_000 - 1_000).toISOString() } as never)
    .eq('id', history.data![0].id);
  assertNoError(expired.error);
  const nextJab = await invokeGameAction(bob, { gameId: otherGame.id, type: 'nudge_turn' });
  assertEquals(nextJab.notificationProfileIds, [alice.id]);
  const afterExpiry = await sentJabs();
  assertNoError(afterExpiry.error);
  assertEquals(afterExpiry.data?.length, 2);
});

Deno.test('direct Punch throws cannot choose their own odds', async () => {
  const [alice, bob, outsider] = await createUsers('direct-punch', ['Alice', 'Bob', 'Outsider']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
  const scored = (await invokeGameAction(alice, { gameId: game.id, type: 'score_category', category: 'sucker' }))
    .game as GameRow;
  const request = { gameId: game.id, turnId: scored.last_turn_id, type: 'sucker_punch' };
  await invokeGameAction(outsider, { ...request, chanceDie: 6 }, 400);
  await invokeGameAction(alice, { ...request, chanceDie: 6 }, 400);
  for (const invalidDie of [0, 7, 1.5, '6']) {
    await invokeGameAction(bob, { ...request, chanceDie: invalidDie }, 400);
  }
  await invokeGameAction(bob, { ...request, chanceProtocol: 'unknown' }, 400);
  // App Store 1.1.0 threw with a locally rolled die. Without a saved chance,
  // that die must not become the odds.
  for (const chanceDie of [1, 6]) {
    const rejected = await invokeGameAction(bob, { ...request, chanceDie }, 400);
    assertEquals(rejected.error, 'Update Sucker! to throw a Sucker Punch.');
  }
  const untouched = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
  assertEquals(untouched.status, 'response_window');
  assertPlayerTokens(untouched, bob.id, startingSuckerTokens);
  const noChance = await admin.from('sucker_punch_attempts').select('chance_die').eq('game_id', game.id);
  assertNoError(noChance.error);
  assertEquals(noChance.data, []);

  // A throw without a die keeps the historical server-rolled fallback.
  const serverRolled = { ...request, requestId: crypto.randomUUID() };
  const thrown = await invokeGameAction(bob, serverRolled);
  assertEquals((thrown.suckerPunchOutcome as { chanceDie: number }).chanceDie, 6);
  assertPlayerTokens(thrown.game as GameRow, bob.id, startingSuckerTokens - suckerTokenCosts.suckerPunch);
  const replay = await invokeGameAction(bob, serverRolled);
  assertEquals(replay.suckerPunchOutcome, thrown.suckerPunchOutcome);
  assertEquals((replay.game as GameRow).state, (thrown.game as GameRow).state);
  const chances = await admin.from('sucker_punch_attempts').select('chance_die').eq('game_id', game.id);
  assertNoError(chances.error);
  assertEquals(chances.data, [{ chance_die: 6 }]);
  assertEquals((await loadTokenEvents(game.id)).filter((event) => event.event_type === 'sucker_punch').length, 1);
});

Deno.test('old clients keep playing after an updated client counterpunches', async () => {
  const [alice, bob] = await createUsers('mixed-version-punch', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
  const first = (await invokeGameAction(alice, { gameId: game.id, type: 'score_category', category: 'ones' }))
    .game as GameRow;
  const missed = await missTestPunch(bob, first);
  assertEquals((missed.suckerPunchOutcome as { landed: boolean }).landed, false);
  assertEquals((missed.game as GameRow).state.counterPunchPlayerId, alice.id);
  await invokeGameAction(bob, { gameId: game.id, type: 'roll' });
  const second = (await invokeGameAction(bob, { gameId: game.id, type: 'score_category', category: 'chance' }))
    .game as GameRow;
  const prepared = await invokeGameAction(alice, {
    gameId: game.id,
    turnId: second.last_turn_id,
    type: 'prepare_sucker_punch',
  });
  const counter = await invokeGameAction(alice, {
    gameId: game.id,
    turnId: second.last_turn_id,
    type: 'sucker_punch',
    chanceDie: prepared.suckerPunchChanceDie,
    chanceProtocol: 'prepared',
  });
  assertEquals((counter.suckerPunchOutcome as { tokenCost: number }).tokenCost, 2);
  assertEquals((counter.suckerPunchOutcome as { landed: boolean }).landed, true);
  assertPlayerTokens(counter.game as GameRow, alice.id, 8);
  assertPlayerTokens(counter.game as GameRow, bob.id, 7);
  const saved = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
  assertEquals(saved.current_player_id, bob.id);
  assertEquals(saved.state.players[1].scorecard.chance, null);
  // The old client can continue its replayed turn after the new client's hit.
  await invokeGameAction(bob, { gameId: game.id, type: 'roll' });
  const replayed = (await invokeGameAction(bob, { gameId: game.id, type: 'score_category', category: 'chance' }))
    .game as GameRow;
  assertEquals(replayed.current_player_id, alice.id);
  assertEquals(replayed.state.players[1].scorecard.chance, 5);
});

Deno.test('updated Punch clients must prepare a chance before throwing', async () => {
  const [alice, bob] = await createUsers('legacy-punch', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
  const scored = (await invokeGameAction(alice, { gameId: game.id, type: 'score_category', category: 'sucker' }))
    .game as GameRow;
  const rejected = await invokeGameAction(
    bob,
    { gameId: game.id, turnId: scored.last_turn_id, type: 'sucker_punch', chanceDie: 1, chanceProtocol: 'prepared' },
    400,
  );
  assertEquals(rejected.error, 'Roll the Sucker Punch chance before throwing.');
  const stored = await admin.from('games').select('*').eq('id', game.id).single();
  assertNoError(stored.error);
  assertEquals(stored.data?.status, 'response_window');
  assertPlayerTokens(stored.data as GameRow, bob.id, startingSuckerTokens);
  assertEquals((await loadTokenEvents(game.id)).length, 0);
  const chances = await admin.from('sucker_punch_attempts').select('chance_die').eq('game_id', game.id);
  assertNoError(chances.error);
  assertEquals(chances.data, []);
});
Deno.test('Sucker Punch displays one authoritative chance across preparation, retries, and throwing', async () => {
  const [alice, bob, outsider] = await createUsers('punch-prepare', ['Alice', 'Bob', 'Outsider']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  const scored = (
    await invokeGameAction(alice, {
      gameId: game.id,
      held: falseHeld,
      category: 'sucker',
      type: 'score_category',
    })
  ).game as GameRow;
  const prepare = { gameId: game.id, turnId: scored.last_turn_id, type: 'prepare_sucker_punch' };
  await invokeGameAction(alice, prepare, 400);
  await invokeGameAction(outsider, prepare, 400);
  const requestId = crypto.randomUUID();
  const first = await invokeGameAction(bob, { ...prepare, requestId });
  assertEquals(first.suckerPunchChanceDie, 6);
  assertPlayerTokens(first.game as GameRow, bob.id, startingSuckerTokens);
  const repeat = await invokeGameAction(bob, { ...prepare, requestId });
  assertEquals(repeat.suckerPunchChanceDie, first.suckerPunchChanceDie);
  const concurrent = await Promise.all([invokeGameAction(bob, prepare), invokeGameAction(bob, prepare)]);
  for (const result of concurrent) assertEquals(result.suckerPunchChanceDie, first.suckerPunchChanceDie);
  const attempts = await admin.from('sucker_punch_attempts').select('chance_die').eq('game_id', game.id);
  assertNoError(attempts.error);
  assertEquals(attempts.data, [{ chance_die: 6 }]);
  const direct = await bob.client.from('sucker_punch_attempts').select('chance_die').eq('game_id', game.id);
  if (!direct.error) throw new Error('Authenticated clients must not access chance storage directly.');
  for (const chanceProtocol of [undefined, 'prepared']) {
    const mismatch = await invokeGameAction(
      bob,
      { ...prepare, type: 'sucker_punch', chanceDie: 1, chanceProtocol },
      400,
    );
    assertEquals(mismatch.error, 'The Sucker Punch chance changed. Reopen Sucker Punch to see the saved chance.');
  }
  const throwRequest = {
    ...prepare,
    type: 'sucker_punch',
    chanceDie: first.suckerPunchChanceDie,
    chanceProtocol: 'prepared',
    requestId: crypto.randomUUID(),
  };
  const thrown = await invokeGameAction(bob, throwRequest);
  assertEquals((thrown.suckerPunchOutcome as { chanceDie: number }).chanceDie, first.suckerPunchChanceDie);
  assertPlayerTokens(thrown.game as GameRow, bob.id, startingSuckerTokens - suckerTokenCosts.suckerPunch);
  const replay = await invokeGameAction(bob, throwRequest);
  for (const key of ['chanceDie', 'chancePercent', 'rollPercent', 'landed']) {
    assertEquals(
      (replay.suckerPunchOutcome as Record<string, unknown>)[key],
      (thrown.suckerPunchOutcome as Record<string, unknown>)[key],
    );
  }
  assertEquals((await loadTokenEvents(game.id)).filter((event) => event.event_type === 'sucker_punch').length, 1);
  await invokeGameAction(bob, prepare, 400);
});

Deno.test('game-action preserves token accounting when mulligan races other turn actions', async () => {
  const [alice, bob] = await createUsers('mixed-mulligan', ['Alice', 'Bob']);
  for (const type of ['roll', 'extra_roll', 'score_category', 'scratch_category']) {
    const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
    const results = await Promise.all(
      ['mulligan', type].map(async (actionType) => {
        const response = await fetch(functionUrl, {
          body: JSON.stringify({ gameId: game.id, requestId: crypto.randomUUID(), type: actionType, category: 'ones' }),
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${alice.session.access_token}`,
            'Content-Type': 'application/json',
          },
          method: 'POST',
        });
        return { type: actionType, status: response.status, body: await response.json() };
      }),
    );
    const accepted = results.filter((result) => result.status === 200).map((result) => result.type);
    if (accepted.length === 0) throw new Error('Expected at least one racing action to succeed.');
    for (const result of results.filter((result) => result.status !== 200)) {
      if (result.status === 409) {
        assertEquals(result.body.error, 'The game changed on another device. Refresh and try again.');
      } else {
        assertEquals(result.status, 400);
        assertEquals(result.body.error, 'Roll before playing a score.');
      }
    }
    const saved = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
    const expectedTokens =
      startingSuckerTokens -
      (accepted.includes('mulligan') ? suckerTokenCosts.mulligan : 0) -
      (accepted.includes('extra_roll') ? suckerTokenCosts.extraRoll : 0) +
      (accepted.includes('scratch_category') ? 1 : 0);
    assertPlayerTokens(saved, alice.id, expectedTokens);
    const player = await selectSingle<GamePlayerTokenRow>(
      admin
        .from('game_players')
        .select('player_id, sucker_tokens')
        .eq('game_id', game.id)
        .eq('player_id', alice.id)
        .single(),
    );
    assertEquals(player.sucker_tokens, expectedTokens);
    const actions = await loadActions(game.id);
    for (const actionType of ['mulligan', type]) {
      assertEquals(
        actions.filter((action) => action.action_type === actionType).length,
        (accepted.includes(actionType) ? 1 : 0) + (actionType === 'roll' ? 1 : 0),
      );
    }
    const turns = await selectMany<TurnRow>(admin.from('turns').select('*').eq('game_id', game.id));
    assertEquals(
      turns.length,
      accepted.some((action) => action === 'score_category' || action === 'scratch_category') ? 1 : 0,
    );
    assertEquals((await loadTokenEvents(game.id)).length, accepted.includes('mulligan') ? 1 : 0);
  }
});

Deno.test('game state transaction rejects stale writes and cannot be called by players', async () => {
  const [alice, bob] = await createUsers('game-transaction', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const args = {
    target_game_id: game.id,
    expected_updated_at: game.updated_at,
    next_game: game as unknown as Database['public']['Functions']['commit_game_mutation']['Args']['next_game'],
    player_updates: [],
  };
  const denied = await alice.client.rpc('commit_game_mutation', args);
  if (!denied.error) throw new Error('Players must not be able to commit arbitrary game states.');
  const attempts = await Promise.all([
    admin.rpc('commit_game_mutation', args),
    admin.rpc('commit_game_mutation', args),
  ]);
  for (const attempt of attempts) assertNoError(attempt.error);
  assertEquals(attempts.filter((attempt) => attempt.data !== null).length, 1);
  const stale = await admin.rpc('commit_game_mutation', {
    ...args,
    submitted_turn: { id: crypto.randomUUID() },
  });
  assertNoError(stale.error);
  assertEquals(stale.data, null);
  assertEquals((await selectMany<TurnRow>(admin.from('turns').select('*').eq('game_id', game.id))).length, 0);
});

Deno.test('game-action charges every accepted concurrent mulligan exactly once', async () => {
  const [alice, bob] = await createUsers('concurrent-mulligan', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const requests = Array.from({ length: 3 }, () => ({
    gameId: game.id,
    requestId: crypto.randomUUID(),
    type: 'mulligan',
  }));
  const results = await Promise.all(
    requests.map(async (body) => {
      const response = await fetch(functionUrl, {
        body: JSON.stringify(body),
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${alice.session.access_token}`,
          'Content-Type': 'application/json',
        },
        method: 'POST',
      });
      return { status: response.status, body: await response.json() };
    }),
  );
  const accepted = results.filter((result) => result.status === 200).length;
  if (accepted === 0) throw new Error('Expected at least one concurrent Mulligan to succeed.');
  for (const result of results.filter((result) => result.status !== 200)) {
    assertEquals(result.status, 409);
    assertEquals(result.body.error, 'The game changed on another device. Refresh and try again.');
  }
  const saved = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
  const expectedTokens = startingSuckerTokens - accepted * suckerTokenCosts.mulligan;
  assertPlayerTokens(saved, alice.id, expectedTokens);
  const player = await selectSingle<GamePlayerTokenRow>(
    admin
      .from('game_players')
      .select('player_id, sucker_tokens')
      .eq('game_id', game.id)
      .eq('player_id', alice.id)
      .single(),
  );
  assertEquals(player.sucker_tokens, expectedTokens);
  assertEquals((await loadActions(game.id)).filter((action) => action.action_type === 'mulligan').length, accepted);
  const events = await loadTokenEvents(game.id);
  assertEquals(events.length, accepted);
  assertEquals(
    events.reduce((total, event) => total + event.token_delta, 0),
    -accepted * suckerTokenCosts.mulligan,
  );

  // Both successes and conflicts must be terminal, replayable outcomes.
  for (const [index, request] of requests.entries()) {
    const replay = await invokeGameAction(alice, request, results[index].status);
    if (results[index].status === 200) {
      const replayedGame = replay.game as GameRow;
      assertEquals(replayedGame.state, results[index].body.game.state);
      assertEquals(replayedGame.updated_at, results[index].body.game.updated_at);
    } else {
      assertEquals(replay.error, results[index].body.error);
    }
  }
  assertEquals((await loadTokenEvents(game.id)).length, accepted);
});

Deno.test('game-action allows repeated active-turn mulligans before and after rolling', async () => {
  const [alice, bob] = await createUsers('active-mulligan', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  const wrongTurn = await invokeGameAction(bob, { gameId: game.id, type: 'mulligan' }, 400);
  assertEquals(wrongTurn.error, 'It is not your turn.');

  for (let usage = 1; usage <= 4; usage += 1) {
    if (usage === 2) {
      await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
      await invokeGameAction(alice, {
        gameId: game.id,
        held: [true, false, true, false, true],
        type: 'extra_roll',
      });
    }
    if (usage === 3) {
      for (let roll = 0; roll < 4; roll += 1) {
        await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
      }
    }
    const request = { gameId: game.id, requestId: crypto.randomUUID(), type: 'mulligan' };
    const reset = (await invokeGameAction(alice, request)).game as GameRow;
    const retried = (await invokeGameAction(alice, request)).game as GameRow;
    assertEquals(retried.state, reset.state);
    assertEquals(retried.updated_at, reset.updated_at);
    assertEquals(reset.status, 'active');
    assertEquals(reset.current_player_id, alice.id);
    assertEquals(reset.state.rollNumber, 0);
    assertEquals(reset.state.phase, 'rolling');
    assertEquals(reset.state.extraRollsAvailable, 0);
    assertEquals(reset.state.dice, [1, 1, 1, 1, 1]);
    assertEquals(reset.state.held, falseHeld);
    assertEquals(reset.state.players[0].scorecard, game.state.players[0].scorecard);
    assertPlayerTokens(
      reset,
      alice.id,
      startingSuckerTokens - usage * suckerTokenCosts.mulligan - (usage >= 2 ? 1 : 0),
    );
    assertPlayerTokens(reset, bob.id, startingSuckerTokens);
  }

  const tooPoor = await invokeGameAction(alice, { gameId: game.id, type: 'mulligan' }, 400);
  assertEquals(tooPoor.error, 'You need 2 Sucker Tokens to Mulligan.');
  const events = await loadTokenEvents(game.id);
  assertEquals(
    events.map((event) => [event.token_delta, event.target_turn_id]),
    [
      [-2, null],
      [-2, null],
      [-2, null],
      [-2, null],
    ],
  );
  assertEquals(
    (await loadActions(game.id))
      .filter((action) => action.action_type === 'mulligan')
      .map((action) => actionPayloadValue(action.payload, 'tokenCost')),
    [2, 2, 2, 2],
  );
});

Deno.test(
  'game-action mulligan at turn start preserves the opponent score and closes the response window',
  async () => {
    const [alice, bob] = await createUsers('response-mulligan', ['Alice', 'Bob']);
    const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
    const scored = (await invokeGameAction(alice, { gameId: game.id, category: 'sucker', type: 'score_category' }))
      .game as GameRow;
    assertEquals(scored.status, 'response_window');
    assertString(scored.last_turn_id);

    const reset = (await invokeGameAction(bob, { gameId: game.id, type: 'mulligan' })).game as GameRow;
    assertEquals(reset.status, 'active');
    assertEquals(reset.current_player_id, bob.id);
    assertEquals(reset.state.rollNumber, 0);
    assertEquals(reset.state.players[0], scored.state.players[0]);
    assertPlayerTokens(reset, bob.id, startingSuckerTokens - suckerTokenCosts.mulligan);
    assertEquals((await loadTurn(scored.last_turn_id)).status, 'submitted');
    const tooLate = await invokeGameAction(alice, { gameId: game.id, type: 'mulligan' }, 400);
    assertEquals(tooLate.error, 'It is not your turn.');
  },
);
Deno.test('game-action persists extra roll, mulligan, and sucker punch chance state', async () => {
  const [alice, bob] = await createUsers('token-actions', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  for (let rollIndex = 0; rollIndex < 4; rollIndex += 1) {
    await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  }
  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'extra_roll' });
  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });

  const firstScore = (
    await invokeGameAction(alice, {
      category: 'sucker',
      gameId: game.id,
      held: falseHeld,
      type: 'score_category',
    })
  ).game as GameRow;
  assertEquals(firstScore.status, 'response_window');
  assertString(firstScore.last_turn_id);
  assertPlayerTokens(firstScore, alice.id, startingSuckerTokens - suckerTokenCosts.extraRoll);
  const firstTurn = await loadTurn(firstScore.last_turn_id);
  assertEquals([firstTurn.extra_rolls, firstTurn.mulligans, firstTurn.scratched], [1, 0, false]);
  assertEquals(firstScore.state.turnSpend, undefined);

  const mulligan = (await invokeGameAction(alice, { gameId: game.id, type: 'mulligan' })).game as GameRow;
  // The replay carries what the mulliganed turn already cost.
  assertEquals(mulligan.state.turnSpend, { extraRolls: 1, mulligans: 1 });
  assertEquals(mulligan.status, 'active');
  assertEquals(mulligan.current_player_id, alice.id);
  assertPlayerTokens(mulligan, alice.id, startingSuckerTokens - suckerTokenCosts.extraRoll - suckerTokenCosts.mulligan);
  assertEquals((await loadTurn(firstScore.last_turn_id)).status, 'mulliganed');

  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  const secondScore = (
    await invokeGameAction(alice, {
      category: 'ones',
      gameId: game.id,
      held: falseHeld,
      type: 'score_category',
    })
  ).game as GameRow;
  assertEquals(secondScore.status, 'response_window');
  assertString(secondScore.last_turn_id);
  const secondTurn = await loadTurn(secondScore.last_turn_id);
  assertEquals([secondTurn.extra_rolls, secondTurn.mulligans], [1, 1]);

  await invokeGameAction(bob, { gameId: game.id, turnId: secondScore.last_turn_id, type: 'prepare_sucker_punch' });

  const punched = (
    await invokeGameAction(bob, {
      gameId: game.id,
      turnId: secondScore.last_turn_id,
      type: 'sucker_punch',
    })
  ).game as GameRow;
  assertEquals(punched.status, 'active');
  assertEquals(punched.current_player_id, alice.id);
  assertPlayerTokens(punched, bob.id, startingSuckerTokens - suckerTokenCosts.suckerPunch);
  assertEquals((await loadTurn(secondScore.last_turn_id)).status, 'punched');
  assertEquals(punched.state.players.find((player) => player.id === alice.id)?.scorecard.ones, null);
  // The replay of a punched turn starts with nothing bought.
  assertEquals(punched.state.turnSpend, undefined);

  await invokeGameAction(bob, { gameId: game.id, tauntId: 'sucker-punched', type: 'taunt' });

  const events = await loadTokenEvents(game.id);
  assertEquals(
    events.map((event) => [event.event_type, event.player_id, event.token_delta]),
    [
      ['mulligan', alice.id, -suckerTokenCosts.mulligan],
      ['sucker_punch', bob.id, -suckerTokenCosts.suckerPunch],
    ],
  );

  const actions = await loadActions(game.id);
  assertIncludes(
    actions.map((action) => action.action_type),
    'extra_roll',
  );
  assertIncludes(
    actions.map((action) => action.action_type),
    'mulligan',
  );
  assertIncludes(
    actions.map((action) => action.action_type),
    'sucker_punch',
  );
  const punchAction = actions.find((action) => action.action_type === 'sucker_punch');
  assertEquals(actionPayloadValue(punchAction?.payload, 'landed'), true);
  assertEquals(actionPayloadValue(punchAction?.payload, 'chanceDie'), 6);
  assertEquals(actionPayloadValue(punchAction?.payload, 'chancePercent'), 75);

  // A Sucker Deal records what was bought before it, and never rolled.
  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'extra_roll' });
  const dealt = (
    await invokeGameAction(alice, { category: 'twos', gameId: game.id, held: falseHeld, type: 'scratch_category' })
  ).game as GameRow;
  const dealtTurn = await loadTurn(dealt.last_turn_id);
  assertEquals(
    [dealtTurn.extra_rolls, dealtTurn.mulligans, dealtTurn.roll_count, dealtTurn.score, dealtTurn.scratched],
    [1, 0, 0, 0, true],
  );
  assertEquals(dealt.state.turnSpend, undefined);
});

Deno.test('turns record a Sucker Deal after rolling, and spend from before tracking as unknown', async () => {
  const [alice, bob] = await createUsers('deal-after-roll', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  // Alice rolls, then takes a Sucker Deal anyway.
  const passed = await scratchAndPass(game.id, alice, bob, 'largeStraight');
  const dealtTurn = await loadTurn(passed.last_turn_id);
  assertEquals(
    [dealtTurn.scratched, dealtTurn.roll_count, dealtTurn.score, dealtTurn.extra_rolls, dealtTurn.mulligans],
    [true, 1, 0, 0, 0],
  );

  // Bob's turn was underway when spend tracking shipped: he bought an Extra
  // Roll that left no spend record.
  await invokeGameAction(bob, { gameId: game.id, held: falseHeld, type: 'roll' });
  const underway = await loadGameRow(game.id);
  const { turnSpend: _none, ...untracked } = underway.state;
  assertNoError(
    (
      await admin
        .from('games')
        .update({ state: { ...untracked, extraRollsAvailable: 1 } })
        .eq('id', game.id)
    ).error,
  );
  const scored = (
    await invokeGameAction(bob, { category: 'chance', gameId: game.id, held: falseHeld, type: 'score_category' })
  ).game as GameRow;
  const unknownTurn = await loadTurn(scored.last_turn_id);
  assertEquals([unknownTurn.extra_rolls, unknownTurn.mulligans, unknownTurn.scratched], [null, null, false]);
});

Deno.test('a missed punch persists a two-token counterpunch, including retries and token accounting', async () => {
  const { alice, bob, game } = await createCounterpunchWindow('counterpunch-hit');
  const state = {
    ...game.state,
    players: game.state.players.map((player) => (player.id === alice.id ? { ...player, suckerTokens: 2 } : player)),
  };
  assertNoError((await admin.from('games').update({ state }).eq('id', game.id)).error);
  await invokeGameAction(alice, { gameId: game.id, turnId: game.last_turn_id, type: 'prepare_sucker_punch' });
  const action = {
    gameId: game.id,
    turnId: game.last_turn_id,
    chanceDie: 6,
    type: 'sucker_punch',
    requestId: crypto.randomUUID(),
  };
  const result = await invokeGameAction(alice, action);
  const punched = result.game as GameRow;
  assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'isCounterPunch'), true);
  assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'landed'), true);
  assertPlayerTokens(punched, alice.id, 0);
  assertEquals(punched.current_player_id, bob.id);
  assertEquals(punched.state.counterPunchPlayerId, undefined);
  assertEquals(punched.state.players[0].scorecard.ones, 5);
  assertEquals(punched.state.players[1].scorecard.chance, null);
  const retry = await invokeGameAction(alice, action);
  assertPlayerTokens(retry.game as GameRow, alice.id, 0);
  const events = await loadTokenEvents(game.id);
  assertEquals(events.filter((event) => event.player_id === alice.id).length, 1);
  assertEquals(events.find((event) => event.player_id === alice.id)?.token_delta, -2);
  const actions = await loadActions(game.id);
  assertEquals(
    actionPayloadValue(
      actions.find((item) => item.actor_id === alice.id && item.action_type === 'sucker_punch')?.payload,
      'isCounterPunch',
    ),
    true,
  );
});

for (const hits of [1, 2, 3]) {
  for (const landed of [true, false]) {
    Deno.test(
      `revenge after ${hits} hit(s) persists and is consumed once on a ${landed ? 'hit' : 'miss'}`,
      async () => {
        const [alice, bob] = await createUsers(`revenge-${hits}-${landed}`, ['Alice', 'Bob']);
        let game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
        for (let hit = 1; hit <= hits; hit++) {
          await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
          game = (await invokeGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' }))
            .game as GameRow;
          await invokeGameAction(bob, { gameId: game.id, turnId: game.last_turn_id, type: 'prepare_sucker_punch' });
          const incoming = {
            gameId: game.id,
            turnId: game.last_turn_id,
            chanceDie: 6,
            chanceProtocol: 'prepared',
            type: 'sucker_punch',
            requestId: crypto.randomUUID(),
          };
          const result = await invokeGameAction(bob, incoming);
          game = result.game as GameRow;
          assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'landed'), true);
          assertEquals(game.state.players[0].revengePunchDiscount, Math.min(2, hit));
          assertEquals(game.state.players[0].scorecard.ones, null);
          const retry = await invokeGameAction(bob, incoming);
          assertEquals((retry.game as GameRow).state, game.state);
        }
        await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
        await invokeGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' });
        await invokeGameAction(bob, { gameId: game.id, type: 'pass_response' });
        await invokeGameAction(bob, { gameId: game.id, type: 'roll' });
        game = (await invokeGameAction(bob, { gameId: game.id, category: 'chance', type: 'score_category' }))
          .game as GameRow;

        // Also pass a response and complete an ordinary turn without spending revenge.
        await invokeGameAction(alice, { gameId: game.id, type: 'pass_response' });
        await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
        await invokeGameAction(alice, { gameId: game.id, category: 'twos', type: 'score_category' });
        await invokeGameAction(bob, { gameId: game.id, type: 'roll' });
        game = (await invokeGameAction(bob, { gameId: game.id, category: 'threes', type: 'score_category' }))
          .game as GameRow;
        const cost = hits === 1 ? 2 : 1;
        game.state.players[0].suckerTokens = cost;
        assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
        game = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
        assertEquals(game.state.players[0].revengePunchDiscount, Math.min(2, hits));
        for (let attempt = 0; attempt < 2; attempt++) {
          const prepared = await invokeGameAction(alice, {
            gameId: game.id,
            turnId: game.last_turn_id,
            type: 'prepare_sucker_punch',
          });
          assertEquals((prepared.game as GameRow).state.players[0].revengePunchDiscount, Math.min(2, hits));
          assertPlayerTokens(prepared.game as GameRow, alice.id, cost);
        }
        const chanceDie = landed ? 6 : 1;
        if (!landed) {
          assertNoError(
            (
              await admin
                .from('sucker_punch_attempts')
                .update({ chance_die: 1 })
                .eq('game_id', game.id)
                .eq('actor_id', alice.id)
                .eq('turn_id', game.last_turn_id!)
            ).error,
          );
        }
        const action = {
          gameId: game.id,
          turnId: game.last_turn_id,
          chanceDie,
          chanceProtocol: 'prepared',
          type: 'sucker_punch',
          requestId: crypto.randomUUID(),
        };
        const result = await invokeGameAction(alice, action);
        const punched = result.game as GameRow;
        assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'landed'), landed);
        assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'tokenCost'), cost);
        assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'isRevengePunch'), true);
        assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'isCounterPunch'), false);
        assertPlayerTokens(punched, alice.id, 0);
        assertEquals(punched.state.players[0].revengePunchDiscount, undefined);
        assertEquals(punched.state.players[1].revengePunchDiscount, landed ? 1 : undefined);
        assertEquals(punched.state.players[0].scorecard.ones, 5);
        assertEquals(punched.state.players[1].scorecard.threes, landed ? null : 0);
        assertEquals(punched.state.counterPunchCost, landed ? undefined : 2);
        const retry = await invokeGameAction(alice, action);
        assertEquals((retry.game as GameRow).state, punched.state);
        assertEquals(retry.suckerPunchOutcome, result.suckerPunchOutcome);
        const events = (await loadTokenEvents(game.id)).filter(
          (event) => event.player_id === alice.id && event.event_type === 'sucker_punch',
        );
        assertEquals(events.length, 1);
        assertEquals(events[0].token_delta, -cost);
        const actions = (await loadActions(game.id)).filter(
          (action) => action.actor_id === alice.id && action.action_type === 'sucker_punch',
        );
        assertEquals(actions.length, 1);
        assertEquals(actionPayloadValue(actions[0].payload, 'tokenCost'), cost);
        assertEquals(actionPayloadValue(actions[0].payload, 'isRevengePunch'), true);
      },
    );
  }
}

Deno.test('consecutive misses cost 3, 2, 1, 1 and a one-token hit ends the chain', async () => {
  const window = await createCounterpunchWindow('counterpunch-chain');
  const { alice, bob } = window;
  let game = window.game;
  for (const [index, cost] of [2, 1, 1].entries()) {
    const actor = index % 2 === 0 ? alice : bob;
    const target = index % 2 === 0 ? bob : alice;
    const before = game.state.players.find((player) => player.id === actor.id)!.suckerTokens;
    const result = await missTestPunch(actor, game);
    const missed = result.game as GameRow;
    assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'tokenCost'), cost);
    assertPlayerTokens(missed, actor.id, before - cost);
    assertEquals(missed.state.counterPunchPlayerId, target.id);
    assertEquals(missed.state.counterPunchCost, 1);
    await invokeGameAction(actor, { gameId: game.id, type: 'roll' });
    game = (
      await invokeGameAction(actor, {
        gameId: game.id,
        category: ['twos', 'threes', 'fours'][index],
        type: 'score_category',
      })
    ).game as GameRow;
  }
  game.state.players[1].suckerTokens = 1;
  assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
  await invokeGameAction(bob, { gameId: game.id, turnId: game.last_turn_id, type: 'prepare_sucker_punch' });
  const action = {
    gameId: game.id,
    turnId: game.last_turn_id,
    chanceDie: 6,
    type: 'sucker_punch',
    requestId: crypto.randomUUID(),
  };
  const hit = await invokeGameAction(bob, action);
  assertEquals(actionPayloadValue(hit.suckerPunchOutcome, 'tokenCost'), 1);
  assertEquals(actionPayloadValue(hit.suckerPunchOutcome, 'landed'), true);
  assertPlayerTokens(hit.game as GameRow, bob.id, 0);
  assertEquals((hit.game as GameRow).state.counterPunchCost, undefined);
  assertPlayerTokens((await invokeGameAction(bob, action)).game as GameRow, bob.id, 0);
  const events = await loadTokenEvents(game.id);
  assertEquals(
    events.filter((event) => event.event_type === 'sucker_punch').map((event) => event.token_delta),
    [-3, -2, -1, -1, -1],
  );
});

Deno.test('revenge and counterpunch charge the lower price once without stacking discounts', async () => {
  const { alice, bob, game } = await createCounterpunchWindow('revenge-counter');
  game.state.players[0].revengePunchDiscount = 2;
  game.state.players[0].suckerTokens = 1;
  assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
  const result = await missTestPunch(alice, game);
  const missed = result.game as GameRow;
  assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'tokenCost'), 1);
  assertEquals(actionPayloadValue(result.suckerPunchOutcome, 'isRevengePunch'), true);
  assertPlayerTokens(missed, alice.id, 0);
  assertEquals(missed.state.players[0].revengePunchDiscount, undefined);
  assertEquals(missed.state.counterPunchPlayerId, bob.id);
  assertEquals(missed.state.counterPunchCost, 1);
});

Deno.test('counterpunch expires when passing, rolling, buying a roll, or scratching', async () => {
  for (const type of ['pass_response', 'roll', 'extra_roll', 'mulligan', 'scratch_category']) {
    const { alice, game } = await createCounterpunchWindow(`counterpunch-expire-${type}`);
    const result = await invokeGameAction(alice, { gameId: game.id, category: 'twos', type });
    assertEquals((result.game as GameRow).state.counterPunchPlayerId, undefined);
    assertEquals((result.game as GameRow).state.counterPunchCost, undefined);
  }
});

async function createCounterpunchWindow(prefix: string) {
  const [alice, bob] = await createUsers(prefix, ['Alice', 'Bob']);
  let game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await invokeGameAction(alice, { gameId: game.id, type: 'roll' });
  game = (await invokeGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' })).game as GameRow;
  const missed = await missTestPunch(bob, game);
  assertEquals(actionPayloadValue(missed.suckerPunchOutcome, 'landed'), false);
  assertEquals(actionPayloadValue(missed.suckerPunchOutcome, 'chanceDie'), 1);
  assertEquals(actionPayloadValue(missed.suckerPunchOutcome, 'chancePercent'), 10);
  assertPlayerTokens(missed.game as GameRow, bob.id, 7);
  const persisted = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
  assertEquals(persisted.state.counterPunchPlayerId, alice.id);
  await invokeGameAction(bob, { gameId: game.id, type: 'roll' });
  game = (await invokeGameAction(bob, { gameId: game.id, category: 'chance', type: 'score_category' })).game as GameRow;
  assertEquals(game.state.counterPunchPlayerId, alice.id);
  return { alice, bob, game };
}

async function missTestPunch(actor: TestUser, game: GameRow) {
  await invokeGameAction(actor, { gameId: game.id, turnId: game.last_turn_id, type: 'prepare_sucker_punch' });
  // Control the saved server die only in this fixture; clients cannot choose their odds.
  assertNoError(
    (
      await admin
        .from('sucker_punch_attempts')
        .update({ chance_die: 1 })
        .eq('game_id', game.id)
        .eq('actor_id', actor.id)
        .eq('turn_id', game.last_turn_id!)
    ).error,
  );
  return invokeGameAction(actor, { gameId: game.id, turnId: game.last_turn_id, chanceDie: 1, type: 'sucker_punch' });
}

Deno.test('game-action scoring zero does not award a sucker token', async () => {
  const [alice, bob] = await createUsers('zero-score-token', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const scoringState: GameState = {
    ...game.state,
    dice: [1, 2, 3, 4, 5],
    phase: 'scoring',
    rollNumber: 1,
  };

  assertNoError((await admin.from('games').update({ state: scoringState }).eq('id', game.id)).error);

  const scored = (
    await invokeGameAction(alice, {
      category: 'sixes',
      gameId: game.id,
      held: falseHeld,
      type: 'score_category',
    })
  ).game as GameRow;

  assertEquals(scored.state.players[0].scorecard.sixes, 0);
  assertPlayerTokens(scored, alice.id, startingSuckerTokens);
});

Deno.test('game-action awards extra Sucker bonuses only after scoring Sucker, never after a scratch', async () => {
  const [alice, bob] = await createUsers('extra-sucker-eligibility', ['Alice', 'Bob']);
  for (const scratched of [true, false]) {
    let game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    if (!scratched) {
      const state: GameState = { ...game.state, dice: [5, 5, 5, 5, 5], phase: 'scoring', rollNumber: 1 };
      assertNoError((await admin.from('games').update({ state }).eq('id', game.id)).error);
    }
    game = (
      await invokeGameAction(alice, {
        category: 'sucker',
        gameId: game.id,
        type: scratched ? 'scratch_category' : 'score_category',
      })
    ).game as GameRow;
    assertEquals(game.state.players[0].scorecard.sucker, scratched ? 0 : 50);
    game = (await invokeGameAction(bob, { category: 'ones', gameId: game.id, type: 'scratch_category' }))
      .game as GameRow;
    const state: GameState = { ...game.state, dice: [5, 5, 5, 5, 5], phase: 'scoring', rollNumber: 1 };
    assertNoError((await admin.from('games').update({ state }).eq('id', game.id)).error);
    game = (await invokeGameAction(alice, { category: 'fives', gameId: game.id, type: 'score_category' }))
      .game as GameRow;
    const stored = await selectSingle<GameRow>(admin.from('games').select('*').eq('id', game.id).single());
    const expectedScore = scratched ? 25 : 75;
    assertEquals(game.state.players[0].scorecard.fives, expectedScore);
    assertEquals(stored.state.players[0].scorecard.fives, expectedScore);
    assertEquals(stored.state.players[0].suckerBonusCategories, scratched ? [] : ['fives']);
    assertEquals((await loadTurn(game.last_turn_id)).score, expectedScore);
    assertPlayerTokens(stored, alice.id, startingSuckerTokens + (scratched ? 1 : 0));
  }
});

Deno.test('game-action lets a punched player replay instead of blocking', async () => {
  const [alice, bob] = await createUsers('punch-replay', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;

  await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
  const firstScore = (
    await invokeGameAction(alice, {
      category: 'sucker',
      gameId: game.id,
      held: falseHeld,
      type: 'score_category',
    })
  ).game as GameRow;
  assertEquals(firstScore.status, 'response_window');
  assertString(firstScore.last_turn_id);

  await invokeGameAction(bob, { gameId: game.id, turnId: firstScore.last_turn_id, type: 'prepare_sucker_punch' });

  const punched = (
    await invokeGameAction(bob, {
      gameId: game.id,
      turnId: firstScore.last_turn_id,
      type: 'sucker_punch',
    })
  ).game as GameRow;
  assertEquals(punched.status, 'active');
  assertEquals(punched.current_player_id, alice.id);
  assertEquals((await loadTurn(firstScore.last_turn_id)).status, 'punched');

  const replayRoll = (await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' }))
    .game as GameRow;
  assertEquals(replayRoll.status, 'active');
  assertEquals(replayRoll.current_player_id, alice.id);

  const replayScore = (
    await invokeGameAction(alice, {
      category: 'sucker',
      gameId: game.id,
      held: falseHeld,
      type: 'score_category',
    })
  ).game as GameRow;
  assertEquals(replayScore.status, 'response_window');
  assertEquals(replayScore.current_player_id, bob.id);
  assertString(replayScore.last_turn_id);
  assertEquals((await loadTurn(replayScore.last_turn_id)).status, 'submitted');

  const turns = await selectMany<TurnRow>(admin.from('turns').select('*').eq('game_id', game.id).order('turn_index'));
  assertEquals(
    turns.map((turn) => turn.status),
    ['punched', 'submitted'],
  );
});

Deno.test('Wrong Box is awarded on the move, and its backfill migration agrees', async () => {
  const [alice, bob] = await createUsers('wrong-box', ['Alice', 'Bob']);
  const gameId = ((await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow)
    .id;
  const roll = (user: TestUser) => invokeGameAction(user, { gameId, held: falseHeld, type: 'roll' });
  const score = (user: TestUser, category: ScoreCategory, type = 'score_category') =>
    invokeGameAction(user, { category, gameId, held: falseHeld, type });
  const pass = (user: TestUser) => invokeGameAction(user, { gameId, type: 'pass_response' });

  // The fixed test die rolls five 1s. Alice plays hers in Ones with the Sucker
  // box empty: Wrong Box.
  await roll(alice);
  await score(alice, 'ones');
  // Bob deals Twos away before rolling. The dice still read five 1s, but he
  // never rolled them.
  await pass(bob);
  await score(bob, 'twos', 'scratch_category');
  // Both fill the Sucker box, then play the next Sucker elsewhere.
  await pass(alice);
  await roll(alice);
  await score(alice, 'sucker');
  await pass(bob);
  await roll(bob);
  await score(bob, 'sucker');
  await pass(alice);
  await roll(alice);
  await score(alice, 'twos');
  await pass(bob);
  await roll(bob);
  await score(bob, 'ones');

  const wrongBoxPlayers = async () =>
    (
      await selectMany<{ player_id: string }>(
        admin.from('player_feats').select('player_id').eq('game_id', gameId).eq('feat_key', 'wrong_box'),
      )
    ).map((feat) => feat.player_id);
  assertEquals(JSON.stringify(await wrongBoxPlayers()), JSON.stringify([alice.id]));

  // The migration's backfill reads only turn rows; it must reach the same answer.
  assertNoError((await admin.from('player_feats').delete().eq('game_id', gameId).eq('feat_key', 'wrong_box')).error);
  await runSql(async (database) => {
    await database.queryArray(
      await Deno.readTextFile(new URL('../migrations/20261207130000_add_wrong_box_defeat.sql', import.meta.url)),
    );
  });
  assertEquals(JSON.stringify(await wrongBoxPlayers()), JSON.stringify([alice.id]));
});

Deno.test('tightening the common feats keeps only the awards the new rules give', async () => {
  const [alice, bob] = await createUsers('tighten', ['Alice', 'Bob']);
  const gameId = ((await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow)
    .id;
  const start = Date.now();
  const actions: Record<string, unknown>[] = [];
  const add = (user: TestUser, action_type: string, payload: Record<string, unknown> = {}) =>
    actions.push({
      action_type,
      actor_id: user.id,
      created_at: new Date(start + actions.length * 1000).toISOString(),
      game_id: gameId,
      payload,
    });
  const miss = { dice: [1, 2, 3, 4, 6] };
  const straight = { dice: [6, 2, 4, 3, 5] };
  const sucker = { dice: [5, 5, 5, 5, 5] };
  // Two first-roll straights and a Sucker bought with the last token for
  // Alice. Bob has one straight and, after a 2-token Mulligan, a token to
  // spare.
  for (const [user, straights, extraRolls] of [
    [alice, 2, 10],
    [bob, 1, 7],
  ] as const) {
    for (let turn = 0; turn < straights; turn += 1) {
      add(user, 'roll', straight);
      add(user, 'score_category', { category: 'largeStraight' });
    }
    if (user === bob) add(user, 'mulligan', { tokenCost: 2 });
    for (let count = 0; count < 4; count += 1) add(user, 'roll', miss);
    for (let count = 1; count <= extraRolls; count += 1) {
      add(user, 'extra_roll');
      add(user, 'roll', count === extraRolls ? sucker : miss);
    }
    add(user, 'score_category', { category: 'chance' });
  }
  // Alice robs Bob's Sucker at 30%; Bob robs hers at 45%.
  for (const [index, [puncher, target, chanceDie]] of (
    [
      [alice, bob, 3],
      [bob, alice, 4],
    ] as const
  ).entries()) {
    const turnId = crypto.randomUUID();
    assertNoError(
      (
        await admin.from('turns').insert({
          category: 'sucker',
          dice: sucker.dice,
          game_id: gameId,
          held: [false, false, false, false, false],
          id: turnId,
          player_id: target.id,
          roll_count: 1,
          score: 50,
          status: 'punched',
          turn_index: 900 + index,
        })
      ).error,
    );
    add(target, 'score_category', { category: 'sucker', turnId });
    add(puncher, 'sucker_punch', { chanceDie, landed: true, targetPlayerId: target.id, turnId });
  }
  // Inserted as SQL because the app's types leave created_at to the database.
  await runSql(async (database) => {
    await database.queryArray(
      `insert into public.turn_actions (action_type, actor_id, created_at, game_id, payload)
       select action_type, actor_id, created_at, game_id, payload
       from jsonb_to_recordset($1::jsonb)
         as action (action_type text, actor_id uuid, created_at timestamptz, game_id uuid, payload jsonb)`,
      [JSON.stringify(actions)],
    );
  });
  // Bob spent 12 and lost by 150. Alice spent 11.
  const result = (player: TestUser, opponent: TestUser, final_score: number, sucker_tokens_spent: number) => ({
    final_score,
    game_id: gameId,
    opponent_id: opponent.id,
    player_id: player.id,
    sucker_tokens_spent,
    upper_bonus_awarded: false,
    won: player === alice,
  });
  assertNoError(
    (await admin.from('game_player_results').insert([result(alice, bob, 350, 11), result(bob, alice, 200, 12)])).error,
  );

  const both = ['bought_it', 'daylight_robbery', 'four_score', 'hat_trick', 'seeing_double', 'spotless'];
  const awards = [...both, 'straight_out_the_gate', 'sucker_punched'];
  assertNoError(
    (
      await admin.from('player_feats').insert([
        ...[...awards, 'blowout', 'high_roller'].map((feat_key) => ({
          feat_key,
          game_id: gameId,
          player_id: alice.id,
        })),
        ...[...awards, 'blown_out', 'money_pit'].map((feat_key) => ({
          feat_key,
          game_id: gameId,
          player_id: bob.id,
        })),
      ])
    ).error,
  );
  await runSql(async (database) => {
    await database.queryArray(
      await Deno.readTextFile(new URL('../migrations/20261230120000_tighten_common_feats.sql', import.meta.url)),
    );
  });

  const kept = await selectMany<{ feat_key: string; player_id: string }>(
    admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId).order('feat_key'),
  );
  const keptBy = (user: TestUser) =>
    kept
      .filter((feat) => feat.player_id === user.id)
      .map((feat) => feat.feat_key)
      .join(' ');
  assertEquals(keptBy(alice), 'blowout bought_it daylight_robbery four_score straight_out_the_gate');
  assertEquals(keptBy(bob), 'blown_out four_score money_pit sucker_punched');
});

Deno.test('game-action scratches, pass responses, game completion, and stats are written end to end', async () => {
  const [alice, bob, charlie] = await createUsers('completion', ['Alice', 'Bob', 'Charlie']);
  const created = await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' });
  const gameId = (created.game as GameRow).id;
  let latestGame = created.game as GameRow;
  latestGame.state.players[0].revengePunchDiscount = 1;
  latestGame.state.players[1].revengePunchDiscount = 2;
  assertNoError((await admin.from('games').update({ state: latestGame.state }).eq('id', gameId)).error);

  for (const [index, category] of scoreCategories.entries()) {
    latestGame = await scratchAndPass(gameId, alice, bob, category);
    latestGame = await scratchAndPass(gameId, bob, alice, category);
    if (index === 5) {
      // The fixed test die rolls five 1s every turn: a Natural, a Sucker on
      // every turn so far, and back-to-back with each other. Dealing those
      // Suckers away with the Sucker box still empty is Wrong Box. These and
      // the sixth scratch are awarded the moment they happen, not when the
      // game ends.
      assertEquals(latestGame.status === 'complete', false);
      const midGameFeats = await selectMany<{ feat_key: string; player_id: string }>(
        admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId),
      );
      for (const id of [alice.id, bob.id]) {
        assertEquals(
          midGameFeats
            .filter((feat) => feat.player_id === id)
            .map((feat) => feat.feat_key)
            .sort(),
          [
            'anything_you_can_do',
            'back_to_back',
            'cant_stop',
            'five_alarm_fire',
            'four_score',
            'high_five',
            'natural',
            'on_a_roll',
            'scratch_fever',
            'six_pack',
            'sucker_spree_3',
            'sucker_spree_4',
            'sucker_spree_5',
            'sucker_spree_6',
            'three_peat',
            'wrong_box',
          ],
        );
      }
    }
  }

  assertEquals(latestGame.status, 'complete');
  assertEquals(latestGame.current_player_id, null);
  assertEquals(latestGame.winner_id, null);
  assertString(latestGame.completed_at);
  assertEquals(
    latestGame.state.players.map((player) => player.revengePunchDiscount),
    [undefined, undefined],
  );

  const turns = await selectMany<TurnRow>(admin.from('turns').select('*').eq('game_id', gameId));
  assertEquals(turns.length, scoreCategories.length * 2);
  assertEquals(
    turns.every((turn) => turn.status === 'finalized' || turn.status === 'submitted'),
    true,
  );

  const results = await selectMany<GamePlayerResultRow>(
    admin.from('game_player_results').select('*').eq('game_id', gameId),
  );
  assertEquals(results.length, 2);
  assertEquals(
    results.every((result) => result.final_score === 0),
    true,
  );
  assertEquals(
    results.every((result) => result.sucker_tokens_leftover === startingSuckerTokens + scoreCategories.length),
    true,
  );
  assertEquals(
    results.every((result) => !result.won),
    true,
  );

  const stats = await selectMany<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(stats.length, 2);
  assertEquals(
    stats.every((row) => row.games_played === 1),
    true,
  );
  assertEquals(
    stats.every((row) => row.wins === 0 && row.losses === 0),
    true,
  );

  const standings = await selectMany<Database['public']['Tables']['player_standings']['Row']>(
    admin.from('player_standings').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(standings.length, 2);
  // A tie leaves the rating at 1200 but narrows its uncertainty, so the shown rating rises from 900.
  assertEquals(
    standings.every(
      (row) =>
        Number(row.rating) === 1200 &&
        Number(row.rating_deviation) === 139.76 &&
        row.rated_games === 1 &&
        row.current_win_streak === 0,
    ),
    true,
  );
  assertEquals(
    results.every((result) => Number(result.rating_before) === 900 && Number(result.rating_after) === 920.48),
    true,
  );

  // Every category was scratched, including the game-ending move, so both earn
  // Scratch Fever. The 0-0 tie is a Dead Heat and Double Digits, and the
  // database awards Blitz because the game finished within an hour of its first roll.
  // Thirteen straight Sucker turns reach the top streak tiers, in this game and
  // across each player's games.
  const completionFeats = await selectMany<{ feat_key: string; player_id: string }>(
    admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId),
  );
  for (const featKey of [
    'scratch_fever',
    'wrong_box',
    'dead_heat',
    'double_digits',
    'blitz',
    'perfect_ten',
    'sucker_spree_10',
  ]) {
    assertEquals(
      {
        earned: [alice.id, bob.id].every((id) =>
          completionFeats.some((feat) => feat.player_id === id && feat.feat_key === featKey),
        ),
        featKey,
      },
      { earned: true, featKey },
    );
  }
  assertEquals(
    completionFeats.some((feat) => feat.feat_key === 'giant_killer' || feat.feat_key === 'banana_peel'),
    false,
  );

  const { data: board, error: boardError } = await alice.client.rpc('get_leaderboard', {
    board: 'all_time_high_score',
    max_rows: 5,
  });
  assertNoError(boardError);
  assertEquals(board?.filter((row) => row.player_id === alice.id && row.is_me).length, 1);
  assertNoError((await bob.client.from('profiles').update({ show_on_leaderboards: false }).eq('id', bob.id)).error);
  const { data: bobBoard, error: bobBoardError } = await bob.client.rpc('get_leaderboard', {
    board: 'all_time_high_score',
    max_rows: 100,
  });
  assertNoError(bobBoardError);
  assertEquals(
    bobBoard?.some((row) => row.player_id === bob.id),
    false,
  );
  const { error: unknownBoardError } = await alice.client.rpc('get_leaderboard', { board: 'nope' });
  assertEquals(Boolean(unknownBoardError), true);

  const { data: card, error: cardError } = await charlie.client.rpc('get_player_card', {
    target_profile_id: alice.id,
  });
  assertNoError(cardError);
  assertEquals(card?.[0]?.games_played, 1);
  // The card shows the rating as of now, which sinks a hair every second after the game.
  assertEquals(Math.round(Number(card?.[0]?.rating)), 920);
  assertEquals(card?.[0]?.rating_rank, null);
  const { data: aliceRankings, error: aliceRankingsError } = await charlie.client.rpc('get_player_rankings', {
    target_profile_id: alice.id,
  });
  assertNoError(aliceRankingsError);
  assertEquals(
    aliceRankings?.some((ranking) => ranking.board === 'all_time_high_score' && ranking.rank >= 1),
    true,
  );
  const { data: bobRankings, error: bobRankingsError } = await charlie.client.rpc('get_player_rankings', {
    target_profile_id: bob.id,
  });
  assertNoError(bobRankingsError);
  assertEquals(bobRankings?.length, 0);
  const { error: featsError } = await charlie.client.rpc('get_player_feats', { target_profile_id: alice.id });
  assertNoError(featsError);
  const { error: directFeatsError, data: directFeats } = await charlie.client.from('player_feats').select('*');
  assertEquals(Boolean(directFeatsError) || directFeats?.length === 0, true);

  const { data: publicStats, error: publicStatsError } = await charlie.client.rpc('get_profile_stat_rates', {
    target_profile_id: alice.id,
  });
  assertNoError(publicStatsError);
  assertEquals(publicStats?.[0]?.games_played, 1);

  const { data: publicHistory, error: publicHistoryError } = await charlie.client.rpc('get_profile_recent_games', {
    game_limit: 25,
    target_profile_id: alice.id,
  });
  assertNoError(publicHistoryError);
  assertEquals(publicHistory?.length, 1);
  assertEquals(publicHistory?.[0]?.game_id, gameId);
  assertEquals(publicHistory?.[0]?.player_name, 'Alice');
  assertEquals(publicHistory?.[0]?.opponent_name, 'Bob');
  assertEquals(
    publicHistory?.[0]?.player_scorecard,
    latestGame.state.players.find((player) => player.id === alice.id)?.scorecard,
  );
  assertEquals(
    publicHistory?.[0]?.opponent_scorecard,
    latestGame.state.players.find((player) => player.id === bob.id)?.scorecard,
  );

  const removedCompletedGame = await invokeGameAction(alice, { gameId, type: 'remove_game' });
  assertEquals(removedCompletedGame.removedGameId, gameId);

  const { data: hiddenHistory, error: hiddenHistoryError } = await charlie.client.rpc('get_profile_recent_games', {
    game_limit: 25,
    target_profile_id: alice.id,
  });
  assertNoError(hiddenHistoryError);
  assertEquals(hiddenHistory?.length, 0);

  const { data: opponentHistory, error: opponentHistoryError } = await charlie.client.rpc('get_profile_recent_games', {
    game_limit: 25,
    target_profile_id: bob.id,
  });
  assertNoError(opponentHistoryError);
  assertEquals(opponentHistory?.length, 1);
  assertEquals(opponentHistory?.[0]?.game_id, gameId);

  const actions = await loadActions(gameId);
  assertEquals(
    actions.filter((action) => action.action_type === 'scratch_category').length,
    scoreCategories.length * 2,
  );
  assertEquals(
    actions.filter((action) => action.action_type === 'pass_response').length,
    scoreCategories.length * 2 - 1,
  );
});

Deno.test('parting shots allow one last word each, and finished games open to every player', async () => {
  const [alice, bob, charlie] = await createUsers('parting-shots', ['Alice', 'Bob', 'Charlie']);
  const created = await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' });
  const gameId = (created.game as GameRow).id;
  const early = await invokeGameAction(alice, { gameId, lineId: 'scoreboard', type: 'parting_shot' }, 400);
  assertEquals(early.error, 'Parting shots wait until the game is over.');

  // Every box but Chance is filled, and Alice is up by 3.
  const startingState = (created.game as GameRow).state;
  const nearlyDone: GameState = {
    ...startingState,
    players: startingState.players.map((player) => ({
      ...player,
      scorecard: Object.fromEntries(
        scoreCategories.map((category) => [
          category,
          category === 'chance' ? null : category === 'ones' && player.id === alice.id ? 3 : 0,
        ]),
      ) as GameState['players'][number]['scorecard'],
    })),
  };
  assertNoError((await admin.from('games').update({ state: nearlyDone }).eq('id', gameId)).error);
  // Unfinished games stay private, even to their players.
  assertEquals((await alice.client.rpc('get_game_recap', { target_game_id: gameId })).error?.code, 'P0002');
  await scratchAndPass(gameId, alice, bob, 'chance');
  const finished = await scratchAndPass(gameId, bob, alice, 'chance');
  assertEquals(finished.status, 'complete');
  assertEquals(finished.winner_id, alice.id);

  type RecapPayload = {
    actions: { action_type: string; actor_id: string }[];
    game: { id: string; state: GameState };
    players: {
      display_name: string;
      feat_keys: string[];
      player_id: string;
      rating_after: number | null;
      rating_before: number | null;
    }[];
    turns: { category: string; player_id: string; score: number }[];
  };
  const { data: recapData, error: recapError } = await alice.client.rpc('get_game_recap', { target_game_id: gameId });
  assertNoError(recapError);
  const recap = recapData as unknown as RecapPayload;
  assertEquals(recap.game.id, gameId);
  assertEquals(
    recap.players.map((row) => [row.player_id, row.display_name]),
    [
      [alice.id, 'Alice'],
      [bob.id, 'Bob'],
    ],
  );
  assertEquals(
    recap.players.every((row) => row.rating_before !== null && row.rating_after !== null),
    true,
  );
  assertEquals(Number(recap.players[0].rating_after) > Number(recap.players[0].rating_before), true);
  // The fixed test die rolls five 1s on each first roll.
  assertEquals(
    recap.players.every((row) => row.feat_keys.includes('natural')),
    true,
  );
  assertEquals(
    recap.turns.map((turn) => [turn.player_id, turn.category]),
    [
      [alice.id, 'chance'],
      [bob.id, 'chance'],
    ],
  );
  // A finished game is open to any signed-in player, like the scores on the
  // boards; the leaderboard links each best score to its game.
  const outsider = await charlie.client.rpc('get_game_recap', { target_game_id: gameId });
  assertNoError(outsider.error);
  assertEquals((outsider.data as unknown as RecapPayload).game.id, gameId);
  for (const boardName of ['all_time_high_score', 'weekly_high_score'] as const) {
    const board = await alice.client.rpc('get_leaderboard', { board: boardName, max_rows: 100 });
    assertNoError(board.error);
    assertEquals(board.data?.find((row) => row.player_id === alice.id)?.game_id, gameId);
  }
  // Signed out, nothing opens.
  const signedOut = createClient<Database>(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  supabaseClients.push(signedOut);
  assertEquals((await signedOut.rpc('get_game_recap', { target_game_id: gameId })).error?.code, '42501');

  const wrongSet = await invokeGameAction(bob, { gameId, lineId: 'scoreboard', type: 'parting_shot' }, 400);
  assertEquals(wrongSet.error, 'Choose one of the available lines.');
  const freeText = await invokeGameAction(bob, { gameId, lineId: 'You stink', type: 'parting_shot' }, 400);
  assertEquals(freeText.error, 'Choose one of the available lines.');

  // Last words have no time limit, so one landing on a game finished long ago
  // must still bring it back.
  assertNoError(
    (
      await admin
        .from('games')
        .update({ completed_at: daysAgo(30) })
        .eq('id', gameId)
    ).error,
  );
  await markResultSeen(bob, gameId, (await loadGameRow(gameId)).updated_at);
  assertEquals((await loadUnseenResults(bob)).includes(gameId), false);
  // Both players often answer at once. A line that loses the commit race is
  // replayed, so neither is lost.
  await Promise.all([
    invokeGameAction(alice, { gameId, lineId: 'scoreboard', type: 'parting_shot' }),
    invokeGameAction(bob, { gameId, lineId: 'recount', type: 'parting_shot' }),
  ]);
  const said = (await loadGameRow(gameId)).state.partingShots ?? [];
  assertEquals(said.length, 2);
  assertEquals(said.find((shot) => shot.playerId === alice.id)?.lineId, 'scoreboard');
  assertEquals(said.find((shot) => shot.playerId === bob.id)?.lineId, 'recount');
  // Bob already cleared the result, so Alice's line puts the game back in his list.
  assertEquals((await loadResultSeen(gameId))[bob.id], false);
  assertEquals((await loadUnseenResults(bob)).includes(gameId), true);
  for (const [user, lineId] of [
    [alice, 'nice-try'],
    [bob, 'rematch-now'],
  ] as const) {
    const done = await invokeGameAction(user, { gameId, lineId, type: 'parting_shot' }, 400);
    assertEquals(done.error, 'You already said your piece.');
  }
  const shotActions = (await loadActions(gameId)).filter((action) => action.action_type === 'parting_shot');
  assertEquals(shotActions.length, 2);

  // Forfeits take no parting shots.
  const { partingShots: _said, ...finalState } = (await loadGameRow(gameId)).state;
  for (const [forfeit, error] of [
    [{ timedOut: { playerId: bob.id } }, 'Forfeited games get no parting shots.'],
    [{ rageQuit: { playerId: bob.id } }, 'Rage Quit games get one reply, not parting shots.'],
  ] as const) {
    assertNoError(
      (
        await admin
          .from('games')
          .update({ state: { ...finalState, ...forfeit } })
          .eq('id', gameId)
      ).error,
    );
    const rejected = await invokeGameAction(alice, { gameId, lineId: 'scoreboard', type: 'parting_shot' }, 400);
    assertEquals(rejected.error, error);
  }
});

Deno.test('a blocked player keeps their last word but cannot bring the game back', async () => {
  const [alice, bob] = await createUsers('blocked-last-word', ['Alice', 'Bob']);
  // Alice wins each game by 3, then blocks Bob.
  const finishGame = async () => {
    const created = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    const state: GameState = {
      ...created.state,
      players: created.state.players.map((player) => ({
        ...player,
        scorecard: Object.fromEntries(
          scoreCategories.map((category) => [
            category,
            category === 'chance' ? null : category === 'ones' && player.id === alice.id ? 3 : 0,
          ]),
        ) as GameState['players'][number]['scorecard'],
      })),
    };
    assertNoError((await admin.from('games').update({ state }).eq('id', created.id)).error);
    await scratchAndPass(created.id, alice, bob, 'chance');
    assertEquals((await scratchAndPass(created.id, bob, alice, 'chance')).status, 'complete');
    return created.id;
  };
  const seen = await finishGame();
  const fresh = await finishGame();
  const expired = await finishGame();
  await markResultSeen(alice, seen, (await loadGameRow(seen)).updated_at);
  // Alice never opened this one, and it left her list 7 days after it ended.
  await runSql(async (database) => {
    // Without this, a trigger resets updated_at.
    await database.queryArray('set session_replication_role = replica');
    await database.queryArray("update public.games set updated_at = now() - interval '8 days' where id = $1", [
      expired,
    ]);
  });
  assertEquals((await loadUnseenResults(alice)).includes(expired), false);
  assertNoError((await alice.client.from('player_blocks').insert({ blocked_id: bob.id, blocker_id: alice.id })).error);

  for (const gameId of [seen, fresh, expired]) {
    const sent = await invokeGameAction(bob, { gameId, lineId: 'recount', type: 'parting_shot' });
    // Nothing in the response tells Bob he is blocked.
    assertEquals(sent.notificationProfileIds, [alice.id]);
    assertEquals((await loadGameRow(gameId)).state.partingShots?.length, 1);
  }
  // Only the result that was still waiting for Alice is in her list.
  assertEquals(JSON.stringify(await loadUnseenResults(alice)), JSON.stringify([fresh]));

  // The block works one way: Alice's last word still reaches Bob.
  await markResultSeen(bob, seen, (await loadGameRow(seen)).updated_at);
  await invokeGameAction(alice, { gameId: seen, lineId: 'scoreboard', type: 'parting_shot' });
  assertEquals((await loadUnseenResults(bob)).includes(seen), true);
});

Deno.test('a blocked player keeps their Rage Quit reply but cannot bring the game back', async () => {
  const [alice, bob] = await createUsers('blocked-rage-reply', ['Alice', 'Bob']);
  const created = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  await scratchAndPass(created.id, alice, bob, 'ones');
  await scratchAndPass(created.id, bob, alice, 'ones');
  const quit = (await invokeGameAction(alice, { gameId: created.id, type: 'rage_quit' })).game as GameRow;
  await markResultSeen(alice, created.id, quit.updated_at);
  assertNoError((await alice.client.from('player_blocks').insert({ blocked_id: bob.id, blocker_id: alice.id })).error);

  const replied = await invokeGameAction(bob, { gameId: created.id, replyId: 'bye-sucker', type: 'rage_quit_reply' });
  // Nothing in the response tells Bob he is blocked.
  assertEquals(replied.notificationProfileIds, [alice.id]);
  assertEquals((await loadGameRow(created.id)).state.rageQuit, { playerId: alice.id, replyId: 'bye-sucker' });
  assertEquals((await loadUnseenResults(alice)).includes(created.id), false);
});

Deno.test("Sucker Spree counts Sucker turns in a row across all of a player's games", async () => {
  const [alice, bob] = await createUsers('sucker-spree', ['Alice', 'Bob']);
  const first = ((await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow)
    .id;
  const second = ((await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow)
    .id;

  // The fixed test die rolls a Sucker on every turn that rolls.
  await scratchAndPass(first, alice, bob, 'ones');
  await scratchAndPass(first, bob, alice, 'ones');
  await scratchAndPass(first, alice, bob, 'twos');
  await scratchAndPass(first, bob, alice, 'twos');
  // Each player's third Sucker turn in a row lands in the other game.
  await scratchAndPass(second, alice, bob, 'ones');
  await scratchAndPass(second, bob, alice, 'ones');
  // A Sucker Deal without rolling breaks Alice's streak; Bob's fourth goes on.
  await invokeGameAction(alice, { category: 'threes', gameId: first, type: 'scratch_category' });
  await invokeGameAction(bob, { gameId: first, type: 'pass_response' });
  await scratchAndPass(first, bob, alice, 'threes');
  await scratchAndPass(second, alice, bob, 'twos');

  const spreeFeats = await selectMany<{ feat_key: string; game_id: string; player_id: string }>(
    admin
      .from('player_feats')
      .select('feat_key, game_id, player_id')
      .in('game_id', [first, second])
      .like('feat_key', 'sucker_spree_%'),
  );
  const earned = (player: TestUser) =>
    spreeFeats
      .filter((feat) => feat.player_id === player.id)
      .map((feat) => `${feat.game_id === first ? 'first' : 'second'}:${feat.feat_key}`)
      .sort()
      .join(', ');
  assertEquals(earned(alice), 'second:sucker_spree_3');
  assertEquals(earned(bob), 'first:sucker_spree_4, second:sucker_spree_3');

  const turns = await selectMany<TurnRow>(
    admin.from('turns').select('*').eq('game_id', first).eq('player_id', alice.id).order('turn_index'),
  );
  assertEquals(
    turns.map((turn) => turn.rolled_sucker),
    [true, true, false],
  );
});

Deno.test('game-action creates one rematch, and whoever did not ask for it goes first', async () => {
  const [alice, bob] = await createUsers('rematch', ['Alice', 'Bob']);
  const created = await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' });
  const originalGameId = (created.game as GameRow).id;
  let completedGame = created.game as GameRow;

  for (const category of scoreCategories) {
    completedGame = await scratchAndPass(originalGameId, alice, bob, category);
    completedGame = await scratchAndPass(originalGameId, bob, alice, category);
  }

  assertEquals(completedGame.status, 'complete');

  const [aliceRematchResult, bobRematchResult] = await Promise.all([
    invokeGameAction(alice, { gameId: originalGameId, type: 'rematch_game' }),
    invokeGameAction(bob, { gameId: originalGameId, type: 'rematch_game' }),
  ]);
  const aliceRematch = aliceRematchResult.game as GameRow;
  const bobRematch = bobRematchResult.game as GameRow;

  assertEquals(aliceRematch.id, bobRematch.id);
  assertEquals(aliceRematch.rematch_of_game_id, originalGameId);
  const [requester, challenged] = aliceRematch.created_by === alice.id ? [alice, bob] : [bob, alice];
  assertEquals(aliceRematch.current_player_id, challenged.id);
  assertEquals(
    aliceRematch.state.players.map((player) => player.id),
    [challenged.id, requester.id],
  );

  const rematchGames = await selectMany<GameRow>(
    admin.from('games').select('*').eq('rematch_of_game_id', originalGameId),
  );
  assertEquals(rematchGames.length, 1);

  const rematchPlayers = await selectMany<{ player_id: string; seat_index: number }>(
    admin.from('game_players').select('player_id, seat_index').eq('game_id', aliceRematch.id).order('seat_index'),
  );
  assertEquals(
    rematchPlayers.map((player) => player.player_id),
    [challenged.id, requester.id],
  );

  const rematchActions = await loadActions(aliceRematch.id);
  assertEquals(
    rematchActions.map((action) => action.action_type),
    ['rematch_game'],
  );

  let completedRematch = aliceRematch;
  for (const category of scoreCategories) {
    completedRematch = await scratchAndPass(aliceRematch.id, challenged, requester, category);
    completedRematch = await scratchAndPass(aliceRematch.id, requester, challenged, category);
  }
  assertEquals(completedRematch.status, 'complete');

  const stats = await selectMany<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(stats.length, 2);
  assertEquals(
    stats.every((row) => row.games_played === 2),
    true,
  );
  assertEquals(
    stats.every((row) => row.wins === 0 && row.losses === 0),
    true,
  );

  // The same player asking again still lets the other go first.
  const secondRematch = (await invokeGameAction(requester, { gameId: aliceRematch.id, type: 'rematch_game' }))
    .game as GameRow;
  assertEquals(secondRematch.current_player_id, challenged.id);
  assertEquals(
    secondRematch.state.players.map((player) => player.id),
    [challenged.id, requester.id],
  );
});

Deno.test('rage quit forfeits to the opponent, publicly salts the quitter, and stays out of averages', async () => {
  const [alice, bob, charlie] = await createUsers('rage-quit', ['Alice', 'Bob', 'Charlie']);
  // Two earlier played-out games: 30 points total, high 20, one section bonus each.
  for (const [player, opponent] of [
    [alice, bob],
    [bob, alice],
  ]) {
    assertNoError(
      (
        await admin.from('head_to_head_stats').insert({
          average_score: 15,
          games_played: 2,
          highest_score: 20,
          losses: 1,
          opponent_id: opponent.id,
          player_id: player.id,
          total_score: 30,
          upper_bonus_games: 1,
          wins: 1,
        })
      ).error,
    );
  }

  const created = await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' });
  const gameId = (created.game as GameRow).id;
  const startingState = (created.game as GameRow).state;
  // Bob is ahead with a counterpunch and revenge in hand, and it is Alice's turn.
  const leadingState: GameState = {
    ...startingState,
    counterPunchCost: 1,
    counterPunchPlayerId: bob.id,
    players: startingState.players.map((player) =>
      player.id === bob.id
        ? { ...player, revengePunchDiscount: 2, scorecard: { ...player.scorecard, chance: 30 } }
        : player,
    ),
  };
  assertNoError((await admin.from('games').update({ state: leadingState }).eq('id', gameId)).error);

  const outsider = await invokeGameAction(charlie, { gameId, type: 'rage_quit' }, 400);
  assertEquals(outsider.error, 'You are not a player in this game.');
  // Nobody has joined an open invite yet, so it is removed, not rage quit.
  const openInvite = (await invokeGameAction(alice, { type: 'create_invite' })).game as GameRow;
  const inviteQuit = await invokeGameAction(alice, { gameId: openInvite.id, type: 'rage_quit' }, 400);
  assertEquals(inviteQuit.error, 'Remove the invite instead. Nobody has joined yet.');
  // An unfinished game has no result to see yet.
  const later = new Date(Date.now() + 60_000).toISOString();
  await markResultSeen(bob, gameId, later);
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: false });

  const quit = (await invokeGameAction(bob, { gameId, type: 'rage_quit' })).game as GameRow;
  assertEquals(quit.status, 'complete');
  assertEquals(quit.winner_id, alice.id);
  assertEquals(quit.current_player_id, null);
  assertString(quit.completed_at);
  assertEquals(quit.state.phase, 'complete');
  assertEquals(quit.state.rageQuit, { playerId: bob.id });
  assertEquals(quit.state.counterPunchPlayerId, undefined);
  assertEquals(
    quit.state.players.map((player) => player.revengePunchDiscount),
    [undefined, undefined],
  );
  assertPlayerTokens(quit, bob.id, startingSuckerTokens);

  // Each player clears only their own result.
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: false });
  assertEquals(await loadUnseenResults(alice), [gameId]);
  await markResultSeen(bob, gameId, quit.updated_at);
  await markResultSeen(charlie, gameId, later);
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: true });
  assertEquals(await loadUnseenResults(bob), []);

  const again = await invokeGameAction(alice, { gameId, type: 'rage_quit' }, 400);
  assertEquals(again.error, 'This game is already over.');
  const lateRoll = await invokeGameAction(alice, { gameId, held: falseHeld, type: 'roll' }, 400);
  assertString(lateRoll.error);

  // Anyone signed in can see the salt. Nobody can write or erase it.
  const publicQuits = await charlie.client.from('rage_quits').select('game_id, player_id').eq('player_id', bob.id);
  assertNoError(publicQuits.error);
  assertEquals(publicQuits.data, [{ game_id: gameId, player_id: bob.id }]);
  const forged = await charlie.client.from('rage_quits').insert({ game_id: gameId, player_id: alice.id });
  assertEquals(Boolean(forged.error), true);
  await bob.client.from('rage_quits').delete().eq('game_id', gameId);
  const kept = await selectMany<{ game_id: string }>(admin.from('rage_quits').select('game_id').eq('game_id', gameId));
  assertEquals(kept.length, 1);

  const results = await selectMany<GamePlayerResultRow>(
    admin.from('game_player_results').select('*').eq('game_id', gameId),
  );
  assertEquals(results.find((result) => result.player_id === alice.id)?.won, true);
  assertEquals(results.find((result) => result.player_id === bob.id)?.won, false);

  // A forfeit still moves ratings and streaks, but never posts scores. The only
  // feats are the quitter's rage-quit defeats.
  assertEquals(Number(results.find((result) => result.player_id === alice.id)?.rating_after), 971.24);
  assertEquals(Number(results.find((result) => result.player_id === bob.id)?.rating_after), 869.72);
  const quitStandings = await selectMany<Database['public']['Tables']['player_standings']['Row']>(
    admin.from('player_standings').select('*').in('player_id', [alice.id, bob.id]),
  );
  assertEquals(quitStandings.find((row) => row.player_id === alice.id)?.current_win_streak, 1);
  assertEquals(quitStandings.find((row) => row.player_id === bob.id)?.current_win_streak, 0);
  const quitFeats = await selectMany<{ feat_key: string; player_id: string }>(
    admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId),
  );
  // Bob quit leading, with every token, before finishing a turn: his first quit.
  assertEquals(
    quitFeats
      .filter((feat) => feat.player_id === bob.id)
      .map((feat) => feat.feat_key)
      .sort(),
    ['big_bang', 'cold_feet', 'crybaby', 'flipped_a_winner'],
  );
  assertEquals(
    quitFeats.some((feat) => feat.player_id === alice.id),
    false,
  );
  for (const board of ['all_time_high_score', 'weekly_high_score'] as const) {
    const { data: quitBoard, error: quitBoardError } = await bob.client.rpc('get_leaderboard', {
      board,
      max_rows: 100,
    });
    assertNoError(quitBoardError);
    assertEquals(
      quitBoard?.some((row) => row.player_id === bob.id),
      false,
    );
  }

  const stats = await selectMany<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
  );
  const aliceStats = stats.find((row) => row.player_id === alice.id);
  const bobStats = stats.find((row) => row.player_id === bob.id);
  assertEquals([aliceStats?.games_played, aliceStats?.wins, aliceStats?.losses, aliceStats?.rage_quits], [3, 2, 1, 0]);
  assertEquals([bobStats?.games_played, bobStats?.wins, bobStats?.losses, bobStats?.rage_quits], [3, 1, 2, 1]);
  // Bob's 30-point partial game is not a new high, and no average moves.
  assertEquals([bobStats?.highest_score, bobStats?.total_score, Number(bobStats?.average_score)], [20, 30, 15]);
  assertEquals([bobStats?.rage_quit_games, aliceStats?.rage_quit_games], [1, 1]);

  const { data: bobProfile, error: bobProfileError } = await charlie.client.rpc('get_profile_stat_rates', {
    target_profile_id: bob.id,
  });
  assertNoError(bobProfileError);
  assertEquals(bobProfile?.[0]?.games_played, 3);
  assertEquals(bobProfile?.[0]?.rage_quits, 1);
  assertEquals(Number(bobProfile?.[0]?.average_score), 15);
  assertEquals(Number(bobProfile?.[0]?.upper_bonus_pct), 50);

  const matchup = await alice.client
    .from('head_to_head_stat_rates')
    .select('rage_quits, upper_bonus_pct')
    .eq('player_id', bob.id)
    .eq('opponent_id', alice.id);
  assertNoError(matchup.error);
  assertEquals(matchup.data?.[0]?.rage_quits, 1);
  assertEquals(Number(matchup.data?.[0]?.upper_bonus_pct), 50);

  const { data: history, error: historyError } = await charlie.client.rpc('get_profile_recent_games', {
    game_limit: 25,
    target_profile_id: bob.id,
  });
  assertNoError(historyError);
  assertEquals([history?.[0]?.rage_quitter_id, history?.[0]?.winner_id], [bob.id, alice.id]);

  // The winner gets exactly one canned reply. The quitter gets none.
  const quitterReply = await invokeGameAction(bob, { gameId, replyId: 'bye-sucker', type: 'rage_quit_reply' }, 400);
  assertEquals(quitterReply.error, 'Quitters do not get the last word.');
  const freeReply = await invokeGameAction(alice, { gameId, replyId: 'lol', type: 'rage_quit_reply' }, 400);
  assertEquals(freeReply.error, 'Choose one of the available replies.');
  const replied = (await invokeGameAction(alice, { gameId, replyId: 'need-tissue', type: 'rage_quit_reply' }))
    .game as GameRow;
  assertEquals(replied.state.rageQuit, { playerId: bob.id, replyId: 'need-tissue' });
  // The insult puts the game back in front of the quitter. Marking the version
  // from before the insult does not count as seeing it.
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: false });
  assertEquals(await loadUnseenResults(bob), [gameId]);
  await markResultSeen(bob, gameId, quit.updated_at);
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: false });
  await markResultSeen(bob, gameId, replied.updated_at);
  assertEquals(await loadResultSeen(gameId), { [alice.id]: false, [bob.id]: true });
  const secondReply = await invokeGameAction(alice, { gameId, replyId: 'bye-sucker', type: 'rage_quit_reply' }, 400);
  assertEquals(secondReply.error, 'You already said your piece.');

  const actions = await loadActions(gameId);
  const rageQuitAction = actions.find((action) => action.action_type === 'rage_quit');
  assertEquals(rageQuitAction?.actor_id, bob.id);
  assertEquals(actions.filter((action) => action.action_type === 'rage_quit_reply').length, 1);

  // A rematch plays out normally, and its average divides by played-out games only.
  const rematch = (await invokeGameAction(bob, { gameId, type: 'rematch_game' })).game as GameRow;
  const first = rematch.current_player_id === alice.id ? alice : bob;
  const second = first === alice ? bob : alice;
  let finished = rematch;
  for (const category of scoreCategories) {
    finished = await scratchAndPass(rematch.id, first, second, category);
    finished = await scratchAndPass(rematch.id, second, first, category);
  }
  assertEquals(finished.status, 'complete');
  // Only a rage quit can be answered with an insult.
  const normalReply = await invokeGameAction(
    alice,
    { gameId: rematch.id, replyId: 'crybaby', type: 'rage_quit_reply' },
    400,
  );
  assertEquals(normalReply.error, 'Nobody rage quit this game.');
  const finalStats = await selectSingle<HeadToHeadStatsRow>(
    admin.from('head_to_head_stats').select('*').eq('player_id', bob.id).eq('opponent_id', alice.id).single(),
  );
  assertEquals(finalStats.games_played, 4);
  assertEquals(Number(finalStats.average_score), 10);
});

Deno.test(
  'a turn left for 30 days forfeits, even when hidden, and counts like a rage quit without being one',
  async () => {
    const [alice, bob, charlie] = await createUsers('turn-timeout', ['Alice', 'Bob', 'Charlie']);
    // Two earlier played-out games: 30 points total, high 20, one section bonus each.
    for (const [player, opponent] of [
      [alice, bob],
      [bob, alice],
    ]) {
      assertNoError(
        (
          await admin.from('head_to_head_stats').insert({
            average_score: 15,
            games_played: 2,
            highest_score: 20,
            losses: 1,
            opponent_id: opponent.id,
            player_id: player.id,
            total_score: 30,
            upper_bonus_games: 1,
            wins: 1,
          })
        ).error,
      );
    }
    const created = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    const gameId = created.id;
    assertEquals(created.current_player_id, alice.id);
    // Alice leads, so only the forfeit can make Bob the winner.
    const leadingState: GameState = {
      ...created.state,
      players: created.state.players.map((player) =>
        player.id === alice.id ? { ...player, scorecard: { ...player.scorecard, chance: 30 } } : player,
      ),
    };
    assertNoError((await admin.from('games').update({ state: leadingState }).eq('id', gameId)).error);

    // Rolling mid-turn does not restart the clock.
    const startedAt = (await loadGameRow(gameId)).turn_started_at;
    const rolled = (await invokeGameAction(alice, { gameId, held: falseHeld, type: 'roll' })).game as GameRow;
    assertEquals(rolled.turn_started_at, startedAt);

    // Hiding the game does not stop the clock either.
    await invokeGameAction(alice, { gameId, type: 'remove_game' });
    await setTurnStartedAt(gameId, daysAgo(29.9));
    assertEquals((await runInactivitySweep()).forfeited.includes(gameId), false);

    assertEquals((await runInactivitySweep('wrong-secret', 401)).error, 'Unauthorized');
    assertEquals((await runInactivitySweep(null, 401)).error, 'Unauthorized');
    // A player cannot send the server's action.
    const forgedTimeout = await invokeGameAction(bob, { gameId, type: 'turn_timeout' }, 400);
    assertEquals(forgedTimeout.error, 'Invalid multiplayer action.');

    // Feats earned before the timeout stand; the forfeit adds none.
    const featsBeforeTimeout = await loadGameFeats(gameId);
    await setTurnStartedAt(gameId, daysAgo(30.01));
    const sweep = await runInactivitySweep();
    assertEquals(sweep.forfeited.includes(gameId), true);
    assertEquals((await runInactivitySweep()).forfeited.includes(gameId), false);

    const ended = await loadGameRow(gameId);
    assertEquals(ended.status, 'complete');
    assertEquals(ended.winner_id, bob.id);
    assertEquals(ended.current_player_id, null);
    assertString(ended.completed_at);
    assertEquals(ended.state.timedOut, { playerId: alice.id });
    assertEquals(ended.state.rageQuit, undefined);
    const players = await selectMany<{ hidden_at: string | null; player_id: string }>(
      admin.from('game_players').select('hidden_at, player_id').eq('game_id', gameId),
    );
    assertString(players.find((player) => player.player_id === alice.id)?.hidden_at);

    const timeouts = await selectMany<{ player_id: string }>(
      admin.from('timeout_forfeits').select('player_id').eq('game_id', gameId),
    );
    assertEquals(timeouts, [{ player_id: alice.id }]);
    // No salt, and players cannot read or write the record directly.
    const quits = await selectMany<{ game_id: string }>(
      admin.from('rage_quits').select('game_id').eq('game_id', gameId),
    );
    assertEquals(quits.length, 0);
    const forged = await charlie.client.from('timeout_forfeits').insert({ game_id: gameId, player_id: bob.id });
    assertEquals(Boolean(forged.error), true);
    const actions = await loadActions(gameId);
    assertEquals(
      actions.filter((action) => action.action_type === 'turn_timeout').map((action) => action.actor_id),
      [alice.id],
    );

    const results = await selectMany<GamePlayerResultRow>(
      admin.from('game_player_results').select('*').eq('game_id', gameId),
    );
    assertEquals(results.find((result) => result.player_id === bob.id)?.won, true);
    assertEquals(results.find((result) => result.player_id === alice.id)?.won, false);
    // Ratings and streaks move; no game feats are awarded.
    assertString(String(results.find((result) => result.player_id === alice.id)?.rating_after ?? ''));
    const standings = await selectMany<Database['public']['Tables']['player_standings']['Row']>(
      admin.from('player_standings').select('*').in('player_id', [alice.id, bob.id]),
    );
    assertEquals(standings.find((row) => row.player_id === bob.id)?.current_win_streak, 1);
    assertEquals(standings.find((row) => row.player_id === alice.id)?.current_loss_streak, 1);
    assertEquals(await loadGameFeats(gameId), featsBeforeTimeout);

    const stats = await selectMany<HeadToHeadStatsRow>(
      admin.from('head_to_head_stats').select('*').in('player_id', [alice.id, bob.id]),
    );
    const aliceStats = stats.find((row) => row.player_id === alice.id);
    const bobStats = stats.find((row) => row.player_id === bob.id);
    assertEquals([aliceStats?.games_played, aliceStats?.wins, aliceStats?.losses], [3, 1, 2]);
    assertEquals([bobStats?.games_played, bobStats?.wins, bobStats?.losses], [3, 2, 1]);
    assertEquals([aliceStats?.rage_quits, bobStats?.rage_quits], [0, 0]);
    assertEquals([aliceStats?.rage_quit_games, bobStats?.rage_quit_games], [1, 1]);
    // Alice's 30-point partial game is not a new high, and no average moves.
    assertEquals([aliceStats?.highest_score, aliceStats?.total_score, Number(aliceStats?.average_score)], [20, 30, 15]);
    const { data: aliceProfile, error: aliceProfileError } = await charlie.client.rpc('get_profile_stat_rates', {
      target_profile_id: alice.id,
    });
    assertNoError(aliceProfileError);
    assertEquals(aliceProfile?.[0]?.rage_quits, 0);
    assertEquals(Number(aliceProfile?.[0]?.average_score), 15);
    assertEquals(Number(aliceProfile?.[0]?.upper_bonus_pct), 50);

    const { data: history, error: historyError } = await charlie.client.rpc('get_profile_recent_games', {
      game_limit: 25,
      target_profile_id: bob.id,
    });
    assertNoError(historyError);
    const historyGame = history?.find((row) => row.game_id === gameId);
    assertEquals(
      [historyGame?.timed_out_player_id, historyGame?.rage_quitter_id, historyGame?.winner_id],
      [alice.id, null, bob.id],
    );
    const insult = await invokeGameAction(bob, { gameId, replyId: 'bye-sucker', type: 'rage_quit_reply' }, 400);
    assertEquals(insult.error, 'Nobody rage quit this game.');
  },
);

Deno.test('forfeit warnings go out once each, and passing the turn restarts the clock', async () => {
  const [alice, bob] = await createUsers('turn-timeout-warnings', ['Alice', 'Bob']);
  const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
  const warnedHere = (sweep: InactivitySweep) => sweep.warned.filter((warning) => warning.gameId === game.id);

  await setTurnStartedAt(game.id, daysAgo(22.9));
  assertEquals(warnedHere(await runInactivitySweep()), []);

  await setTurnStartedAt(game.id, daysAgo(23.1));
  assertEquals(warnedHere(await runInactivitySweep()), [{ daysLeft: 7, gameId: game.id }]);
  assertEquals(warnedHere(await runInactivitySweep()), []);

  // A turn first seen with under a day left gets only the urgent warning.
  await setTurnStartedAt(game.id, daysAgo(29.1));
  assertEquals(warnedHere(await runInactivitySweep()), [{ daysLeft: 1, gameId: game.id }]);
  assertEquals(warnedHere(await runInactivitySweep()), []);
  const sent = await selectMany<{ days_left: number }>(
    admin.from('turn_timeout_warnings').select('days_left').eq('game_id', game.id).order('sent_at'),
  );
  assertEquals(
    sent.map((warning) => warning.days_left),
    [7, 1],
  );

  // Alice's turn passes to Bob, whose clock starts now: no warning, no forfeit.
  const passed = await scratchAndPass(game.id, alice, bob, 'ones');
  assertEquals(passed.current_player_id, bob.id);
  const elapsedMs = Date.now() - new Date(passed.turn_started_at).getTime();
  assertEquals(elapsedMs >= 0 && elapsedMs < 60_000, true);
  const sweep = await runInactivitySweep();
  assertEquals(sweep.forfeited.includes(game.id), false);
  assertEquals(warnedHere(sweep), []);
  assertEquals((await loadGameRow(game.id)).status, 'active');
});

Deno.test('a move racing the forfeit sweep and the forfeit never both commit', async () => {
  for (let round = 0; round < 3; round += 1) {
    const [alice, bob] = await createUsers(`turn-timeout-race-${round}`, ['Alice', 'Bob']);
    const game = (await invokeGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game as GameRow;
    await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });
    await setTurnStartedAt(game.id, daysAgo(31));

    const [move, sweep] = await Promise.all([
      fetchJsonWithRetry(
        functionUrl,
        {
          body: JSON.stringify({
            category: 'ones',
            gameId: game.id,
            held: falseHeld,
            requestId: crypto.randomUUID(),
            type: 'scratch_category',
          }),
          headers: {
            apikey: anonKey,
            Authorization: `Bearer ${alice.session.access_token}`,
            'Content-Type': 'application/json',
          },
          method: 'POST',
        },
        200,
      ),
      runInactivitySweep(),
    ]);
    const moved = move.status === 200;
    const forfeited = sweep.forfeited.includes(game.id);
    assertEquals(moved !== forfeited, true);

    const final = await loadGameRow(game.id);
    const scratches = (await loadActions(game.id)).filter((action) => action.action_type === 'scratch_category');
    const timeouts = await selectMany<{ game_id: string }>(
      admin.from('timeout_forfeits').select('game_id').eq('game_id', game.id),
    );
    if (moved) {
      assertEquals(
        [final.status, final.current_player_id, scratches.length, timeouts.length],
        ['response_window', bob.id, 1, 0],
      );
    } else {
      assertEquals([final.status, final.winner_id, scratches.length, timeouts.length], ['complete', bob.id, 0, 1]);
    }
  }
});

Deno.test({
  name: 'game broadcasts reach only the game’s players',
  // Realtime sockets stay open until the cleanup test closes every client.
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const [alice, bob, charlie] = await createUsers('broadcasts', ['Alice', 'Bob', 'Charlie']);
    const invite = await invokeGameAction(alice, { type: 'create_invite' });
    const accepted = await invokeGameAction(bob, { inviteCode: invite.inviteCode, type: 'accept_invite' });
    const game = accepted.game as GameRow;
    assertEquals(game.current_player_id, alice.id);

    const aliceGame = await joinBroadcastTopic(alice, `game:${game.id}`);
    const bobList = await joinBroadcastTopic(bob, `player:${bob.id}`);
    assertEquals(aliceGame.status, 'SUBSCRIBED');
    assertEquals(bobList.status, 'SUBSCRIBED');
    assertEquals((await joinBroadcastTopic(charlie, `game:${game.id}`)).status, 'CHANNEL_ERROR');
    assertEquals((await joinBroadcastTopic(charlie, `player:${bob.id}`)).status, 'CHANNEL_ERROR');

    await invokeGameAction(alice, { gameId: game.id, held: falseHeld, type: 'roll' });

    const gameEvent = await waitForBroadcast(aliceGame.events, (event) => event.event === 'game');
    const broadcastGame = gameEvent.payload.game as GameRow;
    assertEquals(broadcastGame.id, game.id);
    assertEquals(broadcastGame.state.rollNumber, 1);
    const actionEvent = await waitForBroadcast(aliceGame.events, (event) => event.event === 'action');
    assertEquals((actionEvent.payload.action as { action_type: string }).action_type, 'roll');

    await invokeGameAction(alice, { category: 'ones', gameId: game.id, held: falseHeld, type: 'scratch_category' });
    const listEvent = await waitForBroadcast(bobList.events, (event) => event.event === 'games_changed');
    assertEquals(listEvent.payload.game_id, game.id);
    // A roll doesn't change anything a game list shows, so only the finished
    // turn reached Bob's list.
    assertEquals(bobList.events.filter((event) => event.event === 'games_changed').length, 1);
  },
});

type BroadcastEvent = { event: string; payload: Record<string, unknown> };

async function joinBroadcastTopic(user: TestUser, topic: string) {
  const events: BroadcastEvent[] = [];
  await user.client.realtime.setAuth(user.session.access_token);
  const channel = user.client
    .channel(topic, { config: { private: true } })
    .on('broadcast', { event: '*' }, (message) => events.push({ event: message.event, payload: message.payload }));
  const status = await new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve('TIMED_OUT'), 10_000);
    channel.subscribe((nextStatus) => {
      if (nextStatus === 'CLOSED') return;
      clearTimeout(timer);
      resolve(nextStatus);
    });
  });
  return { events, status };
}

async function waitForBroadcast(events: BroadcastEvent[], matches: (event: BroadcastEvent) => boolean) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const event = events.find(matches);
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No matching broadcast among: ${events.map((event) => event.event).join(', ') || 'none'}`);
}

Deno.test({
  name: 'cleanup Supabase clients',
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    await Promise.all(supabaseClients.map((client) => client.removeAllChannels()));
    supabaseClients.forEach((client) => {
      client.realtime.disconnect();
      client.auth.stopAutoRefresh();
    });
  },
});

type InactivitySweep = { error?: string; forfeited: string[]; warned: Array<{ daysLeft: number; gameId: string }> };

async function runInactivitySweep(secret: string | null = sweepSecret, expectedStatus = 200) {
  const { body, status } = await fetchJsonWithRetry(
    functionUrl,
    {
      body: JSON.stringify({ type: 'expire_inactive_games' }),
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        ...(secret === null ? {} : { 'x-inactivity-sweep-secret': secret }),
      },
      method: 'POST',
    },
    expectedStatus,
  );
  if (status !== expectedStatus) {
    throw new Error(`Expected inactivity sweep ${expectedStatus}, received ${status}: ${JSON.stringify(body)}`);
  }
  return body as unknown as InactivitySweep;
}

async function loadGameFeats(gameId: string) {
  const feats = await selectMany<{ feat_key: string; player_id: string }>(
    admin.from('player_feats').select('feat_key, player_id').eq('game_id', gameId),
  );
  return feats.map((feat) => `${feat.player_id}:${feat.feat_key}`).sort();
}

async function setTurnStartedAt(gameId: string, turnStartedAt: string) {
  assertNoError((await admin.from('games').update({ turn_started_at: turnStartedAt }).eq('id', gameId)).error);
}

async function loadGameRow(gameId: string) {
  return await selectSingle<GameRow>(admin.from('games').select('*').eq('id', gameId).single());
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1_000).toISOString();
}

async function scratchAndPass(gameId: string, actor: TestUser, responder: TestUser, category: ScoreCategory) {
  await invokeGameAction(actor, { gameId, held: falseHeld, type: 'roll' });
  const scratched = (
    await invokeGameAction(actor, {
      category,
      gameId,
      held: falseHeld,
      type: 'scratch_category',
    })
  ).game as GameRow;
  const player = scratched.state.players.find((candidate) => candidate.id === actor.id);
  assertEquals(player?.scorecard[category], 0);

  if (scratched.status === 'complete') {
    return scratched;
  }

  assertEquals(scratched.status, 'response_window');
  assertEquals(scratched.current_player_id, responder.id);
  return (await invokeGameAction(responder, { gameId, type: 'pass_response' })).game as GameRow;
}

async function createUsers(prefix: string, displayNames: string[]) {
  const unique = `${prefix}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const users: TestUser[] = [];

  for (const displayName of displayNames) {
    const email = `${unique}-${slugify(displayName)}@example.test`;
    const password = 'Password1!';
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      password,
      user_metadata: { display_name: displayName },
    });
    assertNoError(createError);
    if (!created.user) {
      throw new Error(`Unable to create ${displayName}.`);
    }

    await upsertProfile(created.user.id, displayName);

    const client = createClient<Database>(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    supabaseClients.push(client);
    const { data: signedIn, error: signInError } = await client.auth.signInWithPassword({ email, password });
    assertNoError(signInError);
    if (!signedIn.session) {
      throw new Error(`Unable to sign in ${displayName}.`);
    }

    users.push({
      client,
      email,
      id: created.user.id,
      session: signedIn.session,
    });
  }

  return users;
}

async function upsertProfile(id: string, displayName: string) {
  const { error } = await admin.from('profiles').upsert({
    display_name: displayName,
    id,
    username: `${slugify(displayName)}_${id.slice(0, 8)}`,
  });
  assertNoError(error);
}

async function invokeWithoutAuth(body: Record<string, unknown>) {
  const requestBody = { requestId: crypto.randomUUID(), ...body };
  const {
    body: payload,
    serverTiming,
    status,
  } = await fetchJsonWithRetry(
    functionUrl,
    {
      body: JSON.stringify(requestBody),
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
    401,
  );
  return { body: payload, status };
}

async function invokeGameAction(
  user: TestUser,
  body: Record<string, unknown>,
  expectedStatus = 200,
  includeRequestId = true,
) {
  const requestBody = includeRequestId ? { requestId: crypto.randomUUID(), ...body } : body;
  const {
    body: payload,
    serverTiming,
    status,
  } = await fetchJsonWithRetry(
    functionUrl,
    {
      body: JSON.stringify(requestBody),
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${user.session.access_token}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    },
    expectedStatus,
  );
  if (status !== expectedStatus) {
    throw new Error(`Expected game-action ${expectedStatus}, received ${status}: ${JSON.stringify(payload)}`);
  }
  if (expectedStatus === 200) {
    assertString(serverTiming);
    if (!serverTiming.includes('total;dur=')) {
      throw new Error(`Expected Server-Timing total duration, received ${serverTiming}.`);
    }
  }
  return payload;
}

async function fetchJsonWithRetry(url: string, init: RequestInit, expectedStatus: number) {
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, init);
      const text = await response.text();
      const parsed = text.length > 0 ? JSON.parse(text) : null;
      if (response.status === expectedStatus && parsed !== null) {
        return {
          body: parsed as Record<string, unknown>,
          serverTiming: response.headers.get('server-timing'),
          status: response.status,
        };
      }

      const isTransient = response.status >= 500 || parsed === null;
      if (!isTransient || attempt === 2) {
        return { body: parsed, serverTiming: response.headers.get('server-timing'), status: response.status };
      }
      lastError = new Error(`Transient game-action response ${response.status}: ${text || '<empty body>'}`);
    } catch (error) {
      lastError = error;
      if (attempt === 2) {
        throw error;
      }
    }

    await delay(250 * (attempt + 1));
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function loadTurn(turnId: string | null): Promise<TurnRow> {
  assertString(turnId);
  return selectSingle(admin.from('turns').select('*').eq('id', turnId).single());
}

// For what the API can't do: running a migration, or backdating updated_at.
async function runSql(run: (database: PostgresClient) => Promise<void>) {
  const database = new PostgresClient(
    Deno.env.get('SUCKER_TEST_DB_URL') ??
      `postgresql://postgres:postgres@127.0.0.1:${Deno.env.get('SUPABASE_DB_PORT') ?? '54322'}/postgres`,
  );
  await database.connect();
  try {
    await run(database);
  } finally {
    await database.end();
  }
}

async function markResultSeen(user: TestUser, gameId: string, seenUpdatedAt: string) {
  assertNoError(
    (await user.client.rpc('mark_game_result_seen', { seen_updated_at: seenUpdatedAt, target_game_id: gameId })).error,
  );
}

async function loadUnseenResults(user: TestUser) {
  const { data, error } = await user.client.rpc('get_unseen_game_results');
  assertNoError(error);
  return ((data ?? []) as { game_id: string }[]).map((row) => row.game_id);
}

async function loadResultSeen(gameId: string) {
  const rows = await selectMany(admin.from('game_players').select('player_id, result_seen_at').eq('game_id', gameId));
  return Object.fromEntries(rows.map((row) => [row.player_id, Boolean(row.result_seen_at)]));
}

async function loadActions(gameId: string): Promise<ActionRow[]> {
  return selectMany(admin.from('turn_actions').select('*').eq('game_id', gameId).order('created_at'));
}

async function loadTokenEvents(gameId: string): Promise<TokenEventRow[]> {
  return selectMany(admin.from('token_events').select('*').eq('game_id', gameId).order('created_at'));
}

async function selectSingle<T>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await query;
  assertNoError(error);
  if (!data) {
    throw new Error('Expected one row.');
  }
  return data;
}

async function selectMaybe<T>(query: PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
  const { data, error } = await query;
  assertNoError(error);
  return data;
}

async function selectMany<T>(query: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  assertNoError(error);
  return data ?? [];
}

function assertPlayerTokens(game: GameRow, playerId: string, expected: number) {
  const player = game.state.players.find((candidate) => candidate.id === playerId);
  assertEquals(player?.suckerTokens, expected);
}

function assertNoError(error: unknown) {
  if (error) {
    throw new Error(error instanceof Error ? error.message : JSON.stringify(error));
  }
}

function assertString(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Expected a non-empty string, received ${JSON.stringify(value)}.`);
  }
}

function assertIncludes<T>(values: T[], expected: T) {
  if (!values.includes(expected)) {
    throw new Error(`Expected ${JSON.stringify(values)} to include ${JSON.stringify(expected)}.`);
  }
}

function actionPayloadValue(payload: unknown, key: string) {
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

function assertEquals(actual: unknown, expected: unknown) {
  const canonical = (value: unknown) =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)))
        : item,
    );
  if (canonical(actual) !== canonical(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}.`);
  }
}

function requireEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }
  return value;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
