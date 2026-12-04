import { useEffect, useState } from 'react';
import { reportError } from '../monitoring/exceptionless';
import { loadGameRecap, type RemoteGameRecap } from './gameRecap';

// Finished games barely change (only last words arrive later), so a game seen
// earlier this session shows at once while a fresh copy loads.
const recentRecaps = new Map<string, RemoteGameRecap>();
const maxRecentRecaps = 20;

function rememberRecap(gameId: string, recap: RemoteGameRecap) {
  recentRecaps.delete(gameId);
  recentRecaps.set(gameId, recap);
  const oldest = recentRecaps.keys().next().value;
  if (recentRecaps.size > maxRecentRecaps && oldest) recentRecaps.delete(oldest);
}

type LoadedRecap = { failed: boolean; gameId: string; recap: RemoteGameRecap | null };

// One finished game's recap, read fresh each time the game is opened and again
// whenever version changes (a host that watches the game passes its
// updated_at, so a last word that arrives shows up). Null gameId loads
// nothing. A copy already seen beats a spinner or an error.
export function useGameRecap(gameId: string | null, version?: string) {
  const [loaded, setLoaded] = useState<LoadedRecap | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!gameId) return;
    let active = true;
    loadGameRecap(gameId).then(
      (recap) => {
        rememberRecap(gameId, recap);
        if (active) setLoaded({ failed: false, gameId, recap });
      },
      (error: unknown) => {
        void reportError(error, { GameId: gameId, Operation: 'Load game recap' });
        if (active) setLoaded({ failed: true, gameId, recap: null });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, gameId, version]);

  const current = loaded?.gameId === gameId ? loaded : null;
  const recap = current?.recap ?? (gameId ? (recentRecaps.get(gameId) ?? null) : null);
  return {
    failed: Boolean(current?.failed && !recap),
    recap,
    retry: () => {
      setLoaded(null);
      setAttempt((value) => value + 1);
    },
  };
}
