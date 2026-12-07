import type { RemoteGameRow } from './types';

type WaitingGame = Pick<
  RemoteGameRow,
  'id' | 'status' | 'current_player_id' | 'turn_started_at' | 'updated_at' | 'completed_at'
>;

// When this game started waiting on whoever it is waiting on: the current
// turn, the unseen result, or the open invite.
export function getWaitStartedAt(game: Omit<WaitingGame, 'id' | 'current_player_id'>): string {
  if (game.status === 'complete') return game.completed_at ?? game.updated_at;
  if (game.status === 'inviting') return game.updated_at;
  // Older servers don't send turn_started_at; their best clue is the last update.
  return game.turn_started_at ?? game.updated_at;
}

// Games waiting on this player, including results they have not seen, come
// first, longest wait first. Games waiting on the opponent follow, most recent
// first, so stale games sink instead of crowding the top of that group.
export function sortActiveGames<Game extends WaitingGame>(games: Game[], profileId: string): Game[] {
  return [...games].sort((left, right) => {
    const leftTurnRank = left.current_player_id === profileId || left.status === 'complete' ? 0 : 1;
    const rightTurnRank = right.current_player_id === profileId || right.status === 'complete' ? 0 : 1;
    if (leftTurnRank !== rightTurnRank) {
      return leftTurnRank - rightTurnRank;
    }

    if (leftTurnRank === 0) {
      return getWaitStartedTime(left) - getWaitStartedTime(right);
    }

    return getRecentTime(right) - getRecentTime(left);
  });
}

// Other games waiting on this player, longest wait first.
export function getNextTurnGames<Game extends WaitingGame>(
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
    .sort((left, right) => getWaitStartedTime(left) - getWaitStartedTime(right));
}

function getWaitStartedTime(game: WaitingGame) {
  const time = new Date(getWaitStartedAt(game)).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function getRecentTime(game: WaitingGame) {
  const time = new Date(getWaitStartedAt(game)).getTime();
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}
