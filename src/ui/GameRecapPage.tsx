import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { getWinnerId, totalScore, type GameState } from '../../shared/game';
import { describeGameResult } from '../game/gameResult';
import { buildTrashTalk } from '../game/trashTalk';
import type { RecapProfile, RemoteGameRecap } from '../multiplayer/gameRecap';
import { useGameRecap } from '../multiplayer/useGameRecap';
import { useSaltLevels } from '../multiplayer/useSaltLevels';
import { focusAccessibilityTarget, type AccessibilityTargetRef } from './accessibilityFocus';
import { BackChevronIcon, CloseIcon } from './ControlIcon';
import { FinalScorecard, getFinalScorecardRowHeight } from './FinalScorecard';
import { createGameLayout } from './gameLayout';
import {
  describeRatingChange,
  RatingChange,
  RecapFeats,
  RecapStats,
  small,
  TrashTalkLog,
  useDismissOnBack,
  useWebFocusTrap,
} from './GameRecap';
import { PlayerAvatar } from './PlayerAvatar';
import { Pressable } from './Pressable';
import { describeSalt, SaltBadge } from './RageQuit';

const maxFontSizeMultiplier = 1.2;
const black = 'Inter_900Black';
const extraBold = 'Inter_800ExtraBold';

const recapTabs = [
  { key: 'scorecard', label: 'Scorecard' },
  { key: 'stats', label: 'Stats' },
  { key: 'feats', label: 'Feats' },
  { key: 'talk', label: 'Trash Talk' },
] as const;

export type RecapTab = (typeof recapTabs)[number]['key'];

type RecapPageProps = {
  backLabel: string;
  backRef?: Ref<AccessibilityTargetRef>;
  // Actions pinned under the page, like Rematch.
  footer?: ReactNode;
  headToHeadRef?: Ref<AccessibilityTargetRef>;
  initialTab?: RecapTab;
  // Blocks opening anything while the host is already loading it.
  isBusy?: boolean;
  // A line from the host, like a failed load of a player's profile.
  notice?: ReactNode;
  onBack: () => void;
  // Closes everything behind the page too, where back only goes one step.
  onClose?: () => void;
  // Offered only on games the viewer played.
  onOpenHeadToHead?: (opponent: RecapProfile) => void;
  onOpenPlayer?: (player: RecapProfile) => void;
  // Hosts that unmount the page (to open a profile) keep the tab for the way back.
  onTabChange?: (tab: RecapTab) => void;
  // Set for each player's button, so a host can return focus to it.
  playerRef?: (playerId: string, node: AccessibilityTargetRef | null) => void;
  subjectId?: string | null;
  viewerId: string | null;
};

// A finished game's recap, the "Tale of the Tape". Every way to a finished
// game shows this one page: Game Over, Completed Games, a leaderboard score,
// and a player's recent games. The viewer's side is on the left when they
// played; otherwise the subject's (the player whose list or score led here).
export function GameRecapPage({
  gameId,
  updatedAt,
  ...page
}: RecapPageProps & {
  gameId: string;
  // The game's updated_at, when the host keeps it live; a change reloads the
  // recap so last words that arrive appear.
  updatedAt?: string;
}) {
  const { failed, recap, retry } = useGameRecap(gameId, updatedAt);
  return <RecapPageView {...page} failed={failed} game={recap?.game ?? null} onRetry={retry} recap={recap} />;
}

// The same page over the Game Over panel. The game is live there, so its
// scorecard shows before the recap loads and last words appear as they land.
export function GameOverRecap({
  canDismiss,
  ...page
}: Omit<RecapPageProps, 'backLabel' | 'backRef'> & {
  // False while Stats is open on top, so back closes Stats first.
  canDismiss: boolean;
  failed: boolean;
  game: GameState;
  onRetry: () => void;
  recap: RemoteGameRecap | null;
}) {
  const backRef = useRef<AccessibilityTargetRef | null>(null);
  const pageRef = useRef<View | null>(null);
  useDismissOnBack(page.onBack, canDismiss);
  useWebFocusTrap(pageRef, canDismiss);
  useEffect(() => {
    const frame = requestAnimationFrame(() => focusAccessibilityTarget(backRef.current));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <View
      accessibilityLabel="Tale of the Tape"
      accessibilityViewIsModal
      aria-modal
      onAccessibilityEscape={page.onBack}
      ref={pageRef}
      role="dialog"
      style={styles.overlay}
    >
      <RecapPageView {...page} backLabel="Back to Game Over" backRef={backRef} />
    </View>
  );
}

function RecapPageView({
  backLabel,
  backRef,
  failed,
  footer,
  game,
  headToHeadRef,
  initialTab = 'scorecard',
  isBusy = false,
  notice,
  onBack,
  onClose,
  onOpenHeadToHead,
  onOpenPlayer,
  onRetry,
  onTabChange,
  playerRef,
  recap,
  subjectId,
  viewerId,
}: RecapPageProps & {
  failed: boolean;
  game: GameState | null;
  onRetry: () => void;
  recap: RemoteGameRecap | null;
}) {
  const window = useWindowDimensions();
  const [pageSize, setPageSize] = useState<{ height: number; width: number } | null>(null);
  const { unit } = createGameLayout(pageSize?.width ?? window.width, pageSize?.height ?? window.height);
  const saltLevels = useSaltLevels(game?.players.map((player) => player.id) ?? [], Boolean(game));
  const scrollRef = useRef<ScrollView | null>(null);
  const [tab, setTab] = useState(initialTab);
  const [viewport, setViewport] = useState(0);
  const [scroll, setScroll] = useState({ content: 0, offset: 0 });
  const hasMoreBelow = viewport > 0 && scroll.content - viewport - scroll.offset > 24;
  const selectTab = (next: RecapTab) => {
    if (next === tab) return;
    // Each tab is a fresh scroll view that starts at the top and measures itself.
    setScroll({ content: 0, offset: 0 });
    setTab(next);
    onTabChange?.(next);
  };

  const sides = game ? getSides(game, recap, viewerId, subjectId) : null;
  const buttonSize = Math.max(44, unit(44));
  const iconButtonStyle = [styles.iconButton, { borderRadius: unit(8), height: buttonSize, width: buttonSize }];
  const resultLine =
    game && sides
      ? [
          describeGameResult({
            game,
            nameOf: (playerId) => (playerId === sides.home.id ? sides.homeProfile : sides.opponentProfile).name,
            viewerId: sides.viewerPlayed ? sides.home.id : null,
          }),
          recap?.completedAt ? formatGameDate(recap.completedAt) : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;

  return (
    <View
      onLayout={(event) => {
        const { height, width } = event.nativeEvent.layout;
        setPageSize({ height, width });
      }}
      style={[styles.page, { gap: unit(10), padding: unit(14) }]}
      testID="recap-page"
    >
      <View style={[styles.header, { gap: unit(10) }]}>
        <Pressable
          accessibilityLabel={backLabel}
          accessibilityRole="button"
          onPress={onBack}
          ref={backRef}
          style={({ pressed }) => [iconButtonStyle, pressed && styles.pressed]}
          testID="recap-page-back"
        >
          <BackChevronIcon size={unit(28)} strokeWidth={4.5} />
        </Pressable>
        <View style={styles.titles}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            numberOfLines={1}
            style={[styles.title, { fontSize: unit(22), lineHeight: unit(26) }]}
          >
            Tale of the Tape
          </Text>
          {resultLine ? (
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              numberOfLines={1}
              style={[styles.result, { fontSize: small(unit, 12), lineHeight: small(unit, 16) }]}
              testID="recap-page-result"
            >
              {resultLine}
            </Text>
          ) : null}
        </View>
        {onClose ? (
          <Pressable
            accessibilityLabel="Close player stats"
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [iconButtonStyle, styles.closeButton, pressed && styles.pressed]}
            testID="player-stats-close-button"
          >
            <CloseIcon />
          </Pressable>
        ) : (
          <View style={{ width: buttonSize }} />
        )}
      </View>

      {game && sides ? (
        <>
          <View style={[styles.matchup, { gap: unit(8) }]} testID="recap-page-matchup">
            {[
              { name: sides.homeName, player: sides.home, profile: sides.homeProfile },
              { name: sides.opponentName, player: sides.opponent, profile: sides.opponentProfile },
            ].map(({ name, player, profile }, index) => {
              const saltLevel = saltLevels.get(player.id) ?? 0;
              const result = recap ? (recap.results[player.id] ?? null) : undefined;
              const score = totalScore(player.scorecard);
              return (
                // Stays a button while it can't open (a profile is loading), so
                // keyboard focus on it isn't lost.
                <Pressable
                  accessibilityHint={
                    onOpenPlayer ? (name === 'You' ? 'Opens your profile' : 'Opens their profile') : undefined
                  }
                  accessibilityLabel={[
                    `${name}, ${score} points`,
                    describeSalt(saltLevel),
                    describeRatingChange(result),
                  ]
                    .filter(Boolean)
                    .join('. ')}
                  accessibilityRole="button"
                  disabled={!onOpenPlayer || isBusy}
                  key={player.id}
                  onPress={() => onOpenPlayer?.(profile)}
                  ref={(node: AccessibilityTargetRef | null) => playerRef?.(player.id, node)}
                  style={({ pressed }) => [
                    styles.side,
                    { gap: unit(8) },
                    index === 1 && styles.sideRight,
                    pressed && styles.pressed,
                  ]}
                  testID={`recap-page-player-${player.id}`}
                >
                  <PlayerAvatar avatarUrl={profile.avatarUrl} decorative name={profile.name} size={unit(48)} />
                  <View style={[styles.sideText, index === 1 && styles.sideTextRight]}>
                    {/* A fixed height, so salt arriving doesn't shift the page. */}
                    <View style={[styles.nameRow, { gap: unit(4), height: small(unit, 15) }]}>
                      <Text
                        maxFontSizeMultiplier={maxFontSizeMultiplier}
                        numberOfLines={1}
                        style={[styles.name, { fontSize: small(unit, 12) }]}
                      >
                        {name}
                      </Text>
                      <SaltBadge level={saltLevel} size={small(unit, 11)} />
                    </View>
                    <Text
                      maxFontSizeMultiplier={maxFontSizeMultiplier}
                      style={[
                        styles.score,
                        getWinnerId(game) === player.id && styles.winnerScore,
                        { fontSize: unit(28), lineHeight: unit(32) },
                      ]}
                    >
                      {score}
                    </Text>
                    <RatingChange result={result} unit={unit} />
                  </View>
                </Pressable>
              );
            })}
          </View>
          <RecapTabs onSelect={selectTab} selected={tab} />
          <View
            aria-label={recapTabs.find((candidate) => candidate.key === tab)?.label}
            onLayout={(event) => setViewport(event.nativeEvent.layout.height)}
            role="tabpanel"
            style={styles.fill}
            testID={`recap-page-panel-${tab}`}
          >
            <ScrollView
              contentContainerStyle={{ gap: unit(10), paddingBottom: unit(8) }}
              key={tab}
              onContentSizeChange={(_width, content) => setScroll((current) => ({ ...current, content }))}
              onScroll={(event) => {
                const offset = event.nativeEvent.contentOffset.y;
                setScroll((current) => ({ ...current, offset }));
              }}
              ref={scrollRef}
              scrollEventThrottle={32}
              showsVerticalScrollIndicator={false}
              style={styles.fill}
            >
              {tab === 'scorecard' ? (
                // The final scores are part of the game, so this tab never waits.
                <FinalScorecard
                  home={sides.home}
                  homeName={sides.homeName}
                  opponent={sides.opponent}
                  opponentName={sides.opponentName}
                  profiles={recap?.profiles ?? {}}
                  rowHeight={getFinalScorecardRowHeight(viewport - unit(8), unit(29))}
                  winnerId={getWinnerId(game)}
                />
              ) : !recap ? (
                <RecapPending failed={failed} onRetry={onRetry} unit={unit} />
              ) : tab === 'stats' ? (
                <RecapStats {...sides} recap={recap} unit={unit} />
              ) : tab === 'feats' ? (
                <RecapFeats {...sides} recap={recap} unit={unit} />
              ) : (
                <View style={[styles.talk, { borderRadius: unit(10), padding: unit(10) }]}>
                  <TrashTalkLog
                    entries={buildTrashTalk({
                      game,
                      nameOf: (playerId) => (playerId === sides.home.id ? sides.homeName : sides.opponentName),
                      taunts: recap.taunts,
                      turns: recap.turns,
                    })}
                    home={sides.home}
                    homeName={sides.homeName}
                    opponentName={sides.opponentName}
                    unit={unit}
                  />
                </View>
              )}
              {tab === 'stats' && sides.viewerPlayed && onOpenHeadToHead && (
                <Pressable
                  accessibilityLabel="Head-to-head stats"
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={() => onOpenHeadToHead(sides.opponentProfile)}
                  ref={headToHeadRef}
                  style={({ pressed }) => [
                    styles.statsLink,
                    { borderRadius: unit(10), minHeight: Math.max(44, unit(48)) },
                    isBusy && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                  testID="recap-page-head-to-head"
                >
                  <Text
                    maxFontSizeMultiplier={maxFontSizeMultiplier}
                    style={[styles.statsLinkText, { fontSize: unit(16) }]}
                  >
                    Head-to-head stats ›
                  </Text>
                </Pressable>
              )}
            </ScrollView>
            {hasMoreBelow && (
              // There's no scroll bar, so say there's more.
              <View pointerEvents="box-none" style={styles.moreBelow}>
                <View pointerEvents="none" style={[styles.moreBelowFade, { height: unit(48) }]}>
                  {[0.15, 0.4, 0.65, 0.9].map((opacity) => (
                    <View key={opacity} style={[styles.moreBelowBand, { opacity }]} />
                  ))}
                </View>
                <Pressable
                  accessibilityLabel="Scroll down for more"
                  accessibilityRole="button"
                  onPress={() => scrollRef.current?.scrollTo({ animated: true, y: scroll.offset + viewport * 0.8 })}
                  // 32 tall plus 6 each way makes a 44 point target.
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.moreBelowButton,
                    { borderRadius: unit(16), bottom: unit(8), minHeight: 32, paddingHorizontal: unit(14) },
                    pressed && styles.pressed,
                  ]}
                  testID="recap-page-more-below"
                >
                  <Text
                    maxFontSizeMultiplier={maxFontSizeMultiplier}
                    style={[styles.moreBelowText, { fontSize: small(unit, 12) }]}
                  >
                    More ↓
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </>
      ) : (
        <View style={styles.fill}>
          <RecapPending failed={failed} onRetry={onRetry} unit={unit} />
        </View>
      )}
      {notice}
      {footer}
    </View>
  );
}

// Who is on which side, and what the page calls them.
function getSides(
  game: GameState,
  recap: RemoteGameRecap | null,
  viewerId: string | null,
  subjectId: string | null | undefined,
) {
  const [first, second] = game.players;
  const homeId = [viewerId, subjectId].find((id) => game.players.some((player) => player.id === id)) ?? first.id;
  const home = game.players.find((player) => player.id === homeId) ?? first;
  const opponent = game.players.find((player) => player.id !== home.id) ?? second;
  const viewerPlayed = home.id === viewerId;
  const profileOf = ({ id, name }: { id: string; name: string }): RecapProfile =>
    recap?.profiles[id] ?? { avatarUrl: null, id, name, username: null };
  const homeProfile = profileOf(home);
  const opponentProfile = profileOf(opponent);
  return {
    home,
    homeName: viewerPlayed ? 'You' : homeProfile.name,
    homeProfile,
    opponent,
    opponentName: opponentProfile.name,
    opponentProfile,
    viewerPlayed,
  };
}

function RecapPending({
  failed,
  onRetry,
  unit,
}: {
  failed: boolean;
  onRetry: () => void;
  unit: (value: number) => number;
}) {
  if (!failed) {
    return (
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.quiet, { fontSize: small(unit, 13) }]}
        testID="recap-page-loading"
      >
        Tallying the damage…
      </Text>
    );
  }
  return (
    <Pressable
      accessibilityLabel="The recap got lost in the mail. Try again."
      accessibilityRole="button"
      onPress={onRetry}
      style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
      testID="recap-page-retry"
    >
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.quiet, { fontSize: small(unit, 13) }]}>
        The recap got lost in the mail. <Text style={styles.retryText}>Try again</Text>
      </Text>
    </Pressable>
  );
}

function RecapTabs({ onSelect, selected: selectedKey }: { onSelect: (key: RecapTab) => void; selected: RecapTab }) {
  return (
    <View accessibilityLabel="Game recap sections" accessibilityRole="tablist" style={styles.tabs}>
      {recapTabs.map((tab) => {
        const selected = tab.key === selectedKey;
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            key={tab.key}
            onPress={() => onSelect(tab.key)}
            style={({ pressed }) => [styles.tab, selected && styles.tabSelected, pressed && styles.pressed]}
            testID={`recap-page-tab-${tab.key}`}
          >
            <Text
              maxFontSizeMultiplier={maxFontSizeMultiplier}
              numberOfLines={1}
              style={[styles.tabText, selected && styles.tabTextSelected]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function formatGameDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(value),
  );
}

const styles = StyleSheet.create({
  closeButton: {
    backgroundColor: '#F12D22',
  },
  disabled: {
    opacity: 0.45,
  },
  fill: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderWidth: 2,
    justifyContent: 'center',
  },
  matchup: {
    flexDirection: 'row',
  },
  moreBelow: {
    alignItems: 'center',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  moreBelowBand: {
    backgroundColor: '#8F0000',
    flex: 1,
  },
  moreBelowButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#210505',
    borderWidth: 2,
    justifyContent: 'center',
    position: 'absolute',
  },
  moreBelowFade: {
    alignSelf: 'stretch',
  },
  moreBelowText: {
    color: '#210505',
    fontFamily: black,
    fontWeight: '900',
  },
  name: {
    color: '#FFF3C2',
    flexShrink: 1,
    fontFamily: black,
    fontWeight: '900',
  },
  nameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    maxWidth: '100%',
  },
  overlay: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 3,
  },
  page: {
    backgroundColor: '#8F0000',
    flex: 1,
    width: '100%',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  quiet: {
    color: '#FFF3C2',
    fontFamily: extraBold,
    opacity: 0.8,
    textAlign: 'center',
  },
  result: {
    color: '#FFD329',
    fontFamily: extraBold,
    textAlign: 'center',
  },
  retry: {
    justifyContent: 'center',
    minHeight: 44,
  },
  retryText: {
    color: '#FFD329',
    textDecorationLine: 'underline',
  },
  score: {
    color: '#FFF3C2',
    fontFamily: black,
    fontWeight: '900',
  },
  side: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    minWidth: 0,
  },
  sideRight: {
    flexDirection: 'row-reverse',
  },
  sideText: {
    alignItems: 'flex-start',
    flex: 1,
    minWidth: 0,
  },
  sideTextRight: {
    alignItems: 'flex-end',
  },
  statsLink: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderWidth: 3,
    justifyContent: 'center',
  },
  statsLinkText: {
    color: '#FFD329',
    fontFamily: black,
    fontWeight: '900',
  },
  // Tabs share the row by label length, so the long ones aren't cut off.
  tab: {
    alignItems: 'center',
    borderRadius: 8,
    flexBasis: 'auto',
    flexGrow: 1,
    flexShrink: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 4,
  },
  tabSelected: {
    backgroundColor: '#FFD329',
  },
  tabText: {
    color: '#FFD329',
    fontFamily: black,
    fontSize: 13,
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
    backgroundColor: '#3A0A0A',
    borderColor: '#8F3B10',
    borderWidth: 2,
  },
  title: {
    color: '#FFF3C2',
    fontFamily: black,
    fontWeight: '900',
    textAlign: 'center',
  },
  titles: {
    flex: 1,
    minWidth: 0,
  },
  winnerScore: {
    color: '#FFD329',
  },
});
