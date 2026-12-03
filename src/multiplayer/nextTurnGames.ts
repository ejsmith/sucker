import type { RemoteGameRow } from './types';

type NextTurnCandidate = Pick<RemoteGameRow, 'id' | 'status' | 'current_player_id' | 'turn_started_at' | 'updated_at'>;

// Other games waiting on this player, longest wait first.
export function getNextTurnGames<Game extends NextTurnCandidate>(
  games: Game[],
  profileId: string,
  currentGameId: string,
): Game[] {
  return games
    .filter(
      (game) =>
        game.id !== currentGameId &&
        game.current_player_id === profileId &&
        game.status !== 'complete' &&
        game.status !== 'inviting',
    )
    .sort((left, right) => getTurnStartedTime(left) - getTurnStartedTime(right));
}

// Older servers don't send turn_started_at; their best clue is the last update.
function getTurnStartedTime(game: NextTurnCandidate) {
  const time = new Date(game.turn_started_at ?? game.updated_at).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}
