import { expect, test, type Page } from '@playwright/test';
import { featCatalog } from '../shared/feats';
import { createGame, scoreCategories } from '../shared/game';

const user = {
  id: '00000000-0000-4000-8000-000000000021',
  email: 'recap@example.test',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};
const gameId = '00000000-0000-4000-8000-000000000023';
const opponentId = '00000000-0000-4000-8000-000000000022';

const leaderIds = Array.from(
  { length: 25 },
  (_, index) => `00000000-0000-4000-8000-0000000002${String(index).padStart(2, '0')}`,
);

type SendOutcome = 'dropped' | 'rejected' | 'sent';

// A finished online game the signed-in player won, served without a backend.
async function serveFinishedGame(
  page: Page,
  sends: SendOutcome[] = ['sent'],
  recap: { actions?: object[]; featKeys?: string[]; turns?: object[] } = {},
) {
  const state = createGame(['Recap Tester', 'Opponent']);
  state.id = gameId;
  state.phase = 'complete';
  state.players.forEach((player, index) => {
    player.id = index === 0 ? user.id : opponentId;
    for (const category of scoreCategories) player.scorecard[category] = 0;
    player.scorecard.chance = index === 0 ? 25 : 10;
  });
  const game = {
    id: gameId,
    state,
    status: 'complete',
    created_by: user.id,
    current_player_id: null,
    created_at: user.created_at,
    updated_at: '2026-01-02T00:00:00Z',
    completed_at: '2026-01-02T00:00:00Z',
    last_turn_id: null,
    winner_id: user.id,
  };
  const accessToken =
    [
      { alg: 'HS256', typ: 'JWT' },
      { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' },
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
      .join('.') + '.test-only-signature';
  await page.addInitScript(
    ({ accessToken }) => {
      (window as typeof window & { __SUCKER_E2E_MULTIPLAYER_CONFIG__?: unknown }).__SUCKER_E2E_MULTIPLAYER_CONFIG__ = {
        accessToken,
        refreshToken: 'test-only-refresh',
      };
    },
    { accessToken },
  );

  const requestIds: string[] = [];
  const network = { requestIds, sends };
  await page.route(/\/functions\/v1\/game-action/, async (route) => {
    const action = route.request().postDataJSON() as { lineId: string; requestId: string };
    requestIds.push(action.requestId);
    const outcome = network.sends.length > 1 ? network.sends.shift() : network.sends[0];
    if (outcome === 'dropped') return route.abort('internetdisconnected');
    if (outcome === 'rejected')
      return route.fulfill({ json: { error: 'Choose one of the available lines.' }, status: 400 });
    state.partingShots = [{ lineId: action.lineId, playerId: user.id } as never];
    return route.fulfill({ json: { game } });
  });
  await page.route(/\/(?:auth|rest)\/v1\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') return route.fulfill({ json: user });
    if (url.pathname === '/rest/v1/profiles') {
      const ids = url.searchParams.get('id') ?? '';
      if (ids.startsWith('in.')) {
        return route.fulfill({
          json: state.players
            .filter((player) => ids.includes(player.id))
            .map((player) => ({ id: player.id, display_name: player.name, username: null, avatar_url: null })),
        });
      }
      return route.fulfill({
        json: { id: user.id, display_name: 'Recap Tester', username: 'recap_tester', avatar_url: null },
      });
    }
    if (url.pathname === '/rest/v1/rage_quits') {
      return route.fulfill({ json: [{ player_id: opponentId, created_at: new Date().toISOString() }] });
    }
    if (url.pathname === '/rest/v1/rpc/get_game_recap') {
      return route.fulfill({
        json: {
          actions: recap.actions ?? [],
          game: { completed_at: game.completed_at, id: gameId, state },
          players: state.players.map((player) => ({
            avatar_url: null,
            display_name: player.name,
            feat_keys: player.id === user.id ? (recap.featKeys ?? []) : [],
            player_id: player.id,
            rating_after: 1000,
            rating_before: 1000,
            username: null,
          })),
          turns: recap.turns ?? [],
        },
      });
    }
    if (url.pathname === '/rest/v1/rpc/get_profile_recent_games') {
      return route.fulfill({
        json: [
          {
            completed_at: game.completed_at,
            game_id: gameId,
            opponent_avatar_url: null,
            opponent_id: opponentId,
            opponent_name: 'Opponent',
            opponent_score: 10,
            player_avatar_url: null,
            player_id: user.id,
            player_name: 'Recap Tester',
            player_score: 25,
            winner_id: user.id,
          },
        ],
      });
    }
    if (url.pathname === '/rest/v1/rpc/get_leaderboard') {
      return route.fulfill({
        json: leaderIds.map((playerId, index) => ({
          avatar_url: null,
          display_name: `Leader ${index + 1}`,
          game_id: game.id,
          is_me: false,
          player_id: playerId,
          rank: index + 1,
          sample_size: 1,
          username: null,
          value: 25,
        })),
      });
    }
    if (url.pathname === '/rest/v1/games') {
      if (url.searchParams.get('id') === `eq.${gameId}`) return route.fulfill({ json: game });
      return route.fulfill({ json: url.searchParams.get('status') === 'eq.complete' ? [game] : [] });
    }
    return route.fulfill({ json: [] });
  });
  return network;
}

async function openGame(page: Page) {
  // The games list takes the test session; the game then reads the stored one.
  await page.goto('/');
  await expect(page.getByText('Hi, Recap Tester')).toBeVisible();
  await page.goto(`/game/${gameId}`);
}

async function openSheetAndSend(page: Page) {
  await page.getByTestId('parting-shot-open').click();
  await expect(page.getByTestId('parting-shot-sheet')).toBeVisible();
  await page.getByTestId('parting-shot-sheet').getByRole('radio').first().click();
  await page.getByTestId('parting-shot-send').click();
}

test('a last word that loses its connection keeps trying and lands once', async ({ page }, testInfo) => {
  // One tap tries three times; the app then retries in the background.
  const network = await serveFinishedGame(page, ['dropped']);
  await openGame(page);
  await openSheetAndSend(page);

  await expect(page.getByTestId('parting-shot-queued')).toBeVisible();
  await expect(page.getByTestId('parting-shot-error')).toHaveCount(0);
  await expect(page.getByTestId('parting-shot-send')).toBeDisabled();
  await expect(page.getByTestId('parting-shot-sheet').getByRole('radio').last()).toBeDisabled();
  await expect(page.getByTestId('parting-shot-cancel')).toHaveText('Close');
  await page.screenshot({ path: testInfo.outputPath('queued-last-word.png') });

  // Closing and reopening the sheet still shows the line on its way.
  await page.getByTestId('parting-shot-cancel').click();
  await page.getByTestId('parting-shot-open').click();
  await expect(page.getByTestId('parting-shot-queued')).toBeVisible();

  network.sends = ['sent'];
  await expect(page.getByTestId('parting-shot-sheet')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('parting-shots')).toContainText('You');
  await expect(page.getByTestId('game-over-recap-button')).toBeFocused();
  expect(new Set(network.requestIds).size).toBe(1);
});

test('a last word the app gives up on can be sent again', async ({ page }) => {
  const network = await serveFinishedGame(page, ['dropped']);
  await openGame(page);
  await openSheetAndSend(page);
  await expect(page.getByTestId('parting-shot-queued')).toBeVisible();

  // The background retry gets through, but the server won't take the line.
  network.sends = ['rejected', 'sent'];
  await expect(page.getByTestId('parting-shot-error')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('parting-shot-send').click();
  await expect(page.getByTestId('parting-shot-sheet')).toHaveCount(0);
  await expect(page.getByTestId('parting-shots')).toContainText('You');
});

test('a last word the server turns down can be tried again', async ({ page }) => {
  await serveFinishedGame(page, ['rejected', 'sent']);
  await openGame(page);
  await openSheetAndSend(page);

  await expect(page.getByTestId('parting-shot-error')).toHaveText("That didn't send. Try again.");
  await expect(page.getByTestId('parting-shot-cancel')).toHaveText('Cancel');
  await page.getByTestId('parting-shot-send').click();
  await expect(page.getByTestId('parting-shot-sheet')).toHaveCount(0);
  await expect(page.getByTestId('parting-shots')).toContainText('You');
  await expect(page.getByTestId('game-over-recap-button')).toBeFocused();
});

test('Escape closes the recap and the last-word sheet, not the game', async ({ page }) => {
  await serveFinishedGame(page);
  await openGame(page);

  await page.getByTestId('game-over-recap-button').click();
  await expect(page.getByTestId('recap-page')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('recap-page')).toHaveCount(0);
  await expect(page.getByTestId('game-over-recap-button')).toBeFocused();

  await page.getByTestId('parting-shot-open').click();
  await expect(page.getByTestId('parting-shot-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('parting-shot-sheet')).toHaveCount(0);
  await expect(page.getByTestId('parting-shot-open')).toBeFocused();
  await expect(page.getByTestId('game-over-panel')).toBeVisible();
});

test('the recap splits into tabs with no scroll bar', async ({ page }, testInfo) => {
  // A busy game: every stats row has something in it, and a long list of feats.
  const turn = (id: string, playerId: string, index: number, extra = {}) => ({
    category: 'chance',
    dice: [5, 5, 5, 5, 5],
    extra_rolls: 3,
    id,
    mulligans: 1,
    player_id: playerId,
    roll_count: 7,
    score: 25,
    scratched: false,
    status: 'finalized',
    turn_index: index,
    ...extra,
  });
  const action = (type: string, actorId: string, payload = {}, turnId: string | null = null) => ({
    action_type: type,
    actor_id: actorId,
    created_at: '2026-01-01T12:00:00Z',
    payload,
    turn_id: turnId,
  });
  await serveFinishedGame(page, ['sent'], {
    actions: [
      action('extra_roll', user.id),
      action('extra_roll', opponentId),
      action('mulligan', user.id),
      action('scratch_category', opponentId),
      action('sucker_punch', user.id, {
        isCounterPunch: true,
        landed: true,
        targetPlayerId: opponentId,
        targetTurnId: 'punched',
        tokenCost: 2,
      }),
      action('sucker_punch', opponentId, { landed: false, targetPlayerId: user.id, tokenCost: 3 }),
      action('taunt', user.id, { scenario: 'base', tauntId: 'beat-that' }, 'mine'),
    ],
    featKeys: Object.keys(featCatalog).slice(0, 18),
    turns: [
      turn('mine', user.id, 1),
      turn('punched', opponentId, 2, { status: 'punched' }),
      turn('theirs', opponentId, 3, { score: 10 }),
    ],
  });
  await openGame(page);
  const scroller = (tab: string) =>
    page.getByTestId(`recap-page-panel-${tab}`).evaluate((panel) => {
      const node = panel.firstElementChild as HTMLElement;
      return { overflow: node.scrollHeight - node.clientHeight, scrollBar: getComputedStyle(node).scrollbarWidth };
    });

  await page.getByTestId('game-over-recap-button').click();
  await expect(page.getByTestId('recap-page-tab-scorecard')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('recap-row-chance')).toBeInViewport({ ratio: 1 });
  // The whole scorecard fits a typical phone.
  expect(await scroller('scorecard')).toEqual({ overflow: 0, scrollBar: 'none' });
  await page.screenshot({ path: testInfo.outputPath('recap-scorecard.png') });

  await page.getByTestId('recap-page-tab-stats').click();
  await expect(page.getByTestId('game-recap-swings')).toBeVisible();
  await expect(page.getByTestId('recap-page-feats')).toHaveCount(0);
  expect((await scroller('stats')).scrollBar).toBe('none');
  await page.screenshot({ path: testInfo.outputPath('recap-stats.png') });

  // A long list still scrolls, says so, and leaves the next tab at its top.
  await page.getByTestId('recap-page-tab-feats').click();
  expect((await scroller('feats')).scrollBar).toBe('none');
  await page.screenshot({ path: testInfo.outputPath('recap-feats.png') });
  await page.getByTestId('recap-page-more-below').click();
  await page.getByTestId('recap-page-tab-talk').click();
  await expect(page.getByTestId('trash-talk')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('recap-page-more-below')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('recap-talk.png') });

  // The scorecard still fits with room for a notch and home bar.
  await page.setViewportSize({ height: 759, width: 393 });
  await page.getByTestId('recap-page-tab-scorecard').click();
  await expect(page.getByTestId('recap-page-more-below')).toHaveCount(0);
  expect((await scroller('scorecard')).overflow).toBe(0);

  // "+N more" is about feats, so it opens them.
  await page.keyboard.press('Escape');
  await page.getByTestId('game-recap-more').click();
  await expect(page.getByTestId('recap-page-tab-feats')).toHaveAttribute('aria-selected', 'true');
});

test('every way to a finished game opens the same recap page', async ({ page }, testInfo) => {
  await serveFinishedGame(page);
  const recap = page.getByTestId('recap-page');
  // Everything the page says on each tab.
  const readPage = async (name: string) => {
    await expect(page.getByTestId('recap-page-result')).toContainText('2026');
    const tabs: Record<string, string> = {};
    for (const tab of ['stats', 'feats', 'talk', 'scorecard']) {
      await page.getByTestId(`recap-page-tab-${tab}`).click();
      tabs[tab] = await page.getByTestId(`recap-page-panel-${tab}`).innerText();
    }
    await expect(page.getByTestId('recap-page-more-below')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    return {
      matchup: await page.getByTestId('recap-page-matchup').innerText(),
      result: await page.getByTestId('recap-page-result').innerText(),
      tabs,
    };
  };

  await openGame(page);
  await page.getByTestId('game-over-recap-button').click();
  const fromGameOver = await readPage('from-game-over');
  expect(fromGameOver.result).toContain('You won by 15!');
  const gameOverBox = await recap.boundingBox();

  // A player opens their profile, and closing it comes back to the recap.
  const opponentButton = page.getByTestId(`recap-page-player-${opponentId}`);
  await opponentButton.click();
  await expect(page.getByTestId('player-stats-name')).toHaveText('Opponent');
  // Their recent games lead to the same page.
  await page.getByTestId('player-stats-games-button').click();
  await page.getByTestId(`player-history-game-${gameId}`).click();
  const profileRecap = page.getByTestId('player-stats-page-overlay');
  await expect(profileRecap.getByTestId('recap-page')).toBeVisible();
  await profileRecap.getByTestId('recap-page-tab-stats').click();
  await profileRecap.getByTestId('recap-page-head-to-head').click();
  await expect(page.getByTestId('player-section-headToHead')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('player-stats-back-button').click();
  await expect(profileRecap.getByTestId('recap-page-tab-stats')).toHaveAttribute('aria-selected', 'true');
  await page.screenshot({ path: testInfo.outputPath('from-profile.png') });
  expect(await profileRecap.getByTestId('recap-page').boundingBox()).toEqual(gameOverBox);
  await page.getByTestId('player-stats-close-button').click();
  await expect(opponentButton).toBeFocused();

  await page.goto('/');
  await page.getByTestId('community-button').click();
  await page.getByTestId('leaderboard-tab-all_time_high_score').click();
  await page.getByTestId(`leaderboard-game-${leaderIds[0]}`).click();
  expect(await readPage('from-leaderboard')).toEqual(fromGameOver);
  expect(await recap.boundingBox()).toEqual(gameOverBox);

  // On to a profile outside a game, and the game from there.
  await opponentButton.click();
  await page.getByTestId('player-stats-games-button').click();
  await page.getByTestId(`player-history-game-${gameId}`).click();
  expect(await readPage('from-lobby-profile')).toEqual(fromGameOver);
  expect(await recap.boundingBox()).toEqual(gameOverBox);

  await page.goto('/');
  await page.getByTestId('completed-games-button').click();
  await page.getByTestId(`completed-game-${gameId}`).click();
  expect(await readPage('from-completed-games')).toEqual(fromGameOver);
  expect(await recap.boundingBox()).toEqual(gameOverBox);
  await expect(page.getByTestId(`rematch-completed-detail-${gameId}`)).toBeInViewport({ ratio: 1 });
});

test('a game opened from far down a leaderboard starts at the top with its salt', async ({ page }, testInfo) => {
  await serveFinishedGame(page);
  const lastRow = page.getByTestId(`leaderboard-game-${leaderIds.at(-1)}`);
  await page.goto('/');
  await page.getByTestId('community-button').click();
  await page.getByTestId('leaderboard-tab-all_time_high_score').click();
  await lastRow.click();
  await expect(page.getByTestId('recap-page-matchup')).toBeVisible();
  // The second visit shows at once from the cache, at full height, so nothing
  // but the page itself can put it back at the top.
  await page.getByTestId('recap-page-back').click();
  await lastRow.click();

  await expect(page.getByTestId('recap-page-back')).toBeInViewport();
  const matchup = page.getByTestId('recap-page-matchup');
  await expect(matchup).toBeInViewport({ ratio: 1 });
  await expect(matchup.getByTestId('salt-badge')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('leaderboard-game.png') });
});
