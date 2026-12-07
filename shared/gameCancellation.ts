// A game started against someone waits on them to answer it by playing. They
// go first, and until they make a move, they can decline it, so they decide
// before seeing any of the starter's dice. The starter can cancel it until
// then too. Once either player has moved, neither can back out: the starter
// can't fish for a good first roll by cancelling bad ones, and the recipient
// can't dodge a game after seeing the starter's roll (games that began before
// the recipient went first). A game that began as an invite link or code can't
// be declined or cancelled: the player who joined chose to play. Either way the
// game is deleted for both players and never counts.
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
  if (hasPlayerMoved(game, starterIndex, startingSuckerTokens)) return null;
  return profileId === game.created_by ? 'starter' : 'recipient';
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
