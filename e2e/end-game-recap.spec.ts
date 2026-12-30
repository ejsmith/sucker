import { expect, test, type Page } from '@playwright/test';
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
async function serveFinishedGame(page: Page, sends: SendOutcome[] = ['sent']) {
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
          actions: [],
          game: { completed_at: game.completed_at, id: gameId, state },
          players: state.players.map((player) => ({
            avatar_url: null,
            display_name: player.name,
            feat_keys: [],
            player_id: player.id,
            rating_after: 1000,
            rating_before: 1000,
            username: null,
          })),
          turns: [],
        },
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

test('a game opened from far down a leaderboard starts at the top with its salt', async ({ page }, testInfo) => {
  await serveFinishedGame(page);
  const lastRow = page.getByTestId(`leaderboard-game-${leaderIds.at(-1)}`);
  await page.goto('/');
  await page.getByTestId('community-button').click();
  await page.getByTestId('leaderboard-tab-all_time_high_score').click();
  await lastRow.click();
  await expect(page.getByTestId('past-game-matchup')).toBeVisible();
  // The second visit shows at once from the cache, at full height, so nothing
  // but the page itself can put it back at the top.
  await page.getByTestId('screen-header-back-button').click();
  await lastRow.click();

  await expect(page.getByTestId('screen-header-back-button')).toBeInViewport();
  const matchup = page.getByTestId('past-game-matchup');
  await expect(matchup).toBeInViewport({ ratio: 1 });
  await expect(matchup.getByTestId('salt-badge')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('past-game.png') });
});
