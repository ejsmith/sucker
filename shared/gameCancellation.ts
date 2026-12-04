// A game started against someone waits on them to answer it by playing. Until
// they make a move, they can decline it. A game that began as an invite link
// or code can't be declined or cancelled: the player who joined chose to play. The starter can cancel it only while
// neither player has moved, so nobody can fish for a good first roll by
// starting games and cancelling the bad ones. Either way the game is deleted
// for both players and never counts.
//
// Kept free of imports so the app and the Edge Function share one copy.
export type GameCancelRole = 'starter' | 'recipient';

type CancelablePlayer = {
  id: string;
  scorecard: Record<string, number | null>;
  suckerTokens: number;
};

export type CancelableGame = {
  created_by: string;
  from_invite?: boolean;
  state: {
    currentPlayerIndex: number;
    phase: string;
    players: CancelablePlayer[];
    rageQuit?: unknown;
    rollNumber: number;
    timedOut?: unknown;
  };
  status: string;
};

export function getGameCancelRole(
  game: CancelableGame,
  profileId: string,
  startingSuckerTokens: number,
): GameCancelRole | null {
  if (game.from_invite || game.status === 'inviting' || game.status === 'complete') return null;
  const { state } = game;
  if (state.phase === 'complete' || state.rageQuit || state.timedOut) return null;
  if (!state.players.some((player) => player.id === profileId)) return null;

  const starterIndex = state.players.findIndex((player) => player.id === game.created_by);
  const recipientIndex = state.players.findIndex((player) => player.id !== game.created_by);
  if (starterIndex < 0 || recipientIndex < 0) return null;
  if (hasPlayerMoved(game, recipientIndex, startingSuckerTokens)) return null;
  if (profileId !== game.created_by) return 'recipient';
  return hasPlayerMoved(game, starterIndex, startingSuckerTokens) ? null : 'starter';
}

// Every move leaves a trace in the state: a roll in progress, a filled
// category, or tokens spent or earned (Extra Roll, Mulligan, punches, scratches).
function hasPlayerMoved(game: CancelableGame, playerIndex: number, startingSuckerTokens: number) {
  const { state } = game;
  const player = state.players[playerIndex];
  return (
    player.suckerTokens !== startingSuckerTokens ||
    Object.values(player.scorecard).some((score) => typeof score === 'number') ||
    (state.currentPlayerIndex === playerIndex && state.rollNumber > 0)
  );
}
