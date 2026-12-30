import type { FeatDefinition, FeatKey } from '../../shared/feats';
import type { Player } from '../../shared/game';

export type HighlightFeat = FeatDefinition & { key: FeatKey };
export type Highlight = HighlightFeat & { owner: string; ownerId: string };

// Feats that tell the story of the result lead; quick trivia trails.
const headlineFeatKeys = new Set<string>([
  'blowout',
  'blown_out',
  'buzzer_beater',
  'walk_off',
  'last_gasp',
  'walked_off',
  'comeback_kid',
  'choke_artist',
  'wire_to_wire',
  'giant_killer',
  'banana_peel',
  'photo_finish',
  'heartbreaker',
  'dead_heat',
  'iron_chin',
  'glass_jaw',
]);
const triviaFeatKeys = new Set<string>(['blitz', 'the_long_game']);

function highlightRank(highlight: Highlight) {
  return headlineFeatKeys.has(highlight.key) ? 0 : triviaFeatKeys.has(highlight.key) ? 2 : 1;
}

// The best few things that happened, headline feats first, then yours before
// theirs and feats before defeats. The opponent gets a slot when they earned
// anything, so the list is never only about you. The rest follow, in order.
export function getRecapHighlights(
  recap: { results: Record<string, { feats: HighlightFeat[] } | undefined> },
  home: Pick<Player, 'id' | 'name'>,
  opponent: Pick<Player, 'id' | 'name'>,
  maxShown: number,
): Highlight[] {
  const owned = (player: Pick<Player, 'id' | 'name'>) =>
    (recap.results[player.id]?.feats ?? []).map((feat) => ({
      ...feat,
      owner: player.id === home.id ? 'You' : player.name,
      ownerId: player.id,
    }));
  const all = [...owned(home), ...owned(opponent)];
  const order = (highlight: Highlight) => [
    highlightRank(highlight),
    highlight.ownerId === home.id ? 0 : 1,
    highlight.tone === 'feat' ? 0 : 1,
  ];
  const sorted = all
    .map((highlight, index) => ({ highlight, index }))
    .sort((left, right) => {
      const [a, b] = [order(left.highlight), order(right.highlight)];
      return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || left.index - right.index;
    })
    .map((entry) => entry.highlight);

  const shown = sorted.slice(0, maxShown);
  const theirBest = sorted.find((highlight) => highlight.ownerId === opponent.id);
  if (theirBest && maxShown > 1 && !shown.includes(theirBest)) {
    shown[shown.length - 1] = theirBest;
  }
  return [...shown, ...sorted.filter((highlight) => !shown.includes(highlight))];
}
