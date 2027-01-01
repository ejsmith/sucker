import { readFile } from 'node:fs/promises';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type DbClient = SupabaseClient;
type TestUser = {
  displayName: string;
  email: string;
  id: string;
};

const supabaseUrl = requireEnv('SUPABASE_URL');
const anonKey = requireEnv('SUPABASE_ANON_KEY');
const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
const e2eBaseUrl = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8081';
const stageAspectRatio = 393 / 852;
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// These scenarios create multiple contexts rather than using the page fixture.
// Always close them so later tests do not retain subscriptions or timers.
test.afterEach(async ({ browser }, testInfo) => {
  for (const [contextIndex, context] of browser.contexts().entries()) {
    if (testInfo.status !== testInfo.expectedStatus) {
      for (const [pageIndex, page] of context.pages().entries()) {
        await page
          .screenshot({ path: testInfo.outputPath(`context-${contextIndex}-page-${pageIndex}.png`) })
          .catch(() => undefined);
      }
    }
    await context.close();
  }
});
const scoreCategories = [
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
] as const;

test('a real Realtime update reaches the board while fallback timers are paused', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`realtime-alice-${runId}`, 'Realtime Alice');
  const bob = await createUser(`realtime-bob-${runId}`, 'Realtime Bob');
  const { game } = await invokeTestGameAction(bob, { type: 'create_game', opponentProfileId: alice.id });
  const frames: string[] = [];
  const page = await openAuthedPage(browser, alice, undefined, 'success', true, (page) => {
    page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => frames.push(String(payload))));
  });
  try {
    // Let the lobby establish its connection first, exercising socket reuse on entry.
    await expect
      .poll(() => frames.some((frame) => frame.includes(`player:${alice.id}`) && frame.includes('phx_reply')))
      .toBe(true);
    await page.clock.install();
    await openGameFromLobby(page, game.id);
    await expect
      .poll(() => frames.some((frame) => frame.includes(`game:${game.id}`) && frame.includes('phx_reply')))
      .toBe(true);
    // Freeze timers after subscription so polling cannot supply this update.
    // Real HTTP and WebSocket events still run.
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
    await page.route('**/rest/v1/games?**', (route) => route.abort());
    frames.length = 0;
    game.state.players[0].suckerTokens = 6;
    assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
    await expect(page.getByTestId('token-menu-button')).toHaveText('6');
    // Broadcasts arrive as binary frames, so match the game topic they carry.
    await expect.poll(() => frames.some((frame) => frame.includes(`game:${game.id}`))).toBe(true);
  } finally {
    await page.context().close();
  }
});

test('Jab keeps cards stable and other eligible buttons visible while sending', async ({ browser }, testInfo) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`jab-alice-${runId}`, 'Alice Jab E2E');
  const bob = await createUser(`jab-bob-${runId}`, 'Bob Jab E2E');
  const charlie = await createUser(`jab-charlie-${runId}`, 'Charlie Jab E2E');
  const game = (await invokeTestGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game;
  const otherGame = (await invokeTestGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game;
  const differentOpponentGame = (
    await invokeTestGameAction(bob, { opponentProfileId: charlie.id, type: 'create_game' })
  ).game;
  const page = await openAuthedPage(browser, bob);
  await dismissTurnNotificationPrompt(page);
  const jab = page.getByTestId(`jab-game-${game.id}`);
  const otherJab = page.getByTestId(`jab-game-${otherGame.id}`);
  const differentOpponentJab = page.getByTestId(`jab-game-${differentOpponentGame.id}`);
  const card = page.getByTestId(`game-list-item-${game.id}`);
  const otherCard = page.getByTestId(`game-list-item-${otherGame.id}`);
  await expect(page.getByTestId(`game-card-${game.id}`)).toBeVisible();
  await expect(jab).toBeHidden();
  const hiddenCardBox = await card.boundingBox();
  // Age only the displayed turn, keeping authentication/session clocks real.
  await page.route('**/rest/v1/games?**', async (route) => {
    const response = await route.fetch();
    const games = await response.json();
    await route.fulfill({
      response,
      json: games.map((row: { id: string; turn_started_at: string; updated_at: string }) =>
        [game.id, otherGame.id, differentOpponentGame.id].includes(row.id)
          ? {
              ...row,
              turn_started_at: new Date(Date.parse(row.turn_started_at) - 2 * 60 * 60 * 1_000).toISOString(),
              updated_at: new Date(Date.parse(row.updated_at) - 2 * 60 * 60 * 1_000).toISOString(),
            }
          : row,
      ),
    });
  });
  await page.reload();
  await dismissTurnNotificationPrompt(page);
  await expect(jab).toBeVisible();
  await expect(jab).toHaveText('Jab');
  await expect(jab).toHaveAccessibleName('Jab Alice Jab E2E');
  await expect(otherJab).toBeEnabled();
  await expect(differentOpponentJab).toBeEnabled();
  const availableCardBox = await card.boundingBox();
  const otherCardBox = await otherCard.boundingBox();
  expect(availableCardBox).toEqual(hiddenCardBox);
  const [scoreBox, jabBox] = await Promise.all([
    page.getByTestId(`score-game-${game.id}`).boundingBox(),
    jab.boundingBox(),
  ]);
  expect(jabBox!.x).toBeCloseTo(scoreBox!.x, 0);
  expect(jabBox!.width).toBeCloseTo(scoreBox!.width, 0);
  await expect(page.getByTestId(`game-list-item-${game.id}`)).toHaveScreenshot('game-list-item-with-jab.png');
  let releaseJab!: () => void;
  const jabResponse = new Promise<void>((resolve) => {
    releaseJab = resolve;
  });
  await page.route('**/functions/v1/game-action', async (route) => {
    if (route.request().postDataJSON()?.type === 'nudge_turn') await jabResponse;
    await route.continue();
  });
  try {
    await jab.click();
    await expect(jab).toBeVisible();
    await expect(jab).toBeDisabled();
    await expect(otherJab).toBeVisible();
    await expect(otherJab).toBeDisabled();
    await expect(differentOpponentJab).toBeVisible();
    await expect(differentOpponentJab).toBeDisabled();
    expect(await card.boundingBox()).toEqual(availableCardBox);
    expect(await otherCard.boundingBox()).toEqual(otherCardBox);
    await page.screenshot({ path: testInfo.outputPath('jab-sending.png') });
  } finally {
    releaseJab();
  }
  await expect(page.getByText('Jab sent.')).toBeVisible();
  await expect(jab).toBeHidden();
  await expect(otherJab).toBeHidden();
  await expect(differentOpponentJab).toBeEnabled();
  expect(await card.boundingBox()).toEqual(availableCardBox);
  expect(await otherCard.boundingBox()).toEqual(otherCardBox);
  await page.reload();
  await expect(page.getByTestId(`game-card-${game.id}`)).toBeVisible();
  await expect(jab).toBeHidden();
  await expect(otherJab).toBeHidden();
  await expect(differentOpponentJab).toBeEnabled();
  await expect(page.getByTestId(`game-list-item-${game.id}`)).toHaveScreenshot('game-list-item-jab-cooldown.png');
  await page.screenshot({ path: testInfo.outputPath('jab-sent.png') });
  // Removing the originating game must not make another Jab to Alice available.
  await invokeTestGameAction(bob, { gameId: game.id, type: 'remove_game' });
  await page.reload();
  await expect(page.getByTestId(`game-card-${game.id}`)).toBeHidden();
  await expect(otherCard).toBeVisible();
  await expect(otherJab).toBeHidden();
  await expect(differentOpponentJab).toBeEnabled();
  await page.context().close();
});

for (const cost of [2, 1]) {
  test(`counterpunch survives reload with a ${cost}-token price and throw dialog`, async ({ browser }) => {
    const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const alice = await createUser(`counter-alice-${runId}`, 'Alice Counter E2E');
    const bob = await createUser(`counter-bob-${runId}`, 'Bob Counter E2E');
    let game = (await invokeTestGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game;
    await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
    game = (await invokeTestGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' })).game;
    await prepareTestMiss(bob, game);
    await invokeTestGameAction(bob, { gameId: game.id, turnId: game.last_turn_id, chanceDie: 1, type: 'sucker_punch' });
    await invokeTestGameAction(bob, { gameId: game.id, type: 'roll' });
    game = (await invokeTestGameAction(bob, { gameId: game.id, category: 'chance', type: 'score_category' })).game;
    if (cost === 1) {
      await prepareTestMiss(alice, game);
      await invokeTestGameAction(alice, {
        gameId: game.id,
        turnId: game.last_turn_id,
        chanceDie: 1,
        type: 'sucker_punch',
      });
      await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
      game = (await invokeTestGameAction(alice, { gameId: game.id, category: 'twos', type: 'score_category' })).game;
    }
    const responder = cost === 2 ? alice : bob;
    const responderIndex = cost === 2 ? 0 : 1;
    game.state.players[responderIndex].suckerTokens = cost;
    assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
    const page = await openAuthedPage(browser, responder);
    await openGameFromLobby(page, game.id);
    await page.reload();
    await expect(page.getByTestId('game-screen')).toBeVisible();
    await waitForPressableEnabled(page.getByTestId('token-menu-button'));
    await page.getByTestId('token-menu-button').click();
    const counter = page.getByTestId('token-option-sucker-punch');
    await waitForPressableEnabled(counter);
    await expect(counter).toContainText('Counterpunch');
    await expect(counter).toHaveAccessibleName(
      `Counterpunch, ${cost} tokens. They missed. Punch them back! Try to force a replay.`,
    );
    await expect(page.getByTestId('game-screen')).toHaveScreenshot(`counterpunch-${cost}-menu.png`);
    await counter.click();
    const dialog = page.getByTestId('sucker-punch-chance-dialog');
    await expect(dialog).toContainText('Counterpunch');
    await expect(dialog).toContainText('They missed. Punch them back! Higher roll, higher chance.');
    await expect(page.getByTestId('game-screen')).toHaveScreenshot(`counterpunch-${cost}-dialog.png`);
    await page.getByTestId('sucker-punch-chance-roll-button').click();
    await expect(dialog).toContainText(/Rolled [1-6]/);
    await page.getByTestId('sucker-punch-chance-roll-button').click();
    await expect(dialog).toContainText(/Your punch landed!|They blocked your punch!/);
    const after = await loadGame(game.id);
    expect(after.state.players[responderIndex].suckerTokens).toBe(0);
    expect(after.state.counterPunchPlayerId).toBeUndefined();
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    await page.context().close();
  });
}

for (const hits of [1, 2]) {
  test(`revenge survives ${hits} hit(s) and reload with the correct price and label`, async ({ browser }) => {
    const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const alice = await createUser(`revenge-alice-${runId}`, 'Alice Revenge E2E');
    const bob = await createUser(`revenge-bob-${runId}`, 'Bob Revenge E2E');
    let game = (await invokeTestGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game;
    for (let hit = 0; hit < hits; hit++) {
      await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
      game = (await invokeTestGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' })).game;
      const punch = { gameId: game.id, turnId: game.last_turn_id };
      const prepared = await invokeTestGameAction(bob, { ...punch, type: 'prepare_sucker_punch' });
      const punched = await invokeTestGameAction(bob, {
        ...punch,
        chanceDie: prepared.suckerPunchChanceDie,
        chanceProtocol: 'prepared',
        type: 'sucker_punch',
      });
      expect(punched.suckerPunchOutcome.landed).toBe(true);
    }
    await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
    await invokeTestGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' });
    await invokeTestGameAction(bob, { gameId: game.id, type: 'roll' });
    game = (await invokeTestGameAction(bob, { gameId: game.id, category: 'chance', type: 'score_category' })).game;
    const cost = 3 - hits;
    game.state.players[0].suckerTokens = cost;
    assertNoError((await admin.from('games').update({ state: game.state }).eq('id', game.id)).error);
    const page = await openAuthedPage(browser, alice);
    await openGameFromLobby(page, game.id);
    await page.reload();
    await waitForPressableEnabled(page.getByTestId('token-menu-button'));
    await page.getByTestId('token-menu-button').click();
    const option = page.getByTestId('token-option-sucker-punch');
    await waitForPressableEnabled(option);
    await expect(option).toContainText('Revenge Punch');
    await expect(option).toHaveAccessibleName(
      `Revenge Punch, ${cost} tokens. They got you. Punch them back! Try to force a replay.`,
    );
    await page.screenshot({ path: test.info().outputPath(`revenge-${cost}-menu.png`) });
    await option.click();
    const dialog = page.getByTestId('sucker-punch-chance-dialog');
    await expect(dialog).toContainText('Revenge Punch');
    await expect(dialog).toContainText('They got you. Punch them back! Higher roll, higher chance.');
    await page.screenshot({ path: test.info().outputPath(`revenge-${cost}-dialog.png`) });
    await page.getByTestId('sucker-punch-chance-roll-button').click();
    await expect(dialog).toContainText(/Rolled [1-6]/);
    const prepared = await loadGame(game.id);
    expect(prepared.state.players[0].revengePunchDiscount).toBe(hits);
    expect(prepared.state.players[0].suckerTokens).toBe(cost);
    await page.getByTestId('sucker-punch-chance-roll-button').click();
    await expect(dialog).toContainText(/Your punch landed!|They blocked your punch!/);
    const after = await loadGame(game.id);
    expect(after.state.players[0].suckerTokens).toBe(0);
    expect(after.state.players[0].revengePunchDiscount).toBeUndefined();
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    await page.context().close();
  });
}

async function prepareTestMiss(user: TestUser, game: { id: string; last_turn_id: string }) {
  await invokeTestGameAction(user, { gameId: game.id, turnId: game.last_turn_id, type: 'prepare_sucker_punch' });
  assertNoError(
    (
      await admin
        .from('sucker_punch_attempts')
        .update({ chance_die: 1 })
        .eq('game_id', game.id)
        .eq('actor_id', user.id)
        .eq('turn_id', game.last_turn_id)
    ).error,
  );
}

async function invokeTestGameAction(user: TestUser, action: Record<string, unknown>) {
  const session = await getActionSession(user.email);
  const response = await fetch(`${supabaseUrl}/functions/v1/game-action`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...action, requestId: crypto.randomUUID() }),
  });
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return body;
}

test('local development offers reusable Test 1 and Test 2 logins at the bottom', async ({ browser }) => {
  for (const player of [1, 2, 1] as const) {
    const context = await browser.newContext({ viewport: { height: 852, width: 393 } });
    const page = await context.newPage();
    await page.goto('/');

    const shell = page.getByTestId('multiplayer-lobby-shell');
    const localLogin = page.getByTestId('local-test-login');
    const loginButton = page.getByTestId(`local-test-login-${player}`);
    await expect(localLogin).toBeVisible();
    await expect(loginButton).toHaveText(`Login as Test ${player}`);

    const [shellBox, localLoginBox] = await Promise.all([shell.boundingBox(), localLogin.boundingBox()]);
    expect(shellBox).not.toBeNull();
    expect(localLoginBox).not.toBeNull();
    expect(shellBox!.y + shellBox!.height - (localLoginBox!.y + localLoginBox!.height)).toBeLessThanOrEqual(16);

    await loginButton.click();
    await expect(page.getByText(`Hi, Test Player ${player}`)).toBeVisible();
    await context.close();
  }
});

test('opening your own open invite waits for the friend instead of crashing', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`invite-wait-a-${runId}`, 'Alice Waiting');
  const bob = await createUser(`invite-wait-b-${runId}`, 'Bob Joining');
  const { game, inviteCode } = await invokeTestGameAction(alice, { type: 'create_invite' });
  const page = await openAuthedPage(browser, alice);
  try {
    await page.getByTestId(`game-card-${game.id}`).click();
    await expect(page.getByTestId('remote-waiting-for-friend')).toBeVisible();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await invokeTestGameAction(bob, { type: 'accept_invite', inviteCode });
    await expect(page.getByTestId('game-screen')).toBeVisible();
  } finally {
    await page.context().close();
  }
});

for (const unsubscribeResult of ['success', 'false', 'error'] as const) {
  test(`signing out releases this browser notification endpoint for the next account (${unsubscribeResult})`, async ({
    browser,
  }) => {
    const runId = crypto.randomUUID();
    const alice = await createUser(`push-alice-${runId}`, 'Alice Push');
    const bob = await createUser(`push-bob-${runId}`, 'Bob Push');
    const endpoint = `https://push.example.test/${runId}`;
    const otherEndpoint = `${endpoint}/other-device`;
    const otherDevice = await admin.from('web_push_subscriptions').insert({
      endpoint: otherEndpoint,
      auth_key: 'other-auth',
      p256dh_key: 'other-key',
      profile_id: alice.id,
    });
    expect(otherDevice.error).toBeNull();
    const page = await openAuthedPage(browser, alice, endpoint, unsubscribeResult);
    try {
      await expect
        .poll(
          async () => (await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint)).data,
        )
        .toEqual([{ profile_id: alice.id }]);
      await page.getByTestId('profile-button').click();
      await page.getByTestId('sign-out-button').click();
      await expect(page.getByTestId('local-test-login')).toBeVisible();
      await expect
        .poll(
          async () => (await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint)).data,
        )
        .toEqual([]);
      const retained = await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', otherEndpoint);
      expect(retained.data).toEqual([{ profile_id: alice.id }]);
      const session = await createSession(bob.email);
      const bobClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${session.access_token}` } },
      });
      const reassigned = await bobClient
        .from('web_push_subscriptions')
        .upsert(
          {
            endpoint,
            auth_key: 'test-auth',
            p256dh_key: 'test-key',
            profile_id: bob.id,
          },
          { onConflict: 'endpoint' },
        )
        .select('profile_id');
      expect(reassigned.error).toBeNull();
      expect(reassigned.data).toEqual([{ profile_id: bob.id }]);
    } finally {
      await page.context().close();
    }
  });
}

test('a browser endpoint still owned by an account that never signed out moves to the new account', async ({
  browser,
}) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`push-stale-a-${runId}`, 'Alice Stale');
  const bob = await createUser(`push-stale-b-${runId}`, 'Bob Claims');
  const endpoint = `https://push.example.test/stale-${runId}`;
  const stale = await admin.from('web_push_subscriptions').insert({
    endpoint,
    auth_key: 'stale-auth',
    p256dh_key: 'stale-key',
    profile_id: alice.id,
  });
  expect(stale.error).toBeNull();
  const page = await openAuthedPage(browser, bob, endpoint);
  try {
    await expect
      .poll(async () => (await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint)).data)
      .toEqual([{ profile_id: bob.id }]);
  } finally {
    await page.context().close();
  }
});

test('auth sign-out failure restores notification ownership before reporting the error', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`push-auth-retry-${runId}`, 'Alice Auth Retry');
  const endpoint = `https://push.example.test/auth-retry-${runId}`;
  const page = await openAuthedPage(browser, alice, endpoint);
  const owners = async () =>
    (await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint)).data;
  try {
    await expect.poll(owners).toEqual([{ profile_id: alice.id }]);
    await page.route('**/auth/v1/logout?*', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Auth unavailable test' }),
      }),
    );
    await page.getByTestId('profile-button').click();
    await page.getByTestId('sign-out-button').click();
    await expect(page.getByText('Unable to reach Sucker! services. Please try again.')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('auth-signout-failure.png') });
    await expect.poll(owners).toEqual([{ profile_id: alice.id }]);
    await expect(page.getByTestId('sign-out-button')).toBeEnabled();
    await page.unroute('**/auth/v1/logout?*');
    await page.getByTestId('sign-out-button').click();
    await expect(page.getByTestId('local-test-login')).toBeVisible();
    await expect.poll(owners).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test('notification cleanup failure keeps the account signed in and supports retry', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`push-retry-${runId}`, 'Alice Retry');
  const endpoint = `https://push.example.test/retry-${runId}`;
  const page = await openAuthedPage(browser, alice, endpoint);
  try {
    await expect
      .poll(async () => (await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint)).data)
      .toEqual([{ profile_id: alice.id }]);
    await page.route('**/rest/v1/web_push_subscriptions?*', async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Offline test' }),
        });
      } else {
        await route.continue();
      }
    });
    await page.getByTestId('profile-button').click();
    await page.getByTestId('sign-out-button').click();
    await expect(
      page.getByText('Could not disconnect notifications. Check your connection and try signing out again.'),
    ).toBeVisible();
    await expect(page.getByTestId('sign-out-button')).toBeEnabled();
    await expect(page.getByTestId('local-test-login')).toHaveCount(0);
    await page.unroute('**/rest/v1/web_push_subscriptions?*');
    await page.getByTestId('sign-out-button').click();
    await expect(page.getByTestId('local-test-login')).toBeVisible();
    const removed = await admin.from('web_push_subscriptions').select('profile_id').eq('endpoint', endpoint);
    expect(removed.data).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test('failed Punch preparation closes the dialog and keeps the board usable', async ({ browser }) => {
  const alice = await createUser(`prepare-a-${crypto.randomUUID()}`, 'Alice Prepare');
  const bob = await createUser(`prepare-b-${crypto.randomUUID()}`, 'Bob Prepare');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    await alicePage.getByTestId('roll-button').click();
    await alicePage.getByTestId('category-button-sucker').click();
    await alicePage.getByTestId('play-score-button').click();
    await expect.poll(async () => (await loadGame(gameId)).current_player_id).toBe(bob.id);
    await openGameFromLobby(bobPage, gameId);
    await bobPage.getByTestId('token-menu-button').click();
    await bobPage.getByTestId('token-option-sucker-punch').click();
    await bobPage.route('**/functions/v1/game-action', async (route) => {
      if (route.request().postDataJSON()?.type === 'prepare_sucker_punch') {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'The response opportunity has ended.' }),
        });
      } else await route.continue();
    });
    await bobPage.getByTestId('sucker-punch-chance-roll-button').click();
    await expect(bobPage.getByText('The response opportunity has ended.', { exact: true })).toBeVisible();
    await expect(bobPage.getByTestId('sucker-punch-chance-dialog')).toHaveCount(0);
    await bobPage.screenshot({ path: test.info().outputPath('preparation-failed.png') });
    await bobPage.getByTestId('roll-button').click();
    await expect(bobPage.getByTestId('rolls-left-count')).toHaveText('3');
    await expect(bobPage.getByTestId('token-menu-button')).toHaveText('10');
  } finally {
    await alicePage.context().close();
    await bobPage.context().close();
  }
});

test('the displayed multiplayer punch chance matches the server outcome', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`chance-alice-${runId}`, 'Alice Chance');
  const bob = await createUser(`chance-bob-${runId}`, 'Bob Chance');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  await bobPage.context().addInitScript(() => {
    const random = Math.random;
    // Keep entropy for Expo's development UUID fallback while forcing a displayed one.
    Math.random = () => random() / 6;
  });
  await bobPage.reload();
  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    await alicePage.getByTestId('roll-button').click();
    await alicePage.getByTestId('category-button-sucker').click();
    await alicePage.getByTestId('play-score-button').click();
    await expect.poll(async () => (await loadGame(gameId)).current_player_id).toBe(bob.id);
    await openGameFromLobby(bobPage, gameId);
    await expect(bobPage.getByTestId('token-menu-button')).toBeEnabled({ timeout: 15_000 });
    await bobPage.getByTestId('token-menu-button').click();
    await bobPage.getByTestId('token-option-sucker-punch').click();
    const dialog = bobPage.getByTestId('sucker-punch-chance-dialog');
    const actionButton = bobPage.getByTestId('sucker-punch-chance-roll-button');
    await actionButton.click();
    await expect(dialog).toContainText(/Rolled [1-6]/);
    const shownDie = Number((await dialog.innerText()).match(/Rolled ([1-6])/)![1]);
    await bobPage.screenshot({ path: test.info().outputPath('shown-chance.png') });
    const outcomeResponse = bobPage.waitForResponse(
      (response) =>
        response.url().includes('/functions/v1/game-action') &&
        response.request().postDataJSON()?.type === 'sucker_punch',
    );
    await actionButton.click();
    const response = await outcomeResponse;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().chanceProtocol).toBe('prepared');
    const outcome = (await response.json()).suckerPunchOutcome;
    expect(outcome.chanceDie).toBe(shownDie);
    const actions = await admin
      .from('turn_actions')
      .select('payload')
      .eq('game_id', gameId)
      .eq('action_type', 'sucker_punch');
    expect(actions.data?.[0].payload.chanceDie).toBe(shownDie);
  } finally {
    await alicePage.context().close();
    await bobPage.context().close();
  }
});

test('both players can take a Sucker Deal on their first turn without rolling', async ({ browser }) => {
  const runId = crypto.randomUUID();
  const alice = await createUser(`deal-alice-${runId}`, 'Alice Deal');
  const bob = await createUser(`deal-bob-${runId}`, 'Bob Deal');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    expect((await loadGame(gameId)).state.rollNumber).toBe(0);
    expect(await loadTurnCount(gameId)).toBe(0);
    const sucker = alicePage.getByTestId('category-button-sucker');
    await expect(sucker).toBeDisabled();
    await alicePage.getByTestId('token-menu-button').click();
    await alicePage.getByTestId('token-option-sucker-deal').click();
    for (const category of scoreCategories) {
      await expect(alicePage.getByTestId(`category-button-${category}`)).toBeEnabled();
    }
    await sucker.click();
    await expect(
      alicePage.getByRole('img', { name: 'Alice Deal, Sucker score: 0 points, scored', exact: true }),
    ).toBeVisible();
    await expect.poll(async () => (await loadGame(gameId)).state.players[0].suckerTokens).toBe(11);
    await expect.poll(() => loadTurnCount(gameId)).toBe(1);
    const turns = await admin.from('turns').select('roll_count').eq('game_id', gameId);
    expect(turns.error).toBeNull();
    expect(turns.data).toEqual([{ roll_count: 0 }]);
    await openGameFromLobby(bobPage, gameId);
    await expect(bobPage.getByTestId('opponent-turn-reveal')).toBeVisible({ timeout: 15_000 });
    await expect(bobPage.getByTestId('opponent-turn-reveal-dice')).toHaveCount(0);
    await expect(bobPage.getByTestId('opponent-turn-reveal')).toContainText('played 0 on');
    await bobPage.getByTestId('token-menu-button').click();
    await bobPage.getByTestId('token-option-sucker-deal').click();
    for (const category of scoreCategories) {
      await expect(bobPage.getByTestId(`category-button-${category}`)).toBeEnabled();
    }
    await bobPage.getByTestId('category-button-chance').click();
    await expect(
      bobPage.getByRole('img', { name: 'Bob Deal, Chance score: 0 points, scored', exact: true }),
    ).toBeVisible();
    await expect.poll(async () => (await loadGame(gameId)).state.players[1].suckerTokens).toBe(11);
    await expect.poll(() => loadTurnCount(gameId)).toBe(2);
    const bothTurns = await admin
      .from('turns')
      .select('player_id, category, roll_count, score')
      .eq('game_id', gameId)
      .order('turn_index');
    expect(bothTurns.error).toBeNull();
    expect(bothTurns.data).toEqual([
      { player_id: alice.id, category: 'sucker', roll_count: 0, score: 0 },
      { player_id: bob.id, category: 'chance', roll_count: 0, score: 0 },
    ]);
    await alicePage.reload();
    await expect(
      alicePage.getByRole('img', { name: 'Alice Deal, Sucker score: 0 points, scored', exact: true }),
    ).toBeVisible();
    await expect(alicePage.getByTestId('token-menu-button')).toHaveText('11');
    await bobPage.reload();
    await expect(
      bobPage.getByRole('img', { name: 'Bob Deal, Chance score: 0 points, scored', exact: true }),
    ).toBeVisible();
    await expect(bobPage.getByTestId('token-menu-button')).toHaveText('11');
    await alicePage.screenshot({ path: test.info().outputPath('first-turn-multiplayer-deals.png') });
  } finally {
    await alicePage.context().close();
    await bobPage.context().close();
  }
});

test('two players can create an invite and play turns through the web UI', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`alice-${runId}`, 'Alice E2E');
  const bob = await createUser(`bob-${runId}`, 'Bob E2E');

  const alicePage = await openAuthedPage(browser, alice, undefined, 'success', false);
  const bobPage = await openAuthedPage(browser, bob);

  const aliceLobby = alicePage.getByTestId('multiplayer-lobby-shell');
  await expect(aliceLobby).toHaveScreenshot('lobby.png');
  await expectNoSeriousAccessibilityViolations(alicePage);

  await alicePage.setViewportSize({ width: 454, height: 576 });
  const lobbyStageScroll = alicePage.getByTestId('lobby-stage-scroll');
  await expect(lobbyStageScroll).toBeVisible();
  const resizedLobbyBox = await aliceLobby.boundingBox();
  expect(resizedLobbyBox).not.toBeNull();
  expect(resizedLobbyBox!.width).toBeCloseTo(320, 0);
  expect(Math.abs(resizedLobbyBox!.width - resizedLobbyBox!.height * stageAspectRatio)).toBeLessThanOrEqual(1);
  const lobbyScrollMetrics = await lobbyStageScroll.evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
  }));
  expect(lobbyScrollMetrics.scrollWidth).toBeLessThanOrEqual(lobbyScrollMetrics.clientWidth + 1);

  await alicePage.setViewportSize({ width: 393, height: 852 });
  await expect(lobbyStageScroll).toHaveCount(0);

  await alicePage.getByTestId('start-with-friend-button').click();
  await alicePage.getByTestId('create-invite-button').click();
  const inviteCode = (await alicePage.getByTestId('generated-invite-code').innerText()).trim();
  expect(inviteCode).toMatch(/^[A-F0-9]{8}$/);

  await bobPage.getByTestId('start-with-friend-button').click();
  await bobPage.getByTestId('invite-code-input').fill(inviteCode);
  await bobPage.getByTestId('join-invite-button').click();

  const gameId = await waitForAcceptedGame(inviteCode);
  const acceptedGame = await loadGame(gameId);
  expect(acceptedGame.current_player_id).toBe(alice.id);

  await bobPage.goto('/');
  await dismissTurnNotificationPrompt(bobPage);
  const gameListItem = bobPage.getByTestId(`game-list-item-${gameId}`);
  await expect(gameListItem).toBeVisible();
  await expect(bobPage.getByTestId(`jab-game-${gameId}`)).toBeHidden();
  await expect(bobPage.getByTestId('multiplayer-lobby-shell')).toHaveScreenshot('games-list.png');

  await alicePage.goto('/');
  await expect(alicePage.getByTestId(`game-card-${gameId}`)).toBeVisible();

  const emailGreetingStorageKey = 'sucker.e2e.observed-email-greeting';
  const emailGreetingObserverInput = { email: alice.email, storageKey: emailGreetingStorageKey };
  await alicePage.evaluate((storageKey) => sessionStorage.removeItem(storageKey), emailGreetingStorageKey);
  await alicePage.addInitScript(observeEmailGreeting, emailGreetingObserverInput);
  await alicePage.evaluate(observeEmailGreeting, emailGreetingObserverInput);

  await alicePage.goto(`/?game=${encodeURIComponent(gameId)}`);
  await expect(alicePage.getByTestId('game-screen')).toBeVisible();
  await alicePage.goBack();
  await expect(alicePage).toHaveURL(new URL('/', e2eBaseUrl).href);
  await expect(alicePage.getByTestId('multiplayer-lobby-shell')).toBeVisible();
  const observedEmailGreeting = await alicePage.evaluate((storageKey) => {
    const observerWindow = window as typeof window & {
      __SUCKER_E2E_EMAIL_GREETING_OBSERVER__?: MutationObserver;
    };
    observerWindow.__SUCKER_E2E_EMAIL_GREETING_OBSERVER__?.disconnect();
    delete observerWindow.__SUCKER_E2E_EMAIL_GREETING_OBSERVER__;
    return sessionStorage.getItem(storageKey);
  }, emailGreetingStorageKey);
  expect(observedEmailGreeting).toBeNull();

  await expect(alicePage.getByTestId('turn-notification-prompt')).toBeVisible();
  await expect(alicePage.getByTestId('multiplayer-lobby-shell')).toHaveScreenshot('turn-notification-prompt.png', {
    maxDiffPixelRatio: 0.07,
  });
  await dismissTurnNotificationPrompt(alicePage);

  await openGameFromLobby(alicePage, gameId);
  await expect(alicePage.getByTestId('section-bonus-panel')).toHaveScreenshot('section-bonus.png');
  await expect(alicePage.getByTestId('game-screen')).toHaveScreenshot('active-turn.png');
  await expectNoSeriousAccessibilityViolations(alicePage);

  await expect(alicePage.getByTestId('roll-button')).toBeEnabled();
  await alicePage.getByTestId('roll-button').click();
  await expect(alicePage.getByTestId('game-screen')).toHaveScreenshot('scoring.png', {
    mask: [alicePage.getByTestId('dice-tray')],
    maxDiffPixelRatio: 0.07,
  });
  await expect(alicePage.getByTestId('token-menu-button')).toBeEnabled();
  await expect(async () => {
    await alicePage.getByTestId('token-menu-button').click();
    await expect(alicePage.getByTestId('token-menu-overlay')).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(alicePage.getByTestId('game-screen')).toHaveScreenshot('token-menu.png', {
    mask: [alicePage.getByTestId('dice-tray')],
  });
  await alicePage.getByTestId('token-menu-close-button').click();
  await expect(alicePage.getByTestId('home-score-box-ones')).toBeVisible();
  await alicePage.getByTestId('home-score-box-ones').click();
  await expect(alicePage.getByTestId('play-score-button')).toBeEnabled();
  await alicePage.getByTestId('play-score-button').click();

  await expect.poll(() => loadGameStatus(gameId)).toBe('response_window');

  let releaseTurnRequest = () => {};
  const turnRequestGate = new Promise<void>((resolve) => {
    releaseTurnRequest = resolve;
  });
  const turnRoute = /\/rest\/v1\/turns\?/;
  await bobPage.route(turnRoute, async (route) => {
    await turnRequestGate;
    await route.continue();
  });
  await openGameFromNotification(bobPage, gameId);
  await expectPressableDisabled(bobPage.getByTestId('roll-button'));
  const turnResponse = bobPage.waitForResponse(
    (response) => response.url().includes('/rest/v1/turns?') && response.request().method() === 'GET',
  );
  releaseTurnRequest();
  await turnResponse;
  await bobPage.unroute(turnRoute);
  await expect(bobPage.getByTestId('opponent-score-box-ones')).not.toHaveText('', { timeout: 5_000 });
  const bobRollButton = bobPage.getByTestId('roll-button');
  await waitForPressableEnabled(bobRollButton);
  await expect(bobPage.getByTestId('game-screen')).toHaveScreenshot('response-window.png');
  await bobRollButton.click();
  const bobTwosScoreBox = bobPage.getByTestId('home-score-box-twos');
  await waitForPressableEnabled(bobTwosScoreBox);
  await bobTwosScoreBox.click();
  await expect(bobPage.getByTestId('play-score-button')).toBeEnabled();
  await bobPage.getByTestId('play-score-button').click();

  await expect.poll(() => loadTurnCount(gameId)).toBe(2);
  await expect
    .poll(() => loadActionTypes(gameId))
    .toEqual(['create_invite', 'accept_invite', 'roll', 'score_category', 'roll', 'score_category']);

  const game = await loadGame(gameId);
  expect(game.status).toBe('response_window');
  const state = game.state as {
    players: Array<{ id: string; scorecard: { ones: number | null; twos: number | null } }>;
  };
  expect(state.players).toHaveLength(2);
  expect(state.players.find((player) => player.id === alice.id)?.scorecard.ones).toEqual(expect.any(Number));
  expect(state.players.find((player) => player.id === bob.id)?.scorecard.twos).toEqual(expect.any(Number));

  await openGameFromNotification(bobPage, gameId);
  await bobPage.getByTestId('game-back-button').click();
  await expect(bobPage).toHaveURL(new URL('/', e2eBaseUrl).href);
  await expect(bobPage.getByTestId('multiplayer-lobby-shell')).toBeVisible();
  await openGameFromLobby(bobPage, gameId);

  await completeGameForScreenshot(gameId, bob.id);
  await expect(bobPage.getByTestId('game-over-overlay')).toBeVisible();
  await expect(bobPage.getByTestId('game-recap-highlights')).toBeVisible();
  await expect(bobPage.getByTestId('game-recap-loading')).toHaveCount(0);
  await expect(bobPage.getByTestId('game-over-panel')).toHaveScreenshot('game-over.png', {
    mask: [bobPage.getByTestId('game-over-home-score'), bobPage.getByTestId('game-over-opponent-score')],
    maxDiffPixelRatio: 0.12,
  });
});

test('long player names stay inside the game summary dialog', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const longName = 'AlexandertheGreatWithoutAnyBreaks'.repeat(3);
  const alice = await createUser(`summary-alice-${runId}`, 'Alice E2E');
  const bob = await createUser(`summary-bob-${runId}`, longName);
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);

  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    await completeGameForScreenshot(gameId, bob.id);

    const panel = alicePage.getByTestId('game-over-panel');
    await expect(panel).toBeVisible();
    await expect(alicePage.getByTestId('game-over-title')).toHaveText(/^(You (won|lost) by \d+[!.]|Tie game!)$/);
    await expect(alicePage.getByTestId('game-over-opponent-name')).toHaveText(longName);

    const overflow = await panel.evaluate((node) => ({
      height: node.scrollHeight - node.clientHeight,
      width: node.scrollWidth - node.clientWidth,
    }));
    expect(overflow).toEqual({ height: 0, width: 0 });

    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();
    for (const testId of ['game-over-title', 'game-over-home-name', 'game-over-opponent-name']) {
      const box = await alicePage.getByTestId(testId).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(panelBox!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width);
    }
  } finally {
    await alicePage.context().close();
    await bobPage.context().close();
  }
});

test('taunt picker stays connected to the avatar without moving the scorecard', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`taunt-alice-${runId}`, 'Taunt Alice E2E');
  const bob = await createUser(`taunt-bob-${runId}`, 'Taunt Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  const gameId = await createAcceptedGame(alicePage, bobPage);

  await openGameFromLobby(alicePage, gameId);
  const board = alicePage.getByTestId('scorecard-board');
  const menuButton = alicePage.getByTestId('taunt-menu-button');
  const boardBefore = await board.boundingBox();
  expect(boardBefore).not.toBeNull();
  await expect(menuButton).toHaveCount(0);
  await alicePage.getByTestId('roll-button').click();
  await expect(menuButton).toHaveCount(0);
  await waitForPressableEnabled(alicePage.getByTestId('home-score-box-ones'));
  await alicePage.getByTestId('home-score-box-ones').click();
  await expect(alicePage.getByTestId('play-score-button')).toBeEnabled();
  await alicePage.getByTestId('play-score-button').click();
  await expect.poll(() => loadGameStatus(gameId)).toBe('response_window');
  await expect(alicePage.getByTestId('next-turns-dialog')).toBeVisible({ timeout: 15_000 });
  await expect(menuButton).toBeVisible();

  const [boardAfter, avatarBox, menuButtonBox] = await Promise.all([
    board.boundingBox(),
    alicePage.getByTestId('home-player-avatar').boundingBox(),
    menuButton.boundingBox(),
  ]);
  expect(boardAfter).toEqual(boardBefore);
  expect(avatarBox).not.toBeNull();
  expect(menuButtonBox).not.toBeNull();
  expect(menuButtonBox!.width).toBeLessThan(avatarBox!.width);
  expect(menuButtonBox!.height).toBeLessThan(avatarBox!.height);
  expect(menuButtonBox!.y).toBeGreaterThan(avatarBox!.y + avatarBox!.height / 2);
  expect(menuButtonBox!.y).toBeLessThan(avatarBox!.y + avatarBox!.height);

  await menuButton.click();
  await expect(alicePage.getByTestId('next-turns-dialog')).toHaveCount(0);
  await expect(menuButton).toHaveCount(0);
  await expect(alicePage.getByTestId('taunt-picker')).toBeVisible();
  const tauntOptions = alicePage.locator('[data-testid^="taunt-option-"]');
  await expect(tauntOptions).toHaveCount(6);
  const firstHand = await tauntOptions.allTextContents();
  const [panelBox, pointerBox] = await Promise.all([
    alicePage.getByTestId('taunt-picker-panel').boundingBox(),
    alicePage.getByTestId('taunt-picker-pointer').boundingBox(),
  ]);
  expect(panelBox).not.toBeNull();
  expect(pointerBox).not.toBeNull();
  expect(panelBox!.y).toBeLessThanOrEqual(boardBefore!.y + 1);
  expect(Math.abs(panelBox!.x - boardBefore!.x)).toBeLessThan(2);
  expect(Math.abs(panelBox!.x + panelBox!.width - (boardBefore!.x + boardBefore!.width))).toBeLessThan(2);
  expect(Math.abs(pointerBox!.x + pointerBox!.width / 2 - (avatarBox!.x + avatarBox!.width / 2))).toBeLessThan(5);
  expect(pointerBox!.y).toBeLessThanOrEqual(avatarBox!.y + avatarBox!.height);

  await alicePage.getByTestId('taunt-picker-close-button').click();
  await expect(alicePage.getByTestId('next-turns-dialog')).toBeVisible();

  // Opening the picker again deals other lines.
  await menuButton.click();
  await expect(tauntOptions).toHaveCount(6);
  const secondHand = await tauntOptions.allTextContents();
  expect(secondHand.filter((text) => firstHand.includes(text))).toEqual([]);
  await tauntOptions.first().click();
  await expect(alicePage.getByTestId('taunt-picker')).toHaveCount(0);
  await expect(alicePage.getByTestId('next-turns-dialog')).toBeVisible();
  await expect(menuButton).toHaveCount(0);
  await openGameFromLobby(bobPage, gameId);

  await expect(bobPage.getByTestId('opponent-turn-reveal')).toBeVisible({ timeout: 15_000 });
  await expect(bobPage.getByTestId('received-taunt')).toHaveCount(0);
  await expect(bobPage.getByTestId('opponent-turn-reveal')).toHaveCount(0, { timeout: 15_000 });
  await expect(bobPage.getByTestId('score-dice-overlay')).toBeVisible();
  await expect(bobPage.getByTestId('received-taunt')).toHaveCount(0);
  await expect(bobPage.getByTestId('score-dice-overlay')).toHaveCount(0, { timeout: 5_000 });
  await expect(bobPage.getByTestId('received-taunt')).toContainText(secondHand[0]);
  await expect(bobPage.getByTestId('dismiss-taunt')).toBeVisible();
  const [receivedPointerBox, opponentAvatarBox] = await Promise.all([
    bobPage.getByTestId('received-taunt-pointer').boundingBox(),
    bobPage.getByTestId('opponent-player-avatar').boundingBox(),
  ]);
  expect(receivedPointerBox).not.toBeNull();
  expect(opponentAvatarBox).not.toBeNull();
  expect(
    Math.abs(
      receivedPointerBox!.x + receivedPointerBox!.width / 2 - (opponentAvatarBox!.x + opponentAvatarBox!.width / 2),
    ),
  ).toBeLessThan(5);
  await bobPage.waitForTimeout(2_500);
  await expect(bobPage.getByTestId('received-taunt')).toBeVisible();

  const gameActionRoute = /\/functions\/v1\/game-action/;
  await bobPage.route(gameActionRoute, async (route) => {
    await route.fulfill({
      body: JSON.stringify({ error: 'Test roll failed' }),
      contentType: 'application/json',
      status: 400,
    });
  });
  await bobPage.getByTestId('roll-button').click();
  await expect(bobPage.getByTestId('received-taunt')).toBeVisible();
  await waitForPressableEnabled(bobPage.getByTestId('roll-button'));
  await bobPage.unroute(gameActionRoute);

  await bobPage.getByTestId('roll-button').click();
  await expect(bobPage.getByTestId('received-taunt')).toHaveCount(0);
});

test('a punched player fires back before the replay, and the puncher still sees it afterward', async ({
  browser,
}, testInfo) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`fire-back-alice-${runId}`, 'Alice Fire Back');
  const bob = await createUser(`fire-back-bob-${runId}`, 'Bob Fire Back');
  let game = (await invokeTestGameAction(bob, { opponentProfileId: alice.id, type: 'create_game' })).game;
  await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
  game = (await invokeTestGameAction(alice, { gameId: game.id, category: 'sucker', type: 'score_category' })).game;
  // One taunt a turn, but a reply to a punch is extra.
  await invokeTestGameAction(alice, { gameId: game.id, tauntId: 'beat-that', type: 'taunt' });

  const alicePage = await openAuthedPage(browser, alice);
  await openGameFromLobby(alicePage, game.id);
  await expect(alicePage.getByTestId('home-score-box-sucker')).toContainText('50');
  const fireBack = alicePage.getByTestId('taunt-menu-button');
  await expect(fireBack).toHaveCount(0);

  // Punched while watching.
  const punch = { gameId: game.id, turnId: game.last_turn_id };
  await invokeTestGameAction(bob, { ...punch, type: 'prepare_sucker_punch' });
  const punched = await invokeTestGameAction(bob, { ...punch, type: 'sucker_punch' });
  expect(punched.suckerPunchOutcome.landed).toBe(true);
  await expect(alicePage.getByTestId('sucker-punch-notice')).toContainText('You got punched!');
  await expect(alicePage.getByTestId('sucker-punch-notice')).toBeHidden({ timeout: 5_000 });
  await expect(alicePage.getByTestId('home-score-box-sucker')).not.toContainText('50');
  const received = alicePage.getByTestId('received-taunt');
  await expect(received).toContainText('You gonna take that?');
  await expect(alicePage.getByTestId('received-taunt-reply')).toBeVisible();
  await expect(fireBack).toHaveAccessibleName('Fire back at the punch');
  await alicePage.screenshot({ path: testInfo.outputPath('fire-back-prompt.png') });

  await invokeTestGameAction(bob, { gameId: game.id, tauntId: 'what-sucker', type: 'taunt' });
  await expect(received).toContainText("What Sucker? I don't see a Sucker.");
  await expect(received).not.toContainText('You gonna take that?');
  await alicePage.screenshot({ path: testInfo.outputPath('fire-back-bubble.png') });
  await alicePage.getByTestId('received-taunt-reply').click();
  const options = alicePage.locator('[data-testid^="taunt-option-"]');
  await expect(options).toHaveCount(6);
  await alicePage.screenshot({ path: testInfo.outputPath('fire-back-picker.png') });
  const reply = (await options.first().textContent())!;
  await options.first().click();
  await expect(alicePage.getByTestId('taunt-picker')).toHaveCount(0);
  await expect(fireBack).toHaveCount(0);
  await expect(received).toBeVisible();
  await expect(alicePage.getByTestId('received-taunt-reply')).toHaveCount(0);

  // Bob only looks once Alice has replayed and taunted again.
  await invokeTestGameAction(alice, { gameId: game.id, type: 'roll' });
  await invokeTestGameAction(alice, { gameId: game.id, category: 'ones', type: 'score_category' });
  await invokeTestGameAction(alice, { gameId: game.id, tauntId: 'had-more-before', type: 'taunt' });
  const bobPage = await openAuthedPage(browser, bob);
  await openGameFromLobby(bobPage, game.id);
  const bobReceived = bobPage.getByTestId('received-taunt');
  await expect(bobReceived).toContainText('I had MORE before you showed up.', { timeout: 20_000 });
  const heard = (await bobReceived.innerText()).toUpperCase();
  expect(heard).toContain('ON THAT PUNCH');
  expect(heard.indexOf(reply.toUpperCase())).toBeGreaterThan(-1);
  expect(heard.indexOf(reply.toUpperCase())).toBeLessThan(heard.indexOf('I HAD MORE BEFORE'));
  await bobPage.screenshot({ path: testInfo.outputPath('puncher-sees-reply.png') });
  await bobPage.getByTestId('dismiss-taunt').click();
  await expect(bobReceived).toHaveCount(0);
  await bobPage.reload();
  await waitForPressableEnabled(bobPage.getByTestId('roll-button'));
  await bobPage.waitForTimeout(1_000);
  await expect(bobReceived).toHaveCount(0);
});

test('friend games work when crypto.randomUUID is unavailable', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`no-uuid-alice-${runId}`, 'No UUID Alice E2E');
  const bob = await createUser(`no-uuid-bob-${runId}`, 'No UUID Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);

  await alicePage.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: undefined,
    });
  });
  await alicePage.reload();
  await expect(alicePage.getByText(`Hi, ${alice.displayName}`)).toBeVisible();
  expect(await alicePage.evaluate(() => typeof globalThis.crypto.randomUUID)).toBe('undefined');

  await alicePage.getByTestId('start-with-friend-button').click();
  await alicePage.getByTestId('profile-search-input').fill(bob.displayName);
  await alicePage.getByTestId('profile-search-button').click();
  await alicePage.getByTestId(`profile-play-${bob.id}`).click();

  await expect(alicePage.getByText(`Game started with ${bob.displayName}.`)).toBeVisible();
  await expect(alicePage.getByTestId(new RegExp(`^game-card-`))).toContainText(bob.displayName);
});

test('awarding the section bonus stays legible and keeps the game usable', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`bonus-alice-${runId}`, 'Bonus Alice E2E');
  const bob = await createUser(`bonus-bob-${runId}`, 'Bonus Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  const gameId = await createAcceptedGame(alicePage, bobPage);

  await seedUpperBonusSetup(gameId, alice.id);
  await openGameFromLobby(alicePage, gameId);
  await expect(alicePage.getByTestId('roll-button')).toBeEnabled();
  await alicePage.getByTestId('roll-button').click();
  await waitForPressableEnabled(alicePage.getByTestId('home-score-box-ones'));
  await alicePage.getByTestId('home-score-box-ones').click();
  await expect(alicePage.getByTestId('play-score-button')).toBeEnabled();
  await alicePage.getByTestId('play-score-button').click();

  const bonusPanel = alicePage.getByTestId('section-bonus-panel');
  await expect(bonusPanel).toContainText('63/63', { timeout: 15_000 });
  await expect(alicePage.getByTestId('score-dice-overlay')).toHaveCount(0);
  await expect(alicePage.getByText('Something went wrong')).toHaveCount(0);
  await expect(bonusPanel).toHaveScreenshot('section-bonus-awarded.png');
});

test('keep playing rows show queued opponent profile avatars', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`queue-alice-${runId}`, 'Queue Alice E2E');
  const bob = await createUser(`queue-bob-${runId}`, 'Queue Bob E2E');
  const charlie = await createUser(`queue-charlie-${runId}`, 'Queue Charlie E2E');
  const avatarUrl = await seedProfileAvatar(charlie.id);
  const pages: Page[] = [];

  try {
    const alicePage = await openAuthedPage(browser, alice);
    pages.push(alicePage);
    expect(await alicePage.evaluate(async () => (await navigator.serviceWorker.getRegistration()) === undefined)).toBe(
      true,
    );
    const bobPage = await openAuthedPage(browser, bob);
    pages.push(bobPage);
    const charliePage = await openAuthedPage(browser, charlie);
    pages.push(charliePage);
    const currentGameId = await createAcceptedGame(alicePage, bobPage);
    const queuedGameId = await createAcceptedGame(alicePage, charliePage);
    const fallbackGameId = await createAcceptedGame(alicePage, bobPage);
    expect((await loadGame(currentGameId)).current_player_id).toBe(alice.id);
    expect((await loadGame(queuedGameId)).current_player_id).toBe(alice.id);
    expect((await loadGame(fallbackGameId)).current_player_id).toBe(alice.id);

    await openGameFromLobby(alicePage, currentGameId);
    await waitForPressableEnabled(alicePage.getByTestId('roll-button'));
    await alicePage.getByTestId('roll-button').click();
    const onesScoreBox = alicePage.getByTestId('home-score-box-ones');
    await waitForPressableEnabled(onesScoreBox);
    await onesScoreBox.click();
    await expect(alicePage.getByTestId('play-score-button')).toBeEnabled();
    await alicePage.getByTestId('play-score-button').click();

    const dialog = alicePage.getByTestId('next-turns-dialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByTestId(/^next-turn-game-/)).toHaveCount(2);
    const queuedGameRow = dialog.getByTestId(`next-turn-game-${queuedGameId}`);
    await expect(queuedGameRow).toHaveAccessibleName(/Queue Charlie E2E/);
    const fallbackGameRow = dialog.getByTestId(`next-turn-game-${fallbackGameId}`);
    await expect(fallbackGameRow).toHaveAccessibleName(/Queue Bob E2E/);

    const avatarImage = queuedGameRow.getByTestId(`next-turn-avatar-${queuedGameId}-image`);
    await expect(avatarImage).toBeVisible();
    await expect
      .poll(async () =>
        avatarImage.evaluate((node) => {
          const image = node instanceof HTMLImageElement ? node : node.querySelector('img');
          return image?.complete && image.naturalWidth > 0 ? image.currentSrc || image.src : '';
        }),
      )
      .toBe(avatarUrl);
    await expect(fallbackGameRow.getByTestId(`next-turn-avatar-${fallbackGameId}-image`)).toHaveCount(0);
    await expect(dialog.getByLabel("Queue Charlie E2E's profile avatar", { exact: true })).toHaveCount(0);

    await queuedGameRow.click();
    await expect(alicePage).toHaveURL(`${e2eBaseUrl}/game/${queuedGameId}`);
    await expect(alicePage.getByTestId('next-turns-dialog')).toHaveCount(0);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
  }
});

test('a rematch that starts on their turn offers other games while you wait', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`rematch-alice-${runId}`, 'Rematch Alice E2E');
  const bob = await createUser(`rematch-bob-${runId}`, 'Rematch Bob E2E');
  const charlie = await createUser(`rematch-charlie-${runId}`, 'Rematch Charlie E2E');
  const pages: Page[] = [];

  try {
    const alicePage = await openAuthedPage(browser, alice);
    pages.push(alicePage);
    const bobPage = await openAuthedPage(browser, bob);
    pages.push(bobPage);
    const charliePage = await openAuthedPage(browser, charlie);
    pages.push(charliePage);
    const finishedGameId = await createAcceptedGame(alicePage, bobPage);
    const waitingGameId = await createAcceptedGame(alicePage, charliePage);
    expect((await loadGame(waitingGameId)).current_player_id).toBe(alice.id);

    await openGameFromLobby(alicePage, finishedGameId);
    await completeGameForScreenshot(finishedGameId, bob.id);
    await expect(alicePage.getByTestId('game-over-overlay')).toBeVisible({ timeout: 15_000 });
    // Alice went first last game, so Bob opens the rematch.
    await alicePage.getByTestId('game-over-rematch-button').click();

    const dialog = alicePage.getByTestId('next-turns-dialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toContainText('Rematch Started');
    await expect(dialog).toContainText('Play while you wait?');
    await expect(dialog.getByTestId(/^next-turn-game-/)).toHaveCount(1);
    const rematchGameId = new URL(alicePage.url()).pathname.split('/').pop()!;
    expect(rematchGameId).not.toBe(finishedGameId);
    expect((await loadGame(rematchGameId)).current_player_id).toBe(bob.id);

    await dialog.getByTestId(`next-turn-game-${waitingGameId}`).click();
    await expect(alicePage).toHaveURL(`${e2eBaseUrl}/game/${waitingGameId}`);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
  }
});

test('returning to a game waiting on the opponent offers other games on your turn', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`resume-alice-${runId}`, 'Resume Alice E2E');
  const bob = await createUser(`resume-bob-${runId}`, 'Resume Bob E2E');
  const charlie = await createUser(`resume-charlie-${runId}`, 'Resume Charlie E2E');
  const pages: Page[] = [];

  async function playOnes(page: Page) {
    await waitForPressableEnabled(page.getByTestId('roll-button'));
    await page.getByTestId('roll-button').click();
    await waitForPressableEnabled(page.getByTestId('home-score-box-ones'));
    await page.getByTestId('home-score-box-ones').click();
    await expect(page.getByTestId('play-score-button')).toBeEnabled();
    await page.getByTestId('play-score-button').click();
  }

  async function leaveAndReturn(page: Page) {
    for (const hidden of [true, false]) {
      await page.evaluate((hidden) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (hidden ? 'hidden' : 'visible'),
        });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event(hidden ? 'blur' : 'focus'));
      }, hidden);
      await page.waitForTimeout(100);
    }
  }

  try {
    const alicePage = await openAuthedPage(browser, alice);
    pages.push(alicePage);
    const bobPage = await openAuthedPage(browser, bob);
    pages.push(bobPage);
    const charliePage = await openAuthedPage(browser, charlie);
    pages.push(charliePage);
    const currentGameId = await createAcceptedGame(alicePage, bobPage);
    const queuedGameId = await createAcceptedGame(alicePage, charliePage);

    await openGameFromLobby(alicePage, currentGameId);
    await playOnes(alicePage);
    const dialog = alicePage.getByTestId('next-turns-dialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toContainText('Turn Finished');
    await alicePage.getByTestId('next-turns-close-button').click();
    await expect(dialog).toHaveCount(0);

    await leaveAndReturn(alicePage);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toContainText('Your Move');
    await dialog.getByTestId(`next-turn-game-${queuedGameId}`).click();
    await expect(alicePage).toHaveURL(`${e2eBaseUrl}/game/${queuedGameId}`);

    // With nothing else waiting, coming back stays quiet.
    await playOnes(alicePage);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toContainText('No other turns right now.');
    await alicePage.getByTestId('next-turns-close-button').click();
    await leaveAndReturn(alicePage);
    await alicePage.waitForTimeout(2_000);
    await expect(dialog).toHaveCount(0);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
  }
});

test('multiplayer mulligan resets rolls and can be repeated before rolling', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`mulligan-alice-${runId}`, 'Alice E2E');
  const bob = await createUser(`mulligan-bob-${runId}`, 'Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    await alicePage.getByTestId('roll-button').click();
    await waitForPressableEnabled(alicePage.getByTestId('token-menu-button'));
    await alicePage.getByTestId('token-menu-button').click();
    await waitForPressableEnabled(alicePage.getByTestId('token-option-mulligan'));
    await expect(alicePage.getByTestId('game-screen')).toHaveScreenshot('token-menu.png', {
      mask: [alicePage.getByTestId('dice-tray')],
    });

    for (const tokens of [8, 6, 4, 2, 0]) {
      await alicePage.getByTestId('token-option-mulligan').click();
      await expect(alicePage.getByTestId('token-menu-overlay')).toHaveCount(0);
      await expect(alicePage.getByTestId('token-menu-button')).toHaveText(String(tokens));
      await expect(alicePage.getByTestId('roll-button')).toContainText('4');
      const saved = await loadGame(gameId);
      expect(saved.current_player_id).toBe(alice.id);
      expect(saved.state.rollNumber).toBe(0);
      expect(saved.state.held).toEqual([false, false, false, false, false]);
      expect(saved.state.players.find((player: { id: string }) => player.id === alice.id).suckerTokens).toBe(tokens);
      await alicePage.getByTestId('token-menu-button').click();
    }
    await expectPressableDisabled(alicePage.getByTestId('token-option-mulligan'));
  } finally {
    await Promise.all([alicePage.context().close(), bobPage.context().close()]);
  }
});

test('local computer token menu enables turn-start actions after computer scores a turn', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { height: 852, width: 393 } });
  await context.addInitScript(() => {
    Math.random = () => 0;
  });
  const page = await context.newPage();

  await page.goto(e2eBaseUrl);
  await page.getByTestId('play-computer-button').click();
  await expect(page.getByTestId('game-screen')).toBeVisible();

  await waitForPressableEnabled(page.getByTestId('token-menu-button'));
  await page.getByTestId('token-menu-button').click();
  await waitForPressableEnabled(page.getByTestId('token-option-extra-roll'));
  await waitForPressableEnabled(page.getByTestId('token-option-mulligan'));
  await waitForPressableEnabled(page.getByTestId('token-option-sucker-deal'));
  await expectPressableDisabled(page.getByTestId('token-option-sucker-punch'));
  await page.getByTestId('token-menu-close-button').click();

  await page.getByTestId('roll-button').click();
  await waitForPressableEnabled(page.getByTestId('home-score-box-ones'));
  await page.getByTestId('home-score-box-ones').click();
  await expect(page.getByTestId('play-score-button')).toBeEnabled();
  await page.getByTestId('play-score-button').click();

  await expect(page.getByTestId('opponent-score-box-sucker')).toContainText('50', { timeout: 15_000 });
  await waitForPressableEnabled(page.getByTestId('token-menu-button'));
  await page.getByTestId('token-menu-button').click();

  await waitForPressableEnabled(page.getByTestId('token-option-extra-roll'));
  await waitForPressableEnabled(page.getByTestId('token-option-mulligan'));
  await waitForPressableEnabled(page.getByTestId('token-option-sucker-deal'));
  const suckerPunchOption = page.getByTestId('token-option-sucker-punch');
  await waitForPressableEnabled(suckerPunchOption);
  await suckerPunchOption.click();
  await expect(page.getByTestId('sucker-punch-chance-dialog')).toBeVisible();
  const suckerPunchDieTrack = page.getByTestId('sucker-punch-chance-die-track');
  await expect(suckerPunchDieTrack).toBeVisible();
  await expect
    .poll(async () =>
      page.getByTestId('sucker-punch-chance-dialog').evaluate((node) => {
        const panel = node.firstElementChild;
        return panel ? getComputedStyle(panel).transform : null;
      }),
    )
    .toBe('none');
  const chanceDieContainment = suckerPunchDieTrack.evaluate(
    (dieTrack) =>
      new Promise<{ bottom: number; left: number; right: number; top: number }>((resolve) => {
        const panel = dieTrack.closest('[data-testid="sucker-punch-chance-panel"]');
        if (!panel) {
          throw new Error('Sucker Punch chance panel was not found.');
        }

        const overflow = { bottom: 0, left: 0, right: 0, top: 0 };
        const startedAt = performance.now();
        const sample = () => {
          const dieRect = dieTrack.getBoundingClientRect();
          const panelRect = panel.getBoundingClientRect();
          overflow.bottom = Math.max(overflow.bottom, dieRect.bottom - panelRect.bottom);
          overflow.left = Math.max(overflow.left, panelRect.left - dieRect.left);
          overflow.right = Math.max(overflow.right, dieRect.right - panelRect.right);
          overflow.top = Math.max(overflow.top, panelRect.top - dieRect.top);

          if (performance.now() - startedAt >= 1_400) {
            resolve(overflow);
            return;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
  );
  await page.getByTestId('sucker-punch-chance-roll-button').click();
  await expect
    .poll(async () => suckerPunchDieTrack.evaluate((node) => getComputedStyle(node).transform), {
      intervals: [50, 50, 50, 100],
      timeout: 800,
    })
    .not.toBe('none');
  expect(await chanceDieContainment).toEqual({ bottom: 0, left: 0, right: 0, top: 0 });
  await expect(page.getByTestId('sucker-punch-chance-dialog')).toContainText(/Rolled [1-6]/, {
    timeout: 3_000,
  });
  await expect(page.getByTestId('sucker-punch-chance-dialog')).toContainText(/\d+% chance to land\./);
  await expect(page.getByTestId('sucker-punch-chance-roll-button')).toContainText('THROW PUNCH');
  await expect(suckerPunchDieTrack).toBeVisible();
  await page.getByTestId('sucker-punch-chance-roll-button').click();
  await expect(page.getByTestId('sucker-punch-chance-dialog')).toContainText(
    /Your punch landed!|They blocked your punch!/,
    {
      timeout: 3_000,
    },
  );
  await expect(page.getByTestId('sucker-punch-result-image')).toBeVisible();
  await expect(page.getByTestId('sucker-punch-chance-roll-button')).toContainText('CONTINUE');
  await page.getByTestId('sucker-punch-chance-roll-button').click();
  await expect(page.getByTestId('sucker-punch-chance-dialog')).toBeHidden();
  const punchedOpponentScore = page.getByTestId('opponent-score-box-sucker');
  await expect(punchedOpponentScore).toContainText('50');
  await page.waitForTimeout(1_700);
  await expect(punchedOpponentScore).not.toContainText('50');
});

test('landed Sucker Punch wipes the score after the notification', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { height: 852, width: 393 } });
  await context.addInitScript(() => {
    Math.random = () => 0;
  });
  const page = await context.newPage();

  await page.goto('/local');
  await expect(page.getByTestId('game-screen')).toBeVisible();
  await page.getByTestId('roll-button').click();
  const suckerScoreBox = page.getByTestId('home-score-box-sucker');
  await waitForPressableEnabled(suckerScoreBox);
  await suckerScoreBox.click();
  await expect(page.getByTestId('play-score-button')).toBeEnabled();
  await page.getByTestId('play-score-button').click();

  const notice = page.getByTestId('sucker-punch-notice');
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await expect(notice).toContainText('You got punched!');
  await expect(page.getByTestId('sucker-punch-recipient-result-image')).toBeVisible();
  await expect(page.getByTestId('sucker-punch-recipient-result-image')).toHaveAttribute(
    'aria-label',
    'You got punched!',
  );
  await expect(notice).toBeHidden({ timeout: 5_000 });
  await page.waitForTimeout(200);
  await expect(suckerScoreBox).toContainText('50');
  await page.waitForTimeout(100);
  const impact = page.getByTestId('sucker-punch-impact');
  await expect(impact).toBeVisible();
  const impactCenterBeforeGrowth = await impact.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.waitForTimeout(180);
  const impactCenterAfterGrowth = await impact.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  expect(impactCenterAfterGrowth.x).toBeCloseTo(impactCenterBeforeGrowth.x, 1);
  expect(impactCenterAfterGrowth.y).toBeCloseTo(impactCenterBeforeGrowth.y, 1);
  await page.waitForTimeout(1_420);
  await expect(suckerScoreBox).not.toContainText('50');
});

test('blocked Sucker Punch shows the blocked artwork to the target', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { height: 852, width: 393 } });
  await context.addInitScript(() => {
    Math.random = () => 0.99;
  });
  const page = await context.newPage();

  await page.goto('/local');
  await expect(page.getByTestId('game-screen')).toBeVisible();
  await page.getByTestId('roll-button').click();
  const suckerScoreBox = page.getByTestId('home-score-box-sucker');
  await waitForPressableEnabled(suckerScoreBox);
  await suckerScoreBox.click();
  await expect(page.getByTestId('play-score-button')).toBeEnabled();
  await page.getByTestId('play-score-button').click();

  const notice = page.getByTestId('sucker-punch-blocked-notice');
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await expect(notice).toContainText('You blocked their punch!');
  await expect(page.getByTestId('sucker-punch-recipient-result-image')).toBeVisible();
  await expect(page.getByTestId('sucker-punch-recipient-result-image')).toHaveAttribute(
    'aria-label',
    'You blocked their punch!',
  );
  await expect(notice).toBeHidden({ timeout: 5_000 });
  await expect(suckerScoreBox).toContainText('50');
});

test('rage quit flips the table, hands the opponent the win, and salts the quitter', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`rage-alice-${runId}`, 'Alice E2E');
  const bob = await createUser(`rage-bob-${runId}`, 'Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  try {
    const gameId = await createAcceptedGame(alicePage, bobPage);
    await openGameFromLobby(alicePage, gameId);
    await openGameFromLobby(bobPage, gameId);

    // Quitting is allowed while waiting on the opponent. Each tap insults the
    // quitter instead of quitting. Walking away cancels.
    await bobPage.getByTestId('game-menu-button').click();
    await bobPage.getByTestId('rage-quit-menu-item').click();
    await expect(bobPage.getByTestId('rage-quit-dialog')).toBeVisible();
    await expect(bobPage.getByTestId('rage-quit-button')).toHaveText('RAGE QUIT');
    await bobPage.getByTestId('rage-quit-button').click();
    await expect(bobPage.getByTestId('rage-quit-button')).not.toHaveText('RAGE QUIT');
    await bobPage.getByTestId('rage-quit-cancel-button').click();
    await expect(bobPage.getByTestId('rage-quit-dialog')).toHaveCount(0);
    expect((await loadGame(gameId)).status).toBe('active');

    // Reopening starts over. Pausing resets the streak, so twelve taps with a
    // breather in the middle still do not quit.
    await bobPage.getByTestId('game-menu-button').click();
    await bobPage.getByTestId('rage-quit-menu-item').click();
    const rageButton = bobPage.getByTestId('rage-quit-button');
    await expect(rageButton).toHaveText('RAGE QUIT');
    for (let tap = 0; tap < 6; tap += 1) {
      await rageButton.click();
    }
    // The streak resets quietly: the text only changes on a tap, and the next
    // tap taunts instead of insulting.
    const lastInsult = (await rageButton.textContent()) ?? '';
    await bobPage.waitForTimeout(1_000);
    await expect(rageButton).toHaveText(lastInsult);
    await rageButton.click();
    await expect(rageButton).toHaveText(/^(Too slow\.|That's not rage\.|Weak\. Again\.|Is that all you got\?)$/);
    for (let tap = 0; tap < 5; tap += 1) {
      await rageButton.click();
    }
    await bobPage.waitForTimeout(1_000);
    expect((await loadGame(gameId)).status).toBe('active');

    // Ten fast taps in a row flip the table.
    for (let tap = 0; tap < 10; tap += 1) {
      await rageButton.click();
    }

    await expect(bobPage.getByTestId('game-over-title')).toHaveText('You rage quit.', { timeout: 15_000 });
    await expect(bobPage.getByTestId('game-over-rematch-button')).toContainText('Breathe…');
    await expect(bobPage.getByTestId('game-over-rematch-button')).toBeDisabled();
    const saved = await loadGame(gameId);
    expect(saved.status).toBe('complete');
    expect(saved.winner_id).toBe(alice.id);
    expect(saved.state.rageQuit).toEqual({ playerId: bob.id });

    await expect(alicePage.getByTestId('game-over-title')).toHaveText('Victory by Tantrum!', { timeout: 15_000 });
    const insult = await sendRageQuitReply(alicePage);
    await expect(alicePage.getByTestId('rage-quit-reply')).toContainText(insult);
    await expect(alicePage.getByTestId('rage-quit-replies')).toHaveCount(0);
    await expect(bobPage.getByTestId('rage-quit-reply')).toContainText(insult, { timeout: 15_000 });
    await expect(bobPage.getByTestId('game-over-rematch-button')).toContainText('Quit quitting', { timeout: 8_000 });

    // The salt is public: Bob wears it in his own lobby and in Alice's history.
    await bobPage.getByTestId('game-over-close-button').click();
    await expect(bobPage.getByText('Hi, Bob E2E')).toBeVisible();
    await expect(bobPage.getByTestId('salt-badge')).toBeVisible({ timeout: 15_000 });

    await alicePage.getByTestId('game-over-close-button').click();
    await alicePage.getByTestId('completed-games-button').click();
    const completedGame = alicePage.getByTestId(`completed-game-${gameId}`);
    await expect(completedGame).toContainText('They rage quit');
    await expect(completedGame.getByTestId('salt-badge')).toBeVisible({ timeout: 15_000 });
  } finally {
    await Promise.all([alicePage.context().close(), bobPage.context().close()]);
  }
});

test('a finished game stays in the games list until its result is seen', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`seen-alice-${runId}`, 'Alice E2E');
  const bob = await createUser(`seen-bob-${runId}`, 'Bob E2E');
  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  let gameId = '';
  const showLobby = async (page: Page) => {
    await page.goto('/');
    await dismissTurnNotificationPrompt(page);
    await page.getByTestId('refresh-games-button').click();
  };
  const loadSeen = async () => {
    const { data, error } = await admin.from('game_players').select('player_id, result_seen_at').eq('game_id', gameId);
    assertNoError(error);
    return Object.fromEntries((data ?? []).map((row) => [row.player_id, Boolean(row.result_seen_at)]));
  };
  try {
    gameId = await createAcceptedGame(alicePage, bobPage);
    // Quitting through the API means neither player has seen the result yet.
    await invokeTestGameAction(bob, { gameId, type: 'rage_quit' });
    expect(await loadSeen()).toEqual({ [alice.id]: false, [bob.id]: false });

    // Bob looks once, and the game moves to his completed list.
    await showLobby(bobPage);
    await expect(bobPage.getByTestId(`game-status-${gameId}`)).toHaveText('You rage quit');
    await bobPage.getByTestId(`game-card-${gameId}`).click();
    await expect(bobPage.getByTestId('game-over-title')).toHaveText('You rage quit.', { timeout: 15_000 });
    await bobPage.getByTestId('game-over-close-button').click();
    await expect.poll(loadSeen).toEqual({ [alice.id]: false, [bob.id]: true });
    await expect(bobPage.getByTestId(`game-card-${gameId}`)).toHaveCount(0);

    // Alice has not looked yet. Her game waits at the top with a nudge to insult.
    await showLobby(alicePage);
    await expect(alicePage.getByTestId(`game-status-${gameId}`)).toHaveText('They rage quit');
    await expect(alicePage.getByTestId(`game-hint-${gameId}`)).toHaveText('Tap to send an insult.');
    await alicePage.getByTestId(`game-card-${gameId}`).click();
    const insult = await sendRageQuitReply(alicePage);
    await expect(alicePage.getByTestId('rage-quit-reply')).toContainText(insult);
    await alicePage.getByTestId('game-over-close-button').click();
    await expect(alicePage.getByTestId(`game-card-${gameId}`)).toHaveCount(0);
    await alicePage.getByTestId('completed-games-button').click();
    await expect(alicePage.getByTestId(`completed-game-${gameId}`)).toBeVisible();

    // The insult puts the game back in Bob's list until he reads it.
    await showLobby(bobPage);
    await expect(bobPage.getByTestId(`game-hint-${gameId}`)).toHaveText(`Alice E2E: “${insult}”`);
    await bobPage.getByTestId(`game-card-${gameId}`).click();
    await expect(bobPage.getByTestId('rage-quit-reply')).toContainText(insult, { timeout: 15_000 });
    await bobPage.getByTestId('game-over-close-button').click();
    await expect(bobPage.getByTestId(`game-card-${gameId}`)).toHaveCount(0);
    await expect.poll(loadSeen).toEqual({ [alice.id]: true, [bob.id]: true });
  } finally {
    await Promise.all([alicePage.context().close(), bobPage.context().close()]);
  }
});

test('a player can add and remove a profile avatar in the PWA', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const player = await createUser(`avatar-${runId}`, 'Avatar E2E');
  const impersonator = await createUser(`avatar-copy-${runId}`, 'Avatar Copy E2E');
  const page = await openAuthedPage(browser, player);

  await page.getByTestId('profile-button').click();
  await expect(page.getByTestId('profile-avatar')).toBeVisible();
  await expect(page.getByTestId('profile-avatar-image')).toHaveCount(0);

  await page.getByTestId('profile-avatar-button').click();
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('choose-avatar-library').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles('assets/icon.png');

  await expect(page.getByText('Profile photo updated.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('profile-avatar-image')).toBeVisible();
  await expect(page.getByTestId('profile-avatar-section')).toHaveScreenshot('profile-avatar.png');
  await expect
    .poll(async () => {
      const { data, error } = await admin.from('profiles').select('avatar_url').eq('id', player.id).single();
      assertNoError(error);
      return data?.avatar_url ?? null;
    })
    .toMatch(/\/storage\/v1\/object\/public\/avatars\//);
  const { data: avatarProfile, error: avatarProfileError } = await admin
    .from('profiles')
    .select('avatar_url')
    .eq('id', player.id)
    .single();
  assertNoError(avatarProfileError);
  const avatarUrl = avatarProfile?.avatar_url ?? null;

  const { error: copyError } = await admin.from('profiles').update({ avatar_url: avatarUrl }).eq('id', impersonator.id);
  assertNoError(copyError);
  const impersonatorPage = await openAuthedPage(browser, impersonator);
  await impersonatorPage.getByTestId('profile-button').click();
  await expect(impersonatorPage.getByTestId('profile-avatar-image')).toHaveCount(0);

  await page.reload();
  await page.getByTestId('profile-button').click();
  await expect(page.getByTestId('profile-avatar-image')).toBeVisible();
  await page.getByTestId('screen-header-back-button').click();
  await page.getByTestId('play-computer-button').click();
  await expect(page.getByTestId('home-player-avatar-image')).toBeVisible();
  await page.getByLabel('Back to games').click();
  await page.getByTestId('profile-button').click();
  await page.getByTestId('profile-avatar-button').click();
  await page.getByTestId('remove-avatar').click();
  await expect(page.getByText('Profile photo removed.')).toBeVisible();
  await expect(page.getByTestId('profile-avatar-image')).toHaveCount(0);
  await expect
    .poll(async () => {
      const { data, error } = await admin.storage.from('avatars').list(player.id);
      assertNoError(error);
      return data?.filter((object) => object.name !== '.emptyFolderPlaceholder').length ?? 0;
    })
    .toBe(0);
});

test('an email-code account can set a password and use it to sign in', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const player = await createUser(`password-${runId}`, 'Password E2E');
  const password = 'SuckerTest9!';
  const page = await openAuthedPage(browser, player);

  await page.getByTestId('profile-button').click();
  await expect(page.getByTestId('new-password-input')).toHaveCount(0);
  await page.getByTestId('open-password-page-button').click();
  await expect(page.getByTestId('password-page')).toBeVisible();
  await page.getByTestId('new-password-input').fill('unfinished-password');
  await page.getByTestId('confirm-password-input').fill('unfinished-password');
  await page.getByRole('button', { name: 'Back from Password', exact: true }).click();
  await expect(page.getByTestId('save-profile-button')).toBeVisible();
  await page.getByTestId('open-password-page-button').click();
  await expect(page.getByTestId('new-password-input')).toHaveValue('');
  await expect(page.getByTestId('confirm-password-input')).toHaveValue('');
  const passwordSection = page.getByTestId('account-password-section');
  await passwordSection.scrollIntoViewIfNeeded();
  const [shellBox, passwordSectionBox] = await Promise.all([
    page.getByTestId('multiplayer-lobby-shell').boundingBox(),
    passwordSection.boundingBox(),
  ]);
  expect(shellBox).not.toBeNull();
  expect(passwordSectionBox).not.toBeNull();
  expect(passwordSectionBox!.x).toBeGreaterThanOrEqual(shellBox!.x);
  expect(passwordSectionBox!.x + passwordSectionBox!.width).toBeLessThanOrEqual(shellBox!.x + shellBox!.width);
  await expect(passwordSection).toHaveScreenshot('profile-password-section.png', {
    mask: [page.getByTestId('account-email')],
    maskColor: '#FFF3C2',
  });
  await page.getByTestId('new-password-input').fill(password);
  await page.getByTestId('confirm-password-input').fill(password);
  await expect(page.getByTestId('set-password-button')).toBeEnabled();
  await page.getByTestId('set-password-button').click();
  await expect(page.getByText('Password updated. You can now sign in with your email and password.')).toBeVisible();
  await expect(page.getByTestId('new-password-input')).toHaveValue('');
  await expect(page.getByTestId('confirm-password-input')).toHaveValue('');
  await page.context().close();

  const signInContext = await browser.newContext({ viewport: { height: 852, width: 393 } });
  const signInPage = await signInContext.newPage();
  await signInPage.goto('/');
  await signInPage.getByTestId('toggle-password-login').click();
  await signInPage.getByTestId('login-email-input').fill(player.email);
  await signInPage.getByTestId('login-password-input').fill(password);
  await signInPage.getByTestId('password-sign-in-button').click();
  await expect(signInPage.getByText(`Hi, ${player.displayName}`)).toBeVisible({ timeout: 30_000 });
  await signInContext.close();
});

test('player avatars open separate overall stats pages', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`stats-alice-${runId}`, 'Alice Stats E2E');
  const bob = await createUser(`stats-bob-${runId}`, 'Bob Stats E2E');
  await Promise.all([seedProfileAvatar(alice.id), seedProfileAvatar(bob.id)]);

  const alicePage = await openAuthedPage(browser, alice);
  const bobPage = await openAuthedPage(browser, bob);
  const gameId = await createAcceptedGame(alicePage, bobPage);

  const inserted = await Promise.all([
    admin.from('head_to_head_stats').insert({
      average_score: 150,
      games_played: 2,
      highest_score: 190,
      losses: 1,
      opponent_id: bob.id,
      player_id: alice.id,
      total_score: 300,
      wins: 1,
    }),
    admin.from('head_to_head_stats').insert({
      average_score: 165,
      games_played: 2,
      highest_score: 210,
      losses: 1,
      opponent_id: alice.id,
      player_id: bob.id,
      total_score: 330,
      wins: 1,
    }),
  ]);
  inserted.forEach((result) => assertNoError(result.error));

  await openGameFromLobby(alicePage, gameId);
  const homeAvatarButton = alicePage.getByTestId('home-player-avatar-stats-button');
  const opponentAvatarButton = alicePage.getByTestId('opponent-player-avatar-stats-button');
  await expect(homeAvatarButton).toHaveAccessibleName(`View ${alice.displayName}'s stats`);
  await expect(opponentAvatarButton).toHaveAccessibleName(`View ${bob.displayName}'s stats`);

  await homeAvatarButton.click();
  const playerStatsPage = alicePage.getByTestId('player-stats-page-overlay');
  await expect(playerStatsPage).toBeVisible();
  await expect(alicePage.getByTestId('player-stats-name')).toHaveText(alice.displayName);
  await expect(alicePage.getByTestId('player-stats-avatar-image')).toBeVisible();
  await expect(playerStatsPage.getByText('1-1')).toBeVisible();
  await expectNoSeriousAccessibilityViolations(alicePage);

  await alicePage.getByTestId('player-stats-back-button').click();
  await expect(playerStatsPage).toHaveCount(0);
  await expect(homeAvatarButton).toBeFocused();

  await alicePage.getByTestId('game-menu-button').click();
  await alicePage.getByTestId('game-stats-menu-item').click();

  const headToHeadPage = alicePage.getByTestId('stats-page-overlay');
  await expect(headToHeadPage).toBeVisible();
  await expect(headToHeadPage.getByText('Current Game')).toHaveCount(0);
  await expect(headToHeadPage.getByText('Overall Player Stats')).toHaveCount(0);
  await alicePage.getByTestId('stats-page-close-button').click();

  await opponentAvatarButton.click();
  await expect(playerStatsPage).toBeVisible();
  await expect(alicePage.getByTestId('player-stats-name')).toHaveText(bob.displayName);
  await expect(alicePage.getByTestId('player-stats-avatar-image')).toBeVisible();
  await expect(playerStatsPage.getByText('165', { exact: true })).toBeVisible();
  await expectNoSeriousAccessibilityViolations(alicePage);

  await alicePage.context().close();
  await bobPage.context().close();
});

test('Hall of Suckers opens the same player profile with head-to-head stats', async ({ browser }) => {
  const runId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const alice = await createUser(`hall-alice-${runId}`, 'Alice Hall E2E');
  const bob = await createUser(`hall-bob-${runId}`, 'Bob Hall E2E');

  const inserted = await Promise.all([
    admin.from('head_to_head_stats').insert({
      average_score: 150,
      games_played: 2,
      highest_score: 190,
      losses: 1,
      opponent_id: bob.id,
      player_id: alice.id,
      total_score: 300,
      wins: 1,
    }),
    admin.from('head_to_head_stats').insert({
      average_score: 165,
      games_played: 2,
      highest_score: 210,
      losses: 1,
      opponent_id: alice.id,
      player_id: bob.id,
      total_score: 330,
      wins: 1,
    }),
    // Far above any rating other tests can reach, so Bob tops the board. With no
    // uncertainty, the shown rating is the rating itself.
    admin
      .from('player_standings')
      .insert({ best_win_streak: 4, player_id: bob.id, rated_games: 6, rating: 4321, rating_deviation: 0 }),
  ]);
  inserted.forEach((result) => assertNoError(result.error));

  const alicePage = await openAuthedPage(browser, alice);
  await alicePage.getByTestId('community-button').click();
  await alicePage.getByTestId(`leaderboard-row-${bob.id}`).click();

  const playerStatsPage = alicePage.getByTestId('player-stats-page-overlay');
  await expect(playerStatsPage).toBeVisible();
  await expect(alicePage.getByTestId('player-stats-name')).toHaveText(bob.displayName);
  await expect(alicePage.getByTestId('player-stats-rank')).toHaveText('#1 in the world');
  await expect(playerStatsPage.getByText('4321').first()).toBeVisible();
  await expect(alicePage.getByTestId('player-stats-start-game-button')).toBeVisible();
  await alicePage.getByTestId('player-section-ranks').click();
  await expect(alicePage.getByTestId('player-ranking-rating')).toContainText('#1');
  await expect(alicePage.getByTestId('player-ranking-win_streak')).toBeVisible();
  await expectNoSeriousAccessibilityViolations(alicePage);

  // A ranking opens that leaderboard.
  await alicePage.getByTestId('player-ranking-win_streak').click();
  await expect(playerStatsPage).toHaveCount(0);
  await expect(alicePage.getByTestId('leaderboard-tab-win_streak')).toHaveAttribute('aria-selected', 'true');
  await alicePage.getByTestId(`leaderboard-row-${bob.id}`).click();
  await expect(alicePage.getByTestId('player-stats-name')).toHaveText(bob.displayName);

  await alicePage.getByTestId('player-section-headToHead').click();
  await expect(playerStatsPage.getByTestId('head-to-head-stats-comparison').getByText('Your Record')).toBeVisible();
  await expect(
    playerStatsPage.getByTestId('head-to-head-stats-comparison').getByText('210', { exact: true }),
  ).toBeVisible();

  await alicePage.getByTestId('player-stats-back-button').click();
  await expect(playerStatsPage).toHaveCount(0);
  await expect(alicePage.getByTestId('leaderboard-panel')).toBeVisible();

  // The same profile opened from a game returns to the lobby on that board.
  const bobPage = await openAuthedPage(browser, bob);
  await alicePage.goto('/');
  const gameId = await createAcceptedGame(alicePage, bobPage);
  await openGameFromLobby(alicePage, gameId);
  await alicePage.getByTestId('opponent-player-avatar-stats-button').click();
  await expect(alicePage.getByTestId('player-stats-name')).toHaveText(bob.displayName);
  await alicePage.getByTestId('player-section-ranks').click();
  await alicePage.getByTestId('player-ranking-rating').click();
  await expect(alicePage.getByTestId('leaderboard-tab-rating')).toHaveAttribute('aria-selected', 'true');
  await expect(alicePage.getByTestId(`leaderboard-row-${bob.id}`)).toBeVisible();

  await alicePage.context().close();
  await bobPage.context().close();
});

async function openAuthedPage(
  browser: Browser,
  user: TestUser,
  pushEndpoint?: string,
  unsubscribeResult: 'success' | 'false' | 'error' = 'success',
  snoozePrompt = true,
  beforeNavigate?: (page: Page) => void,
) {
  const context = await browser.newContext({ viewport: { height: 852, width: 393 } });
  const session = await createSession(user.email);
  await context.addInitScript(
    ({ endpoint, unsubscribeResult, snoozePrompt }) => {
      if (snoozePrompt) localStorage.setItem('sucker.webPushPromptDismissedAt', String(Date.now()));
      const testWindow = window as Window & { PushManager?: unknown };
      const testNavigator = navigator as Navigator & { serviceWorker?: unknown };

      Object.defineProperty(testWindow, 'Notification', {
        configurable: true,
        value: {
          permission: endpoint ? 'granted' : 'default',
          requestPermission: async () => 'default',
        },
      });

      if (!('PushManager' in testWindow)) {
        Object.defineProperty(testWindow, 'PushManager', {
          configurable: true,
          value: function PushManager() {},
        });
      }

      if (endpoint) {
        const subscription = {
          endpoint,
          toJSON: () => ({ endpoint, keys: { auth: 'test-auth', p256dh: 'test-key' } }),
          unsubscribe: async () => {
            if (unsubscribeResult === 'error') throw new Error('Provider unavailable');
            return unsubscribeResult !== 'false';
          },
        };
        const registration = {
          pushManager: { getSubscription: async () => subscription, subscribe: async () => subscription },
        };
        const serviceWorker = Object.assign(new EventTarget(), {
          register: async () => registration,
          getRegistration: async () => registration,
          ready: Promise.resolve(registration),
        });
        Object.defineProperty(testNavigator, 'serviceWorker', { configurable: true, value: serviceWorker });
      } else if (!('serviceWorker' in testNavigator)) {
        Object.defineProperty(testNavigator, 'serviceWorker', {
          configurable: true,
          value: {},
        });
      }
    },
    { endpoint: pushEndpoint, unsubscribeResult, snoozePrompt },
  );
  await context.addInitScript(
    ({ accessToken, refreshToken, supabaseAnonKey, supabaseUrl }) => {
      (
        window as typeof window & {
          __SUCKER_E2E_MULTIPLAYER_CONFIG__?: {
            accessToken: string;
            refreshToken: string;
            supabaseAnonKey: string;
            supabaseUrl: string;
          };
        }
      ).__SUCKER_E2E_MULTIPLAYER_CONFIG__ = { accessToken, refreshToken, supabaseAnonKey, supabaseUrl };
    },
    {
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      supabaseAnonKey: anonKey,
      supabaseUrl,
    },
  );
  const page = await context.newPage();
  const failedResponses = captureFailedResponses(page);

  beforeNavigate?.(page);
  await page.goto('/');
  try {
    await expect(page.getByText(`Hi, ${user.displayName}`)).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    const details = await describePage(page, failedResponses);
    const message = error instanceof Error ? error.message : String(error);
    await context.close().catch(() => undefined);
    throw new Error(`Authenticated lobby did not render.\n${details}\nOriginal error: ${message}`);
  }
  pageUsers.set(page, user);
  return page;
}

async function expectNoSeriousAccessibilityViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  const violations = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({
      description: violation.description,
      id: violation.id,
      nodes: violation.nodes
        // axe joins the Roll button's separate text blocks into "ROLL4LEFT", which no name can
        // contain; its name "Roll dice" already starts with the visible word.
        .filter((node) => violation.id !== 'label-content-name-mismatch' || !node.html.includes('"roll-button"'))
        .map((node) => ({
          failureSummary: node.failureSummary,
          html: node.html,
          target: node.target.join(' '),
        })),
    }))
    .filter((violation) => violation.nodes.length > 0);
  expect(violations).toEqual([]);
}

function captureFailedResponses(page: Page) {
  const failedResponses: string[] = [];
  page.on('response', (response) => {
    if (response.status() < 400) {
      return;
    }

    void response
      .text()
      .then((body) => {
        failedResponses.push(`${response.status()} ${response.url()}\n${body.slice(0, 2_000)}`);
      })
      .catch((error) => {
        failedResponses.push(
          `${response.status()} ${response.url()}\nUnable to read response body: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  });
  return failedResponses;
}

async function describePage(page: Page, failedResponses: string[]) {
  const testIds = await page
    .locator('[data-testid]')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => node.getAttribute('data-testid'))
        .filter(Boolean)
        .slice(0, 20),
    )
    .catch(() => []);
  const bodyText = await page
    .locator('body')
    .innerText({ timeout: 1_000 })
    .catch((error) => `Unable to read body text: ${error instanceof Error ? error.message : String(error)}`);
  const bodyHtml = await page
    .locator('body')
    .evaluate((body) => body.innerHTML.slice(0, 1_000))
    .catch((error) => `Unable to read body HTML: ${error instanceof Error ? error.message : String(error)}`);

  return [
    `url: ${page.url()}`,
    `title: ${await page.title().catch(() => '')}`,
    `test ids: ${testIds.join(', ') || '(none)'}`,
    `body text: ${bodyText.slice(0, 1_000)}`,
    `body html: ${bodyHtml}`,
    `failed responses: ${failedResponses.join('\n---\n') || '(none)'}`,
    `script responses: ${await describeScriptResponses(page)}`,
  ].join('\n');
}

async function describeScriptResponses(page: Page) {
  const scriptUrls = await page
    .locator('script[src]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).src).filter(Boolean))
    .catch(() => []);

  if (scriptUrls.length === 0) {
    return '(none)';
  }

  const responses = await Promise.all(
    scriptUrls.map(async (scriptUrl) => {
      try {
        const response = await page.request.get(scriptUrl, { timeout: 15_000 });
        const body = await response.text();
        return `${response.status()} ${scriptUrl}\n${body.slice(0, 2_000)}`;
      } catch (error) {
        return `${scriptUrl}\nUnable to request script: ${error instanceof Error ? error.message : String(error)}`;
      }
    }),
  );

  return responses.join('\n---\n');
}

async function waitForPressableEnabled(locator: Locator) {
  await expect
    .poll(async () => {
      return locator.evaluate((node) => node.getAttribute('aria-disabled') === 'true');
    })
    .toBe(false);
}

async function expectPressableDisabled(locator: Locator) {
  await expect
    .poll(async () => {
      return locator.evaluate((node) => node.getAttribute('aria-disabled') === 'true');
    })
    .toBe(true);
}

async function openGameFromLobby(page: Page, gameId: string) {
  await page.goto('/');
  await expect(page.getByTestId('refresh-games-button')).toBeVisible();
  await dismissTurnNotificationPrompt(page);
  await page.getByTestId('refresh-games-button').click();
  await expect(page.getByTestId(`game-card-${gameId}`)).toBeVisible();
  await dismissTurnNotificationPrompt(page);
  await page.getByTestId(`game-card-${gameId}`).click();
}

// Invitation UI is covered by the full two-player smoke test. Focused tests
// create the same server-owned game through the authenticated action API.
const pageUsers = new WeakMap<Page, TestUser>();
async function createAcceptedGame(creatorPage: Page, joinerPage: Page) {
  const creator = pageUsers.get(creatorPage)!;
  const joiner = pageUsers.get(joinerPage)!;
  // The challenged player goes first, so the joiner challenges the creator.
  const { game } = await invokeTestGameAction(joiner, { type: 'create_game', opponentProfileId: creator.id });
  return game.id;
}

// Sends the first insult offered, and returns it.
async function sendRageQuitReply(page: Page) {
  const reply = page.locator('[data-testid^="rage-quit-reply-"]').first();
  const insult = await reply.innerText();
  await reply.click();
  return insult;
}

async function openGameFromNotification(page: Page, gameId: string) {
  await page.evaluate((targetGameId) => {
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent('message', {
        data: {
          gameId: targetGameId,
          type: 'sucker.notification-click',
          url: `/?game=${encodeURIComponent(targetGameId)}`,
        },
      }),
    );
  }, gameId);
  await expect(page.getByTestId('game-screen')).toBeVisible();
}

async function dismissTurnNotificationPrompt(page: Page) {
  const prompt = page.getByTestId('turn-notification-prompt');
  const appeared = await prompt.isVisible();
  if (appeared) {
    await page.getByTestId('turn-notification-not-now').click();
  }
}

function observeEmailGreeting({ email, storageKey }: { email: string; storageKey: string }) {
  const observerWindow = window as typeof window & {
    __SUCKER_E2E_EMAIL_GREETING_OBSERVER__?: MutationObserver;
  };
  const startObserving = () => {
    observerWindow.__SUCKER_E2E_EMAIL_GREETING_OBSERVER__?.disconnect();
    const checkGreeting = () => {
      if (document.body.textContent?.includes(`Hi, ${email}`)) {
        sessionStorage.setItem(storageKey, 'true');
      }
    };
    const observer = new MutationObserver(checkGreeting);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    observerWindow.__SUCKER_E2E_EMAIL_GREETING_OBSERVER__ = observer;
    checkGreeting();
  };

  if (document.body) {
    startObserving();
  } else {
    document.addEventListener('DOMContentLoaded', startObserving, { once: true });
  }
}

async function createUser(slug: string, displayName: string): Promise<TestUser> {
  const email = `${slug}@example.test`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  });
  assertNoError(createError);
  if (!created.user) {
    throw new Error(`Unable to create ${displayName}.`);
  }

  // Preserve random entropy within the 24-character username limit. Truncating
  // the slug used to discard the UUID and collide between concurrent tests.
  await upsertProfile(created.user.id, displayName, `e2e_${created.user.id.replaceAll('-', '').slice(0, 20)}`);

  return {
    displayName,
    email,
    id: created.user.id,
  };
}

async function seedProfileAvatar(profileId: string) {
  const avatarPath = `${profileId}/keep-playing.png`;
  const { error: uploadError } = await admin.storage
    .from('avatars')
    .upload(avatarPath, await readFile('assets/icon.png'), {
      contentType: 'image/png',
      upsert: true,
    });
  assertNoError(uploadError);

  const avatarUrl = admin.storage.from('avatars').getPublicUrl(avatarPath).data.publicUrl;
  const { error: profileError } = await admin.from('profiles').update({ avatar_url: avatarUrl }).eq('id', profileId);
  assertNoError(profileError);
  return avatarUrl;
}

async function upsertProfile(id: string, displayName: string, username: string) {
  const { error } = await admin.from('profiles').upsert({
    display_name: displayName,
    id,
    username,
  });
  assertNoError(error);
}

const sessions = new Map<string, Awaited<ReturnType<typeof createSession>>>();
async function getActionSession(email: string) {
  const cached = sessions.get(email);
  if (cached && (cached.expires_at ?? 0) > Date.now() / 1000 + 60) return cached;
  const session = await createSession(email);
  sessions.set(email, session);
  return session;
}

async function createSession(email: string) {
  const { data, error } = await admin.auth.admin.generateLink({
    email,
    type: 'magiclink',
    options: { redirectTo: e2eBaseUrl },
  });
  assertNoError(error);

  const tokenHash = data.properties?.hashed_token;
  if (!tokenHash) {
    throw new Error(`Unable to generate a sign-in token for ${email}.`);
  }

  const client = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: verified, error: verifyError } = await client.auth.verifyOtp({
    token_hash: tokenHash,
    type: 'magiclink',
  });
  assertNoError(verifyError);
  if (!verified.session) {
    throw new Error(`Unable to create a test session for ${email}.`);
  }
  return verified.session;
}

async function waitForAcceptedGame(inviteCode: string) {
  const gameId = await expect
    .poll(async () => {
      const { data, error } = await admin
        .from('game_invites')
        .select('game_id, status')
        .eq('invite_code', inviteCode)
        .maybeSingle();
      assertNoError(error);
      return data?.status === 'accepted' ? data.game_id : null;
    })
    .not.toBeNull()
    .then(async () => {
      const { data, error } = await admin.from('game_invites').select('game_id').eq('invite_code', inviteCode).single();
      assertNoError(error);
      if (!data) {
        throw new Error(`Invite ${inviteCode} was not found.`);
      }
      return data.game_id;
    });

  await expect
    .poll(async () => {
      const game = await loadGame(gameId);
      return game.status === 'active' ? game.current_player_id : null;
    })
    .not.toBeNull();
  return gameId;
}

async function loadGame(gameId: string) {
  const { data, error } = await admin.from('games').select('*').eq('id', gameId).single();
  assertNoError(error);
  if (!data) {
    throw new Error(`Game ${gameId} was not found.`);
  }
  return data;
}

async function loadGameStatus(gameId: string) {
  const game = await loadGame(gameId);
  return game.status;
}

async function loadTurnCount(gameId: string) {
  const { count, error } = await admin.from('turns').select('id', { count: 'exact', head: true }).eq('game_id', gameId);
  assertNoError(error);
  return count ?? 0;
}

async function loadActionTypes(gameId: string) {
  const { data, error } = await admin
    .from('turn_actions')
    .select('action_type')
    .eq('game_id', gameId)
    .order('created_at');
  assertNoError(error);
  return (data ?? []).map((action) => action.action_type);
}

async function seedUpperBonusSetup(gameId: string, playerId: string) {
  const game = await loadGame(gameId);
  const state = game.state as {
    currentPlayerIndex: number;
    players: Array<{
      id: string;
      scorecard: Record<(typeof scoreCategories)[number], number | null>;
    }>;
  };
  const playerIndex = state.players.findIndex((player) => player.id === playerId);
  if (playerIndex < 0) {
    throw new Error(`Player ${playerId} was not found in game ${gameId}.`);
  }

  const seededState = {
    ...state,
    currentPlayerIndex: playerIndex,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    phase: 'rolling',
    players: state.players.map((player) =>
      player.id === playerId
        ? {
            ...player,
            scorecard: {
              ...player.scorecard,
              fives: 15,
              fours: 20,
              ones: null,
              sixes: 0,
              threes: 15,
              twos: 8,
            },
          }
        : player,
    ),
    rollNumber: 0,
  };
  const { error } = await admin
    .from('games')
    .update({ current_player_id: playerId, state: seededState, status: 'active' })
    .eq('id', gameId);
  assertNoError(error);
}

async function completeGameForScreenshot(gameId: string, winnerPlayerId: string) {
  const game = await loadGame(gameId);
  const state = game.state as {
    players: Array<{
      id: string;
      scorecard: Record<(typeof scoreCategories)[number], number | null>;
      suckerBonusCategories: string[];
      suckerTokens: number;
    }>;
  };
  const completedState = {
    ...state,
    currentPlayerIndex: 0,
    dice: [1, 1, 1, 1, 1],
    extraRollsAvailable: 0,
    held: [false, false, false, false, false],
    phase: 'complete',
    players: state.players.map((player) => ({
      ...player,
      scorecard: Object.fromEntries(
        scoreCategories.map((category) => [
          category,
          player.id === winnerPlayerId && category === 'chance' ? 1 : (player.scorecard[category] ?? 0),
        ]),
      ) as Record<(typeof scoreCategories)[number], number>,
    })),
    rollNumber: 0,
  };
  const completedAt = new Date().toISOString();
  const { error } = await admin
    .from('games')
    .update({
      completed_at: completedAt,
      current_player_id: null,
      state: completedState,
      status: 'complete',
      winner_id: winnerPlayerId,
    })
    .eq('id', gameId);
  assertNoError(error);

  for (const player of completedState.players) {
    const { error: playerError } = await admin
      .from('game_players')
      .update({
        final_score: player.id === winnerPlayerId ? 1 : 0,
        sucker_tokens: player.suckerTokens,
        upper_bonus_awarded: false,
      })
      .eq('game_id', gameId)
      .eq('player_id', player.id);
    assertNoError(playerError);
  }
}

function assertNoError(error: unknown) {
  if (error) {
    throw new Error(error instanceof Error ? error.message : JSON.stringify(error));
  }
}

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }
  return value;
}
