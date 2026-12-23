import { featCatalog, isFeatKey, type FeatDefinition, type FeatKey } from '../../shared/feats';
import { toGameState, type GameState } from '../../shared/game';
import { buildGameRecap, type GameRecap, type GameRecapTurn } from '../../shared/gameRecap';
import type { SuckerStatAction } from '../../shared/stats';
import { isTauntId, type TauntScenario } from '../../shared/taunts';
import type { TrashTalkTaunt } from '../game/trashTalk';

export type RecapFeat = FeatDefinition & { key: FeatKey };

export type PlayerRecapResult = {
  feats: RecapFeat[];
  ratingAfter: number | null;
  ratingBefore: number | null;
};

export type RecapProfile = {
  avatarUrl: string | null;
  id: string;
  name: string;
  username: string | null;
};

export type RemoteGameRecap = GameRecap & {
  completedAt: string | null;
  game: GameState;
  id: string;
  profiles: Record<string, RecapProfile>;
  results: Record<string, PlayerRecapResult>;
  // Taunts sent during the game, each with the turn it answered.
  taunts: TrashTalkTaunt[];
  turns: GameRecapTurn[];
};

type RecapAction = Omit<SuckerStatAction, 'action_type'> & {
  action_type: SuckerStatAction['action_type'] | 'taunt';
  created_at: string;
  turn_id: string | null;
};

export type RecapPayload = {
  actions?: RecapAction[];
  game: { completed_at: string | null; id: string; state: unknown };
  players?: {
    avatar_url: string | null;
    display_name: string;
    feat_keys: string[] | null;
    player_id: string;
    rating_after: number | string | null;
    rating_before: number | string | null;
    username: string | null;
  }[];
  turns?: GameRecapTurn[];
};

// What get_game_recap returns, turned into the recap the app shows. Feat keys
// the app doesn't know and taunts it can't name are left out; a missing
// profile falls back to the name saved in the game. safeAvatarUrl keeps only
// avatars stored under the player's own folder.
export function toRemoteGameRecap(
  payload: RecapPayload,
  safeAvatarUrl: (url: string | null | undefined, playerId: string) => string | null,
): RemoteGameRecap {
  const game = toGameState(payload.game.state);
  const actions = payload.actions ?? [];
  const turns = payload.turns ?? [];
  const players = payload.players ?? [];
  const toRating = (value: number | string | null) => (value === null ? null : Number(value));

  return {
    ...buildGameRecap({
      actions: actions.filter((action): action is RecapAction & SuckerStatAction => action.action_type !== 'taunt'),
      players: game.players,
      turns,
    }),
    completedAt: payload.game.completed_at,
    game,
    id: payload.game.id,
    profiles: Object.fromEntries(
      game.players.map((player) => {
        const row = players.find((candidate) => candidate.player_id === player.id);
        return [
          player.id,
          {
            avatarUrl: safeAvatarUrl(row?.avatar_url, player.id),
            id: player.id,
            name: row?.display_name ?? player.name,
            username: row?.username ?? null,
          },
        ];
      }),
    ),
    results: Object.fromEntries(
      players.map((row) => [
        row.player_id,
        {
          feats: (row.feat_keys ?? []).filter(isFeatKey).map((key) => ({ ...featCatalog[key], key })),
          ratingAfter: toRating(row.rating_after),
          ratingBefore: toRating(row.rating_before),
        },
      ]),
    ),
    taunts: actions.flatMap((action) => {
      if (action.action_type !== 'taunt') return [];
      const payload = (action.payload ?? {}) as { scenario?: unknown; tauntId?: unknown };
      return isTauntId(payload.tauntId)
        ? [
            {
              actorId: action.actor_id,
              createdAt: action.created_at,
              scenario: typeof payload.scenario === 'string' ? (payload.scenario as TauntScenario) : null,
              tauntId: payload.tauntId,
              turnId: action.turn_id,
            },
          ]
        : [];
    }),
    turns,
  };
}
