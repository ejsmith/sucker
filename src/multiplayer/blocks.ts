import { getSafeAvatarUrl } from './profiles';
import { supabase } from './supabase';

// A block stops new games between two players in both directions. Games
// already underway are left alone. Only the blocker can see their blocks.
export type BlockedPlayer = {
  avatarUrl: string | null;
  blockedAt: string;
  displayName: string;
  id: string;
  username: string | null;
};

export async function listBlockedPlayers(profileId: string): Promise<BlockedPlayer[]> {
  const { data: blocks, error } = await supabase
    .from('player_blocks')
    .select('blocked_id, created_at')
    .eq('blocker_id', profileId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!blocks?.length) return [];

  const { data: profiles, error: profileError } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url')
    .in(
      'id',
      blocks.map((block) => block.blocked_id),
    );
  if (profileError) throw profileError;

  const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return blocks.flatMap((block) => {
    const profile = profilesById.get(block.blocked_id);
    if (!profile) return [];
    return [
      {
        avatarUrl: getSafeAvatarUrl(profile.avatar_url, profile.id),
        blockedAt: block.created_at,
        displayName: profile.display_name,
        id: profile.id,
        username: profile.username,
      },
    ];
  });
}

export async function blockPlayer(profileId: string, blockedId: string) {
  const { error } = await supabase
    .from('player_blocks')
    .upsert({ blocked_id: blockedId, blocker_id: profileId }, { ignoreDuplicates: true });
  if (error) throw error;
}

export async function unblockPlayer(profileId: string, blockedId: string) {
  const { error } = await supabase
    .from('player_blocks')
    .delete()
    .eq('blocker_id', profileId)
    .eq('blocked_id', blockedId);
  if (error) throw error;
}

export async function isPlayerBlocked(profileId: string, otherId: string) {
  const { data, error } = await supabase
    .from('player_blocks')
    .select('blocked_id')
    .eq('blocker_id', profileId)
    .eq('blocked_id', otherId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}
