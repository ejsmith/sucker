const assert = require('node:assert/strict');
const test = require('node:test');
const { getRecapHighlights } = require('../.build/src/game/recapHighlights');

const home = { id: 'me', name: 'Me' };
const opponent = { id: 'them', name: 'Bob' };
const feat = (key, tone = 'feat') => ({ description: key, key, kind: 'game', name: key, tone });
const keys = (highlights) => highlights.map((highlight) => `${highlight.owner}:${highlight.key}`);

test('headline feats lead, yours before theirs and feats before defeats, trivia last', () => {
  const recap = {
    results: {
      me: { feats: [feat('blitz'), feat('sucker_spree_3'), feat('glass_jaw', 'defeat'), feat('blowout')] },
      them: { feats: [feat('iron_chin')] },
    },
  };

  assert.deepEqual(keys(getRecapHighlights(recap, home, opponent, 10)), [
    'You:blowout',
    'You:glass_jaw',
    'Bob:iron_chin',
    'You:sucker_spree_3',
    'You:blitz',
  ]);
});

test('the opponent keeps a slot in a short list when they earned anything', () => {
  const recap = {
    results: {
      me: { feats: [feat('blowout'), feat('wire_to_wire'), feat('sucker_spree_3')] },
      them: { feats: [feat('blitz')] },
    },
  };

  const highlights = getRecapHighlights(recap, home, opponent, 2);
  assert.deepEqual(keys(highlights.slice(0, 2)), ['You:blowout', 'Bob:blitz']);
  // The rest still follow for the full recap.
  assert.deepEqual(keys(highlights.slice(2)), ['You:wire_to_wire', 'You:sucker_spree_3']);
  // With one slot, yours wins it.
  assert.deepEqual(keys(getRecapHighlights(recap, home, opponent, 1).slice(0, 1)), ['You:blowout']);
  assert.deepEqual(getRecapHighlights({ results: {} }, home, opponent, 3), []);
});
