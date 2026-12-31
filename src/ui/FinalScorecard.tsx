import { StyleSheet, Text, View } from 'react-native';
import {
  categoryLabels,
  extraSuckerBonusPoints,
  totalScore,
  upperBonus,
  upperBonusPoints,
  upperBonusTarget,
  upperSectionBaseScore,
  type Player,
  type ScoreCategory,
} from '../../shared/game';
import { holdsSuckerBonus } from '../../shared/gameRecap';
import { type RemoteGameRecap } from '../multiplayer/gameRecap';
import { CategoryTileFace, lowerCategories, upperCategories } from './CategoryTile';
import { createGameLayout, gameDesignWidth, gameMinimumContentHeight } from './gameLayout';
import { GameLayoutContext } from './gameLayoutContext';
import { PlayerAvatar } from './PlayerAvatar';

const maxFontSizeMultiplier = 1.2;
const black = 'Inter_900Black';
const extraBold = 'Inter_800ExtraBold';
// The scorecard's tiles at the game screen's smallest scale.
const scorecardLayout = createGameLayout(gameDesignWidth * 0.75, gameMinimumContentHeight * 0.75);
const tileSize = scorecardLayout.styles.categoryTileFrame.height;
// Space between boxes.
const cellGap = 4;
// Thirteen boxes, the upper bonus, and the total.
const rowCount = 15;
// The column heads, dividers, and padding around the rows.
const fixedHeight = 66;
const minimumRowHeight = 23;

// The tallest rows, up to maxRowHeight, that fit the whole card in a space.
export function getFinalScorecardRowHeight(availableHeight: number, maxRowHeight: number) {
  if (availableHeight <= 0) return maxRowHeight;
  return Math.max(minimumRowHeight, Math.min(maxRowHeight, Math.floor((availableHeight - fixedHeight) / rowCount)));
}

// Both players' finished scorecards, side by side.
export function FinalScorecard({
  home,
  homeName,
  opponent,
  opponentName,
  profiles,
  rowHeight,
  winnerId,
}: {
  home: Player;
  homeName: string;
  opponent: Player;
  opponentName: string;
  profiles: RemoteGameRecap['profiles'];
  // See getFinalScorecardRowHeight.
  rowHeight: number;
  // A forfeit's winner can trail on points, so the total follows the result.
  winnerId: string | null;
}) {
  const row = (category: ScoreCategory) => (
    <ScoreRow
      category={category}
      home={home}
      homeName={homeName}
      key={category}
      opponent={opponent}
      opponentName={opponentName}
      rowHeight={rowHeight}
    />
  );
  const rowSize = { minHeight: rowHeight };
  const cellSize = { height: rowHeight - cellGap };
  const [homeTotal, opponentTotal] = [totalScore(home.scorecard), totalScore(opponent.scorecard)];

  return (
    <GameLayoutContext.Provider value={scorecardLayout}>
      <View style={styles.scorecard} testID="recap-scorecard">
        <View style={styles.scoreHeader}>
          <View style={styles.scoreHeaderSpacer} />
          {[
            { label: homeName, player: home },
            { label: opponentName, player: opponent },
          ].map(({ label, player }) => (
            <View accessibilityLabel={label} key={player.id} style={[styles.columnHead, styles.cellWidth]}>
              <PlayerAvatar
                avatarUrl={profiles[player.id]?.avatarUrl ?? null}
                decorative
                name={profiles[player.id]?.name ?? player.name}
                size={22}
              />
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} numberOfLines={1} style={styles.columnName}>
                {label}
              </Text>
            </View>
          ))}
        </View>
        {upperCategories.map(row)}
        <View
          accessibilityLabel={`Upper bonus: ${homeName} ${describeUpperBonus(home)}, ${opponentName} ${describeUpperBonus(opponent)}`}
          accessible
          role="group"
          style={[styles.scoreRow, rowSize]}
        >
          <View style={styles.rowLabelWide}>
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.rowLabel}>
              Upper bonus
            </Text>
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.rowSubLabel}>
              {upperBonusTarget} in the top six earns {upperBonusPoints}
            </Text>
          </View>
          {[home, opponent].map((player) => {
            const bonus = upperBonus(player.scorecard);
            return (
              <View key={player.id} style={[styles.cell, styles.cellWidth, bonus > 0 && styles.cellBest, cellSize]}>
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  style={[styles.cellText, bonus === 0 && styles.small]}
                >
                  {bonus > 0 ? `+${bonus}` : `${upperSectionBaseScore(player.scorecard)}/${upperBonusTarget}`}
                </Text>
              </View>
            );
          })}
        </View>
        <View style={styles.divider} />
        {lowerCategories.map(row)}
        <View
          accessibilityLabel={`Total: ${homeName} ${homeTotal}, ${opponentName} ${opponentTotal}`}
          accessible
          style={[styles.scoreRow, styles.totalRow, rowSize]}
        >
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.rowLabelWide, styles.totalLabel]}>
            TOTAL
          </Text>
          {[
            { player: home, total: homeTotal },
            { player: opponent, total: opponentTotal },
          ].map(({ player, total }) => (
            <View
              key={player.id}
              style={[styles.cell, styles.cellWidth, player.id === winnerId && styles.cellBest, cellSize]}
            >
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.cellText, styles.totalText]}>
                {total}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </GameLayoutContext.Provider>
  );
}

function ScoreRow({
  category,
  home,
  homeName,
  opponent,
  opponentName,
  rowHeight,
}: {
  category: ScoreCategory;
  home: Player;
  homeName: string;
  opponent: Player;
  opponentName: string;
  rowHeight: number;
}) {
  const [homeScore, opponentScore] = [home.scorecard[category], opponent.scorecard[category]];
  const format = (value: number | null) => (value === null ? '—' : String(value));
  // A stored score includes its Sucker bonus. Like the game scorecard, show
  // the box's own score with the bonus as a +50 badge beside it.
  const hasBonus = (player: Player) => holdsSuckerBonus(player, category);
  const baseScore = (player: Player, score: number | null) =>
    score !== null && hasBonus(player) ? score - extraSuckerBonusPoints : score;
  const describe = (player: Player, score: number | null) =>
    `${format(baseScore(player, score))}${hasBonus(player) ? ` plus a ${extraSuckerBonusPoints} point Sucker bonus` : ''}`;

  return (
    <View
      accessibilityLabel={`${categoryLabels[category]}: ${homeName} ${describe(home, homeScore)}, ${opponentName} ${describe(opponent, opponentScore)}`}
      accessible
      role="group"
      style={[styles.scoreRow, { minHeight: rowHeight }]}
      testID={`recap-row-${category}`}
    >
      <View style={[styles.tile, { height: rowHeight - cellGap, width: rowHeight - cellGap }]}>
        <View style={{ transform: [{ scale: (rowHeight - cellGap) / tileSize }] }}>
          <CategoryTileFace category={category} />
        </View>
      </View>
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        numberOfLines={2}
        style={[styles.rowLabel, styles.rowLabelFill]}
      >
        {categoryLabels[category]}
      </Text>
      {[
        { player: home, score: homeScore, other: opponentScore },
        { player: opponent, score: opponentScore, other: homeScore },
      ].map(({ other, player, score }) => (
        <View
          key={player.id}
          style={[
            styles.cell,
            styles.cellWidth,
            score !== null && score > 0 && score > (other ?? 0) && styles.cellBest,
            { height: rowHeight - cellGap },
          ]}
        >
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.cellText, !score && styles.cellZero]}>
            {format(baseScore(player, score))}
          </Text>
          {hasBonus(player) ? (
            <View style={styles.bonusBadge}>
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.bonusBadgeText}>
                +{extraSuckerBonusPoints}
              </Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function describeUpperBonus(player: Player) {
  const bonus = upperBonus(player.scorecard);
  return bonus > 0 ? `earned ${bonus}` : `${upperSectionBaseScore(player.scorecard)} of ${upperBonusTarget}`;
}

const styles = StyleSheet.create({
  bonusBadge: {
    backgroundColor: '#F12D22',
    borderColor: '#FFF3C2',
    borderRadius: 7,
    borderWidth: 1.5,
    paddingHorizontal: 3,
    position: 'absolute',
    right: -6,
    top: -7,
  },
  bonusBadgeText: {
    color: '#FFFFFF',
    fontFamily: black,
    fontSize: 9,
    lineHeight: 11,
  },
  cell: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    justifyContent: 'center',
  },
  cellBest: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  cellText: {
    color: '#210505',
    fontFamily: black,
    fontSize: 15,
  },
  cellWidth: {
    width: 62,
  },
  cellZero: {
    color: '#8F3B10',
  },
  columnHead: {
    alignItems: 'center',
    gap: 2,
  },
  columnName: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 11,
  },
  divider: {
    backgroundColor: '#8F3B10',
    height: 2,
    marginVertical: 2,
  },
  rowLabel: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    fontSize: 13,
  },
  rowLabelFill: {
    flex: 1,
  },
  rowLabelWide: {
    flex: 1,
    paddingLeft: 4,
  },
  rowSubLabel: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    fontSize: 10,
    opacity: 0.7,
  },
  scoreHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 2,
  },
  scoreHeaderSpacer: {
    flex: 1,
  },
  scoreRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  scorecard: {
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    gap: 0,
    paddingHorizontal: 10,
    paddingVertical: 6,
    width: '100%',
  },
  small: {
    fontSize: 12,
  },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalLabel: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 15,
  },
  totalRow: {
    borderTopColor: '#8F3B10',
    borderTopWidth: 2,
    marginTop: 2,
    paddingTop: 2,
  },
  totalText: {
    fontSize: 17,
  },
});
