import type { RemoteGameRow } from './types';

type GameList = { games: RemoteGameRow[]; profileId: string | null };

export function mergeGame(games: RemoteGameRow[], game: RemoteGameRow) {
  const nextGames = games.some((current) => current.id === game.id)
    ? games.map((current) =>
        current.id === game.id
          ? { ...game, has_unseen_result: game.has_unseen_result ?? current.has_unseen_result }
          : current,
      )
    : [game, ...games];
  return nextGames.sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at));
}

// Opening straight into a game can load it before the saved list is read from
// the device. Keep the newer copies and fill in the rest from the saved list.
export function restoreSavedGames(current: GameList, saved: GameList): GameList {
  if (current.profileId === null) return saved;
  if (current.profileId !== saved.profileId) return current;
  return { games: current.games.reduce(mergeGame, saved.games), profileId: current.profileId };
}
