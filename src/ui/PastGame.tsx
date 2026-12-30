import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import {
  categoryLabels,
  extraSuckerBonusPoints,
  getWinnerId,
  totalScore,
  upperBonus,
  upperBonusPoints,
  upperBonusTarget,
  upperSectionBaseScore,
  type GameState,
  type Player,
  type ScoreCategory,
} from '../../shared/game';
import { holdsSuckerBonus } from '../../shared/gameRecap';
import { describeGameResult } from '../game/gameResult';
import { buildTrashTalk } from '../game/trashTalk';
import { type RecapProfile, type RemoteGameRecap } from '../multiplayer/gameRecap';
import { useGameRecap } from '../multiplayer/useGameRecap';
import { useSaltLevels } from '../multiplayer/useSaltLevels';
import { CategoryTileFace, lowerCategories, upperCategories } from './CategoryTile';
import { describeRatingChange, RatingChange, RecapTape, TrashTalkLog } from './GameRecap';
import { createGameLayout, gameDesignWidth, gameMinimumContentHeight } from './gameLayout';
import { GameLayoutContext } from './gameLayoutContext';
import { PlayerAvatar } from './PlayerAvatar';
import { Pressable } from './Pressable';
import { describeSalt, SaltBadge } from './RageQuit';

const maxFontSizeMultiplier = 1.2;
const black = 'Inter_900Black';
const extraBold = 'Inter_800ExtraBold';
const unit = (value: number) => value;
// The scorecard's tiles at the game screen's smallest scale.
const scorecardLayout = createGameLayout(gameDesignWidth * 0.75, gameMinimumContentHeight * 0.75);

export type PastGameTab = 'scorecard' | 'recap' | 'talk';

// A finished game, opened from game history, a leaderboard score, or a
// player's recent games: who won, the final scorecard, the recap numbers, and
// everything the players said. The viewer's side is on the left when they
// played; otherwise the subject's (the player whose list or score led here).
export function PastGameView({
  footer,
  gameId,
  onOpenPlayer,
  onTabChange,
  subjectId,
  tab: shownTab,
  updatedAt,
  viewerId,
}: {
  footer?: ReactNode;
  gameId: string;
  onOpenPlayer?: (profile: RecapProfile) => void;
  // Hosts that unmount the page (to open a profile) keep the tab for the way back.
  onTabChange?: (tab: PastGameTab) => void;
  subjectId?: string | null;
  tab?: PastGameTab;
  // The game's updated_at, when the host keeps it live; a change reloads the
  // recap so last words that arrive appear.
  updatedAt?: string;
  viewerId: string | null;
}) {
  const { failed, recap, retry } = useGameRecap(gameId, updatedAt);
  const saltLevels = useSaltLevels(recap?.game.players.map((player) => player.id) ?? [], Boolean(recap));
  const [ownTab, setOwnTab] = useState<PastGameTab>('scorecard');
  const tab = shownTab ?? ownTab;
  const setTab = (next: PastGameTab) => {
    setOwnTab(next);
    onTabChange?.(next);
  };

  // The footer's actions (Rematch, Head-to-head, a last word) don't need the
  // recap, so they stay while it loads or after it fails.
  if (!recap) {
    return (
      <View style={styles.view}>
        <View style={[styles.card, styles.loading]} testID="past-game-loading">
          {failed ? (
            <>
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.emptyTitle}>
                This game got lost in the mail.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={retry}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
                testID="past-game-retry"
              >
                <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.retryText}>
                  Try again
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color="#FFD329" />
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.quiet}>
                Pulling the tape…
              </Text>
            </>
          )}
        </View>
        {footer}
      </View>
    );
  }

  const { game } = recap;
  const [first, second] = game.players;
  const homeId = [viewerId, subjectId].find((id) => game.players.some((player) => player.id === id)) ?? first.id;
  const home = game.players.find((player) => player.id === homeId) ?? first;
  const opponent = game.players.find((player) => player.id !== home.id) ?? second;
  const viewerPlayed = home.id === viewerId;
  const homeName = viewerPlayed ? 'You' : (recap.profiles[home.id]?.name ?? home.name);
  const opponentName = recap.profiles[opponent.id]?.name ?? opponent.name;
  const trashTalk = buildTrashTalk({
    game,
    nameOf: (playerId) => (playerId === home.id ? homeName : opponentName),
    taunts: recap.taunts,
    turns: recap.turns,
  });

  return (
    <View style={styles.view} testID="past-game">
      <Matchup
        completedAt={recap.completedAt}
        game={game}
        home={home}
        onOpenPlayer={onOpenPlayer}
        opponent={opponent}
        recap={recap}
        saltLevels={saltLevels}
        viewerPlayed={viewerPlayed}
      />
      <View accessibilityLabel="Game recap sections" accessibilityRole="tablist" style={styles.tabs}>
        {(
          [
            { key: 'scorecard', label: 'Scorecard' },
            { key: 'recap', label: 'Recap' },
            { key: 'talk', label: 'Trash Talk' },
          ] as const
        ).map((candidate) => {
          const selected = candidate.key === tab;
          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              aria-selected={selected}
              key={candidate.key}
              onPress={() => setTab(candidate.key)}
              style={({ pressed }) => [styles.tab, selected && styles.tabSelected, pressed && styles.pressed]}
              testID={`past-game-tab-${candidate.key}`}
            >
              <Text
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                numberOfLines={1}
                style={[styles.tabText, selected && styles.tabTextSelected]}
              >
                {candidate.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {tab === 'scorecard' && (
        <PastScorecard
          home={home}
          homeName={homeName}
          opponent={opponent}
          opponentName={opponentName}
          profiles={recap.profiles}
          winnerId={getWinnerId(game)}
        />
      )}
      {tab === 'recap' && (
        <View aria-label="Recap" role="tabpanel" style={styles.tape} testID="past-game-recap">
          {/* The bars below are colored by side; name each side the same way. */}
          <View style={styles.legend}>
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              numberOfLines={1}
              style={[styles.legendName, styles.legendHome]}
            >
              ● {homeName}
            </Text>
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              numberOfLines={1}
              style={[styles.legendName, styles.legendOpponent]}
            >
              {opponentName} ●
            </Text>
          </View>
          <RecapTape
            home={home}
            homeName={homeName}
            opponent={opponent}
            opponentName={opponentName}
            recap={recap}
            unit={unit}
          />
        </View>
      )}
      {tab === 'talk' && (
        <View aria-label="Trash Talk" role="tabpanel" style={[styles.card, styles.talk]} testID="past-game-talk">
          <TrashTalkLog entries={trashTalk} home={home} homeName={homeName} opponentName={opponentName} unit={unit} />
        </View>
      )}
      {footer}
    </View>
  );
}

function Matchup({
  completedAt,
  game,
  home,
  onOpenPlayer,
  opponent,
  recap,
  saltLevels,
  viewerPlayed,
}: {
  completedAt: string | null;
  game: GameState;
  home: Player;
  onOpenPlayer?: (profile: RecapProfile) => void;
  opponent: Player;
  recap: RemoteGameRecap;
  saltLevels: Map<string, number>;
  viewerPlayed: boolean;
}) {
  const winnerId = getWinnerId(game);

  return (
    <View style={[styles.card, styles.matchup]} testID="past-game-matchup">
      <View style={styles.sides}>
        {[home, opponent].map((player) => {
          const profile = recap.profiles[player.id];
          const fullName = profile?.name ?? player.name;
          const name = viewerPlayed && player.id === home.id ? 'You' : fullName;
          const won = winnerId === player.id;
          const saltLevel = saltLevels.get(player.id) ?? 0;
          const content = (
            <>
              <PlayerAvatar avatarUrl={profile?.avatarUrl ?? null} name={fullName} size={56} />
              <View style={styles.sideNameRow}>
                <Text
                  maxFontSizeMultiplier={maxFontSizeMultiplier}
                  numberOfLines={2}
                  style={[styles.sideName, styles.sideNameText]}
                >
                  {name}
                </Text>
                <SaltBadge level={saltLevel} size={12} />
              </View>
              <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.sideScore, won && styles.winnerText]}>
                {totalScore(player.scorecard)}
              </Text>
              <RatingChange result={recap.results[player.id] ?? null} unit={unit} />
            </>
          );
          // Stays a button while it can't open (a profile is loading), so
          // keyboard focus on it isn't lost.
          return (
            <Pressable
              accessibilityHint={
                onOpenPlayer ? (name === 'You' ? 'Opens your profile' : 'Opens their profile') : undefined
              }
              accessibilityLabel={[
                `${name}, ${totalScore(player.scorecard)} points`,
                describeSalt(saltLevel),
                describeRatingChange(recap.results[player.id]),
              ]
                .filter(Boolean)
                .join('. ')}
              accessibilityRole="button"
              disabled={!onOpenPlayer || !profile}
              key={player.id}
              onPress={() => profile && onOpenPlayer?.(profile)}
              style={({ pressed }) => [styles.side, pressed && styles.pressed]}
              testID={`past-game-player-${player.id}`}
            >
              {content}
            </Pressable>
          );
        })}
      </View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.result} testID="past-game-result">
        {describeGameResult({
          game,
          nameOf: (playerId) =>
            recap.profiles[playerId]?.name ?? game.players.find((player) => player.id === playerId)?.name ?? 'Opponent',
          viewerId: viewerPlayed ? home.id : null,
        })}
      </Text>
      {completedAt ? (
        <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={styles.date}>
          {formatGameDate(completedAt)}
        </Text>
      ) : null}
    </View>
  );
}

function PastScorecard({
  home,
  homeName,
  opponent,
  opponentName,
  profiles,
  winnerId,
}: {
  home: Player;
  homeName: string;
  opponent: Player;
  opponentName: string;
  profiles: RemoteGameRecap['profiles'];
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
    />
  );
  const [homeTotal, opponentTotal] = [totalScore(home.scorecard), totalScore(opponent.scorecard)];

  return (
    <GameLayoutContext.Provider value={scorecardLayout}>
      <View aria-label="Scorecard" role="tabpanel" style={[styles.card, styles.scorecard]} testID="past-game-scorecard">
        <View style={styles.scoreHeader}>
          <View style={styles.scoreHeaderSpacer} />
          {/* Same order as the matchup above, so the columns stay named after
              it scrolls away. */}
          {[
            { label: homeName, player: home },
            { label: opponentName, player: opponent },
          ].map(({ label, player }) => (
            <View accessibilityLabel={label} key={player.id} style={[styles.columnHead, styles.cellWidth]}>
              <PlayerAvatar
                avatarUrl={profiles[player.id]?.avatarUrl ?? null}
                decorative
                name={profiles[player.id]?.name ?? player.name}
                size={28}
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
          style={[styles.scoreRow, styles.bonusRow]}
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
              <View key={player.id} style={[styles.cell, styles.cellWidth, bonus > 0 && styles.cellBest]}>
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
          style={[styles.scoreRow, styles.totalRow]}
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
              style={[styles.cell, styles.cellWidth, styles.totalCell, player.id === winnerId && styles.cellBest]}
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
}: {
  category: ScoreCategory;
  home: Player;
  homeName: string;
  opponent: Player;
  opponentName: string;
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
      style={styles.scoreRow}
      testID={`past-game-row-${category}`}
    >
      <View style={styles.tileWrap}>
        <CategoryTileFace category={category} />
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

export function formatGameDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(value),
  );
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
  bonusRow: {
    minHeight: 46,
  },
  card: {
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    width: '100%',
  },
  cell: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    height: 36,
    justifyContent: 'center',
  },
  cellBest: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  cellText: {
    color: '#210505',
    fontFamily: black,
    fontSize: 17,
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
  date: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    fontSize: 12,
    opacity: 0.75,
    textAlign: 'center',
  },
  divider: {
    backgroundColor: '#8F3B10',
    height: 2,
    marginVertical: 4,
  },
  emptyTitle: {
    color: '#FFF3C2',
    fontFamily: black,
    fontSize: 15,
    textAlign: 'center',
  },
  legend: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  legendHome: {
    color: '#FFD329',
  },
  legendName: {
    flexShrink: 1,
    fontFamily: black,
    fontSize: 14,
  },
  legendOpponent: {
    color: '#FF8A80',
    textAlign: 'right',
  },
  loading: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 28,
  },
  matchup: {
    gap: 6,
    paddingBottom: 12,
    paddingHorizontal: 10,
    paddingTop: 14,
  },
  pressed: {
    opacity: 0.72,
  },
  quiet: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    fontSize: 13,
    opacity: 0.8,
  },
  result: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 20,
    marginTop: 4,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 10,
    borderWidth: 2,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 18,
  },
  retryText: {
    color: '#210505',
    fontFamily: black,
    fontSize: 15,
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
    minHeight: 48,
  },
  scorecard: {
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  side: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
    minHeight: 44,
  },
  sideNameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    maxWidth: '100%',
  },
  sideNameText: {
    flexShrink: 1,
  },
  sideName: {
    color: '#FFF3C2',
    fontFamily: black,
    fontSize: 15,
    textAlign: 'center',
  },
  sideScore: {
    color: '#FFF3C2',
    fontFamily: black,
    fontSize: 34,
    lineHeight: 38,
  },
  sides: {
    flexDirection: 'row',
    gap: 10,
  },
  small: {
    fontSize: 12,
  },
  tab: {
    alignItems: 'center',
    borderRadius: 8,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 6,
  },
  tabSelected: {
    backgroundColor: '#FFD329',
  },
  tabText: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 14,
  },
  tabTextSelected: {
    color: '#210505',
  },
  tabs: {
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 10,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    width: '100%',
  },
  talk: {
    padding: 12,
  },
  tape: {
    gap: 10,
    width: '100%',
  },
  tileWrap: {
    width: 46,
  },
  totalCell: {
    height: 42,
  },
  totalLabel: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 15,
  },
  totalRow: {
    borderTopColor: '#8F3B10',
    borderTopWidth: 2,
    marginTop: 4,
    paddingTop: 6,
  },
  totalText: {
    fontSize: 20,
  },
  view: {
    gap: 10,
    width: '100%',
  },
  winnerText: {
    color: '#FFD329',
  },
});
