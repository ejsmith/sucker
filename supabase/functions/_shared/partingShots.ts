import { getForfeiterId, getWinnerId, type GameState, type PartingShot } from './game.ts';
import { partingShotLines, type PartingShotLine } from './partingShotLines.ts';

export * from './partingShotLines.ts';

// The last word after a played-out game. Each player may send one line, picked
// from a hand dealt out of the lines that fit how the game went for them.
// Forfeits get none: Rage Quit games keep their own single reply, and a
// timed-out player is gone.

// How the game went for a player who may still have their last word, or null
// when they may not: it isn't over, it was a forfeit, or they already spoke.
export function getPartingShotResult(game: GameState, playerId: string): 'won' | 'lost' | 'tied' | null {
  if (game.phase !== 'complete' || getForfeiterId(game) || !game.players.some((player) => player.id === playerId)) {
    return null;
  }
  if (game.partingShots?.some((shot) => shot.playerId === playerId)) return null;

  const winnerId = getWinnerId(game);
  return winnerId === null ? 'tied' : winnerId === playerId ? 'won' : 'lost';
}

// Every line this player's result allows, or null once they can't speak. The
// server checks against this, not the finer facts the app deals by: an older
// app deals differently after the lists grow, and any line for the result is
// harmless.
export function getPartingShotPool(game: GameState, playerId: string): readonly PartingShotLine[] | null {
  const result = getPartingShotResult(game, playerId);
  return result && partingShotLines.filter((line) => line.when.includes(result));
}

// Whether the other player has already said their last word, which makes this
// player's line a reply ("Fire back").
export function hasOpponentSpoken(shots: readonly PartingShot[] | undefined, playerId: string) {
  return Boolean(shots?.some((shot) => shot.playerId !== playerId));
}
