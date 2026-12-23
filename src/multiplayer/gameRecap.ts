import { getSafeAvatarUrl } from './profiles';
import { toRemoteGameRecap, type RecapPayload, type RemoteGameRecap } from './recapPayload';
import { supabase } from './supabase';

export type { PlayerRecapResult, RecapFeat, RecapProfile, RemoteGameRecap } from './recapPayload';

// Any finished game, read whole in one call: the player's own, or one opened
// from a leaderboard or someone else's profile.
export async function loadGameRecap(gameId: string): Promise<RemoteGameRecap> {
  const { data, error } = await supabase.rpc('get_game_recap', { target_game_id: gameId });
  if (error) throw error;
  return toRemoteGameRecap(data as unknown as RecapPayload, getSafeAvatarUrl);
}
