import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  availableCategories,
  categoryLabels,
  createGame,
  getSuckerPunchCost,
  getSuckerPunchKind,
  isReplayUntouched,
  getWinnerId,
  hasExtraSuckerBonus,
  maxAvailableRolls,
  mulliganCurrentTurn,
  purchaseExtraRoll,
  rollCurrentDice,
  rollsRemaining,
  scoreCategory,
  scoreCategoryForScorecard,
  scoreCategories,
  scoreTurn,
  scratchScoreBox,
  suckerPunchChanceByDie,
  suckerTokenCosts,
  toggleHold,
  totalScore,
  upperBonusTarget,
  upperSectionBaseScore,
} from './src/game';
import {
  applyLocalSuckerPunch,
  computerPlayerIndex,
  playComputerTurn,
  scratchLocalTurn,
  scoreLocalTurn,
  type ComputerTurnResult,
  type LocalPendingTurn,
} from './src/game/computer';
import { dealPartingShots, dealTaunts } from './src/game/dealLines';
import { isAboutPunch, isTauntFresh, mergeTaunts, type TauntMoment } from './src/multiplayer/tauntMoments';
import { getPartingShotFacts, getPunchReplyFacts, getTauntFacts } from './src/game/lineFacts';
import { dealAndRemember, loadDealtLines } from './src/multiplayer/dealtLines';
import { describeTurnSpend } from './src/game/turnSpend';
import { reportError, reportErrorMessage, setMonitoringGame } from './src/monitoring/exceptionless';
import type { DieValue, GameState, ScoreCategory, SuckerPunchOutcome } from './src/game';
import { getComputerStats, recordComputerGameResult } from './src/multiplayer/computerStats';
import type { ComputerSession } from './src/game/computerSession';
import { createGameRefresh, startRecoveryRefresh } from './src/multiplayer/gameRefresh';
import { getStoredSessionSnapshot } from './src/multiplayer/auth';
import { isTemporarySessionError, sessionConnectionMessage } from './src/multiplayer/sessionRecovery';
import { createComputerGame } from './src/game/createComputerGame';
import { latestRecoveredGameAction } from './src/multiplayer/actionRecovery';
import {
  buyRemoteExtraRoll,
  createGameAgainst,
  createRematch,
  getRecentRemoteTaunts,
  getRemoteTauntOpportunity,
  getLatestRemoteBlockedSuckerPunch,
  GameUnavailableError,
  getGame,
  getTurn,
  hasSeenRageQuit,
  getUnseenRemoteTaunts,
  hasPendingMultiplayerAction,
  markRageQuitSeen,
  markRemoteGameResultSeen,
  markRemoteTauntSeen,
  PendingMultiplayerActionError,
  prepareRemoteSuckerPunch,
  rageQuitRemoteGame,
  replyToRemoteRageQuit,
  sendRemotePartingShot,
  rollRemoteGame,
  scoreRemoteCategory,
  sendRemoteTaunt,
  scratchRemoteCategory,
  subscribeToGame,
  subscribeToGameListChanges,
  subscribeToGameTaunts,
  applyRemoteMulligan,
  throwRemoteSuckerPunch,
} from './src/multiplayer/games';
import { preserveLocalHeldDice } from './src/multiplayer/heldDice';
import { getNextTurnGames } from './src/multiplayer/gameOrder';
import { countGamesAwaitingTurn, syncAppBadgeCount } from './src/multiplayer/notifications';
import { useProfileAvatars } from './src/multiplayer/useProfileAvatars';
import { getCurrentSession } from './src/multiplayer/auth';
import { getHeadToHeadStats } from './src/multiplayer/stats';
import type {
  RemoteGameRow,
  RemoteGameStatus,
  RemoteTaunt,
  RemoteTauntOpportunity,
  RemoteTurnRow,
} from './src/multiplayer/types';
import {
  createGameLayout,
  gameViewportPresets,
  getSafeGameStageStyle,
  type GameLayout,
  type GameViewportPresetKey,
} from './src/ui/gameLayout';
import { useAppActivity } from './src/ui/useAppActivity';
import { runWithCleanup } from './src/ui/runWithCleanup';
import { shouldFillWebViewport } from './src/ui/phoneStage';
import { useKeyboardStableWindowDimensions } from './src/ui/useKeyboardStableWindowDimensions';
import {
  createRollingLaunch,
  createRollingScaleOutputRange,
  defaultRollingLaunch,
  measureInWindow,
  rollDisplayDie,
  type MeasuredRect,
  type RollingLaunch,
  type ViewRef,
  wait,
} from './src/ui/rollAnimation';
import { StatsPage } from './src/ui/StatsPage';
import type { LeaderboardBoard } from './src/multiplayer/community';
import { PlayerAvatar } from './src/ui/PlayerAvatar';
import { focusAccessibilityTarget, type AccessibilityTargetRef } from './src/ui/accessibilityFocus';
import { RulesDialog } from './src/ui/RulesDialog';
import { DieFace } from './src/ui/DieFace';
import { createBoxShadowStyle, usesLegacyAndroidShadowFallback } from './src/ui/boxShadow';
import { CategoryTileFace, lowerCategories, upperCategories } from './src/ui/CategoryTile';
import { GameLayoutContext, useGameLayout } from './src/ui/gameLayoutContext';
import { rageQuitRematchCooldownMs, RageQuitDialog } from './src/ui/RageQuit';
import { getTableFlipBoardStyle, getTableFlipTrayStyle, runTableFlip, TableFlipDebris } from './src/ui/TableFlip';
import { getRageQuitReplyText, type RageQuitReplyId } from './shared/rageQuit';
import {
  getPartingShotResult,
  hasOpponentSpoken,
  type PartingShotLine,
  type PartingShotLineId,
} from './shared/partingShots';
import { useGameRecap } from './src/multiplayer/useGameRecap';
import { describeGameResult } from './src/game/gameResult';
import { GameOverHighlights, LastWord, PartingShotSheet, RatingChange } from './src/ui/GameRecap';
import { GameOverRecap, type RecapTab } from './src/ui/GameRecapPage';
import { RageQuitReplies } from './src/ui/RageQuitReplies';
import { useHaptics } from './src/haptics/HapticsProvider';
import { bonusVisualColors } from './src/ui/bonusVisuals';
import { CloseIcon } from './src/ui/ControlIcon';
import { Pressable } from './src/ui/Pressable';
import { useReducedMotion } from './src/ui/useReducedMotion';
import { useNetworkStatus } from './src/network/NetworkProvider';
import {
  buildExtraRollActionPayload,
  buildRollActionPayload,
  buildSuckerPunchActionPayload,
  type SuckerStatAction,
  type SuckerStatTurn,
} from './shared/stats';
import { getTauntText, type Taunt, type TauntId } from './shared/taunts';
import Svg, { Circle, Path } from 'react-native-svg';

type ScoreFlyDie = {
  face: DieValue;
  fromX: number;
  fromY: number;
  id: string;
  progress: Animated.Value;
  size: number;
  toX: number;
  toY: number;
};
type ScoreFlyNumber = {
  fromX: number;
  fromY: number;
  id: string;
  progress: Animated.Value;
  toX: number;
  toY: number;
  value: number;
};
type OpponentTurnReveal = {
  dice: ReturnType<typeof createGame>['dice'] | [];
  dieSize: number;
  gap: number;
  id: string;
  categoryLabel: string;
  playerName: string;
  score: number;
  // What the turn's tokens bought, under the score line.
  spendText: string | null;
  progress: Animated.Value;
  top: number;
};

const absoluteFillStyle = {
  bottom: 0,
  left: 0,
  position: 'absolute' as const,
  right: 0,
  top: 0,
};

function concealActiveOpponentDice(game: GameState, myProfileId?: string | null): GameState {
  const currentPlayerId = game.players[game.currentPlayerIndex]?.id;
  if (!myProfileId || game.phase === 'complete' || currentPlayerId === myProfileId || game.rollNumber === 0) {
    return game;
  }

  return {
    ...game,
    dice: [1, 1, 1, 1, 1],
    held: [false, false, false, false, false],
    rollNumber: 0,
    phase: 'rolling',
  };
}

function buildRemoteGameBeforeTurn(game: GameState, turn: RemoteTurnRow): GameState | null {
  const scorerIndex = game.players.findIndex((player) => player.id === turn.player_id);
  if (scorerIndex < 0) {
    return null;
  }

  return {
    ...game,
    currentPlayerIndex: scorerIndex,
    dice: turn.dice,
    held: turn.held,
    phase: 'scoring',
    players: game.players.map((player, index) =>
      index === scorerIndex
        ? {
            ...player,
            scorecard: {
              ...player.scorecard,
              [turn.category]: null,
            },
            suckerBonusCategories: (player.suckerBonusCategories ?? []).filter(
              (category) => category !== turn.category,
            ),
          }
        : player,
    ),
    rollNumber: turn.roll_count,
  };
}

function waitForNextFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}
type ComputerStatsSnapshot = Awaited<ReturnType<typeof getComputerStats>>;
type HeadToHeadStatsSnapshot = Awaited<ReturnType<typeof getHeadToHeadStats>>;
type RemoteSuckerPunchResult = {
  game: ReturnType<typeof createGame> | null;
  outcome?: SuckerPunchOutcome | null;
};
type LocalPlayerProfile = {
  avatarUrl: string | null;
  displayName: string;
};
type SuckerPunchDialogState = {
  kind: ReturnType<typeof getSuckerPunchKind>;
  outcome?: SuckerPunchOutcome;
  phase: 'ready' | 'rolling' | 'rolled' | 'throwing' | 'result';
  scope: 'local' | 'remote';
  targetTurnId: string;
};
type SuckerBlockedNotice = {
  remoteRevealTurnId?: string;
};
type SuckerPunchWipe = {
  category: ScoreCategory;
  playerId: string;
  progress: Animated.Value;
  score: number;
  turnId: string;
};
type RemoteBlockedPunchRevealGate = {
  status: 'checking' | 'clear' | 'showing';
  turnId: string;
};
type RemoteActionHandlers = {
  onPrepareSuckerPunch: (turnId: string) => Promise<DieValue | null>;
  onExtraRoll: (held: GameState['held']) => Promise<ReturnType<typeof createGame> | null>;
  onMulligan: () => Promise<ReturnType<typeof createGame> | null>;
  onRematch: () => Promise<ReturnType<typeof createGame> | null>;
  onRoll: (held: GameState['held']) => Promise<ReturnType<typeof createGame> | null>;
  onScore: (category: ScoreCategory, held: GameState['held']) => Promise<ReturnType<typeof createGame> | null>;
  onScratch: (category: ScoreCategory, held: GameState['held']) => Promise<ReturnType<typeof createGame> | null>;
  onSuckerPunch: (turnId: string, chanceDie: DieValue) => Promise<RemoteSuckerPunchResult | null>;
  onTaunt: (tauntId: TauntId) => Promise<ReturnType<typeof createGame> | null>;
  onRageQuit: () => Promise<ReturnType<typeof createGame> | null>;
  onRageQuitReply: (replyId: RageQuitReplyId) => Promise<ReturnType<typeof createGame> | null>;
  onPartingShot: (lineId: PartingShotLineId) => Promise<ReturnType<typeof createGame> | null>;
};
type RemoteGameRequest = {
  gameId: string;
  requestId: number;
};
type NextTurnPrompt = {
  gameId: string;
  gameUpdatedAt: string;
  isGameListReady: boolean;
  // Returning to the app or starting a rematch on their turn only prompts when
  // another game is waiting on you.
  reason: NextTurnPromptReason;
};
type NextTurnPromptReason = 'turn' | 'resume' | 'rematch';
const nextTurnsEyebrows: Record<NextTurnPromptReason, string> = {
  turn: 'Turn Finished',
  resume: 'Your Move',
  rematch: 'Rematch Started',
};
let remoteGameRequestId = 0;
const playerNames = ['You', 'Computer'];

const suckerGameBannerImage = require('./assets/sucker-game-header-clean.png');
const gameFontBlack = 'Inter_900Black';
const gameFontExtraBold = 'Inter_800ExtraBold';
const gameMaxFontSizeMultiplier = 1.2;
const suckerTokenImage = require('./assets/sucker-token.png');
const suckerPunchLandedImage = require('./assets/sucker-punch-landed.png');
const suckerPunchBlockedImage = require('./assets/sucker-punch-blocked.png');

const backgroundDiePositions = [
  { left: 22, top: 8 },
  { right: 28, top: 18 },
  { left: 38, bottom: 18 },
  { right: 46, bottom: 10 },
  { left: '46%', top: 78 },
  { right: 10, top: '56%' },
] as const;

const computerThinkingDelayMs = 2400;
const computerScorePreviewDelayMs = 0;
const computerScoreRevealDurationMs = 520;
const computerScoreRevealPauseMs = 2000;
// Time to read the reveal's token-spend line, when it has one.
const spendLineReadMs = 1000;
const computerScoreAnimationDurationMs = 950;
const suckerBlockedNoticeDurationMs = 1700;
const suckerPunchNoticeDurationMs = 1700;
const suckerPunchScoreWipeDelayMs = 240;
const suckerPunchScoreWipeDurationMs = 1250;
const remoteRollServerHeadStartMs = 80;
// The blocked-punch check only decides whether to show a notice; never let a
// slow or hung request keep the opponent's turn hidden and Roll disabled.
const remoteBlockedPunchCheckTimeoutMs = 5000;
const rollFinalFaceHoldMs = 120;
const sectionBonusAfterScoreDelayMs = 160;
const sectionBonusAnimationDurationMs = 760;
const backSwipeEdgeWidth = 28;
const backSwipeTriggerDistance = 76;
const backSwipeMinimumMove = 18;
const backSwipeVelocity = 0.45;
const nextTurnDialogDelayMs = 1000;
const noRemoteTaunts: RemoteTaunt[] = [];
const nextTurnListRefreshMs = 5000;
const bonusValueColor = bonusVisualColors.face;
const bonusFlashColor = bonusVisualColors.flash;
const awardedBonusColor = bonusVisualColors.awarded;
const bonusOutlineColor = bonusVisualColors.outline;
const awardedBonusOutlineColor = bonusVisualColors.outline;
const bonusOutlineOffsets = [
  { x: -2, y: 0 },
  { x: 2, y: 0 },
  { x: 0, y: -2 },
  { x: 0, y: 2 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
  { x: 2, y: 2 },
];
const disableE2EAnimations = process.env.EXPO_PUBLIC_E2E_DISABLE_ANIMATIONS === '1';
type DevViewportPresetSelection = GameViewportPresetKey | 'responsive';

function getWebLocation() {
  if (Platform.OS !== 'web') {
    return null;
  }

  return (globalThis as { location?: Location }).location ?? null;
}

function getWebHistory() {
  if (Platform.OS !== 'web') {
    return null;
  }

  return (globalThis as { history?: History }).history ?? null;
}

function getDevViewportPreset(key: DevViewportPresetSelection) {
  return gameViewportPresets.find((preset) => preset.key === key) ?? null;
}

function getInitialDevViewportPresetKey(): DevViewportPresetSelection {
  const location = getWebLocation();
  const viewportKey = new URLSearchParams(location?.search ?? '').get('viewport');

  return gameViewportPresets.some((preset) => preset.key === viewportKey)
    ? (viewportKey as GameViewportPresetKey)
    : 'responsive';
}

function isWebDevViewportControlsEnabled() {
  const location = getWebLocation();

  return new URLSearchParams(location?.search ?? '').get('presets') === '1';
}

function replaceWebDevViewportPreset(key: DevViewportPresetSelection) {
  const location = getWebLocation();
  const history = getWebHistory();

  if (!location || !history) {
    return;
  }

  const params = new URLSearchParams(location.search);
  params.set('presets', '1');

  if (key === 'responsive') {
    params.delete('viewport');
  } else {
    params.set('viewport', key);
  }

  const search = params.toString();
  history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
}

function shouldShowNextTurnsAfterAction(game: RemoteGameRow, profileId: string) {
  return game.status !== 'complete' && game.current_player_id !== profileId;
}

function shouldDismissNextTurnPrompt(prompt: NextTurnPrompt, game: RemoteGameRow, profileId: string) {
  return (
    game.id === prompt.gameId &&
    new Date(game.updated_at).getTime() > new Date(prompt.gameUpdatedAt).getTime() &&
    !shouldShowNextTurnsAfterAction(game, profileId)
  );
}

function getPunchTargetDisplayScore(player: GameState['players'][number] | null | undefined, turn: RemoteTurnRow) {
  return (
    displayScoreWithoutSuckerBonus(
      player?.scorecard[turn.category] ?? null,
      (player?.suckerBonusCategories ?? []).includes(turn.category),
    ) ?? turn.score
  );
}

function didTurnOwnershipChange(previous: RemoteGameRow | null, next: RemoteGameRow) {
  return (
    !previous ||
    previous.id !== next.id ||
    previous.current_player_id !== next.current_player_id ||
    previous.status !== next.status
  );
}

async function getSignedInProfileId() {
  const session = await getCurrentSession();
  if (!session) {
    throw new Error('Sign in again to open this game.');
  }
  return session.user.id;
}

export function RemoteGameScreen({
  gameId,
  games,
  gamesProfileId,
  onExit,
  onGameChange,
  onOpenGame,
  onOpenLeaderboard,
  onRefreshGames,
  openedByRematch = false,
}: {
  gameId: string;
  games: RemoteGameRow[];
  gamesProfileId: string | null;
  onExit: () => void;
  onGameChange: (profileId: string, game: RemoteGameRow) => void;
  onOpenGame: (gameId: string, options?: { rematch?: boolean }) => void;
  onOpenLeaderboard?: (board: LeaderboardBoard) => void;
  onRefreshGames: (profileId: string) => Promise<RemoteGameRow[]>;
  // Set when this game was just started from the game-over Rematch button.
  openedByRematch?: boolean;
}) {
  const {
    consumeRecoveredActions,
    isRecovering,
    pendingActions,
    recoveredActions,
    refresh: refreshNetwork,
  } = useNetworkStatus();
  const { height: windowHeight, width: windowWidth } = useKeyboardStableWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const remoteStageStyle = getSafeGameStageStyle(windowWidth, windowHeight, safeAreaInsets, {
    fillNarrowViewport: Platform.OS !== 'web' || shouldFillWebViewport(windowWidth),
  });
  const remoteStageViewportWidth = Math.max(1, windowWidth - safeAreaInsets.left - safeAreaInsets.right);
  const remoteStageViewportHeight = Math.max(1, windowHeight - safeAreaInsets.top - safeAreaInsets.bottom);
  const remoteNeedsScrollableStage =
    Platform.OS === 'web' &&
    (remoteStageStyle.width > remoteStageViewportWidth || remoteStageStyle.height > remoteStageViewportHeight);
  const remoteStableHostStyle = Platform.OS === 'web' ? { minHeight: windowHeight, minWidth: windowWidth } : null;
  const isAppActive = useAppActivity();
  // Open straight onto the lobby's copy of the game while the fresh one loads.
  // Input stays off until a server copy replaces it.
  // Opening straight into a game reads the lobby's list from the device after
  // this mounts, so look the copy up on each render.
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(() =>
    games.some((game) => game.id === gameId) ? gamesProfileId : null,
  );
  const [serverGame, setRemoteGame] = useState<RemoteGameRow | null>(null);
  const cachedGame =
    profileId && gamesProfileId === profileId ? (games.find((game) => game.id === gameId) ?? null) : null;
  const remoteGame = serverGame ?? cachedGame;
  // Set when this game was declined or cancelled while open.
  const [removedGameId, setRemovedGameId] = useState<string | null>(null);
  const isGameRemoved = removedGameId === gameId;
  const isShowingCachedGame = serverGame === null && cachedGame !== null;
  const [remoteTaunts, setRemoteTaunts] = useState<RemoteTaunt[]>([]);
  const [remoteTauntOpportunity, setRemoteTauntOpportunity] = useState<RemoteTauntOpportunity | null>(null);
  const [tauntOpportunityRefreshKey, setTauntOpportunityRefreshKey] = useState(0);
  const [remoteLastTurn, setRemoteLastTurn] = useState<RemoteTurnRow | null>(null);
  const [remoteLastTurnLoadFailedId, setRemoteLastTurnLoadFailedId] = useState<string | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const [isRemoteBusy, setIsRemoteBusy] = useState(false);
  const [unresolvedRequestId, setUnresolvedRequestId] = useState<string | null>(null);
  const [nextTurnPrompt, setNextTurnPrompt] = useState<NextTurnPrompt | null>(null);
  const nextTurnPromptRef = useRef(nextTurnPrompt);
  const wasAppActive = useRef(isAppActive);
  const profileIdRef = useRef<string | null>(profileId);
  const activeGameIdRef = useRef(gameId);
  const isRematchPromptPending = useRef(openedByRematch);
  const nextTurnGames =
    nextTurnPrompt?.isGameListReady && profileId && gamesProfileId === profileId
      ? getNextTurnGames(games, profileId, nextTurnPrompt.gameId)
      : null;
  const isNextTurnPromptReady = Boolean(nextTurnPrompt?.isGameListReady);

  const syncRemoteGameList = useCallback(
    async (profileId: string) => {
      const games = await onRefreshGames(profileId);
      await syncAppBadgeCount(countGamesAwaitingTurn(games, profileId), profileId);
      return games;
    },
    [onRefreshGames],
  );

  // Seeing a finished game's result takes it out of the active list. Only the
  // version on screen counts, and each newer one (an insult landing) gets a new
  // callback so it is marked again once shown.
  const seenGameId = remoteGame?.status === 'complete' ? remoteGame.id : null;
  const seenUpdatedAt = remoteGame?.status === 'complete' ? remoteGame.updated_at : null;
  const markResultSeen = useCallback(() => {
    if (!profileId || !seenGameId || !seenUpdatedAt) return;
    void markRemoteGameResultSeen(seenGameId, seenUpdatedAt)
      .then(() => syncRemoteGameList(profileId))
      .catch((seenError: unknown) => console.warn('Unable to mark game result seen', seenError));
  }, [profileId, seenGameId, seenUpdatedAt, syncRemoteGameList]);

  const syncRemoteBadgeCount = useCallback(
    async (profileId: string) => {
      try {
        await syncRemoteGameList(profileId);
      } catch (badgeError) {
        console.warn('Unable to refresh app badge count', badgeError);
      }
    },
    [syncRemoteGameList],
  );

  // Returns whether the error means this game was deleted, and if so shows
  // that instead of an error.
  function handleGameRemoved(removalError: unknown) {
    if (!(removalError instanceof GameUnavailableError)) return false;
    setRemovedGameId(gameId);
    setError(null);
    setNextTurnPrompt(null);
    if (profileIdRef.current) {
      void syncRemoteGameList(profileIdRef.current).catch((syncError: unknown) =>
        console.warn('Unable to refresh games after removal', syncError),
      );
    }
    return true;
  }

  useEffect(() => {
    activeGameIdRef.current = gameId;
  }, [gameId]);

  useEffect(() => {
    nextTurnPromptRef.current = nextTurnPrompt;
  }, [nextTurnPrompt]);

  useEffect(() => {
    if (
      !nextTurnPrompt ||
      !remoteGame ||
      !profileId ||
      !shouldDismissNextTurnPrompt(nextTurnPrompt, remoteGame, profileId)
    ) {
      return;
    }

    setNextTurnPrompt(null);
  }, [nextTurnPrompt, profileId, remoteGame]);

  const refreshRemoteGameRef = useRef<{ refresh: () => Promise<void>; invalidate: () => void } | null>(null);
  const retryRemoteLoadRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    void loadDealtLines();
  }, []);

  useEffect(() => {
    setMonitoringGame(gameId);
    return () => setMonitoringGame(null);
  }, [gameId]);

  useEffect(() => {
    let isMounted = true;
    let hasGameSnapshot = false;
    let isLoading = false;
    let retryCount = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const refresh = createGameRefresh(
      () => getGame(gameId),
      (nextGame) => {
        hasGameSnapshot = true;
        setRemovedGameId(null);
        setRemoteGame(nextGame);
        if (profileIdRef.current) onGameChange(profileIdRef.current, nextGame);
      },
    );
    refreshRemoteGameRef.current = refresh;

    async function loadRemoteGame() {
      if (!isMounted || isLoading) return;
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      isLoading = true;
      await runWithCleanup(
        () => attemptLoad().catch(handleLoadError),
        () => {
          isLoading = false;
        },
      );
    }

    async function attemptLoad() {
      // The stored session is enough to know who is playing; the server checks
      // the token on every read and move.
      const signedInProfileId = await getSignedInProfileId();
      if (!isMounted) return;
      if (profileIdRef.current && profileIdRef.current !== signedInProfileId) {
        setRemoteGame(null);
        setRemoteTaunts([]);
      }
      profileIdRef.current = signedInProfileId;
      setProfileId(signedInProfileId);
      const [, recentTaunts] = await Promise.all([refresh.refresh(), getRecentRemoteTaunts(gameId, signedInProfileId)]);
      if (isMounted) {
        setLoadError(null);
        setRemoteTaunts((current) => mergeTaunts(current, recentTaunts));
      }
    }

    function handleLoadError(loadError: unknown) {
      if (handleGameRemoved(loadError)) return;
      void reportError(loadError, { Operation: 'Load remote game' });
      if (isMounted && (!hasGameSnapshot || !profileIdRef.current)) {
        const isTemporary = isTemporarySessionError(loadError);
        const canStillRecover = isTemporary && retryCount < 2;
        if (canStillRecover) {
          retryCount += 1;
          retryTimer = setTimeout(() => void loadRemoteGame(), retryCount * 1000);
        } else if (isTemporary) {
          // Keep trying quietly. Returning to the app starts a new load, so
          // there is no need to retry in the background.
          retryTimer = setTimeout(() => {
            if (wasAppActive.current) void loadRemoteGame();
          }, 5000);
        }
        setLoadError(
          isTemporary
            ? sessionConnectionMessage
            : loadError instanceof Error
              ? loadError.message
              : 'Unable to load game.',
        );
      }
    }

    retryRemoteLoadRef.current = () => {
      retryCount = 0;
      setError(null);
      setLoadError(null);
      void loadRemoteGame();
    };
    // Who is signed in is known on the device before the server can confirm
    // it, which is enough to show their saved copy of the game.
    void getStoredSessionSnapshot().then(
      (session) => {
        if (!isMounted || !session || profileIdRef.current) return;
        profileIdRef.current = session.user.id;
        setProfileId(session.user.id);
      },
      (sessionError: unknown) => console.warn('Unable to read the saved session', sessionError),
    );
    void loadRemoteGame();
    const unsubscribe = subscribeToGame(
      gameId,
      (nextGame) => {
        if (isMounted) {
          hasGameSnapshot = true;
          refresh.invalidate();
          setRemovedGameId(null);
          setRemoteGame(nextGame);
          if (profileIdRef.current) {
            onGameChange(profileIdRef.current, nextGame);
          }
        }
      },
      (status) => {
        if (isMounted) {
          setIsRealtimeConnected(status === 'SUBSCRIBED');
          if (status === 'SUBSCRIBED') {
            if (!profileIdRef.current) void loadRemoteGame();
            void refresh.refresh().catch((error) => {
              if (!handleGameRemoved(error)) console.warn('Unable to refresh reconnected game', error);
            });
          }
        }
      },
    );
    const unsubscribeTaunts = subscribeToGameTaunts(
      gameId,
      (taunt) => {
        if (!isMounted) {
          return;
        }

        setTauntOpportunityRefreshKey((current) => current + 1);
        if (taunt.actorId !== profileIdRef.current) {
          setRemoteTaunts((current) => mergeTaunts(current, [taunt]));
        }
      },
      (status) => {
        if (!isMounted || status !== 'SUBSCRIBED') {
          return;
        }

        const currentProfileId = profileIdRef.current;
        if (!currentProfileId) {
          return;
        }

        setTauntOpportunityRefreshKey((current) => current + 1);
        void getRecentRemoteTaunts(gameId, currentProfileId)
          .then((recentTaunts) => {
            if (isMounted) {
              setRemoteTaunts((current) => mergeTaunts(current, recentTaunts));
            }
          })
          .catch((tauntError) => console.warn('Unable to refresh recent taunts', tauntError));
      },
      () => setTauntOpportunityRefreshKey((current) => current + 1),
    );

    return () => {
      isMounted = false;
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryRemoteLoadRef.current = null;
      refresh.dispose();
      refreshRemoteGameRef.current = null;
      unsubscribe();
      unsubscribeTaunts();
    };
  }, [gameId, onGameChange]);

  const pendingGameAction = pendingActions.find(
    (request) => request.actorId === profileId && 'gameId' in request && request.gameId === gameId,
  );
  const isPendingGameAction = Boolean(unresolvedRequestId || pendingGameAction);

  useEffect(() => {
    if (!pendingGameAction) {
      return;
    }
    setError((current) => current ?? 'Confirming your previous move before play continues…');
  }, [pendingGameAction]);

  useEffect(() => {
    if (!profileId) {
      return;
    }

    const recovered = recoveredActions.filter(
      (item) => item.actorId === profileId && 'gameId' in item.action && item.action.gameId === gameId,
    );
    if (recovered.length === 0) {
      return;
    }

    const latestWithGame = latestRecoveredGameAction(recovered);
    if (recovered.some((item) => item.action.type === 'taunt')) {
      setTauntOpportunityRefreshKey((current) => current + 1);
    }
    if (!latestWithGame || !('game' in latestWithGame.result)) {
      setUnresolvedRequestId(recovered[0].requestId);
      if (!isAppActive) return;
      return startRecoveryRefresh({
        refresh: async () => {
          const refresh = refreshRemoteGameRef.current;
          if (!refresh) throw new Error('Game refresh is not ready.');
          await refresh.refresh();
        },
        complete: () => {
          consumeRecoveredActions(recovered.map((item) => item.requestId));
          setUnresolvedRequestId(null);
          setError(null);
        },
        onFailure: (refreshError) => {
          void reportError(refreshError, { Operation: 'Refresh recovered move' });
          setError('Unable to refresh the recovered move. Retrying…');
        },
      });
    }

    consumeRecoveredActions(recovered.map((item) => item.requestId));
    setUnresolvedRequestId(null);
    const nextGame = latestWithGame.result.game;
    setError(null);
    refreshRemoteGameRef.current?.invalidate();
    setRemoteGame(nextGame);
    onGameChange(profileId, nextGame);
    // A move that had already gone through returns the game as it was then, so
    // catch up on anything the opponent did since.
    void refreshRemoteGameRef.current?.refresh().catch((refreshError: unknown) => {
      console.warn('Unable to refresh the game after recovering a move', refreshError);
    });
    void syncRemoteBadgeCount(profileId);
  }, [consumeRecoveredActions, gameId, isAppActive, onGameChange, profileId, recoveredActions, syncRemoteBadgeCount]);

  // Once the app stops retrying a move without a result (it expired, or the
  // server turned it down), read the game to see where it stands and unlock it.
  const isUnresolvedActionRecovered = recoveredActions.some((item) => item.requestId === unresolvedRequestId);
  useEffect(() => {
    if (!profileId || !unresolvedRequestId || isUnresolvedActionRecovered || isRecovering || !isAppActive) {
      return;
    }

    let isCurrent = true;
    let cancelRefresh: (() => void) | null = null;
    hasPendingMultiplayerAction(profileId, unresolvedRequestId).then(
      (isPending) => {
        if (!isCurrent || isPending) return;
        cancelRefresh = startRecoveryRefresh({
          refresh: async () => {
            const refresh = refreshRemoteGameRef.current;
            if (!refresh) throw new Error('Game refresh is not ready.');
            await refresh.refresh();
          },
          complete: () => {
            setUnresolvedRequestId(null);
            setError(null);
          },
          onFailure: (refreshError) => {
            if (refreshError instanceof GameUnavailableError) {
              setUnresolvedRequestId(null);
              setRemovedGameId(gameId);
              return;
            }
            setError(reportErrorMessage(refreshError, 'Unable to confirm the previous move.'));
          },
        });
      },
      (pendingError: unknown) => void reportError(pendingError, { Operation: 'Check unconfirmed move' }),
    );
    return () => {
      isCurrent = false;
      cancelRefresh?.();
    };
    // pendingActions changes after every recovery pass.
  }, [gameId, isAppActive, isRecovering, isUnresolvedActionRecovered, pendingActions, profileId, unresolvedRequestId]);

  // A punch marks the latest turn and hands it back to its player without
  // changing last_turn_id, so load the turn again to notice it.
  const wasLastTurnHandedBack = Boolean(
    remoteGame?.status === 'active' &&
    remoteLastTurn?.id === remoteGame.last_turn_id &&
    remoteLastTurn.player_id === remoteGame.current_player_id,
  );
  useEffect(() => {
    let isMounted = true;
    const turnId = remoteGame?.last_turn_id;
    if (!turnId) {
      setRemoteLastTurn(null);
      setRemoteLastTurnLoadFailedId(null);
      return;
    }

    void getTurn(turnId)
      .then((turn) => {
        if (isMounted) {
          setRemoteLastTurnLoadFailedId(null);
          setRemoteLastTurn(turn);
        }
      })
      .catch((turnError) => {
        if (isMounted) {
          setError(reportErrorMessage(turnError, 'Unable to load latest turn.'));
          setRemoteLastTurnLoadFailedId(turnId);
          setRemoteLastTurn((current) => (current?.id === turnId ? current : null));
        }
      });

    return () => {
      isMounted = false;
    };
  }, [remoteGame?.last_turn_id, wasLastTurnHandedBack]);

  // Rolls and holds update the game row too; the taunt check only depends on
  // the turn and on punches, which change the status or the current player.
  const tauntCheckGameId = remoteGame?.id ?? null;
  const tauntCheckLastTurnId = remoteGame?.last_turn_id ?? null;
  const tauntCheckStatus = remoteGame?.status ?? null;
  const tauntCheckCurrentPlayerId = remoteGame?.current_player_id ?? null;
  useEffect(() => {
    let isMounted = true;
    if (!tauntCheckGameId || !profileId || !remoteLastTurn || remoteLastTurn.id !== tauntCheckLastTurnId) {
      setRemoteTauntOpportunity(null);
      return;
    }

    void getRemoteTauntOpportunity(tauntCheckGameId, profileId, remoteLastTurn)
      .then((opportunity) => {
        if (isMounted) {
          setRemoteTauntOpportunity(opportunity);
        }
      })
      .catch((opportunityError) => {
        console.warn('Unable to load taunt opportunity', opportunityError);
        if (isMounted) {
          setRemoteTauntOpportunity(null);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [
    profileId,
    remoteLastTurn,
    tauntCheckCurrentPlayerId,
    tauntCheckGameId,
    tauntCheckLastTurnId,
    tauntCheckStatus,
    tauntOpportunityRefreshKey,
  ]);

  // Deleting a game broadcasts only on each player's channel, not the game's.
  useEffect(() => {
    if (!profileId || !isAppActive || isGameRemoved) {
      return;
    }

    return subscribeToGameListChanges(profileId, () => {
      void getGame(gameId).catch(handleGameRemoved);
    });
  }, [gameId, isAppActive, isGameRemoved, profileId]);

  useEffect(() => {
    // Until the first server copy arrives, the load above does the retrying.
    if (!serverGame || !profileId || isRealtimeConnected || !isAppActive || isGameRemoved) {
      return;
    }

    const interval = setInterval(() => {
      void Promise.all([getGame(gameId), getRecentRemoteTaunts(gameId, profileId)])
        .then(([nextGame, recentTaunts]) => {
          refreshRemoteGameRef.current?.invalidate();
          // A poll can finish late, after another read found the game removed.
          setRemovedGameId(null);
          setRemoteGame(nextGame);
          setRemoteTaunts((current) => mergeTaunts(current, recentTaunts));
          if (profileIdRef.current) {
            onGameChange(profileIdRef.current, nextGame);
          }
        })
        .catch((pollError) => {
          if (!handleGameRemoved(pollError)) setError(reportErrorMessage(pollError, 'Unable to refresh game.'));
        });
    }, 2500);

    return () => clearInterval(interval);
  }, [gameId, isAppActive, isGameRemoved, isRealtimeConnected, onGameChange, profileId, serverGame]);

  useEffect(() => {
    if (!profileId || !isAppActive || !isNextTurnPromptReady) {
      return;
    }

    const activeProfileId = profileId;
    let isCurrent = true;
    let isRefreshRunning = false;

    async function refreshNextTurnGames() {
      if (isRefreshRunning) {
        return;
      }

      isRefreshRunning = true;
      await syncRemoteGameList(activeProfileId).then(
        () => {
          isRefreshRunning = false;
        },
        (refreshError: unknown) => {
          isRefreshRunning = false;
          if (isCurrent) {
            console.warn('Unable to refresh next turns', refreshError);
          }
        },
      );
    }

    void refreshNextTurnGames();
    const unsubscribe = subscribeToGameListChanges(activeProfileId, () => void refreshNextTurnGames());
    const timer = setInterval(() => void refreshNextTurnGames(), nextTurnListRefreshMs);

    return () => {
      isCurrent = false;
      unsubscribe();
      clearInterval(timer);
    };
  }, [isAppActive, isNextTurnPromptReady, profileId, syncRemoteGameList]);

  async function prepareNextTurnPrompt(
    profileId: string,
    completedGame: RemoteGameRow,
    { reason = 'turn' }: { reason?: NextTurnPromptReason } = {},
  ) {
    const prompt: NextTurnPrompt = {
      gameId: completedGame.id,
      gameUpdatedAt: completedGame.updated_at,
      isGameListReady: false,
      reason,
    };
    setNextTurnPrompt(prompt);
    let games: RemoteGameRow[];
    try {
      games = await syncRemoteGameList(profileId);
    } catch (promptError) {
      console.warn('Unable to load next turns', promptError);
      setNextTurnPrompt(null);
      return;
    }
    const refreshedGame = games.find((game) => game.id === prompt.gameId);
    if (activeGameIdRef.current !== prompt.gameId) {
      return;
    }

    if (
      !refreshedGame ||
      shouldDismissNextTurnPrompt(prompt, refreshedGame, profileId) ||
      (reason !== 'turn' && getNextTurnGames(games, profileId, prompt.gameId).length === 0)
    ) {
      setNextTurnPrompt(null);
      return;
    }

    setNextTurnPrompt({ ...prompt, isGameListReady: true });
  }

  async function runRemoteActionResult<Result extends { game: RemoteGameRow }>(
    action: () => Promise<Result>,
    {
      applyGameResult = true,
      preserveNextTurns = false,
      showNextTurns = true,
    }: { applyGameResult?: boolean; preserveNextTurns?: boolean; showNextTurns?: boolean } = {},
  ) {
    setIsRemoteBusy(true);
    setError(null);
    const previousGame = remoteGame;
    let result: Result;
    try {
      result = await action();
    } catch (actionError) {
      setIsRemoteBusy(false);
      handleRemoteActionError(actionError);
      return null;
    }
    setIsRemoteBusy(false);
    if (applyGameResult) {
      refreshRemoteGameRef.current?.invalidate();
      setRemoteGame(result.game);
    }
    if (profileId && applyGameResult) {
      onGameChange(profileId, result.game);
      if (showNextTurns && shouldShowNextTurnsAfterAction(result.game, profileId)) {
        void prepareNextTurnPrompt(profileId, result.game);
      } else {
        if (!preserveNextTurns) {
          setNextTurnPrompt(null);
        }
        // onGameChange already merged this game into the lobby list. Reload
        // the list only when whose turn it is changed, which moves the badge.
        if (didTurnOwnershipChange(previousGame, result.game)) {
          void syncRemoteGameList(profileId);
        }
      }
    }
    return result;
  }

  function handleRemoteActionError(actionError: unknown) {
    if (actionError instanceof PendingMultiplayerActionError) {
      setUnresolvedRequestId(actionError.requestId);
      setError('Confirming your previous move before play continues…');
      void refreshNetwork();
    } else {
      setError(reportErrorMessage(actionError, 'Unable to update game.'));
      // A move on a game that was just declined or cancelled fails; check
      // whether that is why.
      void getGame(gameId).catch(handleGameRemoved);
    }
  }

  async function runRemoteAction(
    action: () => Promise<{ game: RemoteGameRow }>,
    options: { applyGameResult?: boolean; preserveNextTurns?: boolean; showNextTurns?: boolean } = {},
  ) {
    const result = await runRemoteActionResult(action, options);
    return result?.game.state ?? null;
  }

  function openNextTurnGame(nextGameId: string) {
    setNextTurnPrompt(null);
    setError(null);
    refreshRemoteGameRef.current?.invalidate();
    setRemoteGame(null);
    setRemoteTaunts([]);
    setRemoteTauntOpportunity(null);
    setRemoteLastTurn(null);
    setRemoteLastTurnLoadFailedId(null);
    onOpenGame(nextGameId);
  }

  async function startGameAgainst(opponentProfileId: string) {
    const activeProfileId = profileIdRef.current;
    if (!activeProfileId) {
      throw new Error('Sign in again to start a game.');
    }
    setIsRemoteBusy(true);
    setError(null);
    let result: Awaited<ReturnType<typeof createGameAgainst>>;
    try {
      result = await createGameAgainst(opponentProfileId);
    } catch (startError) {
      setIsRemoteBusy(false);
      const startMessage = reportErrorMessage(startError, 'Unable to start the game.');
      setError(startMessage);
      throw new Error(startMessage);
    }
    setIsRemoteBusy(false);
    setNextTurnPrompt(null);
    refreshRemoteGameRef.current?.invalidate();
    setRemoteGame(result.game);
    setRemoteLastTurn(null);
    setRemoteLastTurnLoadFailedId(null);
    onGameChange(activeProfileId, result.game);
    void syncRemoteGameList(activeProfileId);
    onOpenGame(result.game.id);
  }

  // Declared after prepareNextTurnPrompt, which React Compiler needs to see first.
  useEffect(() => {
    const wasActive = wasAppActive.current;
    wasAppActive.current = isAppActive;

    if (isAppActive && !wasActive && (!remoteGame || !profileId || isShowingCachedGame)) {
      retryRemoteLoadRef.current?.();
      return;
    }

    if (!remoteGame || !profileId || !isAppActive || wasActive) {
      return;
    }

    let isCurrent = true;
    void Promise.all([getGame(gameId), getRecentRemoteTaunts(gameId, profileId)])
      .then(([nextGame, recentTaunts]) => {
        if (!isCurrent) {
          return;
        }

        setError(null);
        setRemovedGameId(null);
        refreshRemoteGameRef.current?.invalidate();
        setRemoteGame(nextGame);
        setRemoteTaunts((current) => mergeTaunts(current, recentTaunts));
        if (profileId) {
          onGameChange(profileId, nextGame);
          if (!nextTurnPromptRef.current && shouldShowNextTurnsAfterAction(nextGame, profileId)) {
            void prepareNextTurnPrompt(profileId, nextGame, { reason: 'resume' });
          } else {
            void syncRemoteBadgeCount(profileId);
          }
        }
      })
      .catch((refreshError) => {
        if (isCurrent && !handleGameRemoved(refreshError)) {
          setError(reportErrorMessage(refreshError, 'Unable to refresh game.'));
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [gameId, isAppActive, isShowingCachedGame, onGameChange, profileId, remoteGame, syncRemoteBadgeCount]);

  // A rematch where the opponent goes first offers your other turns while you wait.
  useEffect(() => {
    if (!isRematchPromptPending.current || !remoteGame || !profileId || isShowingCachedGame) {
      return;
    }

    isRematchPromptPending.current = false;
    if (!nextTurnPromptRef.current && shouldShowNextTurnsAfterAction(remoteGame, profileId)) {
      void prepareNextTurnPrompt(profileId, remoteGame, { reason: 'rematch' });
    }
  }, [isShowingCachedGame, profileId, remoteGame]);

  function exitToLobby() {
    setNextTurnPrompt(null);
    onExit();
  }

  // An open invite has only its creator until a friend accepts. The board needs
  // both players, so wait here; realtime swaps in the board once they join.
  const isWaitingForFriend = Boolean(remoteGame && remoteGame.state.players.length < 2);
  const loadMessage = (serverGame && profileId ? null : loadError) ?? error;
  if (isGameRemoved || !remoteGame || !profileId || isWaitingForFriend) {
    const loadingStage = (
      <View
        style={[styles.remoteLoadingScreen, remoteStageStyle]}
        testID={
          isGameRemoved
            ? 'remote-game-removed'
            : isWaitingForFriend
              ? 'remote-waiting-for-friend'
              : 'remote-loading-screen'
        }
      >
        <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteLoadingTitle}>
          {isGameRemoved ? 'Game Removed' : isWaitingForFriend ? 'Waiting for Friend' : 'Loading Game'}
        </Text>
        {isGameRemoved && (
          <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteMessage}>
            {"This game was declined or cancelled before it got going, so it doesn't count."}
          </Text>
        )}
        {!isGameRemoved && isWaitingForFriend && !loadMessage && (
          <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteMessage}>
            The game starts when your friend accepts the invite.
          </Text>
        )}
        {loadMessage && !isGameRemoved && (
          <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteMessage}>
            {loadMessage}
          </Text>
        )}
        {loadMessage && !isGameRemoved && (
          <Pressable
            accessibilityLabel="Retry loading game"
            accessibilityRole="button"
            onPress={() => retryRemoteLoadRef.current?.()}
            style={({ pressed }) => [styles.remoteBackButton, pressed && styles.pressed]}
          >
            <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteBackButtonText}>
              Retry
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityLabel="Back to games"
          accessibilityRole="button"
          onPress={onExit}
          style={({ pressed }) => [styles.remoteBackButton, pressed && styles.pressed]}
        >
          <Text maxFontSizeMultiplier={gameMaxFontSizeMultiplier} style={styles.remoteBackButtonText}>
            Back
          </Text>
        </Pressable>
      </View>
    );

    return (
      <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={[styles.safeArea, remoteStableHostStyle]}>
        <StatusBar style="light" />
        {remoteNeedsScrollableStage ? (
          <View style={styles.gameStageScroll} testID="remote-loading-stage-scroll">
            <View
              style={[
                styles.gameStageScrollContent,
                { minHeight: remoteStageStyle.height, minWidth: remoteStageStyle.width },
              ]}
            >
              {loadingStage}
            </View>
          </View>
        ) : (
          loadingStage
        )}
      </SafeAreaView>
    );
  }

  const handlers: RemoteActionHandlers = {
    onExtraRoll: (held) => runRemoteAction(() => buyRemoteExtraRoll(remoteGame.id, held)),
    onMulligan: () => runRemoteAction(() => applyRemoteMulligan(remoteGame.id)),
    onRematch: async () => {
      return runRemoteAction(
        async () => {
          const result = await createRematch(remoteGame.id);
          onOpenGame(result.game.id, { rematch: true });
          return result;
        },
        { showNextTurns: false },
      );
    },
    onRoll: (held) => runRemoteAction(() => rollRemoteGame(remoteGame.id, held)),
    onScore: (category, held) => runRemoteAction(() => scoreRemoteCategory(remoteGame.id, category, held)),
    onScratch: (category, held) => runRemoteAction(() => scratchRemoteCategory(remoteGame.id, category, held)),
    onPrepareSuckerPunch: async (turnId) => {
      const result = await runRemoteActionResult(() => prepareRemoteSuckerPunch(remoteGame.id, turnId), {
        applyGameResult: false,
        preserveNextTurns: true,
        showNextTurns: false,
      });
      return result?.suckerPunchChanceDie ?? null;
    },
    onSuckerPunch: async (turnId, chanceDie) => {
      const result = await runRemoteActionResult(() => throwRemoteSuckerPunch(remoteGame.id, turnId, chanceDie));
      return result ? { game: result.game.state, outcome: result.suckerPunchOutcome ?? null } : null;
    },
    onTaunt: (tauntId) =>
      runRemoteAction(() => sendRemoteTaunt(remoteGame.id, tauntId), {
        applyGameResult: false,
        preserveNextTurns: true,
        showNextTurns: false,
      }),
    onRageQuit: () => runRemoteAction(() => rageQuitRemoteGame(remoteGame.id), { showNextTurns: false }),
    onRageQuitReply: (replyId) =>
      runRemoteAction(() => replyToRemoteRageQuit(remoteGame.id, replyId), { showNextTurns: false }),
    onPartingShot: (lineId) =>
      runRemoteAction(() => sendRemotePartingShot(remoteGame.id, lineId), { showNextTurns: false }),
  };

  return (
    <LocalGameScreen
      isRemoteBusy={isRemoteBusy || isRecovering || isPendingGameAction || isShowingCachedGame}
      myProfileId={profileId}
      nextTurnGames={nextTurnGames}
      nextTurnsEyebrow={nextTurnsEyebrows[nextTurnPrompt?.reason ?? 'turn']}
      nextTurnsTitle={nextTurnPrompt?.reason === 'rematch' ? 'Play while you wait?' : undefined}
      onDismissNextTurns={() => setNextTurnPrompt(null)}
      onExit={exitToLobby}
      onOpenLeaderboard={onOpenLeaderboard}
      onOpenNextTurnGame={openNextTurnGame}
      onRemoteResultSeen={markResultSeen}
      onStartGameAgainst={startGameAgainst}
      onRetryRemoteLoad={isShowingCachedGame && loadError ? () => retryRemoteLoadRef.current?.() : undefined}
      remoteError={loadMessage}
      remoteGame={remoteGame.state}
      remoteHandlers={handlers}
      remoteLastTurn={remoteLastTurn}
      remoteLastTurnLoadFailedId={remoteLastTurnLoadFailedId}
      remoteLastTurnId={remoteGame.last_turn_id}
      remoteTaunts={remoteTaunts}
      remoteTauntOpportunity={remoteTauntOpportunity}
      remoteStatus={remoteGame.status}
    />
  );
}

function useBackSwipeResponder(canSwipeBack: boolean, onSwipeBack: () => void) {
  return useMemo(() => createBackSwipeResponder(canSwipeBack, onSwipeBack), [canSwipeBack, onSwipeBack]);
}

function createBackSwipeResponder(canSwipeBack: boolean, onSwipeBack: () => void) {
  let startedAtEdge = false;
  return PanResponder.create({
    onStartShouldSetPanResponderCapture: (event) => {
      startedAtEdge = canSwipeBack && event.nativeEvent.locationX <= backSwipeEdgeWidth;
      return false;
    },
    onMoveShouldSetPanResponder: (_event, gestureState) => {
      if (!startedAtEdge) {
        return false;
      }

      const horizontalMove = gestureState.dx > backSwipeMinimumMove;
      const mostlyHorizontal = Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4;
      return horizontalMove && mostlyHorizontal;
    },
    onPanResponderRelease: (_event, gestureState) => {
      const shouldExit =
        gestureState.dx > backSwipeTriggerDistance ||
        (gestureState.dx > backSwipeMinimumMove && gestureState.vx > backSwipeVelocity);
      startedAtEdge = false;
      if (shouldExit) {
        onSwipeBack();
      }
    },
    onPanResponderTerminate: () => {
      startedAtEdge = false;
    },
  });
}

export function LocalGameScreen({
  initialLocalSession,
  localPlayerProfileId,
  onLocalSessionChange,
  onNewComputerGame,
  isRemoteBusy = false,
  localPlayerAvatarUrl,
  localPlayerName,
  myProfileId,
  nextTurnGames,
  nextTurnsEyebrow = 'Turn Finished',
  nextTurnsTitle = 'Keep playing?',
  onDismissNextTurns,
  onExit,
  onOpenLeaderboard,
  onOpenNextTurnGame,
  onRemoteResultSeen,
  onStartGameAgainst,
  onRetryRemoteLoad,
  remoteError,
  remoteGame,
  remoteHandlers,
  remoteLastTurn,
  remoteLastTurnLoadFailedId,
  remoteLastTurnId,
  remoteTaunts = noRemoteTaunts,
  remoteTauntOpportunity,
  remoteStatus,
}: {
  initialLocalSession?: ComputerSession | null;
  localPlayerProfileId?: string | null;
  onLocalSessionChange?: (session: ComputerSession) => void;
  onNewComputerGame?: () => void;
  isRemoteBusy?: boolean;
  localPlayerAvatarUrl?: string | null;
  localPlayerName?: string;
  myProfileId?: string;
  nextTurnGames?: RemoteGameRow[] | null;
  nextTurnsEyebrow?: string;
  nextTurnsTitle?: string;
  onDismissNextTurns?: () => void;
  onExit?: () => void;
  onOpenLeaderboard?: (board: LeaderboardBoard) => void;
  onOpenNextTurnGame?: (gameId: string) => void;
  onRemoteResultSeen?: () => void;
  onStartGameAgainst?: (profileId: string) => Promise<void>;
  onRetryRemoteLoad?: () => void;
  remoteError?: string | null;
  remoteGame?: ReturnType<typeof createGame>;
  remoteHandlers?: RemoteActionHandlers;
  remoteLastTurn?: RemoteTurnRow | null;
  remoteLastTurnLoadFailedId?: string | null;
  remoteLastTurnId?: string | null;
  remoteTaunts?: RemoteTaunt[];
  remoteTauntOpportunity?: RemoteTauntOpportunity | null;
  remoteStatus?: RemoteGameStatus;
}) {
  const { height: windowHeight, width: windowWidth } = useKeyboardStableWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const [devViewportPresetKey, setDevViewportPresetKey] =
    useState<DevViewportPresetSelection>(getInitialDevViewportPresetKey);
  const localPlayerNames = [localPlayerName?.trim() || playerNames[0], playerNames[1]];
  const [localGame, setLocalGame] = useState(() => initialLocalSession?.game ?? createComputerGame(localPlayerNames));
  const [localPendingTurn, setLocalPendingTurn] = useState<LocalPendingTurn | null>(
    initialLocalSession?.pendingTurn ?? null,
  );
  const [showSuckerPunchNotice, setShowSuckerPunchNotice] = useState(false);
  const [suckerPunchWipe, setSuckerPunchWipe] = useState<SuckerPunchWipe | null>(null);
  const [suckerBlockedNotice, setSuckerBlockedNotice] = useState<SuckerBlockedNotice | null>(null);
  const [remoteBlockedPunchRevealGate, setRemoteBlockedPunchRevealGate] = useState<RemoteBlockedPunchRevealGate | null>(
    null,
  );
  const [suckerRollNoticeTitle, setSuckerRollNoticeTitle] = useState<string | null>(null);
  const [suckerPunchDialog, setSuckerPunchDialog] = useState<SuckerPunchDialogState | null>(() =>
    initialLocalSession?.preparedPunch
      ? {
          kind: getSuckerPunchKind(
            initialLocalSession.game,
            initialLocalSession.game.players[initialLocalSession.game.currentPlayerIndex].id,
          ),
          phase: 'rolled',
          scope: 'local',
          targetTurnId: initialLocalSession.preparedPunch.targetTurnId,
        }
      : null,
  );
  const [suckerPunchChanceFace, setSuckerPunchChanceFace] = useState<DieValue>(
    initialLocalSession?.preparedPunch?.chanceDie ?? 1,
  );
  const preparedLocalPunch = useRef(initialLocalSession?.preparedPunch ?? null);
  const isRemoteGame = Boolean(remoteGame && remoteHandlers && myProfileId);
  const [visibleRemoteGame, setVisibleRemoteGame] = useState(
    remoteGame ? concealActiveOpponentDice(remoteGame, myProfileId) : null,
  );
  const [isRolling, setIsRolling] = useState(false);
  const [isAwaitingRemoteRoll, setIsAwaitingRemoteRoll] = useState(false);
  const [isComputerThinking, setIsComputerThinking] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { play: playHaptic, cancel: cancelHaptics } = useHaptics();
  const [isTauntPickerOpen, setIsTauntPickerOpen] = useState(false);
  const [tauntHand, setTauntHand] = useState<Taunt[]>([]);
  const [isSendingTaunt, setIsSendingTaunt] = useState(false);
  const [sentTauntKey, setSentTauntKey] = useState<string | null>(null);
  // Unseen taunts from the opponent, oldest first.
  const [incomingTaunts, setIncomingTaunts] = useState<RemoteTaunt[]>([]);
  const [dismissedPunchPromptTurnId, setDismissedPunchPromptTurnId] = useState<string | null>(null);
  const [showStatsPage, setShowStatsPage] = useState(false);
  const [playerStatsTarget, setPlayerStatsTarget] = useState<'me' | 'opponent' | null>(null);
  const [isTokenMenuOpen, setIsTokenMenuOpen] = useState(false);
  const [dismissedGameOverId, setDismissedGameOverId] = useState<string | null>(null);
  const [isRageQuitOpen, setIsRageQuitOpen] = useState(false);
  const [isRageQuitting, setIsRageQuitting] = useState(false);
  const [isSendingRageReply, setIsSendingRageReply] = useState(false);
  const [isSendingPartingShot, setIsSendingPartingShot] = useState(false);
  const [partingShotSheetGameId, setPartingShotSheetGameId] = useState<string | null>(null);
  // The lines on offer, and whether they were dealt as an answer.
  const [partingShotDeal, setPartingShotDeal] = useState<{ hand: PartingShotLine[]; isAnswer: boolean }>({
    hand: [],
    isAnswer: false,
  });
  const [recapPageGameId, setRecapPageGameId] = useState<string | null>(null);
  const [recapPageInitialTab, setRecapPageInitialTab] = useState<RecapTab>('scorecard');
  const [partingShotFailed, setPartingShotFailed] = useState(false);
  // Rage-quit games end with the table flipped away. Each device watches it once.
  const [tableFlip, setTableFlip] = useState<{ gameId: string; status: 'checking' | 'flipping' | 'done' } | null>(null);
  const [rematchUnlockAt, setRematchUnlockAt] = useState<number | null>(null);
  const [rematchCountdownNow, setRematchCountdownNow] = useState(() => Date.now());
  const [tableFlipProgress] = useState(() => new Animated.Value(0));
  const [computerStats, setComputerStats] = useState<ComputerStatsSnapshot>(null);
  const [headToHeadStats, setHeadToHeadStats] = useState<HeadToHeadStatsSnapshot | null>(null);
  const [rollingStartFaces, setRollingStartFaces] = useState<DieValue[]>([1, 1, 1, 1, 1]);
  // Null while the dice are still in the air and their faces are shuffling.
  const [rollingFinalFaces, setRollingFinalFaces] = useState<DieValue[] | null>(null);
  const [rollingDieIndexes, setRollingDieIndexes] = useState<number[]>([]);
  const [rollingLaunches, setRollingLaunches] = useState<Partial<Record<number, RollingLaunch>>>({});
  const [selectedCategory, setSelectedCategory] = useState<ScoreCategory | null>(null);
  const [showRules, setShowRules] = useState(false);
  const [isChoosingSuckerDeal, setIsChoosingSuckerDeal] = useState(false);
  const [highlightCategory, setHighlightCategory] = useState<ScoreCategory | null>(null);
  const [isScoring, setIsScoring] = useState(false);
  const [isNextTurnsDelayComplete, setIsNextTurnsDelayComplete] = useState(false);
  const [scoreFlyDice, setScoreFlyDice] = useState<ScoreFlyDie[]>([]);
  const [scoreFlyNumber, setScoreFlyNumber] = useState<ScoreFlyNumber | null>(null);
  const [opponentTurnReveal, setOpponentTurnReveal] = useState<OpponentTurnReveal | null>(null);
  const isAppActive = useAppActivity();
  const prefersReducedMotion = useReducedMotion();
  const shouldReduceMotion = disableE2EAnimations || prefersReducedMotion;
  const [revealingRemoteTurnId, setRevealingRemoteTurnId] = useState<string | null>(null);
  const screenRef = useRef<ViewRef | null>(null);
  const menuButtonRef = useRef<ViewRef | null>(null);
  const tokenMenuButtonRef = useRef<ViewRef | null>(null);
  const tokenMenuCloseRef = useRef<ViewRef | null>(null);
  const tokenMenuWasOpen = useRef(false);
  const gameOverStatsButtonRef = useRef<ViewRef | null>(null);
  const gameOverRecapButtonRef = useRef<ViewRef | null>(null);
  const partingShotButtonRef = useRef<ViewRef | null>(null);
  const lastWordsRef = useRef<ViewRef | null>(null);
  const homeAvatarButtonRef = useRef<ViewRef | null>(null);
  const opponentAvatarButtonRef = useRef<ViewRef | null>(null);
  const recapPlayerButtonRefs = useRef<Record<string, AccessibilityTargetRef | null>>({});
  const statsReturnFocusTarget = useRef<
    'gameOver' | 'homeAvatar' | 'menu' | 'opponentAvatar' | { recapPlayerId: string }
  >('menu');
  const statsNestedBackHandler = useRef<(() => void) | null>(null);
  const boardRef = useRef<ViewRef | null>(null);
  const rollZoneRef = useRef<ViewRef | null>(null);
  const dieSlotRefs = useRef<(ViewRef | null)[]>([]);
  const scoreBoxRefs = useRef<Partial<Record<ScoreCategory, ViewRef | null>>>({});
  const opponentScoreRefs = useRef<Partial<Record<ScoreCategory, ViewRef | null>>>({});
  const recordedComputerGameIds = useRef<Set<string>>(new Set(initialLocalSession?.recordedGameIds));
  const localSuckerStatActions = useRef<SuckerStatAction[]>(initialLocalSession?.actions ?? []);
  const localSuckerStatTurns = useRef<SuckerStatTurn[]>(initialLocalSession?.turns ?? []);
  const resolvedLocalSave = useRef<Pick<ComputerSession, 'game' | 'pendingTurn'> | null>(null);
  const lastRemotePunchNoticeId = useRef<string | null>(null);
  const lastRemoteBlockedPunchNoticeId = useRef<string | null>(null);
  const remoteBlockedPunchRevealCheckTurnId = useRef<string | null>(null);
  const [lastAnimatedRemoteScoreTurnId, setLastAnimatedRemoteScoreTurnId] = useState<string | null>(null);
  const queuedIncomingTauntIds = useRef<Set<string>>(new Set());
  const suckerRollNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suckerPunchWipeStartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visibleRemoteTurnId, setVisibleRemoteTurnId] = useState<string | null>(null);
  const [diceAnimations] = useState(() => [...Array(5)].map(() => new Animated.Value(0)));
  const [suckerPunchDieAnimation] = useState(() => new Animated.Value(0));
  const suckerPunchResultCompletion = useRef<(() => void) | null>(null);
  useEffect(() => {
    const wasOpen = tokenMenuWasOpen.current;
    tokenMenuWasOpen.current = isTokenMenuOpen;
    if (!isTokenMenuOpen && (!wasOpen || suckerPunchDialog)) return;
    const frame = requestAnimationFrame(() =>
      focusAccessibilityTarget(isTokenMenuOpen ? tokenMenuCloseRef.current : tokenMenuButtonRef.current),
    );
    return () => cancelAnimationFrame(frame);
  }, [isTokenMenuOpen, suckerPunchDialog]);
  const [bgFloat] = useState(() => new Animated.Value(0));
  const [selectedPulse] = useState(() => new Animated.Value(0));
  const [sectionBonusPulse] = useState(() => new Animated.Value(0));
  const previousHomeSectionBonusAwarded = useRef<boolean | null>(null);
  function clearSuckerPunchWipe() {
    if (suckerPunchWipeStartTimer.current) {
      clearTimeout(suckerPunchWipeStartTimer.current);
      suckerPunchWipeStartTimer.current = null;
    }
    setSuckerPunchWipe(null);
  }

  const exitGame = useCallback(() => {
    setIsMenuOpen(false);
    setIsRageQuitOpen(false);
    setIsTauntPickerOpen(false);
    setIsTokenMenuOpen(false);
    setShowStatsPage(false);
    setPlayerStatsTarget(null);
    setShowSuckerPunchNotice(false);
    clearSuckerPunchWipe();
    suckerPunchResultCompletion.current = null;
    setSuckerPunchDialog(null);
    onExit?.();
  }, [onExit]);
  const backSwipeResponder = useBackSwipeResponder(Boolean(onExit), exitGame);
  const game = isRemoteGame ? (visibleRemoteGame ?? remoteGame ?? localGame) : localGame;
  const avatarProfileIds = [
    ...new Set([
      ...game.players.map((player) => player.id),
      ...(nextTurnGames ?? []).flatMap((nextTurnGame) => nextTurnGame.state.players.map((player) => player.id)),
    ]),
  ];
  const playerAvatars = useProfileAvatars(avatarProfileIds, isRemoteGame, remoteLastTurnId);
  const liveGameRef = useRef(game);
  const myPlayerIndex = isRemoteGame
    ? Math.max(
        0,
        game.players.findIndex((player) => player.id === myProfileId),
      )
    : 0;
  const opponentPlayerIndex = game.players.findIndex((_, index) => index !== myPlayerIndex);
  const currentPlayer = game.players[game.currentPlayerIndex] ?? game.players[0];
  const pendingTurn = isRemoteGame ? null : localPendingTurn;
  const isMyRemoteTurn = !isRemoteGame || currentPlayer.id === myProfileId;
  const isRemoteResponseTurn =
    isRemoteGame && isMyRemoteTurn && (remoteStatus === 'response_window' || remoteStatus === 'blocked_response');
  const isRemoteActionPlayable = !isRemoteGame || remoteStatus === 'active' || isRemoteResponseTurn;
  const isRemoteTurnRevealPending = Boolean(
    isRemoteGame &&
    remoteLastTurnId &&
    visibleRemoteTurnId !== remoteLastTurnId &&
    remoteLastTurnLoadFailedId !== remoteLastTurnId,
  );
  const isComputerTurn = !isRemoteGame && game.currentPlayerIndex === computerPlayerIndex && game.phase !== 'complete';
  const openCategories = availableCategories(currentPlayer.scorecard);
  const canRollVisually =
    game.phase !== 'complete' &&
    game.rollNumber < maxAvailableRolls(game) &&
    !isComputerTurn &&
    isMyRemoteTurn &&
    isRemoteActionPlayable &&
    !isRemoteTurnRevealPending &&
    !suckerPunchDialog;
  const isRemoteInteractionPending = isRemoteBusy || isAwaitingRemoteRoll;
  const canRoll = canRollVisually && !isRolling && !isScoring && !isRemoteInteractionPending;
  const homePlayer = game.players[myPlayerIndex] ?? game.players[0];
  const opponentPlayer =
    game.players[opponentPlayerIndex] ?? game.players.find((player) => player.id !== homePlayer.id) ?? game.players[1];
  const displayPlayers = [homePlayer, opponentPlayer];
  const isPostTurnTauntOpportunity = Boolean(
    remoteTauntOpportunity?.source === 'turn' &&
    remoteLastTurn?.player_id === myProfileId &&
    currentPlayer.id !== myProfileId &&
    game.rollNumber === 0,
  );
  const isPostPunchTauntOpportunity = Boolean(
    remoteTauntOpportunity?.source === 'punch' && remoteStatus === 'active' && game.rollNumber === 0,
  );
  const isPunchReplyOpportunity = Boolean(
    remoteTauntOpportunity?.source === 'punched' &&
    remoteStatus === 'active' &&
    currentPlayer.id === myProfileId &&
    isReplayUntouched(game),
  );
  // A turn gets one taunt, plus a reply if it is punched.
  const tauntOpportunityKey = remoteTauntOpportunity
    ? `${remoteTauntOpportunity.source}:${remoteTauntOpportunity.turnId}`
    : null;
  const canTaunt = Boolean(
    isRemoteGame &&
    remoteStatus &&
    remoteStatus !== 'inviting' &&
    remoteStatus !== 'complete' &&
    remoteLastTurn &&
    remoteLastTurn.id === remoteLastTurnId &&
    remoteTauntOpportunity &&
    remoteTauntOpportunity.turnId === remoteLastTurnId &&
    (isPostTurnTauntOpportunity || isPostPunchTauntOpportunity || isPunchReplyOpportunity) &&
    !remoteTauntOpportunity.hasTaunted &&
    sentTauntKey !== tauntOpportunityKey &&
    !suckerPunchDialog &&
    !isScoring &&
    !isRemoteBusy &&
    !isSendingTaunt,
  );
  const activePlayerViewIndex = currentPlayer.id === homePlayer.id ? 0 : 1;
  const canPlaySelected =
    selectedCategory !== null &&
    !isChoosingSuckerDeal &&
    game.rollNumber > 0 &&
    !isRolling &&
    !isScoring &&
    !isComputerTurn &&
    isMyRemoteTurn &&
    isRemoteActionPlayable &&
    !isRemoteInteractionPending &&
    !suckerPunchDialog;
  const canOpenTokenMenu =
    game.phase !== 'complete' &&
    !isRolling &&
    !isScoring &&
    !isComputerTurn &&
    isMyRemoteTurn &&
    !isRemoteTurnRevealPending &&
    !isRemoteInteractionPending &&
    !suckerPunchDialog;
  const myTokenCount = homePlayer.suckerTokens;
  const canUseLocalExtraRoll = !isRemoteGame && canOpenTokenMenu && myTokenCount >= suckerTokenCosts.extraRoll;
  const canUseRemoteExtraRoll =
    isRemoteGame && canOpenTokenMenu && isRemoteActionPlayable && myTokenCount >= suckerTokenCosts.extraRoll;
  const canUseMulligan = canOpenTokenMenu && isRemoteActionPlayable && myTokenCount >= suckerTokenCosts.mulligan;
  const canStartSuckerDeal = canOpenTokenMenu && openCategories.length > 0 && isRemoteActionPlayable;
  const isLocalPendingTurnPunchable = Boolean(pendingTurn);
  const isRemoteLastTurnPunchable = Boolean(remoteLastTurn);
  const suckerPunchCost = getSuckerPunchCost(game, homePlayer.id);
  const suckerPunchKind = getSuckerPunchKind(game, homePlayer.id);
  const canUseLocalSuckerPunch =
    !isRemoteGame &&
    canOpenTokenMenu &&
    pendingTurn?.status === 'submitted' &&
    isLocalPendingTurnPunchable &&
    pendingTurn.responderIndex === myPlayerIndex &&
    pendingTurn.scorerIndex !== myPlayerIndex &&
    game.rollNumber === 0 &&
    myTokenCount >= suckerPunchCost;
  const canUseRemoteSuckerPunch =
    isRemoteGame &&
    canOpenTokenMenu &&
    remoteStatus === 'response_window' &&
    Boolean(remoteLastTurnId) &&
    isRemoteLastTurnPunchable &&
    myTokenCount >= suckerPunchCost;
  const devViewportPreset = getDevViewportPreset(devViewportPresetKey);
  const effectiveWindowWidth = devViewportPreset?.width ?? windowWidth;
  const effectiveWindowHeight = devViewportPreset?.height ?? windowHeight;
  const effectiveSafeAreaInsets = devViewportPreset?.insets ?? safeAreaInsets;
  const gameStageStyle = getSafeGameStageStyle(effectiveWindowWidth, effectiveWindowHeight, effectiveSafeAreaInsets, {
    // Phone-sized web windows use the same safe-area layout as native. Larger
    // desktop windows retain their proportional, optionally scrollable stage.
    fillNarrowViewport:
      Platform.OS !== 'web' || Boolean(devViewportPreset) || shouldFillWebViewport(effectiveWindowWidth),
  });
  const gameLayout = useMemo(
    () => createGameLayout(gameStageStyle.width, gameStageStyle.height),
    [gameStageStyle.height, gameStageStyle.width],
  );
  const devViewportStageOffset =
    Platform.OS === 'web' && devViewportPreset
      ? {
          transform: [
            { translateX: (effectiveSafeAreaInsets.left - effectiveSafeAreaInsets.right) / 2 },
            { translateY: (effectiveSafeAreaInsets.top - effectiveSafeAreaInsets.bottom) / 2 },
          ],
        }
      : null;
  const stableScreenHostStyle =
    Platform.OS === 'web' ? { minHeight: effectiveWindowHeight, minWidth: effectiveWindowWidth } : null;
  const showDevViewportControls = isWebDevViewportControlsEnabled();
  const diceTrayGap = gameLayout.unit(2);
  const diceTrayHorizontalPadding = gameLayout.unit(16);
  const diceTrayAvailableWidth = Math.max(1, gameStageStyle.width - diceTrayHorizontalPadding);
  const diceSlotSize = Math.max(1, Math.min(gameLayout.unit(76), (diceTrayAvailableWidth - diceTrayGap * 4) / 5));
  const rollingDieSize = gameLayout.unit(88);
  const landingDieSize = Math.max(1, diceSlotSize - gameLayout.stroke(3) * 2);
  const standardRollsLeft = rollsRemaining(game);
  const homeUpperTotal = upperSectionBaseScore(homePlayer.scorecard);
  const opponentUpperTotal = upperSectionBaseScore(opponentPlayer.scorecard);
  const homeSectionBonusAwarded = homeUpperTotal >= upperBonusTarget;
  const homeScore = totalScore(homePlayer.scorecard);
  const opponentScore = totalScore(opponentPlayer.scorecard);
  const isGameOver = game.phase === 'complete';
  // The dialog never outlives the game, even when the other player ends it first.
  const showRageQuitDialog = isRageQuitOpen && !isGameOver;
  const isRageQuitFlipPending = Boolean(
    isRemoteGame && isGameOver && game.rageQuit && (tableFlip?.gameId !== game.id || tableFlip.status !== 'done'),
  );
  const gameOverVisible = isGameOver && dismissedGameOverId !== game.id && !isRageQuitFlipPending;
  const hasNextTurnPrompt = nextTurnGames !== null && nextTurnGames !== undefined;
  const nextTurnsVisible = Boolean(
    isRemoteGame &&
    hasNextTurnPrompt &&
    isNextTurnsDelayComplete &&
    !isRolling &&
    !isScoring &&
    !isTauntPickerOpen &&
    !gameOverVisible,
  );
  const winnerId = isGameOver ? getWinnerId(game) : null;
  const rageQuit = isGameOver ? game.rageQuit : undefined;
  const didIRageQuit = Boolean(rageQuit && rageQuit.playerId === homePlayer.id);
  const rageQuitterName = rageQuit ? (didIRageQuit ? homePlayer.name : opponentPlayer.name) : null;
  const rageQuitWinnerName = rageQuit ? (didIRageQuit ? opponentPlayer.name : homePlayer.name) : null;
  const timedOut = isGameOver ? game.timedOut : undefined;
  const didITimeOut = Boolean(timedOut && timedOut.playerId === homePlayer.id);
  const gameOverTitle = rageQuit
    ? didIRageQuit
      ? 'You rage quit.'
      : 'Victory by Tantrum!'
    : timedOut
      ? didITimeOut
        ? 'Out of time.'
        : 'You win!'
      : describeGameResult({ game, nameOf: () => opponentPlayer.name, viewerId: homePlayer.id });
  const isTableFlipped = Boolean(isRemoteGame && rageQuit);
  const rageQuitter = rageQuit ? game.players.find((player) => player.id === rageQuit.playerId) : undefined;
  const rematchLockSeconds = !didIRageQuit
    ? 0
    : rematchUnlockAt
      ? Math.max(0, Math.ceil((rematchUnlockAt - rematchCountdownNow) / 1_000))
      : rageQuitRematchCooldownMs / 1_000;
  const canRageQuit = Boolean(
    isRemoteGame &&
    remoteHandlers &&
    remoteStatus &&
    remoteStatus !== 'inviting' &&
    remoteStatus !== 'complete' &&
    game.phase !== 'complete' &&
    !isRolling &&
    !isScoring &&
    !suckerPunchDialog,
  );
  const rageQuitGameId = isRemoteGame && isGameOver && game.rageQuit ? game.id : null;
  // Wait for the server to finish the game: the final move shows Game Over
  // before it commits, and a recap read then would miss the last turn, feats
  // and rating. Forfeits end without final scores or game feats, so they get
  // no recap.
  const isRemoteGameFinished = isRemoteGame && remoteStatus === 'complete';
  // Played-out online games show the recap from the moment Game Over opens, so
  // its buttons don't change under the player's finger when the server catches up.
  const showRecap = Boolean(isRemoteGame && gameOverVisible && !rageQuit && !timedOut);
  const recapGameId = showRecap && isRemoteGameFinished ? game.id : null;
  const canSayLastWord = Boolean(isRemoteGameFinished && myProfileId && getPartingShotResult(game, myProfileId));
  // Set when a send fails. The game stays busy while the app retries a line that
  // lost its connection, so until that ends the line may still go through.
  const isPartingShotQueued = partingShotFailed && isRemoteBusy;
  const isRecapOverlayOpen =
    showRecap && (recapPageGameId === game.id || (canSayLastWord && partingShotSheetGameId === game.id));
  // The recap page and the last-word sheet sit inside the game screen, so the
  // Game Over panel and the board behind them are hidden from screen readers
  // one by one while either is open.
  const hiddenBehindRecap = isRecapOverlayOpen
    ? ({
        accessibilityElementsHidden: true,
        'aria-hidden': true,
        importantForAccessibility: 'no-hide-descendants',
      } as const)
    : {};
  // Feats and results are written with the game-ending move, so one read each
  // time Game Over opens is enough. Parting shots arrive with the game itself.
  const {
    failed: recapFailed,
    recap: currentRecap,
    retry: retryRecap,
  } = useGameRecap(isRemoteGame && remoteHandlers ? recapGameId : null);

  // Once the line lands, now or after a retry, the open sheet and the button
  // that opened it are gone, so land on the line just sent. A web heading can't
  // take focus, so web goes to the Recap button beside it.
  const isPartingShotSent = showRecap && isRemoteGameFinished && !canSayLastWord && partingShotSheetGameId === game.id;
  useEffect(() => {
    if (!isPartingShotSent) return;
    const frame = requestAnimationFrame(() =>
      focusAccessibilityTarget((Platform.OS === 'web' ? gameOverRecapButtonRef : lastWordsRef).current),
    );
    return () => cancelAnimationFrame(frame);
  }, [isPartingShotSent]);

  const dealLastWords = useCallback(() => {
    if (!myProfileId) return;
    const facts = getPartingShotFacts(game, myProfileId, currentRecap);
    setPartingShotDeal({
      hand: dealAndRemember((options) => dealPartingShots(facts, options)),
      isAnswer: facts.has('replying'),
    });
  }, [currentRecap, game, myProfileId]);

  // The other player spoke while the sheet was open, so lines dealt for going
  // first no longer fit. A line already on its way stays.
  const isLastWordDealStale =
    canSayLastWord &&
    partingShotSheetGameId === game.id &&
    !isSendingPartingShot &&
    !isPartingShotQueued &&
    partingShotDeal.isAnswer !== hasOpponentSpoken(game.partingShots, homePlayer.id);
  useEffect(() => {
    if (isLastWordDealStale) dealLastWords();
  }, [dealLastWords, isLastWordDealStale]);

  useEffect(() => {
    if (!rageQuitGameId) {
      tableFlipProgress.setValue(0);
      setTableFlip(null);
      setRematchUnlockAt(null);
      return;
    }

    let isCurrent = true;
    setTableFlip({ gameId: rageQuitGameId, status: 'checking' });
    void (async () => {
      const seen = await hasSeenRageQuit(rageQuitGameId).catch((seenError: unknown) => {
        void reportError(seenError, { Operation: 'Check rage quit seen' });
        return false;
      });
      if (!isCurrent) return;
      if (seen) {
        tableFlipProgress.setValue(1);
        setTableFlip({ gameId: rageQuitGameId, status: 'done' });
        return;
      }

      setIsMenuOpen(false);
      setIsTokenMenuOpen(false);
      setIsTauntPickerOpen(false);
      setSelectedCategory(null);
      setIsChoosingSuckerDeal(false);
      setTableFlip({ gameId: rageQuitGameId, status: 'flipping' });
      playHaptic('tableFlip');
      await runTableFlip(tableFlipProgress, shouldReduceMotion);
      if (!isCurrent) return;
      void markRageQuitSeen(rageQuitGameId).catch((seenError: unknown) =>
        reportError(seenError, { Operation: 'Mark rage quit seen' }),
      );
      setTableFlip({ gameId: rageQuitGameId, status: 'done' });
    })();

    return () => {
      isCurrent = false;
    };
  }, [playHaptic, rageQuitGameId, shouldReduceMotion, tableFlipProgress]);

  // Quitters get a forced breather before they can run it back.
  useEffect(() => {
    if (didIRageQuit && gameOverVisible) {
      setRematchUnlockAt((current) => current ?? Date.now() + rageQuitRematchCooldownMs);
    }
  }, [didIRageQuit, gameOverVisible]);

  useEffect(() => {
    if (!rematchUnlockAt) return;
    setRematchCountdownNow(Date.now());
    const timer = setInterval(() => {
      const now = Date.now();
      setRematchCountdownNow(now);
      if (now >= rematchUnlockAt) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [rematchUnlockAt]);

  // The callback changes with each new version of the game, so an insult that
  // lands while the quitter is watching counts as seen too.
  const seenResultGameId = isRemoteGame && gameOverVisible ? game.id : null;
  useEffect(() => {
    if (seenResultGameId) onRemoteResultSeen?.();
  }, [onRemoteResultSeen, seenResultGameId]);
  const remoteOpponentTurnNeedsReveal = Boolean(
    isRemoteGame &&
    remoteGame &&
    remoteLastTurn &&
    remoteLastTurn.id === remoteLastTurnId &&
    remoteLastTurn.player_id !== myProfileId &&
    revealingRemoteTurnId !== remoteLastTurn.id &&
    visibleRemoteTurnId !== remoteLastTurn.id &&
    lastAnimatedRemoteScoreTurnId !== remoteLastTurn.id,
  );
  const shouldCheckRemoteBlockedPunchBeforeReveal = Boolean(
    isRemoteGame &&
    myProfileId &&
    remoteStatus === 'response_window' &&
    remoteGame &&
    remoteLastTurn &&
    remoteOpponentTurnNeedsReveal &&
    remoteLastTurn.player_id !== myProfileId &&
    remoteGame.players[remoteGame.currentPlayerIndex]?.id === myProfileId,
  );
  const isRemoteBlockedPunchRevealGateForTurn = Boolean(
    remoteBlockedPunchRevealGate && remoteLastTurn && remoteBlockedPunchRevealGate.turnId === remoteLastTurn.id,
  );
  const remoteBlockedPunchRevealGateStatus =
    isRemoteBlockedPunchRevealGateForTurn && remoteBlockedPunchRevealGate
      ? remoteBlockedPunchRevealGate.status
      : 'unchecked';
  const shouldHoldRemoteTurnRevealForBlockedPunch =
    shouldCheckRemoteBlockedPunchBeforeReveal && remoteBlockedPunchRevealGateStatus !== 'clear';
  const remoteNextTurnIsMine = Boolean(
    isRemoteGame &&
    remoteGame &&
    (remoteGame.phase === 'complete' || remoteGame.players[remoteGame.currentPlayerIndex]?.id === myProfileId),
  );
  const shouldHoldRemoteTurnReveal = Boolean(
    isRemoteGame &&
    remoteGame &&
    remoteNextTurnIsMine &&
    remoteLastTurnId &&
    visibleRemoteTurnId !== remoteLastTurnId &&
    remoteLastTurnLoadFailedId !== remoteLastTurnId &&
    (remoteStatus === 'active' || remoteStatus === 'response_window' || remoteStatus === 'complete') &&
    (!remoteLastTurn ||
      remoteLastTurn.id !== remoteLastTurnId ||
      remoteOpponentTurnNeedsReveal ||
      revealingRemoteTurnId === remoteLastTurnId),
  );
  const isRemoteLastTurnLoaded = (remoteLastTurn?.id ?? null) === (remoteLastTurnId ?? null);
  const isReaderRolling = Boolean(
    remoteGame && remoteGame.rollNumber > 0 && remoteGame.players[remoteGame.currentPlayerIndex]?.id === myProfileId,
  );
  const tauntRollNumber = remoteGame?.rollNumber ?? game.rollNumber;
  const tauntMoment: TauntMoment = {
    isReaderRolling,
    lastTurn: remoteLastTurn ?? null,
    lastTurnId: remoteLastTurnId ?? null,
    rollNumber: tauntRollNumber,
  };
  const staleIncomingTaunts = incomingTaunts.filter((taunt) => !isTauntFresh(taunt, tauntMoment));
  const canShowTauntBubble =
    !isTauntPickerOpen &&
    !isScoring &&
    !opponentTurnReveal &&
    scoreFlyDice.length === 0 &&
    !scoreFlyNumber &&
    !revealingRemoteTurnId &&
    !remoteOpponentTurnNeedsReveal &&
    !shouldHoldRemoteTurnReveal &&
    !showSuckerPunchNotice &&
    !suckerPunchWipe &&
    remoteStatus !== 'complete';
  const visibleIncomingTaunts = canShowTauntBubble
    ? incomingTaunts.filter((taunt) => isTauntFresh(taunt, tauntMoment))
    : [];
  const canReplyToPunch = canTaunt && isPunchReplyOpportunity;
  // Asked even when the puncher said nothing.
  const showPunchReplyPrompt =
    canShowTauntBubble &&
    canReplyToPunch &&
    remoteLastTurn?.status === 'punched' &&
    dismissedPunchPromptTurnId !== remoteLastTurnId;
  const sectionBonusScale = sectionBonusPulse.interpolate({
    inputRange: [0, 0.28, 0.52, 0.76, 1],
    outputRange: [1, 2.45, 1.34, 1.1, 1],
  });
  const sectionBonusRotate = sectionBonusPulse.interpolate({
    inputRange: [0, 0.2, 0.4, 0.62, 0.82, 1],
    outputRange: ['0deg', '-7deg', '7deg', '-4deg', '3deg', '0deg'],
  });
  const sectionBonusColor = sectionBonusPulse.interpolate({
    inputRange: [0, 0.3, 0.58, 1],
    outputRange: [bonusValueColor, bonusFlashColor, bonusValueColor, awardedBonusColor],
  });

  useEffect(() => {
    liveGameRef.current = game;
  }, [game]);

  useEffect(() => {
    setIsTauntPickerOpen(false);
    setSentTauntKey(null);
    setIncomingTaunts([]);
    queuedIncomingTauntIds.current = new Set();
  }, [game.id]);

  useEffect(() => {
    if (!canTaunt) {
      setIsTauntPickerOpen(false);
    }
  }, [canTaunt]);

  useEffect(() => {
    setIsNextTurnsDelayComplete(false);
    if (!hasNextTurnPrompt || isRolling || isScoring || gameOverVisible) {
      return;
    }

    const timer = setTimeout(() => setIsNextTurnsDelayComplete(true), nextTurnDialogDelayMs);
    return () => clearTimeout(timer);
  }, [gameOverVisible, hasNextTurnPrompt, isRolling, isScoring]);

  useEffect(() => {
    if (previousHomeSectionBonusAwarded.current === null) {
      sectionBonusPulse.setValue(homeSectionBonusAwarded ? 1 : 0);
      previousHomeSectionBonusAwarded.current = homeSectionBonusAwarded;
      return;
    }

    if (!homeSectionBonusAwarded) {
      sectionBonusPulse.setValue(0);
      previousHomeSectionBonusAwarded.current = false;
      return;
    }

    sectionBonusPulse.setValue(1);
    previousHomeSectionBonusAwarded.current = true;
  }, [homeSectionBonusAwarded, sectionBonusPulse]);

  useEffect(() => {
    if (shouldReduceMotion || !isAppActive) {
      return;
    }

    const loops: Animated.CompositeAnimation[] = [];

    if (Platform.OS !== 'web') {
      loops.push(
        Animated.loop(
          Animated.sequence([
            Animated.timing(bgFloat, {
              toValue: 1,
              duration: 5200,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
            Animated.timing(bgFloat, {
              toValue: 0,
              duration: 5200,
              easing: Easing.inOut(Easing.sin),
              useNativeDriver: true,
            }),
          ]),
        ),
      );
    }

    if (Platform.OS !== 'web' && selectedCategory !== null) {
      loops.push(
        Animated.loop(
          Animated.sequence([
            Animated.timing(selectedPulse, {
              toValue: 1,
              duration: 620,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(selectedPulse, {
              toValue: 0,
              duration: 620,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
        ),
      );
    } else {
      selectedPulse.setValue(0);
    }

    if (loops.length === 0) {
      bgFloat.setValue(0);
      return;
    }

    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [bgFloat, isAppActive, selectedCategory, selectedPulse, shouldReduceMotion]);

  useEffect(() => {
    return () => {
      cancelHaptics();
      if (suckerRollNoticeTimer.current) {
        clearTimeout(suckerRollNoticeTimer.current);
      }
      if (suckerPunchWipeStartTimer.current) {
        clearTimeout(suckerPunchWipeStartTimer.current);
      }
    };
  }, [cancelHaptics]);

  function showSuckerRollBanner(title: string) {
    if (suckerRollNoticeTimer.current) {
      clearTimeout(suckerRollNoticeTimer.current);
    }

    setSuckerRollNoticeTitle(title);
    playHaptic('sucker');
    suckerRollNoticeTimer.current = setTimeout(() => {
      setSuckerRollNoticeTitle(null);
      suckerRollNoticeTimer.current = null;
    }, 1250);
  }

  function createSuckerPunchWipe({ category, playerId, score, turnId }: Omit<SuckerPunchWipe, 'progress'>) {
    return {
      category,
      playerId,
      progress: new Animated.Value(0),
      score,
      turnId,
    };
  }

  function runSuckerPunchScoreWipe(wipe: SuckerPunchWipe) {
    if (suckerPunchWipeStartTimer.current) {
      clearTimeout(suckerPunchWipeStartTimer.current);
    }

    suckerPunchWipeStartTimer.current = setTimeout(() => {
      suckerPunchWipeStartTimer.current = null;
      requestAnimationFrame(() => {
        void runAnimation(
          Animated.timing(wipe.progress, {
            toValue: 1,
            duration: suckerPunchScoreWipeDurationMs,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ).then(() => {
          setSuckerPunchWipe((current) => (current?.turnId === wipe.turnId ? null : current));
        });
      });
    }, suckerPunchScoreWipeDelayMs);
  }

  function showSuckerPunchNoticeAndWipe(details: Omit<SuckerPunchWipe, 'progress'>) {
    setSuckerPunchWipe(createSuckerPunchWipe(details));
    setShowSuckerPunchNotice(true);
    playHaptic('punchReceived');
  }

  function showSuckerPunchScoreWipe(details: Omit<SuckerPunchWipe, 'progress'>) {
    const wipe = createSuckerPunchWipe(details);
    setSuckerPunchWipe(wipe);
    runSuckerPunchScoreWipe(wipe);
  }

  async function refreshComputerStats() {
    try {
      setComputerStats(await getComputerStats());
    } catch (statsError) {
      console.warn('Unable to load computer stats', statsError);
    }
  }

  useEffect(() => {
    if (isRemoteGame) {
      return;
    }

    void refreshComputerStats();
  }, [isRemoteGame]);

  useEffect(() => {
    if (!showSuckerPunchNotice) {
      return;
    }

    const wipe = suckerPunchWipe;
    const timer = setTimeout(() => {
      setShowSuckerPunchNotice(false);
      if (!wipe) {
        return;
      }

      runSuckerPunchScoreWipe(wipe);
    }, suckerPunchNoticeDurationMs);
    return () => clearTimeout(timer);
  }, [showSuckerPunchNotice, suckerPunchWipe]);

  useEffect(() => {
    if (!suckerBlockedNotice) {
      return;
    }

    const notice = suckerBlockedNotice;
    const timer = setTimeout(() => {
      setSuckerBlockedNotice(null);
      const remoteRevealTurnId = notice.remoteRevealTurnId;
      if (remoteRevealTurnId) {
        setRemoteBlockedPunchRevealGate((current) =>
          current?.turnId === remoteRevealTurnId ? { status: 'clear', turnId: remoteRevealTurnId } : current,
        );
      }
    }, suckerBlockedNoticeDurationMs);
    return () => clearTimeout(timer);
  }, [suckerBlockedNotice]);

  useEffect(() => {
    if (
      !isRemoteGame ||
      !remoteLastTurnId ||
      !remoteLastTurn ||
      remoteLastTurn.id !== remoteLastTurnId ||
      remoteLastTurn.player_id !== myProfileId ||
      remoteLastTurn.status !== 'punched'
    ) {
      return;
    }

    if (lastRemotePunchNoticeId.current === remoteLastTurnId) {
      return;
    }

    lastRemotePunchNoticeId.current = remoteLastTurnId;
    showSuckerPunchNoticeAndWipe({
      category: remoteLastTurn.category,
      playerId: remoteLastTurn.player_id,
      score: remoteLastTurn.score,
      turnId: remoteLastTurn.id,
    });
  }, [isRemoteGame, myProfileId, remoteLastTurn, remoteLastTurnId, remoteStatus]);

  const remoteGameId = remoteGame?.id;
  useEffect(() => {
    if (!shouldCheckRemoteBlockedPunchBeforeReveal || !myProfileId || !remoteGameId || !remoteLastTurn) {
      return;
    }

    if (remoteBlockedPunchRevealCheckTurnId.current === remoteLastTurn.id) {
      return;
    }

    const revealTurnId = remoteLastTurn.id;
    remoteBlockedPunchRevealCheckTurnId.current = revealTurnId;
    setRemoteBlockedPunchRevealGate({ status: 'checking', turnId: revealTurnId });

    let isMounted = true;
    let isSettled = false;
    const failOpenTimer = setTimeout(() => {
      isSettled = true;
      setRemoteBlockedPunchRevealGate({ status: 'clear', turnId: revealTurnId });
    }, remoteBlockedPunchCheckTimeoutMs);
    void getLatestRemoteBlockedSuckerPunch(remoteGameId, myProfileId, remoteLastTurn.turn_index - 1)
      .then((blockedPunch) => {
        if (!isMounted || isSettled) {
          return;
        }
        isSettled = true;
        clearTimeout(failOpenTimer);

        if (!blockedPunch || lastRemoteBlockedPunchNoticeId.current === blockedPunch.id) {
          setRemoteBlockedPunchRevealGate({ status: 'clear', turnId: revealTurnId });
          return;
        }

        lastRemoteBlockedPunchNoticeId.current = blockedPunch.id;
        setRemoteBlockedPunchRevealGate({ status: 'showing', turnId: revealTurnId });
        setSuckerBlockedNotice({
          remoteRevealTurnId: revealTurnId,
        });
      })
      .catch((blockedPunchError) => {
        console.warn('Unable to load blocked Sucker Punch notice', blockedPunchError);
        if (isMounted && !isSettled) {
          isSettled = true;
          clearTimeout(failOpenTimer);
          setRemoteBlockedPunchRevealGate({ status: 'clear', turnId: revealTurnId });
        }
      });

    return () => {
      isMounted = false;
      clearTimeout(failOpenTimer);
      // Cancelling an unfinished check must let the next run check this turn
      // again; otherwise the reveal, and Roll, stay on hold forever.
      if (!isSettled && remoteBlockedPunchRevealCheckTurnId.current === revealTurnId) {
        remoteBlockedPunchRevealCheckTurnId.current = null;
      }
    };
  }, [myProfileId, remoteGameId, remoteLastTurn, shouldCheckRemoteBlockedPunchBeforeReveal]);

  useEffect(() => {
    if (isRemoteGame) {
      return;
    }

    if (game.phase !== 'complete' || recordedComputerGameIds.current.has(game.id)) {
      return;
    }

    void recordComputerGameResult(
      game,
      localSuckerStatActions.current,
      localSuckerStatTurns.current,
      localPlayerProfileId,
    )
      .then((nextStats) => {
        if (nextStats) {
          recordedComputerGameIds.current.add(game.id);
          setComputerStats(nextStats);
        }
      })
      .catch((statsError) => {
        console.warn('Unable to record computer stats', statsError);
      });
  }, [game, isRemoteGame, localPlayerProfileId]);

  function savedLocalPunch(nextPendingTurn: ComputerSession['pendingTurn']) {
    return nextPendingTurn?.status === 'submitted' && preparedLocalPunch.current?.targetTurnId === nextPendingTurn.id
      ? preparedLocalPunch.current
      : null;
  }

  useEffect(() => {
    if (isRemoteGame || !onLocalSessionChange) return;
    const resolved = resolvedLocalSave.current;
    if (resolved?.game === localGame && resolved.pendingTurn === localPendingTurn) {
      resolvedLocalSave.current = null;
    }
    onLocalSessionChange({
      version: 1,
      game: resolved?.game ?? localGame,
      pendingTurn: resolved ? resolved.pendingTurn : localPendingTurn,
      preparedPunch: savedLocalPunch(resolved ? resolved.pendingTurn : localPendingTurn),
      actions: localSuckerStatActions.current,
      turns: localSuckerStatTurns.current,
      recordedGameIds: [...recordedComputerGameIds.current],
    });
  }, [isRemoteGame, localGame, localPendingTurn, onLocalSessionChange]);

  function prepareLocalPunchChance(targetTurnId: string): DieValue {
    if (preparedLocalPunch.current?.targetTurnId !== targetTurnId) {
      preparedLocalPunch.current = { targetTurnId, chanceDie: rollDisplayDie() };
      persistResolvedLocalGame(localGame, localPendingTurn);
    }
    return preparedLocalPunch.current.chanceDie;
  }

  function persistResolvedLocalGame(nextGame: GameState, nextPendingTurn: ComputerSession['pendingTurn']) {
    resolvedLocalSave.current = { game: nextGame, pendingTurn: nextPendingTurn };
    onLocalSessionChange?.({
      version: 1,
      game: nextGame,
      pendingTurn: nextPendingTurn,
      preparedPunch: savedLocalPunch(nextPendingTurn),
      actions: localSuckerStatActions.current,
      turns: localSuckerStatTurns.current,
      recordedGameIds: [...recordedComputerGameIds.current],
    });
  }

  useEffect(() => {
    if (!isRemoteGame || !opponentPlayer.id) {
      setHeadToHeadStats(null);
      return;
    }

    let isMounted = true;
    void getHeadToHeadStats(opponentPlayer.id)
      .then((nextStats) => {
        if (isMounted) {
          setHeadToHeadStats(nextStats);
        }
      })
      .catch((statsError) => {
        console.warn('Unable to load head-to-head stats', statsError);
        if (isMounted) {
          setHeadToHeadStats(null);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [isRemoteGame, opponentPlayer.id, remoteLastTurnId, remoteStatus]);

  useEffect(() => {
    if (!isRemoteGame) {
      setVisibleRemoteGame(null);
      setVisibleRemoteTurnId(null);
      return;
    }

    if (
      !isAwaitingRemoteRoll &&
      !isRolling &&
      !isScoring &&
      !opponentTurnReveal &&
      remoteGame &&
      !shouldHoldRemoteTurnReveal
    ) {
      const gameWithLocalHolds = preserveLocalHeldDice(remoteGame, liveGameRef.current, myProfileId);
      setVisibleRemoteGame(concealActiveOpponentDice(gameWithLocalHolds, myProfileId));
      setVisibleRemoteTurnId(remoteLastTurnId ?? null);
    }
  }, [
    isAwaitingRemoteRoll,
    isRemoteGame,
    isRolling,
    isScoring,
    myProfileId,
    opponentTurnReveal,
    remoteGame,
    remoteLastTurnId,
    shouldHoldRemoteTurnReveal,
  ]);

  // Queue what the opponent said that this device hasn't shown. A taunt can
  // arrive before the turn it answers, so it waits until the game catches up.
  useEffect(() => {
    const isLastTurnSettled = isRemoteLastTurnLoaded || remoteLastTurnLoadFailedId === remoteLastTurnId;
    if (!isRemoteGame || !myProfileId || remoteStatus === 'complete' || !isLastTurnSettled) {
      return;
    }

    const moment = {
      isReaderRolling,
      lastTurn: remoteLastTurn ?? null,
      lastTurnId: remoteLastTurnId ?? null,
      rollNumber: tauntRollNumber,
    };
    const newTaunts = remoteTaunts.filter(
      (taunt) => !queuedIncomingTauntIds.current.has(taunt.id) && isTauntFresh(taunt, moment),
    );
    if (newTaunts.length === 0) {
      return;
    }

    let isCurrent = true;
    void getUnseenRemoteTaunts(game.id, myProfileId, remoteTaunts)
      .catch((seenTauntError) => {
        console.warn('Unable to check which taunts were seen', seenTauntError);
        return remoteTaunts;
      })
      .then((unseenTaunts) => {
        if (!isCurrent) {
          return;
        }
        newTaunts.forEach((taunt) => queuedIncomingTauntIds.current.add(taunt.id));
        setIncomingTaunts((current) => [...current, ...newTaunts.filter((taunt) => unseenTaunts.includes(taunt))]);
      });

    return () => {
      isCurrent = false;
    };
  }, [
    game.id,
    isReaderRolling,
    isRemoteGame,
    isRemoteLastTurnLoaded,
    myProfileId,
    remoteLastTurn,
    remoteLastTurnId,
    remoteLastTurnLoadFailedId,
    remoteStatus,
    remoteTaunts,
    tauntRollNumber,
  ]);

  function markIncomingTauntsSeen(taunts: RemoteTaunt[]) {
    const latestTaunt = taunts.at(-1);
    if (!myProfileId || !latestTaunt) {
      return;
    }

    setIncomingTaunts((current) => current.filter((taunt) => !taunts.includes(taunt)));
    void markRemoteTauntSeen(game.id, myProfileId, latestTaunt.id).catch((seenTauntError) =>
      console.warn('Unable to remember the dismissed taunt', seenTauntError),
    );
  }

  // Drop taunts the game has moved past.
  useEffect(() => {
    if (isRemoteLastTurnLoaded && staleIncomingTaunts.length > 0) {
      markIncomingTauntsSeen(staleIncomingTaunts);
    }
  });

  async function refreshVisibleStats() {
    if (!isRemoteGame) {
      await refreshComputerStats();
      return;
    }

    try {
      setHeadToHeadStats(await getHeadToHeadStats(opponentPlayer.id));
    } catch (statsError) {
      console.warn('Unable to load head-to-head stats', statsError);
      setHeadToHeadStats(null);
    }
  }

  function recordLocalAction(action_type: SuckerStatAction['action_type'], actor_id: string, payload?: unknown) {
    localSuckerStatActions.current.push({ action_type, actor_id, payload });
  }

  function recordLocalScoreTurn(result: ComputerTurnResult) {
    const animation = result.scoreAnimation;
    if (!animation) {
      return;
    }

    const scorer = result.game.players[animation.scorerIndex];
    if (!scorer) {
      return;
    }

    localSuckerStatTurns.current.push({
      category: animation.category,
      player_id: scorer.id,
      score: animation.score,
      status: result.game.phase === 'complete' ? 'finalized' : (result.pendingTurn?.status ?? 'submitted'),
      turn_id: result.pendingTurn?.id ?? `local-turn-${localSuckerStatTurns.current.length + 1}`,
      turn_index: localSuckerStatTurns.current.length + 1,
    });
  }

  function updateLocalScoreTurnStatus(turnId: string, status: NonNullable<SuckerStatTurn['status']>) {
    localSuckerStatTurns.current = localSuckerStatTurns.current.map((turn) =>
      turn.turn_id === turnId ? { ...turn, status } : turn,
    );
  }

  function setLiveRemoteGame(nextGame: ReturnType<typeof createGame>) {
    liveGameRef.current = nextGame;
    setVisibleRemoteGame(nextGame);
  }

  function dismissTauntBubble() {
    markIncomingTauntsSeen(visibleIncomingTaunts);
    setDismissedPunchPromptTurnId(remoteLastTurnId ?? null);
  }

  function settleRemoteOptimisticAction(
    result: Promise<ReturnType<typeof createGame> | null>,
    rollbackGame: ReturnType<typeof createGame>,
  ) {
    void result.then((nextGame) => {
      if (nextGame) {
        setLiveRemoteGame(nextGame);
        return;
      }

      setLiveRemoteGame(remoteGame && myProfileId ? concealActiveOpponentDice(remoteGame, myProfileId) : rollbackGame);
    });
  }

  async function handleRoll() {
    if (!canRoll) {
      return;
    }

    const sourceGame = liveGameRef.current;

    if (!isRemoteGame && pendingTurn) {
      clearLocalTurnResponseWindow();
    }
    setHighlightCategory(null);
    setIsChoosingSuckerDeal(false);

    if (isRemoteGame && remoteHandlers) {
      const nextGamePromise = remoteHandlers.onRoll(sourceGame.held).then((nextGame) => {
        if (nextGame) {
          markIncomingTauntsSeen(incomingTaunts);
        }
        return nextGame;
      });
      await animateRemoteRoll(nextGamePromise, sourceGame);
      return;
    }

    const nextGame = rollCurrentDice(sourceGame);
    recordLocalAction('roll', homePlayer.id, buildRollActionPayload(nextGame.dice));
    persistResolvedLocalGame(nextGame, null);
    await animateRollTo(nextGame, sourceGame);
  }

  async function animateRemoteRoll(
    nextGamePromise: Promise<ReturnType<typeof createGame> | null>,
    sourceGame: ReturnType<typeof createGame>,
  ) {
    setIsAwaitingRemoteRoll(true);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setRollingDieIndexes([]);
    setRollingLaunches({});

    await wait(remoteRollServerHeadStartMs);
    setIsAwaitingRemoteRoll(false);
    await animateRollToPending(nextGamePromise, sourceGame);
  }

  async function animateRollTo(
    nextGame: ReturnType<typeof createGame> | null,
    sourceGame: ReturnType<typeof createGame>,
  ) {
    await animateRollToPending(Promise.resolve(nextGame), sourceGame);
  }

  async function animateRollToPending(
    nextGamePromise: Promise<ReturnType<typeof createGame> | null>,
    sourceGame: ReturnType<typeof createGame>,
  ) {
    const rollingIndexes = sourceGame.held
      .map((held, index) => (held ? null : index))
      .filter((index): index is number => index !== null);
    setIsRolling(true);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setRollingStartFaces(sourceGame.dice);
    setRollingFinalFaces(null);
    rollingIndexes.forEach((index) => diceAnimations[index].setValue(0));

    if (rollingIndexes.length === 0) {
      const nextGame = await nextGamePromise;
      if (!nextGame) {
        setIsRolling(false);
        return;
      }
      const finalDice = nextGame.dice;
      if (isRemoteGame) {
        setLiveRemoteGame(nextGame);
      } else {
        liveGameRef.current = nextGame;
        setLocalGame(nextGame);
      }
      if (isSuckerDice(finalDice)) {
        showSuckerRollBanner('You rolled');
      }
      setIsRolling(false);
      return;
    }

    const launchSide = Math.random() < 0.5 ? 'left' : 'right';
    const [rollZoneRect, slotRects] = await Promise.all([
      measureInWindow(rollZoneRef.current),
      Promise.all(dieSlotRefs.current.map((ref) => measureInWindow(ref))),
    ]);
    const launches = Object.fromEntries(
      rollingIndexes.map((index) => [
        index,
        createRollingLaunch(index, launchSide, rollZoneRect, slotRects[index] ?? null, rollingDieSize, landingDieSize),
      ]),
    ) as Partial<Record<number, RollingLaunch>>;
    setRollingLaunches(launches);
    setRollingDieIndexes(rollingIndexes);

    let resolvedNextGame: ReturnType<typeof createGame> | null | undefined;
    const trackedNextGamePromise = nextGamePromise.then((gameResult) => {
      resolvedNextGame = gameResult;
      return gameResult;
    });
    const rollAnimation = Animated.parallel(
      rollingIndexes.map((index) => {
        const launch = launches[index] ?? defaultRollingLaunch;

        return Animated.sequence([
          Animated.delay(launch.delay),
          Animated.timing(diceAnimations[index], {
            toValue: 1,
            duration: launch.duration,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]);
      }),
    );

    await runAnimation(rollAnimation);
    const nextGame = resolvedNextGame === undefined ? await trackedNextGamePromise : resolvedNextGame;

    if (!nextGame) {
      rollingIndexes.forEach((index) => diceAnimations[index].setValue(0));
      setRollingDieIndexes([]);
      setRollingLaunches({});
      setIsRolling(false);
      return;
    }
    const finalDice = nextGame.dice;

    setRollingFinalFaces(finalDice);
    await wait(rollFinalFaceHoldMs);

    if (isRemoteGame) {
      setLiveRemoteGame(nextGame);
    } else {
      liveGameRef.current = nextGame;
      setLocalGame(nextGame);
    }
    if (isSuckerDice(finalDice)) {
      showSuckerRollBanner('You rolled');
    }
    rollingIndexes.forEach((index) => diceAnimations[index].setValue(0));
    setRollingDieIndexes([]);
    setRollingLaunches({});
    setIsRolling(false);
  }

  function resolveComputerTurn(sourceGame: GameState, sourcePendingTurn: ComputerSession['pendingTurn']) {
    const result = playComputerTurn(sourceGame, sourcePendingTurn);
    recordLocalScoreTurn(result);
    if (result.suckerPunchAttempt) {
      const puncher = result.game.players[result.suckerPunchAttempt.puncherIndex];
      const target = result.game.players[result.suckerPunchAttempt.targetPlayerIndex];
      if (puncher && target) {
        recordLocalAction(
          'sucker_punch',
          puncher.id,
          buildSuckerPunchActionPayload(target.id, result.suckerPunchAttempt.outcome, {
            id: result.suckerPunchAttempt.targetTurnId,
          }),
        );
      }
      if (result.suckerPunchAttempt.outcome.landed) {
        updateLocalScoreTurnStatus(result.suckerPunchAttempt.targetTurnId, 'punched');
      }
    }
    persistResolvedLocalGame(result.game, result.pendingTurn);
    return result;
  }

  function finishComputerTurnResult(result: ComputerTurnResult) {
    const punchedTurn =
      result.suckerPunchAttempt?.outcome.landed && result.pendingTurn?.status === 'punched' ? result.pendingTurn : null;
    setLocalGame(result.game);
    setLocalPendingTurn(result.pendingTurn);
    if (punchedTurn && punchedTurn.scorerIndex === myPlayerIndex) {
      const player = result.game.players[punchedTurn.scorerIndex];
      if (player) {
        showSuckerPunchNoticeAndWipe({
          category: punchedTurn.category,
          playerId: player.id,
          score: displayScoreWithoutSuckerBonus(punchedTurn.score, punchedTurn.hadSuckerBonus) ?? punchedTurn.score,
          turnId: punchedTurn.id,
        });
      }
    }
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setIsComputerThinking(false);
  }

  function didBlockSuckerPunchAgainstMe(result: ComputerTurnResult) {
    return Boolean(
      result.suckerPunchAttempt &&
      !result.suckerPunchAttempt.outcome.landed &&
      result.suckerPunchAttempt.targetPlayerIndex === myPlayerIndex,
    );
  }

  async function showBlockedSuckerPunchBeforeTurnReveal() {
    setSuckerBlockedNotice({});
    await wait(suckerBlockedNoticeDurationMs);
    setSuckerBlockedNotice(null);
  }

  function clearLocalTurnResponseWindow() {
    setLocalPendingTurn(null);
    setShowSuckerPunchNotice(false);
    clearSuckerPunchWipe();
    setSuckerBlockedNotice(null);
    setSuckerRollNoticeTitle(null);
  }

  async function animateOpponentScoreReveal({
    category,
    dice,
    displayScore,
    playerName,
    scoreId,
    spendText,
    targetRef,
  }: {
    category: ScoreCategory;
    dice: GameState['dice'] | [];
    displayScore: number;
    playerName: string;
    scoreId: string;
    spendText: string | null;
    targetRef: ViewRef | null | undefined;
  }) {
    const [screenRect, boardRect, targetRect] = await Promise.all([
      measureInWindow(screenRef.current),
      measureInWindow(boardRef.current),
      measureInWindow(targetRef ?? null),
    ]);

    if (!screenRect || !targetRect) {
      return false;
    }

    const dieSize = Math.min(54, Math.max(46, (screenRect.width - 56) / 5.6));
    const gap = Math.max(4, Math.min(7, dieSize * 0.12));
    const rowWidth = dieSize * dice.length + gap * Math.max(0, dice.length - 1);
    const revealLeft = Math.max(12, (screenRect.width - rowWidth) / 2);
    const boardTop = boardRect ? boardRect.y - screenRect.y : screenRect.height * 0.22;
    const revealTop = Math.max(96, Math.min(screenRect.height - 170, boardTop));
    const targetCenterX = targetRect.x - screenRect.x + targetRect.width / 2 - dieSize / 2;
    const targetCenterY = targetRect.y - screenRect.y + targetRect.height / 2 - dieSize / 2;
    const targetOffsets = [
      { x: -12, y: -4 },
      { x: -6, y: 4 },
      { x: 0, y: -2 },
      { x: 6, y: 4 },
      { x: 12, y: -4 },
    ];
    const revealProgress = new Animated.Value(0);

    setIsScoring(true);
    setOpponentTurnReveal({
      dice,
      dieSize,
      gap,
      id: scoreId,
      categoryLabel: formatScoreRevealCategory(category),
      playerName,
      score: displayScore,
      spendText,
      progress: revealProgress,
      top: revealTop,
    });

    await runAnimation(
      Animated.timing(revealProgress, {
        toValue: 1,
        duration: computerScoreRevealDurationMs,
        easing: Easing.out(Easing.back(1.12)),
        useNativeDriver: true,
      }),
    );
    await wait(computerScoreRevealPauseMs + (spendText ? spendLineReadMs : 0));
    setOpponentTurnReveal(null);

    const flyingDice = dice.map((face, index) => {
      const offset = targetOffsets[index] ?? { x: 0, y: 0 };
      return {
        face,
        fromX: revealLeft + index * (dieSize + gap),
        fromY: revealTop,
        id: `${scoreId}-die-${index}`,
        progress: new Animated.Value(0),
        size: dieSize,
        toX: targetCenterX + offset.x,
        toY: targetCenterY + offset.y,
      };
    });
    const flyingScore = {
      fromX: screenRect.width / 2 - 44,
      fromY: revealTop + dieSize + 4,
      id: scoreId,
      progress: new Animated.Value(0),
      toX: targetRect.x - screenRect.x + targetRect.width / 2 - 44,
      toY: targetRect.y - screenRect.y + targetRect.height / 2 - 24,
      value: displayScore,
    };

    setScoreFlyDice(flyingDice);
    setScoreFlyNumber(flyingScore);
    await runAnimation(
      Animated.parallel([
        Animated.stagger(
          42,
          flyingDice.map((die) =>
            Animated.timing(die.progress, {
              toValue: 1,
              duration: 700,
              easing: Easing.inOut(Easing.cubic),
              useNativeDriver: true,
            }),
          ),
        ),
        Animated.timing(flyingScore.progress, {
          toValue: 1,
          duration: computerScoreAnimationDurationMs,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    );
    setScoreFlyDice([]);
    setScoreFlyNumber(null);
    setIsScoring(false);

    return true;
  }

  async function animateComputerTurnResult(result: ComputerTurnResult) {
    if (didBlockSuckerPunchAgainstMe(result)) {
      await showBlockedSuckerPunchBeforeTurnReveal();
    }

    if (!result.scoreAnimation) {
      finishComputerTurnResult(result);
      return;
    }

    const { category, dealt, dice, hadSuckerBonus, score, scorerIndex, spend } = result.scoreAnimation;
    setLocalPendingTurn(null);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(category);

    await wait(computerScorePreviewDelayMs);

    const displayScore = displayScoreWithoutSuckerBonus(score, hadSuckerBonus) ?? score;
    const targetRef =
      scorerIndex === myPlayerIndex ? scoreBoxRefs.current[category] : opponentScoreRefs.current[category];

    if (scorerIndex !== myPlayerIndex) {
      await animateOpponentScoreReveal({
        category,
        dice,
        displayScore,
        playerName: result.game.players[scorerIndex]?.name ?? 'Opponent',
        scoreId: `computer-score-${category}-${Date.now()}`,
        spendText: describeTurnSpend({ category, dealt, dice, score, spend }),
        targetRef,
      });

      finishComputerTurnResult(result);
      return;
    }

    const [screenRect, targetRect] = await Promise.all([
      measureInWindow(screenRef.current),
      measureInWindow(targetRef ?? null),
    ]);

    if (!screenRect || !targetRect) {
      finishComputerTurnResult(result);
      return;
    }

    const flyingScore = {
      fromX: screenRect.width / 2 - 44,
      fromY: screenRect.height * 0.44,
      id: `computer-score-${category}-${Date.now()}`,
      progress: new Animated.Value(0),
      toX: targetRect.x - screenRect.x + targetRect.width / 2 - 44,
      toY: targetRect.y - screenRect.y + targetRect.height / 2 - 24,
      value: displayScore,
    };

    setIsScoring(true);
    setScoreFlyNumber(flyingScore);
    requestAnimationFrame(() => {
      Animated.timing(flyingScore.progress, {
        toValue: 1,
        duration: computerScoreAnimationDurationMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setScoreFlyNumber(null);
        setIsScoring(false);
        finishComputerTurnResult(result);
      });
    });
  }

  useEffect(() => {
    if (isRemoteGame) {
      return;
    }

    if (!isComputerTurn || isComputerThinking || isRolling || isScoring || opponentTurnReveal) {
      return;
    }

    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setIsComputerThinking(true);
    const timer = setTimeout(() => {
      const result = resolveComputerTurn(game, pendingTurn);
      void animateComputerTurnResult(result);
    }, computerThinkingDelayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [game, isComputerTurn, isRemoteGame, isRolling, isScoring, opponentTurnReveal, pendingTurn]);

  async function animateRemoteOpponentScoreTurn(nextRemoteGame: GameState, turn: RemoteTurnRow) {
    const previousGame = buildRemoteGameBeforeTurn(nextRemoteGame, turn) ?? visibleRemoteGame;
    if (!previousGame) {
      setVisibleRemoteGame(nextRemoteGame);
      setVisibleRemoteTurnId(turn.id);
      setLastAnimatedRemoteScoreTurnId(turn.id);
      setRevealingRemoteTurnId(null);
      return;
    }

    liveGameRef.current = previousGame;
    setVisibleRemoteGame(previousGame);
    await waitForNextFrame();

    const scorerIndex = previousGame.players.findIndex((player) => player.id === turn.player_id);
    const scorer =
      previousGame.players[scorerIndex] ?? nextRemoteGame.players.find((player) => player.id === turn.player_id);
    const hadSuckerBonus =
      turn.roll_count > 0 && scorer ? hasExtraSuckerBonus(turn.dice, turn.category, scorer.scorecard) : false;

    setLocalPendingTurn(null);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(turn.category);

    const displayScore = displayScoreWithoutSuckerBonus(turn.score, hadSuckerBonus) ?? turn.score;
    const didAnimateReveal = await animateOpponentScoreReveal({
      category: turn.category,
      dice: turn.roll_count > 0 ? turn.dice : [],
      displayScore,
      playerName: scorer?.name ?? 'Opponent',
      scoreId: `remote-score-${turn.id}`,
      spendText: describeTurnSpend({
        category: turn.category,
        dealt: turn.scratched,
        dice: turn.roll_count > 0 ? turn.dice : null,
        score: turn.score,
        spend: turn.spend,
      }),
      targetRef: opponentScoreRefs.current[turn.category],
    });

    setVisibleRemoteGame(nextRemoteGame);
    liveGameRef.current = nextRemoteGame;
    setVisibleRemoteTurnId(turn.id);
    setLastAnimatedRemoteScoreTurnId(turn.id);
    setRevealingRemoteTurnId(null);
    setHighlightCategory(null);

    if (!didAnimateReveal) {
      setIsScoring(false);
      setOpponentTurnReveal(null);
      setScoreFlyDice([]);
      setScoreFlyNumber(null);
    }
  }

  useEffect(() => {
    if (
      !remoteOpponentTurnNeedsReveal ||
      !remoteGame ||
      !remoteLastTurn ||
      isRolling ||
      isScoring ||
      opponentTurnReveal ||
      shouldHoldRemoteTurnRevealForBlockedPunch
    ) {
      return;
    }

    setRevealingRemoteTurnId(remoteLastTurn.id);
    void animateRemoteOpponentScoreTurn(remoteGame, remoteLastTurn);
  }, [
    isRolling,
    isScoring,
    opponentTurnReveal,
    remoteGame,
    remoteLastTurn,
    remoteOpponentTurnNeedsReveal,
    shouldHoldRemoteTurnRevealForBlockedPunch,
  ]);

  async function handleUseExtraRoll() {
    if (!canUseLocalExtraRoll && !canUseRemoteExtraRoll) {
      return;
    }

    setIsTokenMenuOpen(false);
    if (isRemoteGame && remoteHandlers) {
      await remoteHandlers.onExtraRoll(game.held);
      return;
    }

    recordLocalAction('extra_roll', homePlayer.id, buildExtraRollActionPayload(game, homePlayer.id));
    if (pendingTurn) {
      clearLocalTurnResponseWindow();
    }
    setLocalGame(purchaseExtraRoll(game));
  }

  async function handleUseMulligan() {
    if (!canUseMulligan) {
      return;
    }

    setIsTokenMenuOpen(false);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    if (isRemoteGame && remoteHandlers) {
      await remoteHandlers.onMulligan();
      return;
    }
    if (pendingTurn) {
      clearLocalTurnResponseWindow();
    }
    recordLocalAction('mulligan', homePlayer.id, { tokenCost: suckerTokenCosts.mulligan });
    setLocalGame(mulliganCurrentTurn(game));
  }

  function handleStartSuckerDeal() {
    if (!canStartSuckerDeal) {
      return;
    }

    setIsTokenMenuOpen(false);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setIsChoosingSuckerDeal(true);
  }

  async function handleSuckerDealTarget(category: ScoreCategory) {
    if (!canStartSuckerDeal || !openCategories.includes(category)) {
      return;
    }

    const sourceGame = liveGameRef.current;
    setIsChoosingSuckerDeal(false);

    if (isRemoteGame && remoteHandlers) {
      const optimisticGame = scratchScoreBox(sourceGame, category);
      setLiveRemoteGame(optimisticGame);
      settleRemoteOptimisticAction(remoteHandlers.onScratch(category, sourceGame.held), sourceGame);
      return;
    }

    const result = scratchLocalTurn(sourceGame, category);
    const { game: nextGame, pendingTurn: scratchedTurn } = result;
    recordLocalScoreTurn(result);
    persistResolvedLocalGame(nextGame, scratchedTurn);
    liveGameRef.current = nextGame;
    setLocalGame(nextGame);
    clearLocalTurnResponseWindow();
    setLocalPendingTurn(scratchedTurn);
  }

  function handleUseSuckerPunch() {
    if (canUseLocalSuckerPunch && pendingTurn) {
      setIsTokenMenuOpen(false);
      setSelectedCategory(null);
      setIsChoosingSuckerDeal(false);
      setSuckerPunchChanceFace(1);
      suckerPunchDieAnimation.setValue(0);
      suckerPunchResultCompletion.current = null;
      setSuckerPunchDialog({
        kind: suckerPunchKind,
        phase: 'ready',
        scope: 'local',
        targetTurnId: pendingTurn.id,
      });
      return;
    }

    if (!canUseRemoteSuckerPunch || !remoteLastTurnId) {
      return;
    }

    setIsTokenMenuOpen(false);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setSuckerPunchChanceFace(1);
    suckerPunchDieAnimation.setValue(0);
    suckerPunchResultCompletion.current = null;
    setSuckerPunchDialog({
      kind: suckerPunchKind,
      phase: 'ready',
      scope: 'remote',
      targetTurnId: remoteLastTurnId,
    });
  }

  function handleDismissSuckerPunchResult() {
    const dialog = suckerPunchDialog;
    if (!dialog || dialog.phase !== 'result') {
      return;
    }

    setSuckerPunchDialog(null);
    const completeAfterResult = suckerPunchResultCompletion.current;
    suckerPunchResultCompletion.current = null;
    completeAfterResult?.();
  }

  async function handleRollSuckerPunchChance() {
    const dialog = suckerPunchDialog;
    if (!dialog || dialog.phase !== 'ready') {
      return;
    }

    setSuckerPunchDialog({ ...dialog, phase: 'rolling' });
    suckerPunchDieAnimation.setValue(0);

    const scrambleTimer = setInterval(() => {
      setSuckerPunchChanceFace(rollDisplayDie());
    }, 70);
    const chanceRollAnimation = Animated.timing(suckerPunchDieAnimation, {
      toValue: 1,
      duration: defaultRollingLaunch.duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    const [chanceDie] = await runWithCleanup(
      () => {
        const chanceRequest =
          dialog.scope === 'remote'
            ? (remoteHandlers?.onPrepareSuckerPunch(dialog.targetTurnId) ?? Promise.resolve(null))
            : Promise.resolve(prepareLocalPunchChance(dialog.targetTurnId));
        return Promise.all([chanceRequest, runAnimation(chanceRollAnimation)]);
      },
      () => clearInterval(scrambleTimer),
    );

    if (chanceDie === null) {
      setSuckerPunchDialog(null);
      return;
    }
    setSuckerPunchChanceFace(chanceDie);
    await wait(rollFinalFaceHoldMs);
    setSuckerPunchDialog({ ...dialog, phase: 'rolled' });
  }

  async function handleThrowSuckerPunch() {
    const dialog = suckerPunchDialog;
    if (!dialog || dialog.phase !== 'rolled') {
      return;
    }

    const chanceDie = suckerPunchChanceFace;
    setSuckerPunchDialog({ ...dialog, phase: 'throwing' });

    let outcome: SuckerPunchOutcome | null = null;
    let completeAfterResult: (() => void) | null = null;

    if (dialog.scope === 'local') {
      const targetTurn = pendingTurn;
      const scorer = targetTurn ? game.players[targetTurn.scorerIndex] : null;
      const isStillPunchable =
        Boolean(targetTurn) &&
        targetTurn?.id === dialog.targetTurnId &&
        targetTurn.status === 'submitted' &&
        targetTurn.responderIndex === myPlayerIndex &&
        targetTurn.scorerIndex !== myPlayerIndex &&
        game.rollNumber === 0 &&
        myTokenCount >= getSuckerPunchCost(game, homePlayer.id);

      if (!targetTurn || !scorer || !isStillPunchable) {
        setSuckerPunchDialog(null);
        suckerPunchResultCompletion.current = null;
        return;
      }

      const punched = applyLocalSuckerPunch(game, targetTurn, myPlayerIndex, Math.random, chanceDie);
      if (!punched.outcome) {
        setSuckerPunchDialog(null);
        suckerPunchResultCompletion.current = null;
        return;
      }

      outcome = punched.outcome;

      recordLocalAction(
        'sucker_punch',
        homePlayer.id,
        buildSuckerPunchActionPayload(scorer.id, punched.outcome, { id: targetTurn.id }),
      );

      if (punched.outcome.landed) updateLocalScoreTurnStatus(targetTurn.id, 'punched');
      // The result is committed now; dismissal only controls its presentation.
      // Save the resolved turn before exposing the dialog so closing/reloading
      // cannot refund the cost or reroll an already resolved punch.
      preparedLocalPunch.current = null;
      persistResolvedLocalGame(punched.game, punched.pendingTurn);

      completeAfterResult = () => {
        if (!punched.outcome?.landed) {
          setLocalGame(punched.game);
          setLocalPendingTurn(null);
          return;
        }

        const targetScore =
          displayScoreWithoutSuckerBonus(
            scorer.scorecard[targetTurn.category],
            (scorer.suckerBonusCategories ?? []).includes(targetTurn.category),
          ) ?? targetTurn.score;
        const replayed = resolveComputerTurn(punched.game, null);
        setLocalGame(punched.game);
        setLocalPendingTurn(punched.pendingTurn);
        showSuckerPunchScoreWipe({
          category: targetTurn.category,
          playerId: scorer.id,
          score: targetScore,
          turnId: targetTurn.id,
        });
        setIsComputerThinking(true);
        setTimeout(() => {
          void animateComputerTurnResult(replayed);
        }, computerThinkingDelayMs);
      };
    } else {
      if (!remoteHandlers || remoteStatus !== 'response_window' || remoteLastTurnId !== dialog.targetTurnId) {
        setSuckerPunchDialog(null);
        suckerPunchResultCompletion.current = null;
        return;
      }

      const result = await remoteHandlers.onSuckerPunch(dialog.targetTurnId, chanceDie);
      if (!result?.outcome) {
        setSuckerPunchDialog(null);
        suckerPunchResultCompletion.current = null;
        return;
      }

      outcome = result.outcome;
      if (result.game) {
        const targetTurn = remoteLastTurn;
        const targetPlayer = targetTurn ? game.players.find((player) => player.id === targetTurn.player_id) : null;
        const targetScore = targetTurn ? getPunchTargetDisplayScore(targetPlayer, targetTurn) : null;
        const landed = Boolean(outcome?.landed);
        completeAfterResult = () => {
          setLiveRemoteGame(result.game as ReturnType<typeof createGame>);
          if (landed && targetTurn && targetScore !== null) {
            showSuckerPunchScoreWipe({
              category: targetTurn.category,
              playerId: targetTurn.player_id,
              score: targetScore,
              turnId: targetTurn.id,
            });
          }
        };
      }
    }

    setSuckerPunchChanceFace(outcome.chanceDie);
    suckerPunchResultCompletion.current = completeAfterResult;
    setSuckerPunchDialog({ ...dialog, outcome, phase: 'result' });
    if (outcome.landed) {
      playHaptic('punchLanded');
    }
  }

  async function handleRageQuit() {
    if (!remoteHandlers) return;
    setIsRageQuitting(true);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    await runWithCleanup(
      () => remoteHandlers.onRageQuit(),
      () => {
        setIsRageQuitting(false);
        setIsRageQuitOpen(false);
      },
    );
  }

  async function handleRageQuitReply(replyId: RageQuitReplyId) {
    if (!remoteHandlers || isSendingRageReply) return;
    setIsSendingRageReply(true);
    await runWithCleanup(
      () => remoteHandlers.onRageQuitReply(replyId),
      () => setIsSendingRageReply(false),
    );
  }

  function openPartingShotSheet() {
    // A line still waiting to send keeps its notice.
    setPartingShotFailed((failed) => failed && isRemoteBusy);
    if (!isPartingShotQueued) dealLastWords();
    setPartingShotSheetGameId(game.id);
  }

  function closePartingShotSheet() {
    setPartingShotSheetGameId(null);
    requestAnimationFrame(() => focusAccessibilityTarget(partingShotButtonRef.current));
  }

  function openRecapPage(initialTab: RecapTab) {
    setRecapPageInitialTab(initialTab);
    setRecapPageGameId(game.id);
  }

  function closeRecapPage() {
    setRecapPageGameId(null);
    requestAnimationFrame(() => focusAccessibilityTarget(gameOverRecapButtonRef.current));
  }

  async function handlePartingShot(lineId: PartingShotLineId) {
    if (!remoteHandlers || isSendingPartingShot) return;
    setIsSendingPartingShot(true);
    setPartingShotFailed(false);
    const sent = await runWithCleanup(
      () => remoteHandlers.onPartingShot(lineId),
      () => setIsSendingPartingShot(false),
    );
    if (!sent) setPartingShotFailed(true);
  }

  async function handleRematch() {
    setDismissedGameOverId(null);
    setIsMenuOpen(false);
    setIsTokenMenuOpen(false);
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setShowSuckerPunchNotice(false);
    clearSuckerPunchWipe();
    setSuckerBlockedNotice(null);
    setSuckerRollNoticeTitle(null);
    suckerPunchResultCompletion.current = null;
    setSuckerPunchDialog(null);

    if (isRemoteGame && remoteHandlers) {
      await remoteHandlers.onRematch();
      return;
    }

    setLocalPendingTurn(null);
    recordedComputerGameIds.current.clear();
    resolvedLocalSave.current = null;
    localSuckerStatActions.current = [];
    localSuckerStatTurns.current = [];
    setLocalGame(createComputerGame(localPlayerNames));
  }

  function handleCloseGameOver() {
    setDismissedGameOverId(game.id);
    onExit?.();
  }

  function handleOpenNextTurnGame(gameId: string) {
    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
    setIsMenuOpen(false);
    setIsTokenMenuOpen(false);
    onOpenNextTurnGame?.(gameId);
  }

  function handleNextTurnsLobby() {
    setIsMenuOpen(false);
    setIsTokenMenuOpen(false);
    onExit?.();
  }

  function handleOpenStats(returnFocusTarget: 'gameOver' | 'menu') {
    statsReturnFocusTarget.current = returnFocusTarget;
    setIsMenuOpen(false);
    setPlayerStatsTarget(null);
    setShowStatsPage(true);
    void refreshVisibleStats();
  }

  function handleOpenPlayerStats(target: 'me' | 'opponent', from: 'board' | 'recapPlayer' = 'board') {
    if (from === 'recapPlayer') {
      statsReturnFocusTarget.current = { recapPlayerId: (target === 'me' ? homePlayer : opponentPlayer).id };
    } else {
      statsReturnFocusTarget.current = target === 'me' ? 'homeAvatar' : 'opponentAvatar';
    }
    setIsMenuOpen(false);
    setPlayerStatsTarget(target);
    setShowStatsPage(true);
    void refreshVisibleStats();
  }

  function handleCloseStats() {
    const returnFocusTarget = statsReturnFocusTarget.current;
    statsNestedBackHandler.current = null;
    setShowStatsPage(false);
    setPlayerStatsTarget(null);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const target =
          typeof returnFocusTarget === 'object'
            ? recapPlayerButtonRefs.current[returnFocusTarget.recapPlayerId]
            : returnFocusTarget === 'gameOver'
              ? gameOverStatsButtonRef.current
              : returnFocusTarget === 'homeAvatar'
                ? homeAvatarButtonRef.current
                : returnFocusTarget === 'opponentAvatar'
                  ? opponentAvatarButtonRef.current
                  : menuButtonRef.current;
        focusAccessibilityTarget(target);
      });
    });
  }

  function commitLocalScore(result: ComputerTurnResult) {
    liveGameRef.current = result.game;
    setLocalGame(result.game);
    setLocalPendingTurn(result.pendingTurn);
    return result;
  }

  function applyScoreSubmission(
    scoringGame: GameState,
    remoteScorePromise: Promise<GameState | null> | null,
    optimisticScoredGame: GameState | null,
    localScoreResult: ComputerTurnResult | null,
  ) {
    if (remoteScorePromise && optimisticScoredGame) {
      setLiveRemoteGame(optimisticScoredGame);
      settleRemoteOptimisticAction(remoteScorePromise, scoringGame);
    } else if (localScoreResult) {
      commitLocalScore(localScoreResult);
    }

    setSelectedCategory(null);
    setIsChoosingSuckerDeal(false);
  }

  async function playSectionBonusAwardAnimationAfterScore(shouldAnimate: boolean) {
    if (!shouldAnimate) {
      return;
    }

    sectionBonusPulse.stopAnimation();
    if (shouldReduceMotion) {
      sectionBonusPulse.setValue(1);
      return;
    }

    await waitForNextFrame();
    await wait(sectionBonusAfterScoreDelayMs);
    sectionBonusPulse.setValue(0);
    await runAnimation(
      Animated.timing(sectionBonusPulse, {
        toValue: 1,
        duration: sectionBonusAnimationDurationMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    );
  }

  function handleSelectCategory(category: ScoreCategory) {
    if (isChoosingSuckerDeal) {
      void handleSuckerDealTarget(category);
      return;
    }

    if (
      game.rollNumber === 0 ||
      isRolling ||
      isScoring ||
      isComputerTurn ||
      !isMyRemoteTurn ||
      !isRemoteActionPlayable ||
      !openCategories.includes(category)
    ) {
      return;
    }

    setSelectedCategory(category);
    setIsChoosingSuckerDeal(false);
    setHighlightCategory(null);
  }

  async function handlePlayScore() {
    if (!selectedCategory || isScoring) {
      return;
    }

    const category = selectedCategory;
    const scoringGame = liveGameRef.current;
    setIsScoring(true);
    const localScoreResult = isRemoteGame && remoteHandlers ? null : scoreLocalTurn(scoringGame, category);
    if (localScoreResult) {
      recordLocalScoreTurn(localScoreResult);
      persistResolvedLocalGame(localScoreResult.game, localScoreResult.pendingTurn);
    }
    const targetRef =
      activePlayerViewIndex === 0 ? scoreBoxRefs.current[category] : opponentScoreRefs.current[category];
    const [screenRect, targetRect, sourceRects] = await Promise.all([
      measureInWindow(screenRef.current),
      measureInWindow(targetRef ?? null),
      Promise.all(dieSlotRefs.current.map((ref) => measureInWindow(ref))),
    ]);

    if (!screenRect || !targetRect || sourceRects.some((rect) => rect === null)) {
      if (isRemoteGame && remoteHandlers) {
        const optimisticGame = scoreTurn(scoringGame, category);
        const shouldAnimateSectionBonus = didAwardUpperBonusForPlayer(scoringGame, optimisticGame, homePlayer.id);
        const remoteScorePromise = remoteHandlers.onScore(category, scoringGame.held);
        applyScoreSubmission(scoringGame, remoteScorePromise, optimisticGame, null);
        await playSectionBonusAwardAnimationAfterScore(shouldAnimateSectionBonus);
      } else {
        const result = commitLocalScore(localScoreResult!);
        setSelectedCategory(null);
        setIsChoosingSuckerDeal(false);
        await playSectionBonusAwardAnimationAfterScore(
          didAwardUpperBonusForPlayer(scoringGame, result.game, homePlayer.id),
        );
      }
      setIsScoring(false);
      return;
    }

    const diceSize = Math.min(sourceRects[0]?.width ?? 56, sourceRects[0]?.height ?? 56);
    const targetCenterX = targetRect.x - screenRect.x + targetRect.width / 2 - diceSize / 2;
    const targetCenterY = targetRect.y - screenRect.y + targetRect.height / 2 - diceSize / 2;
    const targetOffsets = [
      { x: -12, y: -4 },
      { x: -6, y: 4 },
      { x: 0, y: -2 },
      { x: 6, y: 4 },
      { x: 12, y: -4 },
    ];
    const flyingDice = scoringGame.dice.map((face, index) => {
      const rect = sourceRects[index] as MeasuredRect;
      const offset = targetOffsets[index] ?? { x: 0, y: 0 };
      return {
        face,
        fromX: rect.x - screenRect.x,
        fromY: rect.y - screenRect.y,
        id: `${category}-${index}-${Date.now()}`,
        progress: new Animated.Value(0),
        size: diceSize,
        toX: targetCenterX + offset.x,
        toY: targetCenterY + offset.y,
      };
    });

    setIsScoring(true);
    setScoreFlyDice(flyingDice);
    const remoteScorePromise =
      isRemoteGame && remoteHandlers ? remoteHandlers.onScore(category, scoringGame.held) : null;
    const optimisticScoredGame = remoteScorePromise ? scoreTurn(scoringGame, category) : null;
    const expectedScoredGame = optimisticScoredGame ?? localScoreResult!.game;
    const shouldAnimateSectionBonus = didAwardUpperBonusForPlayer(scoringGame, expectedScoredGame, homePlayer.id);
    requestAnimationFrame(() => {
      void runAnimation(
        Animated.stagger(
          42,
          flyingDice.map((die) =>
            Animated.timing(die.progress, {
              toValue: 1,
              duration: 700,
              easing: Easing.inOut(Easing.cubic),
              useNativeDriver: true,
            }),
          ),
        ),
      ).then(async () => {
        setScoreFlyDice([]);
        applyScoreSubmission(scoringGame, remoteScorePromise, optimisticScoredGame, localScoreResult);
        await playSectionBonusAwardAnimationAfterScore(shouldAnimateSectionBonus);
        setIsScoring(false);
      });
    });
  }

  async function handleToggleHold(index: number) {
    const sourceGame = liveGameRef.current;
    if (
      isRolling ||
      isScoring ||
      sourceGame.rollNumber === 0 ||
      !isMyRemoteTurn ||
      !isRemoteActionPlayable ||
      isRemoteInteractionPending
    ) {
      return;
    }

    if (isRemoteGame && remoteHandlers) {
      setLiveRemoteGame(toggleHold(sourceGame, index));
      return;
    }

    setLocalGame((state) => {
      const nextGame = toggleHold(state, index);
      liveGameRef.current = nextGame;
      return nextGame;
    });
  }

  function openTauntPicker() {
    if (!remoteTauntOpportunity || !remoteLastTurn || !myProfileId) return;
    const { punch, source } = remoteTauntOpportunity;
    const facts =
      source === 'punched' && punch
        ? getPunchReplyFacts({
            game,
            myEarlierTauntId: remoteTauntOpportunity.myEarlierTauntId,
            playerId: myProfileId,
            punch,
            theyTaunted: remoteTauntOpportunity.theyTaunted,
            turn: remoteLastTurn,
          })
        : getTauntFacts({
            canRespond: remoteStatus === 'response_window',
            erased: remoteTauntOpportunity.erased,
            game,
            playerId: myProfileId,
            punch,
            turn: remoteLastTurn,
          });
    setTauntHand(dealAndRemember((options) => dealTaunts(facts, options)));
    setIsTauntPickerOpen(true);
  }

  async function handleSendTaunt(tauntId: TauntId) {
    if (!remoteHandlers || !canTaunt) {
      return;
    }

    setIsSendingTaunt(true);
    const result = await runWithCleanup(
      () => remoteHandlers.onTaunt(tauntId),
      () => setIsSendingTaunt(false),
    );
    if (result) {
      setSentTauntKey(tauntOpportunityKey);
      setIsTauntPickerOpen(false);
    }
  }

  function renderGameScreen() {
    return (
      <GameLayoutContext.Provider value={gameLayout}>
        <View
          aria-hidden={
            Platform.OS === 'web' ? showStatsPage || showRules || isTokenMenuOpen || showRageQuitDialog : undefined
          }
          ref={screenRef}
          style={[styles.screen, gameLayout.styles.screen, gameStageStyle, devViewportStageOffset]}
          testID="game-screen"
          {...(showStatsPage || isRecapOverlayOpen ? {} : backSwipeResponder.panHandlers)}
        >
          <BackgroundDicePattern floatValue={bgFloat} />
          <View style={[styles.topBar, gameLayout.styles.topBar]} testID="game-top-bar" {...hiddenBehindRecap}>
            <View pointerEvents="none" style={styles.topBarBannerClip}>
              <Image resizeMode="cover" source={suckerGameBannerImage} style={styles.topBarBannerImage} />
            </View>
            {onExit && (
              <Pressable
                accessibilityLabel="Back to games"
                accessibilityRole="button"
                onPress={exitGame}
                style={({ pressed }) => [styles.backButton, gameLayout.styles.backButton, pressed && styles.pressed]}
                testID="game-back-button"
              >
                <GameBackChevronIcon size={gameLayout.unit(34)} testID="game-back-chevron" />
              </Pressable>
            )}
            <Pressable
              accessibilityLabel="Open menu"
              accessibilityRole="button"
              accessibilityState={{ expanded: isMenuOpen }}
              onPress={() => setIsMenuOpen((open) => !open)}
              ref={menuButtonRef}
              style={({ pressed }) => [
                styles.menuDotsButton,
                gameLayout.styles.menuDotsButton,
                pressed && styles.pressed,
              ]}
              testID="game-menu-button"
            >
              <View style={[styles.menuDots, gameLayout.styles.menuDots]} testID="game-menu-dots">
                <View style={[styles.menuDot, gameLayout.styles.menuDot]} />
                <View style={[styles.menuDot, gameLayout.styles.menuDot]} />
                <View style={[styles.menuDot, gameLayout.styles.menuDot]} />
              </View>
            </Pressable>
          </View>
          {isMenuOpen && (
            <View pointerEvents="box-none" style={styles.topMenuLayer}>
              <Pressable
                accessibilityLabel="Close menu"
                accessibilityRole="button"
                onPress={() => setIsMenuOpen(false)}
                style={StyleSheet.absoluteFill}
              />
              <View style={[styles.topMenu, gameLayout.styles.topMenu]} testID="game-top-menu">
                <Pressable
                  accessibilityLabel="View stats"
                  accessibilityRole="button"
                  onPress={() => handleOpenStats('menu')}
                  style={({ pressed }) => [
                    styles.topMenuItem,
                    gameLayout.styles.topMenuItem,
                    pressed && styles.topMenuItemPressed,
                  ]}
                  testID="game-stats-menu-item"
                >
                  <Text maxFontSizeMultiplier={1.2} style={[styles.topMenuText, gameLayout.styles.topMenuText]}>
                    STATS
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityLabel="View rules"
                  onPress={() => {
                    setIsMenuOpen(false);
                    setShowRules(true);
                  }}
                  style={({ pressed }) => [
                    styles.topMenuItem,
                    gameLayout.styles.topMenuItem,
                    pressed && styles.topMenuItemPressed,
                  ]}
                  testID="game-rules-menu-item"
                >
                  <Text maxFontSizeMultiplier={1.2} style={[styles.topMenuText, gameLayout.styles.topMenuText]}>
                    RULES
                  </Text>
                </Pressable>
                {isRemoteGame && remoteStatus !== 'inviting' && remoteStatus !== 'complete' && (
                  <Pressable
                    accessibilityHint="Forfeit this game. Your opponent wins."
                    accessibilityLabel="Rage quit"
                    disabled={!canRageQuit}
                    onPress={() => {
                      setIsMenuOpen(false);
                      setIsRageQuitOpen(true);
                    }}
                    style={({ pressed }) => [
                      styles.topMenuItem,
                      gameLayout.styles.topMenuItem,
                      styles.topMenuItemDanger,
                      pressed && styles.topMenuItemPressed,
                      !canRageQuit && styles.topMenuItemDisabled,
                    ]}
                    testID="rage-quit-menu-item"
                  >
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[styles.topMenuText, gameLayout.styles.topMenuText, styles.topMenuDangerText]}
                    >
                      RAGE QUIT
                    </Text>
                  </Pressable>
                )}
                {!isRemoteGame && onNewComputerGame && (
                  <Pressable
                    onPress={onNewComputerGame}
                    disabled={isRolling || isScoring || isComputerTurn}
                    style={({ pressed }) => [
                      styles.topMenuItem,
                      gameLayout.styles.topMenuItem,
                      pressed && styles.topMenuItemPressed,
                      (isRolling || isScoring || isComputerTurn) && styles.topMenuItemDisabled,
                    ]}
                    testID="new-computer-game-button"
                  >
                    <Text maxFontSizeMultiplier={1.2} style={[styles.topMenuText, gameLayout.styles.topMenuText]}>
                      NEW GAME
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          <View style={styles.playerStrip} testID="player-strip" {...hiddenBehindRecap}>
            {displayPlayers.map((player, index) => {
              const isHomePlayer = index === 0;
              const avatar = (
                <PlayerAvatar
                  avatarUrl={isRemoteGame ? playerAvatars[player.id] : isHomePlayer ? localPlayerAvatarUrl : null}
                  decorative={isRemoteGame}
                  fontFamily={gameFontBlack}
                  name={player.name}
                  size={gameLayout.unit(50)}
                  style={[{ borderWidth: gameLayout.stroke(3) }, player.id === currentPlayer.id && styles.activeAvatar]}
                  testID={isHomePlayer ? 'home-player-avatar' : 'opponent-player-avatar'}
                />
              );
              const avatarSlotStyle = [
                styles.avatarSlot,
                {
                  borderRadius: gameLayout.unit(25),
                  height: gameLayout.unit(50),
                  left: gameLayout.unit(10),
                  top: gameLayout.unit(7),
                  width: gameLayout.unit(50),
                },
              ];

              return (
                <View
                  key={player.id}
                  style={[
                    styles.playerPill,
                    gameLayout.styles.playerPill,
                    player.id === currentPlayer.id && styles.activePlayer,
                  ]}
                >
                  {isRemoteGame ? (
                    <Pressable
                      accessibilityHint="Opens overall multiplayer stats"
                      accessibilityLabel={`View ${player.name}'s stats`}
                      accessibilityRole="button"
                      onPress={() => handleOpenPlayerStats(isHomePlayer ? 'me' : 'opponent')}
                      ref={isHomePlayer ? homeAvatarButtonRef : opponentAvatarButtonRef}
                      style={({ pressed }) => [avatarSlotStyle, pressed && styles.avatarPressed]}
                      testID={isHomePlayer ? 'home-player-avatar-stats-button' : 'opponent-player-avatar-stats-button'}
                    >
                      {avatar}
                    </Pressable>
                  ) : (
                    <View style={avatarSlotStyle}>{avatar}</View>
                  )}
                  <Text
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    style={[styles.playerScore, gameLayout.styles.playerScore]}
                  >
                    {totalScore(player.scorecard)}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    numberOfLines={1}
                    style={[styles.playerName, gameLayout.styles.playerName]}
                  >
                    {player.name}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    style={[styles.tokenText, gameLayout.styles.tokenText]}
                    testID={isHomePlayer ? 'home-token-summary' : 'opponent-token-summary'}
                  >
                    {player.suckerTokens} Tokens
                  </Text>
                </View>
              );
            })}
          </View>
          <Animated.View
            {...hiddenBehindRecap}
            ref={boardRef}
            style={[styles.board, gameLayout.styles.board, isTableFlipped && getTableFlipBoardStyle(tableFlipProgress)]}
            testID="scorecard-board"
          >
            {upperCategories.map((leftCategory, index) => (
              <ScorePair
                key={leftCategory}
                leftCategory={leftCategory}
                rightCategory={lowerCategories[index]}
                activePlayer={currentPlayer}
                activePlayerIndex={activePlayerViewIndex}
                homePlayer={homePlayer}
                opponentPlayer={opponentPlayer}
                dice={game.dice}
                canChoose={
                  (game.rollNumber > 0 || isChoosingSuckerDeal) &&
                  !isRolling &&
                  !isScoring &&
                  !isComputerTurn &&
                  isMyRemoteTurn &&
                  isRemoteActionPlayable &&
                  !isRemoteInteractionPending
                }
                selectedCategory={selectedCategory}
                isChoosingSuckerDeal={isChoosingSuckerDeal}
                highlightCategory={highlightCategory}
                openCategories={openCategories}
                onSelect={handleSelectCategory}
                setOpponentScoreRef={(scoreCategoryName, node) => {
                  opponentScoreRefs.current[scoreCategoryName] = node;
                }}
                setScoreBoxRef={(scoreCategoryName, node) => {
                  scoreBoxRefs.current[scoreCategoryName] = node;
                }}
                selectedPulse={selectedPulse}
                suckerPunchWipe={suckerPunchWipe}
              />
            ))}

            <View style={[styles.boardRow, gameLayout.styles.boardRow]}>
              <View style={[styles.scorePair, gameLayout.styles.scorePair]}>
                <View style={styles.bonusPanel} testID="section-bonus-panel">
                  <View style={[styles.bonusContent, gameLayout.styles.bonusContent]}>
                    <View style={[styles.bonusTextBlock, gameLayout.styles.bonusTextBlock]}>
                      <Text
                        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                        style={[styles.bonusSmall, gameLayout.styles.bonusSmall]}
                      >
                        Section{'\n'}Bonus
                      </Text>
                      <BonusValueText
                        awarded={homeSectionBonusAwarded}
                        faceColor={sectionBonusColor}
                        rotate={sectionBonusRotate}
                        scale={sectionBonusScale}
                      />
                    </View>
                    <BonusMeter playerName={homePlayer.name} testID="home-bonus-meter" total={homeUpperTotal} />
                    <BonusMeter
                      playerName={opponentPlayer.name}
                      testID="opponent-bonus-meter"
                      total={opponentUpperTotal}
                    />
                  </View>
                </View>
              </View>
              <ScoreCell
                category="chance"
                activePlayer={currentPlayer}
                activePlayerIndex={activePlayerViewIndex}
                homePlayer={homePlayer}
                opponentPlayer={opponentPlayer}
                dice={game.dice}
                canChoose={
                  (game.rollNumber > 0 || isChoosingSuckerDeal) &&
                  !isRolling &&
                  !isScoring &&
                  !isComputerTurn &&
                  isMyRemoteTurn &&
                  isRemoteActionPlayable &&
                  !isRemoteInteractionPending
                }
                selectedCategory={selectedCategory}
                isChoosingSuckerDeal={isChoosingSuckerDeal}
                highlightCategory={highlightCategory}
                openCategories={openCategories}
                onSelect={handleSelectCategory}
                setOpponentScoreRef={(scoreCategoryName, node) => {
                  opponentScoreRefs.current[scoreCategoryName] = node;
                }}
                setScoreBoxRef={(scoreCategoryName, node) => {
                  scoreBoxRefs.current[scoreCategoryName] = node;
                }}
                selectedPulse={selectedPulse}
                suckerPunchWipe={suckerPunchWipe}
              />
            </View>
          </Animated.View>

          {canTaunt && !isTauntPickerOpen && (
            <Pressable
              accessibilityHint="Opens a list of trash-talking taunts"
              accessibilityLabel={isPunchReplyOpportunity ? 'Fire back at the punch' : 'Pick a taunt'}
              accessibilityRole="button"
              onPress={openTauntPicker}
              style={({ pressed }) => [
                styles.tauntMenuButton,
                {
                  height: gameLayout.unit(32),
                  left: gameLayout.unit(36),
                  top: gameLayout.unit(108),
                  width: gameLayout.unit(40),
                },
                pressed && styles.pressed,
              ]}
              testID="taunt-menu-button"
            >
              <View
                style={[
                  styles.tauntMenuBubble,
                  {
                    borderRadius: gameLayout.unit(6),
                    borderWidth: gameLayout.stroke(2),
                    height: gameLayout.unit(20),
                    width: gameLayout.unit(30),
                  },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[styles.tauntMenuDotsText, { fontSize: gameLayout.unit(17), lineHeight: gameLayout.unit(18) }]}
                >
                  …
                </Text>
              </View>
              <View
                style={[
                  styles.tauntMenuPointer,
                  {
                    borderBottomWidth: gameLayout.unit(6),
                    borderLeftWidth: gameLayout.unit(4),
                    borderRightWidth: gameLayout.unit(4),
                    left: gameLayout.unit(3),
                    top: 0,
                  },
                ]}
              />
            </Pressable>
          )}

          {isTauntPickerOpen && canTaunt && (
            <View style={styles.tauntPickerLayer} testID="taunt-picker">
              <Pressable
                accessibilityLabel="Close taunt picker"
                accessibilityRole="button"
                onPress={() => setIsTauntPickerOpen(false)}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[
                  styles.tauntPickerPanel,
                  {
                    borderRadius: gameLayout.unit(14),
                    borderWidth: gameLayout.stroke(3),
                    left: gameLayout.unit(6),
                    padding: gameLayout.unit(10),
                    right: gameLayout.unit(6),
                    top: gameLayout.unit(140),
                  },
                ]}
                testID="taunt-picker-panel"
              >
                <View
                  style={[
                    styles.tauntPickerPointerBorder,
                    {
                      borderBottomWidth: gameLayout.unit(16),
                      borderLeftWidth: gameLayout.unit(12),
                      borderRightWidth: gameLayout.unit(12),
                      left: gameLayout.unit(20),
                      top: gameLayout.unit(-17),
                    },
                  ]}
                  testID="taunt-picker-pointer"
                />
                <View
                  style={[
                    styles.tauntPickerPointer,
                    {
                      borderBottomWidth: gameLayout.unit(12),
                      borderLeftWidth: gameLayout.unit(9),
                      borderRightWidth: gameLayout.unit(9),
                      left: gameLayout.unit(23),
                      top: gameLayout.unit(-12),
                    },
                  ]}
                />
                <View style={styles.tauntPickerHeader}>
                  <View>
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[
                        styles.tauntPickerTitle,
                        { fontSize: gameLayout.unit(17), lineHeight: gameLayout.unit(20) },
                      ]}
                    >
                      {isPunchReplyOpportunity ? 'FIRE BACK' : 'SEND A MESSAGE'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel="Close taunt picker"
                    accessibilityRole="button"
                    onPress={() => setIsTauntPickerOpen(false)}
                    style={({ pressed }) => [
                      styles.tauntPickerClose,
                      {
                        borderRadius: gameLayout.unit(16),
                        height: gameLayout.unit(32),
                        width: gameLayout.unit(32),
                      },
                      pressed && styles.pressed,
                    ]}
                    testID="taunt-picker-close-button"
                  >
                    <CloseIcon color="#FFF3C2" size={gameLayout.unit(17)} />
                  </Pressable>
                </View>
                <View style={[styles.tauntOptions, { gap: gameLayout.unit(7), marginTop: gameLayout.unit(9) }]}>
                  {tauntHand.map((taunt) => (
                    <Pressable
                      accessibilityLabel={`Send taunt: ${taunt.text}`}
                      accessibilityRole="button"
                      disabled={isSendingTaunt}
                      key={taunt.id}
                      onPress={() => void handleSendTaunt(taunt.id)}
                      style={({ pressed }) => [
                        styles.tauntOption,
                        {
                          borderRadius: gameLayout.unit(8),
                          borderWidth: gameLayout.stroke(2),
                          minHeight: gameLayout.unit(42),
                          paddingHorizontal: gameLayout.unit(7),
                          paddingVertical: gameLayout.unit(5),
                        },
                        pressed && styles.tauntOptionPressed,
                      ]}
                      testID={`taunt-option-${taunt.id}`}
                    >
                      <Text
                        maxFontSizeMultiplier={1.15}
                        style={[
                          styles.tauntOptionText,
                          { fontSize: gameLayout.unit(11), lineHeight: gameLayout.unit(13) },
                        ]}
                      >
                        {taunt.text}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          )}

          {(visibleIncomingTaunts.length > 0 || showPunchReplyPrompt) && (
            <View
              pointerEvents="box-none"
              style={[
                styles.receivedTauntWrap,
                {
                  right: gameLayout.unit(12),
                  top: gameLayout.unit(140),
                  width: gameLayout.unit(235),
                },
              ]}
              testID="received-taunt"
            >
              <View
                style={[
                  styles.receivedTauntPointerBorder,
                  {
                    borderBottomWidth: gameLayout.unit(16),
                    borderLeftWidth: gameLayout.unit(12),
                    borderRightWidth: gameLayout.unit(12),
                    left: gameLayout.unit(74),
                    top: gameLayout.unit(-16),
                  },
                ]}
              />
              <View
                style={[
                  styles.receivedTauntPointer,
                  {
                    borderBottomWidth: gameLayout.unit(12),
                    borderLeftWidth: gameLayout.unit(9),
                    borderRightWidth: gameLayout.unit(9),
                    left: gameLayout.unit(77),
                    top: gameLayout.unit(-11),
                  },
                ]}
                testID="received-taunt-pointer"
              />
              {visibleIncomingTaunts.map((taunt, index) => (
                <View key={taunt.id} style={index > 0 && { marginTop: gameLayout.unit(8) }}>
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.receivedTauntName, { fontSize: gameLayout.unit(10) }]}
                  >
                    {opponentPlayer.name} {isAboutPunch(taunt) ? 'on that punch' : 'says'}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[
                      styles.receivedTauntText,
                      { fontSize: gameLayout.unit(17), lineHeight: gameLayout.unit(20) },
                    ]}
                  >
                    {getTauntText(taunt.tauntId)}
                  </Text>
                </View>
              ))}
              {visibleIncomingTaunts.length === 0 && (
                <>
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.receivedTauntName, { fontSize: gameLayout.unit(10) }]}
                  >
                    {opponentPlayer.name} punched your turn
                  </Text>
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[
                      styles.receivedTauntText,
                      { fontSize: gameLayout.unit(17), lineHeight: gameLayout.unit(20) },
                    ]}
                  >
                    You gonna take that?
                  </Text>
                </>
              )}
              {canReplyToPunch && (
                <Pressable
                  accessibilityHint="Opens a list of replies"
                  accessibilityRole="button"
                  onPress={openTauntPicker}
                  style={({ pressed }) => [
                    styles.receivedTauntReply,
                    {
                      borderRadius: gameLayout.unit(8),
                      borderWidth: gameLayout.stroke(2),
                      marginTop: gameLayout.unit(8),
                      minHeight: gameLayout.unit(34),
                    },
                    pressed && styles.pressed,
                  ]}
                  testID="received-taunt-reply"
                >
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.receivedTauntReplyText, { fontSize: gameLayout.unit(13) }]}
                  >
                    FIRE BACK
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityLabel={visibleIncomingTaunts.length > 0 ? 'Dismiss taunt' : 'Not now'}
                accessibilityRole="button"
                hitSlop={gameLayout.unit(8)}
                onPress={dismissTauntBubble}
                style={({ pressed }) => [
                  styles.receivedTauntClose,
                  {
                    height: gameLayout.unit(30),
                    right: gameLayout.unit(4),
                    top: gameLayout.unit(4),
                    width: gameLayout.unit(30),
                  },
                  pressed && styles.pressed,
                ]}
                testID="dismiss-taunt"
              >
                <CloseIcon color="#210505" size={gameLayout.unit(14)} />
              </Pressable>
            </View>
          )}

          <Animated.View
            {...hiddenBehindRecap}
            ref={rollZoneRef}
            style={[
              styles.rollZone,
              gameLayout.styles.rollZone,
              isTableFlipped && getTableFlipTrayStyle(tableFlipProgress, gameStageStyle.height),
            ]}
          >
            <View style={[styles.diceTray, { gap: diceTrayGap, height: diceSlotSize }]} testID="dice-tray">
              {game.dice.map((die, index) => {
                const isFlying = isRolling && rollingDieIndexes.includes(index);
                const showDie = activePlayerViewIndex === 0 && (game.rollNumber > 0 || isRolling);
                const showSlotDie = showDie && !isFlying;
                const showHeldDie = showDie && game.held[index];
                const showHeldStyle = showHeldDie && !isScoring;
                const dieDisabled = !showDie || isRolling || isScoring || !isMyRemoteTurn || isRemoteInteractionPending;

                return (
                  <View key={`die-${index}`} style={[styles.dieMotion, { height: diceSlotSize, width: diceSlotSize }]}>
                    {showHeldStyle && usesLegacyAndroidShadowFallback && (
                      <View pointerEvents="none" style={[styles.heldDieGlow, gameLayout.styles.heldDieGlow]} />
                    )}
                    <Pressable
                      accessibilityElementsHidden={!showDie}
                      accessibilityHint={
                        dieDisabled
                          ? undefined
                          : showHeldDie
                            ? 'Double tap to release this die'
                            : 'Double tap to hold this die'
                      }
                      accessibilityLabel={`Die ${index + 1}: ${die}, ${showHeldDie ? 'held' : 'not held'}`}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: dieDisabled, selected: showHeldDie }}
                      accessible={showDie}
                      disabled={dieDisabled}
                      importantForAccessibility={showDie ? 'yes' : 'no-hide-descendants'}
                      onPress={() => void handleToggleHold(index)}
                      ref={(node) => {
                        dieSlotRefs.current[index] = node;
                      }}
                      style={({ pressed }) => [
                        styles.dieSlot,
                        gameLayout.styles.dieSlot,
                        showHeldStyle && styles.heldDie,
                        pressed && styles.pressed,
                      ]}
                      testID={`die-slot-${index}`}
                    >
                      {showSlotDie && (
                        <DieFace face={die} style={[styles.dieImage, isScoring && styles.scoringSourceDieImage]} />
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>

            {isRolling && (
              <View pointerEvents="none" style={styles.rollingDiceOverlay}>
                {rollingDieIndexes.map((index) => (
                  <FlyingDie
                    animation={diceAnimations[index]}
                    finalFace={rollingFinalFaces?.[index] ?? null}
                    index={index}
                    key={`flying-die-${index}`}
                    launch={rollingLaunches[index] ?? defaultRollingLaunch}
                    startFace={rollingStartFaces[index]}
                  />
                ))}
              </View>
            )}

            <View style={[styles.controlsRow, gameLayout.styles.controlsRow]} testID="game-controls-row">
              <View style={[styles.rollButtonWrap, gameLayout.styles.rollButtonWrap]}>
                <Pressable
                  accessibilityLabel="Roll dice"
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canRoll }}
                  disabled={!canRoll}
                  onPress={handleRoll}
                  style={({ pressed }) => [
                    styles.rollButton,
                    gameLayout.styles.rollButton,
                    !canRoll && styles.disabledRollButton,
                    pressed && styles.pressed,
                  ]}
                  testID="roll-button"
                >
                  <View style={[styles.buttonGloss, gameLayout.styles.buttonGloss]} />
                  <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                  <Text
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    style={[styles.rollText, gameLayout.styles.rollText]}
                  >
                    ROLL
                  </Text>
                  <View style={[styles.rollsLeftBadge, gameLayout.styles.rollsLeftBadge]}>
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.rollsLeftNumber, gameLayout.styles.rollsLeftNumber]}
                      testID="rolls-left-count"
                    >
                      {standardRollsLeft}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.rollsLeftLabel, gameLayout.styles.rollsLeftLabel]}
                    >
                      LEFT
                    </Text>
                  </View>
                </Pressable>
              </View>

              <View style={[styles.tokenButtonWrap, gameLayout.styles.tokenButtonWrap]}>
                <Pressable
                  accessibilityLabel={`Sucker token menu, ${myTokenCount} tokens remaining`}
                  ref={tokenMenuButtonRef}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canOpenTokenMenu }}
                  disabled={!canOpenTokenMenu}
                  onPress={() => setIsTokenMenuOpen(true)}
                  style={({ pressed }) => [
                    styles.tokenButton,
                    gameLayout.styles.tokenButton,
                    !canOpenTokenMenu && styles.disabledButton,
                    pressed && styles.pressed,
                  ]}
                  testID="token-menu-button"
                >
                  <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                  <Image
                    source={suckerTokenImage}
                    style={[styles.tokenButtonImage, gameLayout.styles.tokenButtonImage]}
                  />
                  <View style={[styles.tokenCountBadge, gameLayout.styles.tokenCountBadge]}>
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.tokenCountText, gameLayout.styles.tokenCountText]}
                      testID="token-count"
                    >
                      {myTokenCount}
                    </Text>
                  </View>
                </Pressable>
              </View>

              <View style={[styles.playButtonWrap, gameLayout.styles.playButtonWrap]}>
                <Pressable
                  accessibilityLabel={
                    selectedCategory ? `Play ${categoryLabels[selectedCategory]} score` : 'Play selected score'
                  }
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canPlaySelected }}
                  disabled={!canPlaySelected}
                  onPress={handlePlayScore}
                  style={({ pressed }) => [
                    styles.playButton,
                    gameLayout.styles.playButton,
                    !canPlaySelected && styles.disabledButton,
                    pressed && styles.pressed,
                  ]}
                  testID="play-score-button"
                >
                  <View style={[styles.playGloss, gameLayout.styles.buttonGloss]} />
                  <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                  <Text
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    style={[styles.playText, gameLayout.styles.playText]}
                  >
                    PLAY
                  </Text>
                </Pressable>
              </View>
            </View>
          </Animated.View>
          {isTableFlipped && tableFlip?.gameId === game.id && tableFlip.status === 'flipping' && (
            <TableFlipDebris
              dice={game.dice}
              progress={tableFlipProgress}
              stageHeight={gameStageStyle.height}
              stageWidth={gameStageStyle.width}
              tokensLeft={rageQuitter?.suckerTokens ?? 0}
            />
          )}
          {showRageQuitDialog && (
            <RageQuitDialog
              isBusy={isRageQuitting}
              onCancel={() => {
                setIsRageQuitOpen(false);
                requestAnimationFrame(() => focusAccessibilityTarget(menuButtonRef.current));
              }}
              onFlip={() => void handleRageQuit()}
              onTap={() => playHaptic('rageTap')}
              reduceMotion={shouldReduceMotion}
            />
          )}
          {showRules && (
            <RulesDialog
              onClose={() => {
                setShowRules(false);
                requestAnimationFrame(() => focusAccessibilityTarget(menuButtonRef.current));
              }}
            />
          )}
          {isTokenMenuOpen && (
            <Modal
              accessibilityLabel="Sucker Tokens"
              animationType="none"
              navigationBarTranslucent
              onRequestClose={() => setIsTokenMenuOpen(false)}
              onShow={() => focusAccessibilityTarget(tokenMenuCloseRef.current)}
              presentationStyle="overFullScreen"
              statusBarTranslucent
              transparent
              visible
            >
              <SafeAreaView
                edges={['top', 'right', 'bottom', 'left']}
                style={[styles.tokenModalHost, needsScrollableStage && styles.statsModalScrollableHost]}
              >
                <View
                  style={[
                    gameStageStyle,
                    devViewportStageOffset,
                    { height: Math.min(gameStageStyle.height, availableStageViewportHeight) },
                  ]}
                >
                  <View
                    style={[styles.tokenMenuOverlay, gameLayout.styles.tokenMenuOverlay]}
                    testID="token-menu-overlay"
                  >
                    <Pressable
                      accessible={false}
                      tabIndex={-1}
                      onPress={() => setIsTokenMenuOpen(false)}
                      style={StyleSheet.absoluteFill}
                      testID="token-menu-backdrop"
                    />
                    <View
                      accessibilityViewIsModal
                      onAccessibilityEscape={() => setIsTokenMenuOpen(false)}
                      style={[styles.tokenMenuPanel, gameLayout.styles.tokenMenuPanel]}
                    >
                      <View style={[styles.tokenMenuHeader, gameLayout.styles.tokenMenuHeader]}>
                        <Image
                          source={suckerTokenImage}
                          style={[styles.tokenMenuIcon, gameLayout.styles.tokenMenuIcon]}
                        />
                        <View style={styles.tokenMenuHeaderText}>
                          <Text
                            maxFontSizeMultiplier={1.2}
                            style={[styles.tokenMenuTitle, gameLayout.styles.tokenMenuTitle]}
                          >
                            Sucker Tokens
                          </Text>
                          <Text
                            maxFontSizeMultiplier={1.2}
                            style={[styles.tokenMenuSubtitle, gameLayout.styles.tokenMenuSubtitle]}
                          >
                            {myTokenCount} available
                          </Text>
                        </View>
                        <Pressable
                          accessibilityLabel="Close Sucker token menu"
                          ref={tokenMenuCloseRef}
                          accessibilityRole="button"
                          hitSlop={gameLayout.unit(8)}
                          onPress={() => setIsTokenMenuOpen(false)}
                          style={[styles.tokenMenuClose, gameLayout.styles.tokenMenuClose]}
                          testID="token-menu-close-button"
                        >
                          <CloseIcon size={gameLayout.unit(18)} />
                        </Pressable>
                      </View>

                      <TokenMenuOption
                        cost={suckerTokenCosts.extraRoll}
                        description="Add one roll to the Roll button."
                        disabled={!canUseLocalExtraRoll && !canUseRemoteExtraRoll}
                        label="Extra Roll"
                        onPress={() => void handleUseExtraRoll()}
                        testID="token-option-extra-roll"
                      />
                      <TokenMenuOption
                        cost={suckerTokenCosts.mulligan}
                        description="Start over with 4 fresh rolls."
                        disabled={!canUseMulligan}
                        label="Mulligan"
                        onPress={() => void handleUseMulligan()}
                        testID="token-option-mulligan"
                      />
                      <TokenMenuOption
                        cost={0}
                        costLabel="+1"
                        description="Pick a score box to sacrifice for 0 and gain 1 token."
                        disabled={!canStartSuckerDeal}
                        label="Sucker Deal"
                        onPress={handleStartSuckerDeal}
                        testID="token-option-sucker-deal"
                      />
                      <TokenMenuOption
                        cost={suckerPunchCost}
                        description={
                          suckerPunchKind === 'counter'
                            ? 'They missed. Punch them back! Try to force a replay.'
                            : suckerPunchKind === 'revenge'
                              ? 'They got you. Punch them back! Try to force a replay.'
                              : 'Knock their score out! Try to force a replay.'
                        }
                        disabled={!canUseLocalSuckerPunch && !canUseRemoteSuckerPunch}
                        label={
                          suckerPunchKind === 'counter'
                            ? 'Counterpunch'
                            : suckerPunchKind === 'revenge'
                              ? 'Revenge Punch'
                              : 'Sucker Punch'
                        }
                        onPress={() => void handleUseSuckerPunch()}
                        testID="token-option-sucker-punch"
                      />
                    </View>
                  </View>
                </View>
              </SafeAreaView>
            </Modal>
          )}
          {suckerPunchDialog && (
            <SuckerPunchChanceDialog
              face={suckerPunchChanceFace}
              kind={suckerPunchDialog.kind}
              onDismissResult={handleDismissSuckerPunchResult}
              onRoll={() => void handleRollSuckerPunchChance()}
              onThrowPunch={() => void handleThrowSuckerPunch()}
              outcome={suckerPunchDialog.outcome}
              phase={suckerPunchDialog.phase}
              rollProgress={suckerPunchDieAnimation}
            />
          )}
          {opponentTurnReveal && (
            <View
              pointerEvents="none"
              style={[styles.opponentTurnRevealOverlay, { top: opponentTurnReveal.top }]}
              testID="opponent-turn-reveal"
            >
              <View style={[styles.opponentTurnRevealPanel, gameLayout.styles.opponentTurnRevealPanel]}>
                {opponentTurnReveal.dice.length > 0 && (
                  <View
                    style={[styles.opponentTurnRevealDiceRow, { gap: opponentTurnReveal.gap }]}
                    testID="opponent-turn-reveal-dice"
                  >
                    {opponentTurnReveal.dice.map((face, index) => {
                      const opacity = opponentTurnReveal.progress.interpolate({
                        inputRange: [0, Math.min(0.76, 0.16 + index * 0.08), 1],
                        outputRange: [0, 0, 1],
                      });
                      const translateY = opponentTurnReveal.progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [gameLayout.unit(-26 - index * 2), 0],
                      });
                      const scale = opponentTurnReveal.progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.74, 1],
                      });
                      const rotate = opponentTurnReveal.progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [index % 2 === 0 ? '-16deg' : '16deg', '0deg'],
                      });

                      return (
                        <Animated.View
                          key={`${opponentTurnReveal.id}-reveal-${index}`}
                          style={[
                            styles.opponentTurnRevealDie,
                            {
                              height: opponentTurnReveal.dieSize,
                              opacity,
                              transform: [{ translateY }, { rotate }, { scale }],
                              width: opponentTurnReveal.dieSize,
                            },
                          ]}
                        >
                          <DieFace face={face} style={styles.opponentTurnRevealDieImage} />
                        </Animated.View>
                      );
                    })}
                  </View>
                )}
                <Animated.View
                  style={[
                    styles.opponentTurnRevealMessage,
                    gameLayout.styles.opponentTurnRevealMessage,
                    {
                      opacity: opponentTurnReveal.progress.interpolate({
                        inputRange: [0, 0.58, 1],
                        outputRange: [0, 0, 1],
                      }),
                      transform: [
                        {
                          translateY: opponentTurnReveal.progress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [gameLayout.unit(8), 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Text
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                    numberOfLines={1}
                    style={[styles.opponentTurnRevealText, gameLayout.styles.opponentTurnRevealText]}
                  >
                    {opponentTurnReveal.playerName} played{' '}
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[
                        styles.opponentTurnRevealTextHighlight,
                        gameLayout.styles.opponentTurnRevealTextHighlight,
                      ]}
                    >
                      {opponentTurnReveal.score}
                    </Text>{' '}
                    on{' '}
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[
                        styles.opponentTurnRevealTextHighlight,
                        gameLayout.styles.opponentTurnRevealTextHighlight,
                      ]}
                    >
                      {opponentTurnReveal.categoryLabel}
                    </Text>
                  </Text>
                  {opponentTurnReveal.spendText ? (
                    <View style={[styles.opponentTurnRevealSpendRow, gameLayout.styles.opponentTurnRevealSpendRow]}>
                      <Image
                        source={suckerTokenImage}
                        style={[styles.opponentTurnRevealSpendToken, gameLayout.styles.opponentTurnRevealSpendToken]}
                      />
                      {/* Web can't shrink text to fit, so long lines wrap. */}
                      <Text
                        adjustsFontSizeToFit
                        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                        numberOfLines={2}
                        style={[styles.opponentTurnRevealSpend, gameLayout.styles.opponentTurnRevealSpend]}
                        testID="opponent-turn-reveal-spend"
                      >
                        {opponentTurnReveal.spendText}
                      </Text>
                    </View>
                  ) : null}
                </Animated.View>
              </View>
            </View>
          )}
          {scoreFlyDice.length > 0 && (
            <View pointerEvents="none" style={styles.scoreDiceOverlay} testID="score-dice-overlay">
              {scoreFlyDice.map((die, index) => {
                const translateX = die.progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, die.toX - die.fromX],
                });
                const translateY = die.progress.interpolate({
                  inputRange: [0, 0.24, 0.72, 1],
                  outputRange: [
                    0,
                    gameLayout.unit(-30 - index * 2),
                    die.toY - die.fromY - gameLayout.unit(16),
                    die.toY - die.fromY,
                  ],
                });
                const scale = die.progress.interpolate({
                  inputRange: [0, 0.2, 0.78, 1],
                  outputRange: [1, 1.16, 0.78, 0.34],
                });
                const opacity = die.progress.interpolate({
                  inputRange: [0, 0.72, 1],
                  outputRange: [1, 1, 0],
                });
                const rotate = die.progress.interpolate({
                  inputRange: [0, 0.35, 0.72, 1],
                  outputRange: [
                    '0deg',
                    index % 2 === 0 ? '18deg' : '-18deg',
                    index % 2 === 0 ? '-10deg' : '10deg',
                    '0deg',
                  ],
                });

                return (
                  <Animated.View
                    key={die.id}
                    style={[
                      styles.scoreFlyingDie,
                      {
                        height: die.size,
                        left: die.fromX,
                        opacity,
                        top: die.fromY,
                        transform: [{ translateX }, { translateY }, { rotate }, { scale }],
                        width: die.size,
                      },
                    ]}
                  >
                    <DieFace face={die.face} style={styles.scoreFlyingDieImage} />
                  </Animated.View>
                );
              })}
            </View>
          )}
          {scoreFlyNumber && (
            <View pointerEvents="none" style={styles.scoreNumberOverlay}>
              {(() => {
                const translateX = scoreFlyNumber.progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, scoreFlyNumber.toX - scoreFlyNumber.fromX],
                });
                const translateY = scoreFlyNumber.progress.interpolate({
                  inputRange: [0, 0.24, 1],
                  outputRange: [0, gameLayout.unit(-18), scoreFlyNumber.toY - scoreFlyNumber.fromY],
                });
                const scale = scoreFlyNumber.progress.interpolate({
                  inputRange: [0, 0.25, 1],
                  outputRange: [1.8, 2.05, 0.82],
                });
                const opacity = scoreFlyNumber.progress.interpolate({
                  inputRange: [0, 0.82, 1],
                  outputRange: [1, 1, 0.1],
                });

                return (
                  <Animated.View
                    style={[
                      styles.scoreFlyingNumber,
                      gameLayout.styles.scoreFlyingNumber,
                      {
                        left: scoreFlyNumber.fromX,
                        opacity,
                        top: scoreFlyNumber.fromY,
                        transform: [{ translateX }, { translateY }, { scale }],
                      },
                    ]}
                  >
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.scoreFlyingNumberText, gameLayout.styles.scoreFlyingNumberText]}
                    >
                      {scoreFlyNumber.value}
                    </Text>
                  </Animated.View>
                );
              })()}
            </View>
          )}
          {showSuckerPunchNotice && (
            <View
              pointerEvents="none"
              style={[styles.suckerPunchNoticeOverlay, gameLayout.styles.suckerPunchNoticeOverlay]}
              testID="sucker-punch-notice"
            >
              <SuckerPunchResultCard recipient />
            </View>
          )}
          {suckerBlockedNotice && (
            <View
              pointerEvents="none"
              style={[styles.suckerPunchNoticeOverlay, gameLayout.styles.suckerPunchNoticeOverlay]}
              testID="sucker-punch-blocked-notice"
            >
              <View style={[styles.suckerPunchChancePanel, gameLayout.styles.suckerPunchChancePanel]}>
                <Text
                  maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                  style={[styles.suckerPunchChanceTitle, gameLayout.styles.suckerPunchChanceTitle]}
                >
                  You blocked their punch!
                </Text>
                <View style={[styles.suckerPunchResultImageShell, gameLayout.styles.suckerPunchResultImageShell]}>
                  <SuckerPunchResultImage landed={false} recipient testID="sucker-punch-recipient-result-image" />
                </View>
              </View>
            </View>
          )}
          {suckerRollNoticeTitle && (
            <View
              pointerEvents="none"
              style={[styles.suckerPunchNoticeOverlay, gameLayout.styles.suckerPunchNoticeOverlay]}
              testID="sucker-roll-notice"
            >
              <SuckerRollNotice title={suckerRollNoticeTitle} />
            </View>
          )}
          {remoteError && (
            <View
              pointerEvents="box-none"
              style={[styles.remoteErrorNoticeOverlay, gameLayout.styles.remoteErrorNoticeOverlay]}
            >
              <Text
                maxFontSizeMultiplier={1.2}
                pointerEvents="none"
                style={[styles.remoteErrorNoticeText, gameLayout.styles.remoteErrorNoticeText]}
              >
                {remoteError}
              </Text>
              {onRetryRemoteLoad && (
                <Pressable
                  accessibilityLabel="Retry loading game"
                  accessibilityRole="button"
                  hitSlop={gameLayout.unit(8)}
                  onPress={onRetryRemoteLoad}
                  style={({ pressed }) => [
                    styles.remoteErrorRetryButton,
                    gameLayout.styles.remoteErrorRetryButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.remoteErrorRetryText, gameLayout.styles.remoteErrorRetryText]}
                  >
                    Retry
                  </Text>
                </Pressable>
              )}
            </View>
          )}
          {nextTurnsVisible && (
            <View style={[styles.nextTurnsOverlay, gameLayout.styles.nextTurnsOverlay]} testID="next-turns-dialog">
              <View style={[styles.nextTurnsPanel, gameLayout.styles.nextTurnsPanel]}>
                <Pressable
                  accessibilityLabel="Close next turns"
                  accessibilityRole="button"
                  hitSlop={gameLayout.unit(8)}
                  onPress={onDismissNextTurns}
                  style={({ pressed }) => [
                    styles.nextTurnsCloseButton,
                    gameLayout.styles.nextTurnsCloseButton,
                    pressed && styles.pressed,
                  ]}
                  testID="next-turns-close-button"
                >
                  <CloseIcon size={gameLayout.unit(18)} />
                </Pressable>
                <Text maxFontSizeMultiplier={1.2} style={[styles.nextTurnsEyebrow, gameLayout.styles.nextTurnsEyebrow]}>
                  {nextTurnsEyebrow}
                </Text>
                <Text maxFontSizeMultiplier={1.2} style={[styles.nextTurnsTitle, gameLayout.styles.nextTurnsTitle]}>
                  {nextTurnsTitle}
                </Text>
                {nextTurnGames && nextTurnGames.length > 0 ? (
                  <ScrollView
                    contentContainerStyle={[styles.nextTurnsListContent, gameLayout.styles.nextTurnsListContent]}
                    showsVerticalScrollIndicator={false}
                    style={[styles.nextTurnsList, gameLayout.styles.nextTurnsList]}
                  >
                    {nextTurnGames.map((nextTurnGame) => (
                      <NextTurnGameButton
                        avatarUrls={playerAvatars}
                        game={nextTurnGame}
                        key={nextTurnGame.id}
                        onPress={() => handleOpenNextTurnGame(nextTurnGame.id)}
                        profileId={myProfileId ?? homePlayer.id}
                      />
                    ))}
                  </ScrollView>
                ) : (
                  <View style={[styles.nextTurnsEmpty, gameLayout.styles.nextTurnsEmpty]}>
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[styles.nextTurnsEmptyText, gameLayout.styles.nextTurnsEmptyText]}
                    >
                      No other turns right now.
                    </Text>
                  </View>
                )}
                <Pressable
                  accessibilityLabel="Return to game lobby"
                  accessibilityRole="button"
                  onPress={handleNextTurnsLobby}
                  style={({ pressed }) => [
                    styles.nextTurnsLobbyButton,
                    gameLayout.styles.nextTurnsLobbyButton,
                    pressed && styles.pressed,
                  ]}
                  testID="next-turns-lobby-button"
                >
                  <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.nextTurnsLobbyText, gameLayout.styles.nextTurnsLobbyText]}
                  >
                    Game Lobby
                  </Text>
                </Pressable>
              </View>
            </View>
          )}
          {gameOverVisible && (
            <View style={[styles.gameOverOverlay, gameLayout.styles.gameOverOverlay]} testID="game-over-overlay">
              <View
                style={[styles.gameOverPanel, gameLayout.styles.gameOverPanel]}
                testID="game-over-panel"
                {...hiddenBehindRecap}
              >
                <Pressable
                  accessibilityLabel="Close game and return to games list"
                  accessibilityRole="button"
                  hitSlop={gameLayout.unit(8)}
                  onPress={handleCloseGameOver}
                  style={({ pressed }) => [
                    styles.gameOverCloseButton,
                    gameLayout.styles.gameOverCloseButton,
                    pressed && styles.pressed,
                  ]}
                  testID="game-over-close-button"
                >
                  <CloseIcon color="#FFD329" size={gameLayout.unit(22)} />
                </Pressable>
                {!didIRageQuit && (
                  <Text maxFontSizeMultiplier={1.2} style={[styles.gameOverEyebrow, gameLayout.styles.gameOverEyebrow]}>
                    {rageQuit ? 'Rage Quit' : timedOut ? 'Forfeit' : 'Game Over'}
                  </Text>
                )}
                <Text
                  adjustsFontSizeToFit
                  ellipsizeMode="tail"
                  maxFontSizeMultiplier={1.2}
                  minimumFontScale={0.7}
                  numberOfLines={1}
                  style={[
                    styles.gameOverTitle,
                    gameLayout.styles.gameOverTitle,
                    // Leave room for the close button beside the longer rage-quit titles.
                    rageQuit && { fontSize: gameLayout.unit(25), lineHeight: gameLayout.unit(30) },
                  ]}
                  testID="game-over-title"
                >
                  {gameOverTitle}
                </Text>
                {rageQuit && (
                  <View style={[styles.rageQuitSummary, { gap: gameLayout.unit(8) }]} testID="rage-quit-summary">
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[
                        styles.rageQuitDetail,
                        { fontSize: gameLayout.unit(13), lineHeight: gameLayout.unit(18) },
                      ]}
                    >
                      {didIRageQuit
                        ? `${rageQuitWinnerName} wins. Everyone sees your 🧂 for 24 hours.`
                        : `${rageQuitterName} flipped the table. You win.`}
                    </Text>
                    {rageQuit.replyId ? (
                      <View
                        style={[
                          styles.rageQuitQuote,
                          { borderRadius: gameLayout.unit(9), padding: gameLayout.unit(8) },
                        ]}
                        testID="rage-quit-reply"
                      >
                        <Text
                          maxFontSizeMultiplier={1.2}
                          style={[styles.rageQuitQuoteText, { fontSize: gameLayout.unit(16) }]}
                        >
                          “{getRageQuitReplyText(rageQuit.replyId)}”
                        </Text>
                        <Text
                          maxFontSizeMultiplier={1.2}
                          style={[styles.rageQuitQuoteBy, { fontSize: gameLayout.unit(11) }]}
                        >
                          — {rageQuitWinnerName}
                        </Text>
                      </View>
                    ) : (
                      !didIRageQuit && (
                        <RageQuitReplies
                          game={game}
                          isSending={isSendingRageReply}
                          key={game.id}
                          onSend={(replyId) => void handleRageQuitReply(replyId)}
                          unit={gameLayout.unit}
                        />
                      )
                    )}
                  </View>
                )}
                {timedOut && (
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={[styles.rageQuitDetail, { fontSize: gameLayout.unit(13), lineHeight: gameLayout.unit(18) }]}
                    testID="timeout-summary"
                  >
                    {didITimeOut
                      ? `You ran out of time. ${opponentPlayer.name} wins.`
                      : `${opponentPlayer.name} ran out of time. You win.`}
                  </Text>
                )}
                <View style={[styles.gameOverScores, gameLayout.styles.gameOverScores]}>
                  <View
                    style={[
                      styles.gameOverScoreBox,
                      gameLayout.styles.gameOverScoreBox,
                      showRecap && winnerId === homePlayer.id && styles.gameOverScoreBoxWinner,
                    ]}
                    testID="game-over-home-score"
                  >
                    <Text
                      adjustsFontSizeToFit
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.2}
                      minimumFontScale={0.7}
                      numberOfLines={1}
                      style={[styles.gameOverScoreName, gameLayout.styles.gameOverScoreName]}
                      testID="game-over-home-name"
                    >
                      {homePlayer.name}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.gameOverScoreValue, gameLayout.styles.gameOverScoreValue]}
                    >
                      {homeScore}
                    </Text>
                    {showRecap && (
                      <RatingChange
                        result={currentRecap ? (currentRecap.results[homePlayer.id] ?? null) : undefined}
                        unit={gameLayout.unit}
                      />
                    )}
                  </View>
                  <View
                    style={[
                      styles.gameOverScoreBox,
                      gameLayout.styles.gameOverScoreBox,
                      showRecap && winnerId === opponentPlayer.id && styles.gameOverScoreBoxWinner,
                    ]}
                    testID="game-over-opponent-score"
                  >
                    <Text
                      adjustsFontSizeToFit
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.2}
                      minimumFontScale={0.7}
                      numberOfLines={1}
                      style={[styles.gameOverScoreName, gameLayout.styles.gameOverScoreName]}
                      testID="game-over-opponent-name"
                    >
                      {opponentPlayer.name}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
                      style={[styles.gameOverScoreValue, gameLayout.styles.gameOverScoreValue]}
                    >
                      {opponentScore}
                    </Text>
                    {showRecap && (
                      <RatingChange
                        result={currentRecap ? (currentRecap.results[opponentPlayer.id] ?? null) : undefined}
                        unit={gameLayout.unit}
                      />
                    )}
                  </View>
                </View>
                {showRecap && (
                  <>
                    <GameOverHighlights
                      home={homePlayer}
                      maxShown={3}
                      onOpenRecap={() => openRecapPage('feats')}
                      onRetry={retryRecap}
                      opponent={opponentPlayer}
                      recap={currentRecap}
                      recapFailed={recapFailed}
                      unit={gameLayout.unit}
                    />
                    <LastWord
                      buttonRef={partingShotButtonRef}
                      canSend={canSayLastWord}
                      home={homePlayer}
                      onOpenSheet={openPartingShotSheet}
                      opponentName={opponentPlayer.name}
                      pending={!isRemoteGameFinished}
                      sectionRef={lastWordsRef}
                      shots={game.partingShots ?? []}
                      unit={gameLayout.unit}
                    />
                  </>
                )}
                <View style={[styles.gameOverActions, gameLayout.styles.gameOverActions]}>
                  <Pressable
                    accessibilityLabel={
                      rematchLockSeconds > 0
                        ? `Rematch available in ${rematchLockSeconds} seconds`
                        : didIRageQuit
                          ? 'Quit quitting. Starts a rematch.'
                          : 'Start a rematch'
                    }
                    accessibilityRole="button"
                    disabled={rematchLockSeconds > 0}
                    onPress={() => void handleRematch()}
                    style={({ pressed }) => [
                      styles.gameOverPrimaryButton,
                      gameLayout.styles.gameOverPrimaryButton,
                      rematchLockSeconds > 0 && styles.disabledButton,
                      pressed && styles.pressed,
                    ]}
                    testID="game-over-rematch-button"
                  >
                    <View style={[styles.buttonGloss, gameLayout.styles.buttonGloss]} />
                    <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                    <Text
                      adjustsFontSizeToFit
                      maxFontSizeMultiplier={1.2}
                      minimumFontScale={0.7}
                      numberOfLines={1}
                      style={[styles.gameOverPrimaryText, gameLayout.styles.gameOverPrimaryText]}
                    >
                      {rematchLockSeconds > 0
                        ? `Breathe… ${rematchLockSeconds}`
                        : didIRageQuit
                          ? 'Quit quitting'
                          : 'Rematch'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={showRecap ? 'Open the game recap' : 'View game stats'}
                    accessibilityRole="button"
                    onPress={() => (showRecap ? openRecapPage('scorecard') : handleOpenStats('gameOver'))}
                    ref={showRecap ? gameOverRecapButtonRef : gameOverStatsButtonRef}
                    style={({ pressed }) => [
                      styles.gameOverSecondaryButton,
                      gameLayout.styles.gameOverSecondaryButton,
                      pressed && styles.pressed,
                    ]}
                    testID={showRecap ? 'game-over-recap-button' : 'game-over-stats-button'}
                  >
                    <View style={[styles.buttonInnerShade, gameLayout.styles.buttonInnerShade]} />
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[styles.gameOverSecondaryText, gameLayout.styles.gameOverSecondaryText]}
                    >
                      {showRecap ? 'Recap' : 'Stats'}
                    </Text>
                  </Pressable>
                </View>
              </View>
              {showRecap && recapPageGameId === game.id && (
                <GameOverRecap
                  canDismiss={!showStatsPage}
                  failed={recapFailed}
                  game={game}
                  headToHeadRef={gameOverStatsButtonRef}
                  initialTab={recapPageInitialTab}
                  onBack={closeRecapPage}
                  onOpenHeadToHead={() => handleOpenStats('gameOver')}
                  onOpenPlayer={(player) =>
                    handleOpenPlayerStats(player.id === homePlayer.id ? 'me' : 'opponent', 'recapPlayer')
                  }
                  onRetry={retryRecap}
                  playerRef={(playerId, node) => {
                    recapPlayerButtonRefs.current[playerId] = node;
                  }}
                  recap={currentRecap}
                  viewerId={homePlayer.id}
                />
              )}
              {showRecap && canSayLastWord && partingShotSheetGameId === game.id && (
                <PartingShotSheet
                  home={homePlayer}
                  failed={partingShotFailed}
                  isQueued={isPartingShotQueued}
                  isSending={isSendingPartingShot}
                  key={`${game.id}:${partingShotDeal.isAnswer}`}
                  onClose={() => closePartingShotSheet()}
                  onSend={(lineId) => void handlePartingShot(lineId)}
                  opponentName={opponentPlayer.name}
                  lines={partingShotDeal.hand}
                  result={gameOverTitle}
                  shots={game.partingShots ?? []}
                  unit={gameLayout.unit}
                />
              )}
            </View>
          )}
          {showStatsPage && (
            <Modal
              accessibilityLabel={playerStatsTarget ? 'Player stats' : 'Game stats'}
              animationType="none"
              navigationBarTranslucent
              onRequestClose={() => {
                const nestedBackHandler = statsNestedBackHandler.current;
                if (nestedBackHandler) nestedBackHandler();
                else handleCloseStats();
              }}
              presentationStyle="overFullScreen"
              statusBarTranslucent
              transparent
              visible
            >
              <SafeAreaView
                edges={['top', 'right', 'bottom', 'left']}
                style={[styles.statsModalHost, needsScrollableStage && styles.statsModalScrollableHost]}
                testID="stats-modal-safe-area"
              >
                <View
                  style={[styles.statsModalStage, gameStageStyle, devViewportStageOffset]}
                  testID="stats-modal-stage"
                >
                  <StatsPage
                    currentOpponentAvatarUrl={isRemoteGame ? playerAvatars[opponentPlayer.id] : null}
                    currentOpponentName={opponentPlayer.name}
                    currentOpponentProfileId={isRemoteGame ? opponentPlayer.id : undefined}
                    currentPlayerAvatarUrl={isRemoteGame ? playerAvatars[homePlayer.id] : localPlayerAvatarUrl}
                    currentPlayerName={homePlayer.name}
                    currentPlayerOverallStats={isRemoteGame ? (headToHeadStats?.mineOverall ?? null) : null}
                    currentPlayerProfileId={isRemoteGame ? homePlayer.id : undefined}
                    currentScore={totalScore(homePlayer.scorecard)}
                    nestedBackHandlerRef={statsNestedBackHandler}
                    onClose={handleCloseStats}
                    onOpenLeaderboard={isRemoteGame ? onOpenLeaderboard : undefined}
                    onStartGameAgainst={
                      onStartGameAgainst
                        ? async (profileId) => {
                            await onStartGameAgainst(profileId);
                            setShowStatsPage(false);
                            setPlayerStatsTarget(null);
                          }
                        : undefined
                    }
                    opponentOverallStats={isRemoteGame ? (headToHeadStats?.opponentOverall ?? null) : null}
                    opponentScore={totalScore(opponentPlayer.scorecard)}
                    opponentStats={isRemoteGame ? (headToHeadStats?.opponent ?? null) : null}
                    playerStatsTarget={playerStatsTarget}
                    stats={isRemoteGame ? (headToHeadStats?.mine ?? null) : computerStats}
                    statsKind={isRemoteGame ? 'headToHead' : 'computer'}
                  />
                </View>
              </SafeAreaView>
            </Modal>
          )}
        </View>
      </GameLayoutContext.Provider>
    );
  }

  const availableStageViewportWidth =
    effectiveWindowWidth - effectiveSafeAreaInsets.left - effectiveSafeAreaInsets.right;
  const availableStageViewportHeight =
    effectiveWindowHeight - effectiveSafeAreaInsets.top - effectiveSafeAreaInsets.bottom;
  const needsScrollableStage =
    Platform.OS === 'web' &&
    !devViewportPreset &&
    (gameStageStyle.width > availableStageViewportWidth || gameStageStyle.height > availableStageViewportHeight);

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={[styles.safeArea, stableScreenHostStyle]}>
      <StatusBar style="light" />
      {showDevViewportControls && (
        <DevViewportPresetControls
          activePresetKey={devViewportPresetKey}
          onSelect={(key) => {
            setDevViewportPresetKey(key);
            replaceWebDevViewportPreset(key);
          }}
        />
      )}
      {needsScrollableStage ? (
        <View style={styles.gameStageScroll} testID="game-stage-scroll">
          <View
            style={[
              styles.gameStageScrollContent,
              { minHeight: gameStageStyle.height, minWidth: gameStageStyle.width },
            ]}
          >
            {renderGameScreen()}
          </View>
        </View>
      ) : (
        renderGameScreen()
      )}
    </SafeAreaView>
  );
}

type PlayerView = ReturnType<typeof createGame>['players'][number];

function NextTurnGameButton({
  avatarUrls,
  game,
  onPress,
  profileId,
}: {
  avatarUrls: Readonly<Record<string, string | null>>;
  game: RemoteGameRow;
  onPress: () => void;
  profileId: string;
}) {
  const layout = useGameLayout();
  const opponent = game.state.players.find((player) => player.id !== profileId);
  const me = game.state.players.find((player) => player.id === profileId);
  const opponentName = opponent?.name ?? 'Opponent';
  const myScore = me ? totalScore(me.scorecard) : 0;
  const opponentScore = opponent ? totalScore(opponent.scorecard) : 0;

  return (
    <Pressable
      accessibilityLabel={`Play ${opponentName}. Score ${myScore} to ${opponentScore}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.nextTurnGameButton, layout.styles.nextTurnGameButton, pressed && styles.pressed]}
      testID={`next-turn-game-${game.id}`}
    >
      <PlayerAvatar
        avatarUrl={opponent ? avatarUrls[opponent.id] : null}
        decorative
        initialStyle={[styles.nextTurnAvatarText, layout.styles.nextTurnAvatarText]}
        name={opponentName}
        size={layout.unit(38)}
        style={[styles.nextTurnAvatar, layout.styles.nextTurnAvatar]}
        testID={`next-turn-avatar-${game.id}`}
      />
      <View style={styles.nextTurnGameText}>
        <Text
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={[styles.nextTurnOpponent, layout.styles.nextTurnOpponent]}
        >
          {opponentName}
        </Text>
        <Text maxFontSizeMultiplier={1.2} style={[styles.nextTurnStatus, layout.styles.nextTurnStatus]}>
          Your turn
        </Text>
      </View>
      <View style={[styles.nextTurnScorePill, layout.styles.nextTurnScorePill]}>
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.nextTurnScoreText, layout.styles.nextTurnScoreText]}
        >
          {myScore}
        </Text>
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.nextTurnScoreDivider, layout.styles.nextTurnScoreDivider]}
        >
          -
        </Text>
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.nextTurnScoreText, layout.styles.nextTurnScoreText]}
        >
          {opponentScore}
        </Text>
      </View>
    </Pressable>
  );
}

function didAwardUpperBonusForPlayer(beforeGame: GameState, afterGame: GameState, playerId: string) {
  const beforePlayer = beforeGame.players.find((player) => player.id === playerId);
  const afterPlayer = afterGame.players.find((player) => player.id === playerId);

  if (!beforePlayer || !afterPlayer) {
    return false;
  }

  return (
    upperSectionBaseScore(beforePlayer.scorecard) < upperBonusTarget &&
    upperSectionBaseScore(afterPlayer.scorecard) >= upperBonusTarget
  );
}

function BonusValueText({
  awarded,
  faceColor,
  rotate,
  scale,
}: {
  awarded: boolean;
  faceColor: Animated.AnimatedInterpolation<string | number>;
  rotate: Animated.AnimatedInterpolation<string | number>;
  scale: Animated.AnimatedInterpolation<number>;
}) {
  const layout = useGameLayout();
  const outlineColor = awarded ? awardedBonusOutlineColor : bonusOutlineColor;

  return (
    <Animated.View
      style={[styles.bonusValueWrap, layout.styles.bonusValueWrap, { transform: [{ scale }, { rotate }] }]}
    >
      {bonusOutlineOffsets.map((offset, index) => (
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          key={`${offset.x}:${offset.y}:${index}`}
          numberOfLines={1}
          style={[
            styles.bonusBig,
            layout.styles.bonusBig,
            styles.bonusBigOutline,
            { color: outlineColor, left: layout.unit(offset.x), top: layout.unit(offset.y) },
          ]}
        >
          +35
        </Text>
      ))}
      <Animated.Text
        adjustsFontSizeToFit
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        numberOfLines={1}
        style={[styles.bonusBig, layout.styles.bonusBig, styles.bonusBigFace, { color: faceColor }]}
        testID="section-bonus-reward"
      >
        +35
      </Animated.Text>
    </Animated.View>
  );
}

function TokenMenuOption({
  cost,
  costLabel,
  description,
  disabled = false,
  label,
  onPress,
  testID,
}: {
  cost: number;
  costLabel?: string;
  description: string;
  disabled?: boolean;
  label: string;
  onPress?: () => void;
  testID?: string;
}) {
  const layout = useGameLayout();
  return (
    <Pressable
      accessibilityLabel={`${label}, ${costLabel ?? cost} tokens. ${description}`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tokenOption,
        layout.styles.tokenOption,
        disabled && styles.disabledTokenOption,
        pressed && styles.pressed,
      ]}
      testID={testID}
    >
      <View style={[styles.tokenOptionCost, layout.styles.tokenOptionCost]}>
        <Image source={suckerTokenImage} style={[styles.tokenOptionCostIcon, layout.styles.tokenOptionCostIcon]} />
        <View style={[styles.tokenOptionCostBadge, layout.styles.tokenOptionCostBadge]}>
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.tokenOptionCostText, layout.styles.tokenOptionCostText]}
          >
            {costLabel ?? cost}
          </Text>
        </View>
      </View>
      <View style={styles.tokenOptionBody}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={[styles.tokenOptionTitle, layout.styles.tokenOptionTitle, disabled && styles.disabledTokenOptionText]}
        >
          {label}
        </Text>
        <Text
          maxFontSizeMultiplier={1.2}
          style={[
            styles.tokenOptionDescription,
            layout.styles.tokenOptionDescription,
            disabled && styles.disabledTokenOptionText,
          ]}
        >
          {description}
        </Text>
      </View>
    </Pressable>
  );
}

function SuckerPunchChanceDialog({
  face,
  kind,
  onDismissResult,
  onRoll,
  onThrowPunch,
  outcome,
  phase,
  rollProgress,
}: {
  face: DieValue;
  kind: SuckerPunchDialogState['kind'];
  onDismissResult: () => void;
  onRoll: () => void;
  onThrowPunch: () => void;
  outcome?: SuckerPunchOutcome;
  phase: SuckerPunchDialogState['phase'];
  rollProgress: Animated.Value;
}) {
  const layout = useGameLayout();
  const isResult = phase === 'result';
  const didLand = Boolean(outcome?.landed);
  const didBlock = isResult && !didLand;
  const isRolled = phase === 'rolled';
  const isRollingChance = phase === 'rolling';
  const isThrowing = phase === 'throwing';
  const chancePercent = suckerPunchChanceByDie[face];
  const title = isResult
    ? outcome?.landed
      ? 'Your punch landed!'
      : 'They blocked your punch!'
    : isRolled
      ? `Rolled ${face}`
      : isThrowing
        ? 'Throwing Punch'
        : kind === 'counter'
          ? 'Counterpunch'
          : kind === 'revenge'
            ? 'Revenge Punch'
            : 'Sucker Punch';
  const buttonLabel =
    phase === 'rolling'
      ? 'ROLLING'
      : isRolled
        ? 'THROW PUNCH'
        : isThrowing
          ? 'THROWING'
          : isResult
            ? 'CONTINUE'
            : 'ROLL';
  const flyY = rollProgress.interpolate({
    inputRange: [0, 0.2, 0.45, 0.72, 0.9, 1],
    outputRange: [22, 12, -24, -12, -3, 0].map(layout.unit),
  });
  const flyX = rollProgress.interpolate({
    inputRange: [0, 0.22, 0.5, 0.74, 0.9, 1],
    outputRange: [-30, -18, 24, -10, -3, 0].map(layout.unit),
  });
  const flyScale = rollProgress.interpolate({
    inputRange: [0, 0.25, 0.55, 0.76, 0.9, 1],
    outputRange: [0.86, 1.12, 1.2, 1.02, 0.9, 1],
  });
  const flyRotate = rollProgress.interpolate({
    inputRange: [0, 0.2, 0.4, 0.62, 0.84, 1],
    outputRange: ['-28deg', '110deg', '-79deg', '51deg', '-15deg', '0deg'],
  });

  return (
    <View
      style={[styles.suckerPunchChanceOverlay, layout.styles.suckerPunchChanceOverlay]}
      testID="sucker-punch-chance-dialog"
    >
      <View
        style={[styles.suckerPunchChancePanel, layout.styles.suckerPunchChancePanel]}
        testID="sucker-punch-chance-panel"
      >
        <Text
          adjustsFontSizeToFit
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          numberOfLines={isResult ? 2 : 1}
          style={[styles.suckerPunchChanceTitle, layout.styles.suckerPunchChanceTitle]}
        >
          {title}
        </Text>
        {phase === 'ready' && (
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.suckerPunchChanceHint, layout.styles.suckerPunchChanceHint]}
          >
            {kind === 'counter'
              ? 'They missed. Punch them back! Higher roll, higher chance.'
              : kind === 'revenge'
                ? 'They got you. Punch them back! Higher roll, higher chance.'
                : 'Higher roll, higher chance.'}
          </Text>
        )}
        {isRolled && (
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.suckerPunchChanceHint, layout.styles.suckerPunchChanceHint]}
          >
            {chancePercent}% chance to land.
          </Text>
        )}
        {isThrowing && (
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.suckerPunchChanceHint, layout.styles.suckerPunchChanceHint]}
          >
            Will it land?
          </Text>
        )}

        <View
          style={
            isResult
              ? [styles.suckerPunchResultImageShell, layout.styles.suckerPunchResultImageShell]
              : [styles.suckerPunchChanceDieShell, layout.styles.suckerPunchChanceDieShell]
          }
        >
          {isResult ? (
            <SuckerPunchResultImage landed={!didBlock} testID="sucker-punch-result-image" />
          ) : (
            <Animated.View
              style={[
                styles.suckerPunchChanceDieTrack,
                layout.styles.suckerPunchChanceDieTrack,
                isRollingChance && {
                  transform: [{ translateX: flyX }, { translateY: flyY }, { rotate: flyRotate }, { scale: flyScale }],
                },
              ]}
              testID="sucker-punch-chance-die-track"
            >
              <DieFace
                face={face}
                style={[styles.suckerPunchChanceDieImage, layout.styles.suckerPunchChanceDieImage]}
              />
            </Animated.View>
          )}
        </View>

        <Pressable
          accessibilityLabel={buttonLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled: phase === 'rolling' || isThrowing }}
          disabled={phase === 'rolling' || isThrowing}
          onPress={isResult ? onDismissResult : isRolled ? onThrowPunch : onRoll}
          style={({ pressed }) => [
            styles.suckerPunchRollButton,
            layout.styles.suckerPunchRollButton,
            (phase === 'rolling' || isThrowing) && styles.disabledSuckerPunchRollButton,
            pressed && styles.pressed,
          ]}
          testID="sucker-punch-chance-roll-button"
        >
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.suckerPunchRollButtonText, layout.styles.suckerPunchRollButtonText]}
          >
            {buttonLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function SuckerPunchResultCard({ recipient }: { recipient: boolean }) {
  const layout = useGameLayout();
  return (
    <View style={[styles.suckerPunchChancePanel, layout.styles.suckerPunchChancePanel]}>
      <Text
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        style={[styles.suckerPunchChanceTitle, layout.styles.suckerPunchChanceTitle]}
      >
        {recipient ? 'You got punched!' : 'Your punch landed!'}
      </Text>
      <View style={[styles.suckerPunchResultImageShell, layout.styles.suckerPunchResultImageShell]}>
        <SuckerPunchResultImage
          landed
          recipient={recipient}
          testID={recipient ? 'sucker-punch-recipient-result-image' : 'sucker-punch-result-image'}
        />
      </View>
    </View>
  );
}

function SuckerRollNotice({ title }: { title: string }) {
  const layout = useGameLayout();
  return (
    <View
      style={[
        styles.suckerPunchNotice,
        layout.styles.suckerPunchNotice,
        styles.suckerRollNotice,
        layout.styles.suckerRollNotice,
      ]}
    >
      <Text
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        style={[styles.suckerPunchNoticeTitle, layout.styles.suckerPunchNoticeTitle]}
      >
        {title}
      </Text>
      <Text
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        style={[styles.suckerPunchNoticeText, layout.styles.suckerPunchNoticeText]}
      >
        Sucker!!
      </Text>
    </View>
  );
}

function SuckerPunchResultImage({
  landed,
  recipient = false,
  testID,
}: {
  landed: boolean;
  recipient?: boolean;
  testID: string;
}) {
  return (
    <Image
      accessibilityLabel={
        recipient
          ? landed
            ? 'You got punched!'
            : 'You blocked their punch!'
          : landed
            ? 'Your punch landed!'
            : 'They blocked your punch!'
      }
      source={landed ? suckerPunchLandedImage : suckerPunchBlockedImage}
      style={styles.suckerPunchResultImage}
      testID={testID}
    />
  );
}

// Owns the face shuffle so the 65 ms ticks during a roll re-render one die,
// not the whole game screen.
function FlyingDie({
  animation,
  finalFace,
  index,
  launch,
  startFace,
}: {
  animation: Animated.Value;
  finalFace: DieValue | null;
  index: number;
  launch: RollingLaunch;
  startFace: DieValue;
}) {
  const gameLayout = useGameLayout();
  const [scrambledFace, setScrambledFace] = useState<DieValue>(startFace);
  useEffect(() => {
    if (finalFace !== null) return;
    const timer = setInterval(() => setScrambledFace(rollDisplayDie()), 65);
    return () => clearInterval(timer);
  }, [finalFace]);
  const face = finalFace ?? scrambledFace;
  const flyY = animation.interpolate({
    inputRange: [0, 0.2, 0.45, 0.72, 0.9, 1],
    outputRange: [launch.fromY, launch.midY - 10, launch.midY, launch.toY - 12, launch.toY - 3, launch.toY],
  });
  const flyX = animation.interpolate({
    inputRange: [0, 0.22, 0.5, 0.74, 0.9, 1],
    outputRange: [
      launch.fromX,
      launch.fromX * 0.62 + launch.midX * 0.38,
      launch.midX,
      launch.toX + (launch.side === 'left' ? -12 : 12),
      launch.toX + (launch.side === 'left' ? -4 : 4),
      launch.toX,
    ],
  });
  const flyScale = animation.interpolate({
    inputRange: [0, 0.25, 0.55, 0.76, 0.9, 1],
    outputRange: createRollingScaleOutputRange(index, launch),
  });
  const flyRotate = animation.interpolate({
    inputRange: [0, 0.2, 0.4, 0.62, 0.84, 1],
    outputRange: [
      `${launch.side === 'left' ? -28 : 28}deg`,
      `${launch.spin}deg`,
      `${-launch.spin * 0.72}deg`,
      `${launch.spin * 0.46}deg`,
      `${-launch.spin * 0.14}deg`,
      '0deg',
    ],
  });
  const flyOpacity = animation.interpolate({
    inputRange: [0, 0.76, 1],
    outputRange: [1, 1, 1],
  });

  return (
    <Animated.View
      style={[
        styles.rollingDieTrack,
        gameLayout.styles.rollingDieTrack,
        {
          opacity: flyOpacity,
          transform: [{ translateX: flyX }, { translateY: flyY }, { rotate: flyRotate }, { scale: flyScale }],
        },
      ]}
      testID={`flying-die-${index}`}
    >
      <DieFace face={face} style={[styles.rollingDieImage, gameLayout.styles.rollingDieImage]} />
    </Animated.View>
  );
}

function BonusMeter({ playerName, testID, total }: { playerName: string; testID: string; total: number }) {
  const layout = useGameLayout();
  const clampedTotal = Math.max(0, Math.min(upperBonusTarget, total));
  const progress = clampedTotal / upperBonusTarget;
  const size = layout.styles.bonusMeterFace.width;
  const strokeWidth = layout.strokeWidth(3);
  const center = size / 2;
  const radius = center - strokeWidth / 2;
  const circumference = 2 * Math.PI * radius;
  const progressColor = '#F12D22';

  return (
    <View
      accessible
      accessibilityLabel={`${playerName}, section bonus`}
      accessibilityRole="progressbar"
      aria-valuemin={0}
      aria-valuemax={upperBonusTarget}
      aria-valuenow={clampedTotal}
      aria-valuetext={`${clampedTotal} of ${upperBonusTarget} points${clampedTotal === upperBonusTarget ? ', 35 point bonus earned' : ''}`}
      style={[styles.bonusMeter, layout.styles.bonusMeter]}
      testID={testID}
    >
      <View style={[styles.bonusMeterFace, layout.styles.bonusMeterFace]}>
        <Svg height={size} style={styles.bonusMeterSvg} width={size}>
          <Circle cx={center} cy={center} fill="#FFF3C2" r={radius} stroke="#5A1308" strokeWidth={strokeWidth} />
          {progress > 0 && (
            <Circle
              cx={center}
              cy={center}
              fill="transparent"
              r={radius}
              stroke={progressColor}
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={circumference * (1 - progress)}
              strokeLinecap="round"
              strokeWidth={strokeWidth}
              transform={`rotate(-90 ${center} ${center})`}
            />
          )}
        </Svg>
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.bonusMeterText, layout.styles.bonusMeterText]}
          testID={`${testID}-total`}
        >
          {clampedTotal}
        </Text>
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.bonusMeterTarget, layout.styles.bonusMeterTarget]}
        >
          /{upperBonusTarget}
        </Text>
      </View>
    </View>
  );
}

type ScorePairProps = {
  leftCategory: ScoreCategory;
  rightCategory?: ScoreCategory;
  activePlayer: PlayerView;
  activePlayerIndex: number;
  homePlayer: PlayerView;
  opponentPlayer: PlayerView;
  dice: ReturnType<typeof createGame>['dice'];
  canChoose: boolean;
  selectedCategory: ScoreCategory | null;
  isChoosingSuckerDeal: boolean;
  highlightCategory: ScoreCategory | null;
  openCategories: ScoreCategory[];
  onSelect: (category: ScoreCategory) => void;
  setOpponentScoreRef: (category: ScoreCategory, node: ViewRef | null) => void;
  setScoreBoxRef: (category: ScoreCategory, node: ViewRef | null) => void;
  selectedPulse: Animated.Value;
  suckerPunchWipe: SuckerPunchWipe | null;
};

function ScorePair(props: ScorePairProps) {
  const layout = useGameLayout();
  return (
    <View style={[styles.boardRow, layout.styles.boardRow]}>
      <ScoreCell category={props.leftCategory} {...props} />
      {props.rightCategory ? (
        <ScoreCell category={props.rightCategory} {...props} />
      ) : (
        <View style={[styles.scorePair, layout.styles.scorePair]} />
      )}
    </View>
  );
}

type ScoreCellProps = Omit<ScorePairProps, 'leftCategory' | 'rightCategory'> & {
  category: ScoreCategory;
};

function ScoreCell({
  category,
  activePlayer,
  activePlayerIndex,
  homePlayer,
  opponentPlayer,
  dice,
  canChoose,
  selectedCategory,
  isChoosingSuckerDeal,
  highlightCategory,
  openCategories,
  onSelect,
  setOpponentScoreRef,
  setScoreBoxRef,
  selectedPulse,
  suckerPunchWipe,
}: ScoreCellProps) {
  const layout = useGameLayout();
  const homeLockedScore = homePlayer.scorecard[category];
  const opponentLockedScore = opponentPlayer.scorecard[category];
  const activeLockedScore = activePlayer.scorecard[category];
  const locked = activeLockedScore !== null;
  const selectable = canChoose && openCategories.includes(category);
  const selected = selectedCategory === category;
  const highlighted = selected || highlightCategory === category || (isChoosingSuckerDeal && selectable);
  const previewHasSuckerBonus = selected && !locked && hasExtraSuckerBonus(dice, category, activePlayer.scorecard);
  const previewScore =
    selected && !locked
      ? previewHasSuckerBonus
        ? scoreCategory(dice, category)
        : scoreCategoryForScorecard(dice, category, activePlayer.scorecard)
      : null;
  const homePreviewScore = activePlayerIndex === 0 ? previewScore : null;
  const opponentPreviewScore = activePlayerIndex === 1 ? previewScore : null;
  const homeLockedSuckerBonus = (homePlayer.suckerBonusCategories ?? []).includes(category);
  const opponentLockedSuckerBonus = (opponentPlayer.suckerBonusCategories ?? []).includes(category);
  const homeSuckerBonus = homeLockedSuckerBonus || (activePlayerIndex === 0 && previewHasSuckerBonus);
  const opponentSuckerBonus = opponentLockedSuckerBonus || (activePlayerIndex === 1 && previewHasSuckerBonus);
  const homeDisplayScore = displayScoreWithoutSuckerBonus(homeLockedScore, homeLockedSuckerBonus);
  const opponentDisplayScore = displayScoreWithoutSuckerBonus(opponentLockedScore, opponentLockedSuckerBonus);
  const homeWipe =
    suckerPunchWipe?.category === category && suckerPunchWipe.playerId === homePlayer.id ? suckerPunchWipe : null;
  const opponentWipe =
    suckerPunchWipe?.category === category && suckerPunchWipe.playerId === opponentPlayer.id ? suckerPunchWipe : null;
  const scoreText =
    homeDisplayScore !== null ? String(homeDisplayScore) : homePreviewScore !== null ? String(homePreviewScore) : '';
  const opponentScoreText =
    opponentDisplayScore !== null
      ? String(opponentDisplayScore)
      : opponentPreviewScore !== null
        ? String(opponentPreviewScore)
        : '';
  const categoryLabel = categoryLabels[category];
  // Voice control users say what they see, so the name starts with the tile's text.
  const categoryTileText = category === 'threeOfAKind' ? '3x, ' : category === 'fourOfAKind' ? '4x, ' : '';
  const scoreActionDisabled = !selectable || locked;
  const homeScoreAccessibilityValue = formatAccessibleScore(homeLockedScore, homePreviewScore);
  const opponentScoreAccessibilityValue = formatAccessibleScore(opponentLockedScore, opponentPreviewScore);
  const selectedScale = selectedPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, highlighted ? 1.06 : 1],
  });

  return (
    <View style={[styles.scorePair, layout.styles.scorePair]}>
      <Pressable
        accessibilityHint={scoreActionDisabled ? undefined : 'Selects this category for the current turn'}
        accessibilityLabel={`${categoryTileText}${categoryLabel} category for ${activePlayer.name}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: scoreActionDisabled, selected }}
        aria-pressed={selected}
        disabled={scoreActionDisabled}
        nativeID={`category-button-${category}`}
        onPress={() => onSelect(category)}
        testID={`category-button-${category}`}
        style={({ pressed }) => [
          styles.categoryTileButton,
          layout.styles.categoryTileButton,
          pressed && styles.pressed,
        ]}
      >
        <CategoryTileFace category={category} highlighted={highlighted} />
      </Pressable>
      <Animated.View
        style={[
          styles.scorePressWrap,
          layout.styles.scorePressWrap,
          {
            transform: [{ scale: selectedScale }],
          },
        ]}
      >
        <View pointerEvents="none" style={[styles.scoreBoxShadow, layout.styles.scoreBoxShadow]} />
        <View
          accessibilityLabel={`${homePlayer.name}, ${categoryLabel} score: ${homeScoreAccessibilityValue}`}
          accessibilityValue={{ text: homeScoreAccessibilityValue }}
          accessible
          pointerEvents="none"
          role="img"
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          accessibilityElementsHidden
          accessible={false}
          aria-hidden
          disabled={scoreActionDisabled}
          importantForAccessibility="no-hide-descendants"
          onPress={() => onSelect(category)}
          ref={(node) => setScoreBoxRef(category, node)}
          style={({ pressed }) => [
            styles.scoreBox,
            layout.styles.scoreBox,
            homeLockedScore !== null && styles.lockedScoreBox,
            highlighted && activePlayerIndex === 0 && styles.selectedScoreBox,
            homePreviewScore === 0 && styles.zeroPreviewScoreBox,
            pressed && styles.pressed,
          ]}
          tabIndex={-1}
          testID={`home-score-box-${category}`}
        >
          {homeSuckerBonus && <SuckerBonusBadge />}
          {homeWipe ? (
            <SuckerPunchScoreWipe home progress={homeWipe.progress} score={homeWipe.score} />
          ) : (
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
              minimumFontScale={0.7}
              numberOfLines={1}
              style={[
                styles.scoreBoxText,
                layout.styles.scoreBoxText,
                scoreText.length > 1 && styles.compactScoreBoxText,
                scoreText.length > 1 && layout.styles.compactScoreBoxText,
                homePreviewScore !== null && styles.previewScoreText,
              ]}
            >
              {scoreText}
            </Text>
          )}
        </Pressable>
      </Animated.View>
      <View style={[styles.opponentScoreWrap, layout.styles.opponentScoreWrap]}>
        <View
          accessibilityLabel={`${opponentPlayer.name}, ${categoryLabel} score: ${opponentScoreAccessibilityValue}`}
          accessibilityValue={{ text: opponentScoreAccessibilityValue }}
          accessible
          pointerEvents="none"
          role="img"
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          accessibilityElementsHidden
          accessible={false}
          aria-hidden
          disabled={scoreActionDisabled}
          importantForAccessibility="no-hide-descendants"
          onPress={() => onSelect(category)}
          ref={(node) => setOpponentScoreRef(category, node)}
          style={styles.opponentScoreButton}
          tabIndex={-1}
          testID={`opponent-score-box-${category}`}
        >
          {opponentSuckerBonus && <SuckerBonusBadge opponent />}
          {opponentWipe ? (
            <SuckerPunchScoreWipe home={false} progress={opponentWipe.progress} score={opponentWipe.score} />
          ) : (
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
              minimumFontScale={0.7}
              numberOfLines={1}
              style={[
                styles.opponentScoreText,
                layout.styles.opponentScoreText,
                opponentScoreText.length > 1 && styles.compactScoreBoxText,
                opponentScoreText.length > 1 && layout.styles.compactScoreBoxText,
                opponentPreviewScore !== null && styles.previewScoreText,
              ]}
            >
              {opponentScoreText}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function formatAccessibleScore(lockedScore: number | null, previewScore: number | null) {
  if (lockedScore !== null) {
    return `${lockedScore} points, scored`;
  }

  if (previewScore !== null) {
    return `${previewScore} points, preview`;
  }

  return 'Not scored';
}

function SuckerPunchScoreWipe({ home, progress, score }: { home: boolean; progress: Animated.Value; score: number }) {
  const layout = useGameLayout();
  const scoreOpacity = progress.interpolate({
    inputRange: [0, 0.2, 0.26, 1],
    outputRange: [1, 1, 0, 0],
  });
  const impactOpacity = progress.interpolate({
    inputRange: [0, 0.08, 0.62, 0.9, 1],
    outputRange: [0, 1, 1, 0.28, 0],
  });
  const impactScale = progress.interpolate({
    inputRange: [0, 0.24, 0.68, 1],
    outputRange: [0, 1.42, 0.94, 0],
  });

  return (
    <Animated.View pointerEvents="none" style={styles.suckerPunchScoreWipe} testID="sucker-punch-score-wipe">
      <Animated.View
        style={[
          styles.suckerPunchWipeImpact,
          layout.styles.suckerPunchWipeImpact,
          {
            opacity: impactOpacity,
            transform: [{ scale: impactScale }],
          },
        ]}
        testID="sucker-punch-impact"
      >
        <Svg
          height={layout.unit(36)}
          style={styles.suckerPunchWipeImpactGraphic}
          viewBox="0 0 36 36"
          width={layout.unit(36)}
        >
          <Path
            d="M18 1 22 11 33 6 27 16 35 18 27 22 33 31 22 27 18 35 14 27 3 31 9 22 1 18 9 14 3 5 14 11Z"
            fill="#FFD329"
            stroke="#F12D22"
            strokeLinejoin="round"
            strokeWidth={3}
          />
          <Circle cx={18} cy={18} fill="#F12D22" r={4} />
        </Svg>
      </Animated.View>
      <Animated.Text
        adjustsFontSizeToFit
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        minimumFontScale={0.7}
        numberOfLines={1}
        style={[
          home ? styles.scoreBoxText : styles.opponentScoreText,
          home ? layout.styles.scoreBoxText : layout.styles.opponentScoreText,
          String(score).length > 1 && styles.compactScoreBoxText,
          String(score).length > 1 && layout.styles.compactScoreBoxText,
          styles.suckerPunchWipeScoreText,
          {
            opacity: scoreOpacity,
          },
        ]}
      >
        {score}
      </Animated.Text>
    </Animated.View>
  );
}

function runAnimation(animation: Animated.CompositeAnimation) {
  return new Promise<void>((resolve) => {
    animation.start(() => resolve());
  });
}

function formatScoreRevealCategory(category: ScoreCategory) {
  switch (category) {
    case 'threeOfAKind':
      return '3 of a Kind';
    case 'fourOfAKind':
      return '4 of a Kind';
    case 'fullHouse':
      return 'Full House';
    case 'smallStraight':
      return 'Small Straight';
    case 'largeStraight':
      return 'Large Straight';
    default:
      return categoryLabels[category];
  }
}
function displayScoreWithoutSuckerBonus(score: number | null, hasSuckerBonus: boolean) {
  if (score === null) {
    return null;
  }

  return hasSuckerBonus ? Math.max(0, score - 50) : score;
}

function isSuckerDice(dice: ReturnType<typeof createGame>['dice']) {
  return dice.every((die) => die === dice[0]);
}

function SuckerBonusBadge({ opponent = false }: { opponent?: boolean }) {
  const layout = useGameLayout();
  return (
    <View
      style={[
        styles.suckerBonusBadge,
        opponent ? layout.styles.opponentSuckerBonusBadge : layout.styles.suckerBonusBadge,
      ]}
    >
      <Text
        maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
        style={[
          styles.suckerBonusBadgeText,
          opponent ? layout.styles.opponentSuckerBonusBadgeText : layout.styles.suckerBonusBadgeText,
        ]}
      >
        +50
      </Text>
    </View>
  );
}

function BackgroundDicePattern({ floatValue }: { floatValue: Animated.Value }) {
  const layout = useGameLayout();
  const drift = floatValue.interpolate({
    inputRange: [0, 1],
    outputRange: [0, layout.unit(9)],
  });

  return (
    <View pointerEvents="none" style={styles.backgroundPattern}>
      {[1, 2, 3, 4, 5, 6].map((face, index) => (
        <Animated.View
          key={`${face}-${index}`}
          style={[
            styles.backgroundDie,
            layout.styles.backgroundDie,
            scalePosition(backgroundDiePositions[index], layout),
            {
              transform: [
                { translateY: index % 2 === 0 ? drift : Animated.multiply(drift, -1) },
                { rotate: `${index % 2 === 0 ? -12 : 14}deg` },
              ],
            },
          ]}
        >
          <DieFace face={face as DieValue} style={styles.dieImage} variant="background" />
        </Animated.View>
      ))}
    </View>
  );
}

function scalePosition(position: Readonly<Record<string, number | string>>, layout: GameLayout) {
  return Object.fromEntries(
    Object.entries(position).map(([edge, value]) => [edge, typeof value === 'number' ? layout.unit(value) : value]),
  );
}

function DevViewportPresetControls({
  activePresetKey,
  onSelect,
}: {
  activePresetKey: DevViewportPresetSelection;
  onSelect: (key: DevViewportPresetSelection) => void;
}) {
  return (
    <View style={styles.devViewportPresetBar}>
      <Pressable
        accessibilityLabel="Responsive viewport"
        accessibilityRole="button"
        accessibilityState={{ selected: activePresetKey === 'responsive' }}
        onPress={() => onSelect('responsive')}
        style={[
          styles.devViewportPresetButton,
          activePresetKey === 'responsive' && styles.activeDevViewportPresetButton,
        ]}
      >
        <Text
          maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
          style={[styles.devViewportPresetText, activePresetKey === 'responsive' && styles.activeDevViewportPresetText]}
        >
          Resp
        </Text>
      </Pressable>
      {gameViewportPresets.map((preset) => (
        <Pressable
          accessibilityLabel={`${preset.label} viewport`}
          accessibilityRole="button"
          accessibilityState={{ selected: activePresetKey === preset.key }}
          key={preset.key}
          onPress={() => onSelect(preset.key)}
          style={[
            styles.devViewportPresetButton,
            activePresetKey === preset.key && styles.activeDevViewportPresetButton,
          ]}
        >
          <Text
            maxFontSizeMultiplier={gameMaxFontSizeMultiplier}
            style={[styles.devViewportPresetText, activePresetKey === preset.key && styles.activeDevViewportPresetText]}
          >
            {preset.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function GameBackChevronIcon({ size, testID }: { size: number; testID?: string }) {
  return (
    <Svg height={size} testID={testID} viewBox="0 0 24 24" width={size}>
      <Path
        d="M15 18 9 12l6-6"
        fill="none"
        stroke="#050505"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={4.6}
        transform="translate(1.2 1.2)"
      />
      <Path
        d="M15 18 9 12l6-6"
        fill="none"
        stroke="#FFF0A6"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={4.6}
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fontLoadingScreen: {
    backgroundColor: '#8F0000',
    flex: 1,
  },
  safeArea: {
    alignItems: 'center',
    backgroundColor: '#A60000',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  gameStageScroll: {
    alignSelf: 'stretch',
    flex: 1,
    overflow: 'scroll',
  },
  gameStageScrollContent: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    width: '100%',
  },
  statsModalHost: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  tokenModalHost: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  statsModalScrollableHost: {
    justifyContent: 'flex-start',
    overflow: 'scroll',
  },
  statsModalStage: {
    backgroundColor: '#8F0000',
    overflow: 'hidden',
    position: 'relative',
  },
  devViewportPresetBar: {
    backgroundColor: 'rgba(33, 5, 5, 0.84)',
    borderColor: '#FFD329',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    left: 8,
    padding: 4,
    position: 'absolute',
    right: 8,
    top: 8,
    zIndex: 120,
  },
  devViewportPresetButton: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderRadius: 5,
    minWidth: 32,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  activeDevViewportPresetButton: {
    backgroundColor: '#FFD329',
  },
  devViewportPresetText: {
    color: '#210505',
    fontSize: 11,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 13,
  },
  activeDevViewportPresetText: {
    color: '#8F0000',
  },
  screen: {
    backgroundColor: '#A60000',
    gap: 8,
    overflow: 'hidden',
    padding: 6,
    paddingBottom: 2,
  },
  remoteBackButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 44,
    justifyContent: 'center',
    minWidth: 120,
  },
  remoteBackButtonText: {
    color: '#210505',
    fontSize: 16,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  remoteLoadingScreen: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    gap: 12,
    justifyContent: 'center',
    padding: 16,
  },
  remoteLoadingTitle: {
    color: '#FFD329',
    fontSize: 26,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  remoteMessage: {
    color: '#FFF3C2',
    fontSize: 14,
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    textAlign: 'center',
  },
  backgroundPattern: {
    ...absoluteFillStyle,
    opacity: 0.12,
  },
  backgroundDie: {
    height: 64,
    opacity: 0.45,
    position: 'absolute',
    width: 64,
  },
  topBar: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    borderColor: '#FFD329',
    borderRadius: 10,
    borderWidth: 2,
    justifyContent: 'center',
    minHeight: 56,
    overflow: 'visible',
    paddingHorizontal: 10,
    paddingVertical: 4,
    position: 'relative',
    zIndex: 60,
  },
  topBarBannerClip: {
    ...absoluteFillStyle,
    borderRadius: 8,
    overflow: 'hidden',
    zIndex: 1,
  },
  topBarBannerImage: {
    height: '100%',
    width: '100%',
  },
  backButton: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    left: 6,
    position: 'absolute',
    width: 48,
    zIndex: 25,
  },
  menuDots: {
    alignItems: 'center',
    gap: 3,
    justifyContent: 'center',
  },
  menuDot: {
    backgroundColor: '#FFF0A6',
    borderColor: '#050505',
    borderRadius: 4,
    borderWidth: 1,
    height: 7,
    width: 7,
  },
  menuDotsButton: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    position: 'absolute',
    right: 10,
    width: 32,
    zIndex: 25,
  },
  topMenuLayer: {
    ...absoluteFillStyle,
    zIndex: 80,
  },
  topMenu: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 10,
    borderWidth: 2,
    ...createBoxShadowStyle(0, 4, 0, 'rgba(5, 5, 5, 0.45)'),
    elevation: 12,
    gap: 8,
    padding: 8,
    position: 'absolute',
    right: 8,
    top: 64,
    width: 176,
    zIndex: 82,
  },
  topMenuItem: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderWidth: 2,
    borderRadius: 7,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  topMenuItemPressed: { backgroundColor: '#C8241B' },
  topMenuItemDisabled: { opacity: 0.45 },
  topMenuItemDanger: { backgroundColor: '#210505', borderColor: '#F12D22' },
  topMenuDangerText: { color: '#FFD329' },
  topMenuText: {
    color: '#FFF3C2',
    fontSize: 15,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 18,
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  playerStrip: {
    backgroundColor: '#1B0505',
    borderRadius: 8,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  playerPill: {
    alignItems: 'center',
    flex: 1,
    minHeight: 64,
    justifyContent: 'center',
    overflow: 'hidden',
    paddingLeft: 70,
    paddingRight: 8,
  },
  activePlayer: {
    backgroundColor: '#B91510',
  },
  playerScore: {
    color: '#FFFFFF',
    fontSize: 24,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 25,
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 2 },
    textShadowRadius: 0,
  },
  playerName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    maxWidth: '100%',
  },
  tokenText: {
    color: '#FFD329',
    fontSize: 13,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  avatarSlot: {
    position: 'absolute',
  },
  avatarPressed: {
    opacity: 0.72,
  },
  tauntMenuButton: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    elevation: 20,
    zIndex: 96,
  },
  tauntMenuBubble: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#210505',
    justifyContent: 'center',
    ...createBoxShadowStyle(0, 3, 0, 'rgba(5, 5, 5, 0.35)'),
  },
  tauntMenuDotsText: {
    color: '#210505',
    fontFamily: gameFontBlack,
    fontWeight: '900',
    marginTop: -4,
  },
  tauntMenuPointer: {
    borderBottomColor: '#210505',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    height: 0,
    position: 'absolute',
    width: 0,
  },
  tauntPickerLayer: {
    ...absoluteFillStyle,
    zIndex: 72,
  },
  tauntPickerPanel: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    ...createBoxShadowStyle(0, 8, 0, 'rgba(5, 5, 5, 0.7)'),
    elevation: 16,
    position: 'absolute',
  },
  tauntPickerPointerBorder: {
    borderBottomColor: '#FFD329',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    height: 0,
    position: 'absolute',
    width: 0,
  },
  tauntPickerPointer: {
    borderBottomColor: '#210505',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    height: 0,
    position: 'absolute',
    width: 0,
  },
  tauntPickerHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tauntPickerTitle: {
    color: '#FFD329',
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  tauntPickerClose: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    borderColor: '#FFD329',
    borderWidth: 2,
    justifyContent: 'center',
    ...createBoxShadowStyle(0, 2, 0, 'rgba(5, 5, 5, 0.5)'),
  },
  tauntOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tauntOption: {
    alignItems: 'center',
    backgroundColor: '#B91510',
    borderColor: '#FFD329',
    justifyContent: 'center',
    ...createBoxShadowStyle(0, 3, 0, 'rgba(5, 5, 5, 0.48)'),
    width: '48%',
  },
  tauntOptionPressed: {
    backgroundColor: '#D61F17',
    transform: [{ translateY: 1 }],
  },
  tauntOptionText: {
    color: '#FFF3C2',
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    textAlign: 'center',
  },
  receivedTauntWrap: {
    backgroundColor: '#FFF3C2',
    borderColor: '#210505',
    borderRadius: 12,
    borderWidth: 3,
    ...createBoxShadowStyle(0, 5, 0, 'rgba(5, 5, 5, 0.48)'),
    elevation: 14,
    paddingBottom: 12,
    paddingHorizontal: 13,
    paddingTop: 10,
    position: 'absolute',
    zIndex: 71,
  },
  receivedTauntPointerBorder: {
    borderBottomColor: '#210505',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    height: 0,
    position: 'absolute',
    width: 0,
  },
  receivedTauntPointer: {
    borderBottomColor: '#FFF3C2',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    height: 0,
    position: 'absolute',
    width: 0,
  },
  receivedTauntName: {
    color: '#8F0000',
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    paddingRight: 26,
    textTransform: 'uppercase',
  },
  receivedTauntText: {
    color: '#210505',
    fontFamily: gameFontBlack,
    fontWeight: '900',
    paddingRight: 20,
  },
  receivedTauntReply: {
    alignItems: 'center',
    backgroundColor: '#B91510',
    borderColor: '#210505',
    justifyContent: 'center',
  },
  receivedTauntReplyText: {
    color: '#FFF3C2',
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
  },
  receivedTauntClose: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
  },
  activeAvatar: {
    backgroundColor: '#FFD76A',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  board: {
    backgroundColor: '#F3B84A',
    borderColor: '#210505',
    borderRadius: 16,
    borderWidth: 3,
    flex: 0.94,
    overflow: 'hidden',
  },
  boardRow: {
    borderBottomColor: '#FFE083',
    borderBottomWidth: 1,
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  scorePair: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minWidth: 0,
    paddingHorizontal: 4,
  },
  categoryTileButton: {
    alignItems: 'flex-start',
    flexShrink: 0,
    height: 68,
    justifyContent: 'center',
    overflow: 'visible',
    width: 64,
  },
  compactScoreBoxText: {
    fontSize: 28,
    lineHeight: 30,
  },
  scoreBox: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 12,
    borderWidth: 3,
    justifyContent: 'center',
    height: 56,
    overflow: 'visible',
    width: '100%',
  },
  scoreBoxShadow: {
    backgroundColor: '#5A1308',
    borderRadius: 12,
    height: '100%',
    left: 3,
    opacity: 0.5,
    position: 'absolute',
    top: 5,
    width: '100%',
  },
  scorePressWrap: {
    height: 56,
    width: 54,
  },
  opponentScoreWrap: {
    alignItems: 'center',
    flexShrink: 0,
    height: 56,
    justifyContent: 'center',
    width: 50,
  },
  opponentScoreButton: {
    ...absoluteFillStyle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedScoreBox: {
    backgroundColor: '#FFE08A',
  },
  selectedScoreBox: {
    borderColor: '#FFD329',
    borderWidth: 3,
  },
  zeroPreviewScoreBox: {
    backgroundColor: '#F7D09B',
  },
  scoreBoxText: {
    color: '#7A220D',
    fontSize: 32,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    includeFontPadding: false,
    lineHeight: 34,
    textAlign: 'center',
    width: '100%',
  },
  opponentScoreText: {
    color: '#A24B13',
    fontSize: 32,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    includeFontPadding: false,
    lineHeight: 34,
    textAlign: 'center',
    width: '100%',
  },
  suckerPunchScoreWipe: {
    ...absoluteFillStyle,
    alignItems: 'center',
    backgroundColor: 'transparent',
    justifyContent: 'center',
    overflow: 'hidden',
    zIndex: 8,
  },
  suckerPunchWipeScoreText: {
    zIndex: 1,
  },
  suckerPunchWipeImpact: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    height: 36,
    justifyContent: 'center',
    left: '50%',
    marginLeft: -18,
    marginTop: -18,
    position: 'absolute',
    top: '50%',
    width: 36,
    zIndex: 3,
  },
  suckerPunchWipeImpactGraphic: {
    backgroundColor: 'transparent',
  },
  previewScoreText: {
    color: '#7A1208',
  },
  suckerBonusBadge: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderBottomColor: '#7A1208',
    borderBottomWidth: 2,
    borderRadius: 2,
    height: 19,
    justifyContent: 'center',
    position: 'absolute',
    right: -5,
    top: -8,
    transform: [{ rotate: '-1deg' }],
    width: 43,
    zIndex: 5,
  },
  suckerBonusBadgeText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 17,
    textShadowColor: '#7A1208',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  bonusPanel: {
    flex: 1,
    justifyContent: 'center',
  },
  bonusContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'flex-start',
    paddingLeft: 6,
  },
  bonusTextBlock: {
    justifyContent: 'center',
    width: 61,
  },
  bonusSmall: {
    color: '#5A1308',
    fontSize: 10,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 10,
    textTransform: 'uppercase',
  },
  bonusValueWrap: {
    height: 30,
    marginTop: -1,
    position: 'relative',
    width: 62,
  },
  bonusBig: {
    fontSize: 25,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    includeFontPadding: false,
    letterSpacing: -0.5,
    lineHeight: 27,
    textAlign: 'center',
    width: 62,
  },
  bonusBigOutline: {
    position: 'absolute',
  },
  bonusBigFace: {
    left: 0,
    position: 'absolute',
    top: 0,
  },

  bonusMeter: {
    alignItems: 'center',
    height: 50,
    justifyContent: 'center',
    position: 'relative',
    width: 50,
  },
  bonusMeterFace: {
    alignItems: 'center',
    height: 50,
    justifyContent: 'center',
    position: 'relative',
    width: 50,
  },
  bonusMeterSvg: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
  bonusMeterText: {
    color: '#5A1308',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    lineHeight: 17,
    textAlign: 'center',
    zIndex: 2,
  },
  bonusMeterTarget: {
    color: '#5A1308',
    fontSize: 10,
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    includeFontPadding: false,
    lineHeight: 11,
    textAlign: 'center',
    zIndex: 2,
  },
  diceTray: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    height: 70,
    justifyContent: 'center',
  },
  rollZone: {
    gap: 7,
    marginTop: 4,
    position: 'relative',
  },
  dieMotion: {
    aspectRatio: 1,
    flexShrink: 0,
    height: '100%',
    position: 'relative',
  },
  dieSlot: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#7A220D',
    borderRadius: 12,
    borderWidth: 3,
    height: '100%',
    justifyContent: 'center',
    ...createBoxShadowStyle(0, 0, 2, 'rgba(5, 5, 5, 0.4)'),
    width: '100%',
  },
  heldDie: {
    backgroundColor: '#FFF0A6',
    borderColor: '#FFD329',
    ...(usesLegacyAndroidShadowFallback ? { elevation: 0 } : createBoxShadowStyle(0, 0, 6, '#FFD329')),
  },
  heldDieGlow: {
    backgroundColor: '#FFD329',
    opacity: 0.58,
    position: 'absolute',
  },
  dieImage: {
    height: '100%',
    width: '100%',
  },
  scoringSourceDieImage: {
    opacity: 0,
  },
  rollingDiceOverlay: {
    ...absoluteFillStyle,
    zIndex: 8,
  },
  rollingDieTrack: {
    alignItems: 'center',
    height: 88,
    justifyContent: 'center',
    position: 'absolute',
    left: 0,
    top: 0,
    width: 88,
  },
  rollingDieImage: {
    height: 88,
    width: 88,
  },
  opponentTurnRevealOverlay: {
    alignItems: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    zIndex: 26,
  },
  opponentTurnRevealPanel: {
    alignItems: 'center',
    backgroundColor: 'rgba(90, 19, 8, 0.68)',
    borderBottomColor: 'rgba(255, 211, 41, 0.5)',
    borderBottomWidth: 1,
    borderTopColor: 'rgba(255, 211, 41, 0.5)',
    borderTopWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    width: '100%',
  },
  opponentTurnRevealDiceRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  opponentTurnRevealDie: {
    alignItems: 'center',
    justifyContent: 'center',
    ...createBoxShadowStyle(0, 4, 0, 'rgba(5, 5, 5, 0.38)'),
  },
  opponentTurnRevealDieImage: {
    height: '100%',
    width: '100%',
  },
  opponentTurnRevealMessage: {
    alignItems: 'center',
    marginTop: 2,
    maxWidth: '96%',
    minHeight: 22,
    paddingHorizontal: 6,
  },
  opponentTurnRevealText: {
    color: '#FFF3C2',
    fontSize: 15,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 20,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  opponentTurnRevealSpendRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    maxWidth: '100%',
  },
  opponentTurnRevealSpendToken: {
    height: 17,
    resizeMode: 'contain',
    width: 17,
  },
  opponentTurnRevealSpend: {
    color: '#FFD329',
    flexShrink: 1,
    fontSize: 13,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 17,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  opponentTurnRevealTextHighlight: {
    color: '#FFD329',
    fontSize: 17,
    textShadowColor: '#5A1308',
    textShadowOffset: { width: 1, height: 2 },
    textShadowRadius: 0,
  },
  scoreDiceOverlay: {
    ...absoluteFillStyle,
    zIndex: 24,
  },
  scoreFlyingDie: {
    alignItems: 'center',
    height: 64,
    justifyContent: 'center',
    position: 'absolute',
    width: 64,
  },
  scoreFlyingDieImage: {
    height: '100%',
    width: '100%',
  },
  scoreNumberOverlay: {
    ...absoluteFillStyle,
    zIndex: 25,
  },
  scoreFlyingNumber: {
    alignItems: 'center',
    height: 52,
    justifyContent: 'center',
    position: 'absolute',
    width: 88,
  },
  scoreFlyingNumberText: {
    color: '#7A220D',
    fontSize: 42,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    includeFontPadding: false,
    lineHeight: 48,
    textAlign: 'center',
    textShadowColor: '#FFF3C2',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  suckerPunchChanceOverlay: {
    ...absoluteFillStyle,
    alignItems: 'center',
    backgroundColor: 'rgba(20, 0, 0, 0.66)',
    justifyContent: 'center',
    padding: 16,
    zIndex: 96,
  },
  suckerPunchChancePanel: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 14,
    borderWidth: 4,
    gap: 14,
    maxWidth: 286,
    paddingHorizontal: 18,
    paddingVertical: 18,
    ...createBoxShadowStyle(0, 6, 0, 'rgba(5, 5, 5, 0.5)'),
    width: '100%',
  },
  suckerPunchChanceTitle: {
    color: '#FFD329',
    fontSize: 28,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 32,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  suckerPunchChanceHint: {
    color: '#FFF3C2',
    fontSize: 15,
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    lineHeight: 18,
    marginTop: -8,
    textAlign: 'center',
  },
  suckerPunchChanceDieShell: {
    alignItems: 'center',
    height: 116,
    justifyContent: 'center',
    width: 116,
  },
  suckerPunchChanceDieTrack: {
    alignItems: 'center',
    height: 112,
    justifyContent: 'center',
    width: 112,
  },
  suckerPunchChanceDieImage: {
    height: 112,
    width: 112,
  },
  suckerPunchResultImageShell: {
    alignItems: 'center',
    aspectRatio: 1,
    borderColor: '#050505',
    borderRadius: 12,
    borderWidth: 3,
    justifyContent: 'center',
    overflow: 'hidden',
    width: '100%',
  },
  suckerPunchResultImage: {
    height: '100%',
    resizeMode: 'cover',
    width: '100%',
  },
  suckerPunchRollButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 10,
    borderWidth: 3,
    height: 48,
    justifyContent: 'center',
    marginTop: 4,
    ...createBoxShadowStyle(0, 4, 0, 'rgba(5, 5, 5, 0.4)'),
    width: '100%',
  },
  disabledSuckerPunchRollButton: {
    opacity: 0.72,
  },
  suckerPunchRollButtonText: {
    color: '#FFF3C2',
    fontSize: 20,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 23,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  suckerPunchNoticeOverlay: {
    ...absoluteFillStyle,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    zIndex: 85,
  },
  suckerPunchNotice: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 14,
    borderWidth: 4,
    paddingHorizontal: 18,
    paddingVertical: 14,
    ...createBoxShadowStyle(0, 5, 0, 'rgba(5, 5, 5, 0.45)'),
    transform: [{ rotate: '-2deg' }],
  },
  suckerRollNotice: {
    paddingHorizontal: 26,
    paddingVertical: 18,
    transform: [{ rotate: '2deg' }],
  },
  suckerPunchNoticeTitle: {
    color: '#FFF3C2',
    fontSize: 17,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 20,
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
    textTransform: 'uppercase',
  },
  suckerPunchNoticeText: {
    color: '#FFD329',
    fontSize: 25,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 29,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  remoteErrorNoticeOverlay: {
    alignItems: 'center',
    left: 10,
    position: 'absolute',
    right: 10,
    top: 116,
    zIndex: 88,
  },
  remoteErrorRetryButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#210505',
    borderRadius: 8,
    borderWidth: 2,
    height: 34,
    justifyContent: 'center',
    marginTop: 4,
    minWidth: 88,
  },
  remoteErrorRetryText: {
    color: '#210505',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  remoteErrorNoticeText: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 8,
    borderWidth: 2,
    color: '#FFF3C2',
    fontSize: 12,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 7,
    textAlign: 'center',
  },
  nextTurnsOverlay: {
    ...absoluteFillStyle,
    alignItems: 'center',
    backgroundColor: 'rgba(20, 0, 0, 0.62)',
    justifyContent: 'center',
    padding: 14,
    zIndex: 94,
  },
  nextTurnsPanel: {
    alignItems: 'stretch',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 14,
    borderWidth: 4,
    gap: 10,
    maxHeight: '78%',
    padding: 14,
    ...createBoxShadowStyle(0, 6, 0, 'rgba(5, 5, 5, 0.5)'),
    width: '100%',
  },
  nextTurnsCloseButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 18,
    borderWidth: 2,
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    right: 8,
    top: 8,
    width: 36,
    zIndex: 2,
  },
  nextTurnsCloseText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 16,
    textAlign: 'center',
  },
  nextTurnsEyebrow: {
    color: '#FFF3C2',
    fontSize: 12,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    paddingRight: 42,
    textTransform: 'uppercase',
  },
  nextTurnsTitle: {
    color: '#FFD329',
    fontSize: 28,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 32,
    paddingRight: 42,
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  nextTurnsList: {
    maxHeight: 250,
    width: '100%',
  },
  nextTurnsListContent: {
    gap: 8,
    paddingBottom: 2,
  },
  nextTurnGameButton: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 9,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 9,
    minHeight: 64,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  nextTurnAvatar: {
    alignItems: 'center',
    backgroundColor: '#D71920',
    borderColor: '#5A1308',
    borderRadius: 19,
    borderWidth: 2,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  nextTurnAvatarText: {
    color: '#FFD329',
    fontSize: 16,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 18,
  },
  nextTurnGameText: {
    flex: 1,
    minWidth: 0,
  },
  nextTurnOpponent: {
    color: '#210505',
    fontSize: 16,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 19,
  },
  nextTurnStatus: {
    color: '#8F3B10',
    fontSize: 11,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    marginTop: 2,
    textTransform: 'uppercase',
  },
  nextTurnScorePill: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    minWidth: 70,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  nextTurnScoreText: {
    color: '#FFD329',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 16,
  },
  nextTurnScoreDivider: {
    color: '#FFF3C2',
    fontSize: 13,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 16,
  },
  nextTurnsEmpty: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 243, 194, 0.1)',
    borderColor: '#8F3B10',
    borderRadius: 9,
    borderWidth: 2,
    minHeight: 74,
    justifyContent: 'center',
    padding: 12,
  },
  nextTurnsEmptyText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textAlign: 'center',
  },
  nextTurnsLobbyButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 10,
    borderWidth: 3,
    justifyContent: 'center',
    minHeight: 48,
    overflow: 'hidden',
  },
  nextTurnsLobbyText: {
    color: '#FFD329',
    fontSize: 17,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    letterSpacing: 0,
    lineHeight: 20,
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  gameOverOverlay: {
    ...absoluteFillStyle,
    alignItems: 'center',
    backgroundColor: 'rgba(20, 0, 0, 0.68)',
    justifyContent: 'center',
    padding: 14,
    zIndex: 96,
  },
  gameOverPanel: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 14,
    borderWidth: 4,
    gap: 10,
    minHeight: 240,
    padding: 14,
    ...createBoxShadowStyle(0, 6, 0, 'rgba(5, 5, 5, 0.5)'),
    width: '100%',
  },
  gameOverCloseButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 18,
    borderWidth: 2,
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    right: 8,
    top: 8,
    width: 36,
    zIndex: 2,
  },
  gameOverCloseText: {
    color: '#FFD329',
    fontSize: 24,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 28,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  gameOverEyebrow: {
    color: '#FFF3C2',
    fontSize: 13,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  gameOverTitle: {
    alignSelf: 'stretch',
    color: '#FFD329',
    fontSize: 30,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 34,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  gameOverScores: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  rageQuitSummary: {
    alignSelf: 'stretch',
  },
  rageQuitDetail: {
    color: '#FFF3C2',
    fontFamily: gameFontExtraBold,
    textAlign: 'center',
  },
  rageQuitQuote: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#8F3B10',
    borderWidth: 2,
  },
  rageQuitQuoteText: {
    color: '#210505',
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textAlign: 'center',
  },
  rageQuitQuoteBy: {
    color: '#8F3B10',
    fontFamily: gameFontExtraBold,
    textAlign: 'center',
  },
  gameOverScoreBox: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 9,
    borderWidth: 2,
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
  },
  gameOverScoreBoxWinner: {
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
  },
  gameOverScoreName: {
    color: '#8F3B10',
    fontSize: 12,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    maxWidth: '100%',
    paddingHorizontal: 4,
    textAlign: 'center',
    width: '100%',
  },
  gameOverScoreValue: {
    color: '#210505',
    fontSize: 30,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 34,
  },
  gameOverActions: {
    flexDirection: 'row',
    gap: 8,
    height: 54,
    width: '100%',
  },
  gameOverPrimaryButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 10,
    borderWidth: 3,
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  gameOverPrimaryText: {
    color: '#210505',
    fontSize: 20,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textShadowColor: '#FFF3C2',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  gameOverSecondaryButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 10,
    borderWidth: 3,
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  gameOverSecondaryText: {
    color: '#FFD329',
    fontSize: 20,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textShadowColor: '#050505',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  rollButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 10,
    borderWidth: 3,
    flexDirection: 'row',
    height: 60,
    justifyContent: 'center',
    overflow: 'hidden',
    ...createBoxShadowStyle(0, 3, 0, 'rgba(5, 5, 5, 0.35)'),
  },
  disabledRollButton: {
    opacity: 0.55,
  },
  controlsRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    height: 60,
    paddingBottom: 0,
  },
  rollButtonWrap: {
    borderRadius: 10,
    flex: 2,
    height: 60,
  },
  tokenButtonWrap: {
    borderRadius: 10,
    height: 60,
    width: 60,
  },
  tokenButton: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 10,
    borderWidth: 3,
    height: 60,
    justifyContent: 'center',
    overflow: 'visible',
    ...createBoxShadowStyle(0, 3, 0, 'rgba(5, 5, 5, 0.35)'),
  },
  tokenButtonImage: {
    height: 44,
    resizeMode: 'contain',
    width: 44,
  },
  tokenCountBadge: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    borderColor: '#FFF3C2',
    borderRadius: 14,
    borderWidth: 2,
    minHeight: 28,
    justifyContent: 'center',
    minWidth: 28,
    paddingHorizontal: 4,
    paddingVertical: 2,
    position: 'absolute',
    right: -7,
    top: -8,
  },
  tokenCountText: {
    color: '#FFF3C2',
    fontSize: 15,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
    lineHeight: 18,
  },
  tokenMenuOverlay: {
    ...absoluteFillStyle,
    alignItems: 'center',
    backgroundColor: 'rgba(20, 0, 0, 0.56)',
    justifyContent: 'flex-end',
    padding: 12,
    zIndex: 90,
  },
  tokenMenuPanel: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 12,
    borderWidth: 3,
    gap: 8,
    padding: 10,
    ...createBoxShadowStyle(0, 5, 0, 'rgba(5, 5, 5, 0.45)'),
    width: '100%',
  },
  tokenMenuHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 2,
  },
  tokenMenuIcon: {
    height: 46,
    resizeMode: 'contain',
    width: 46,
  },
  tokenMenuHeaderText: {
    flex: 1,
  },
  tokenMenuTitle: {
    color: '#FFD329',
    fontSize: 20,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 23,
  },
  tokenMenuSubtitle: {
    color: '#FFF3C2',
    fontSize: 12,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  tokenMenuClose: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  tokenMenuCloseText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  tokenOption: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 9,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 9,
    minHeight: 58,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  disabledTokenOption: {
    opacity: 0.48,
  },
  tokenOptionCost: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderRadius: 23,
    borderWidth: 2,
    height: 46,
    justifyContent: 'center',
    width: 46,
  },
  tokenOptionCostIcon: {
    height: 36,
    resizeMode: 'contain',
    width: 36,
  },
  tokenOptionCostBadge: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    borderColor: '#FFF3C2',
    borderRadius: 13,
    borderWidth: 2,
    bottom: -4,
    height: 26,
    justifyContent: 'center',
    minWidth: 26,
    paddingHorizontal: 4,
    position: 'absolute',
    right: -4,
  },
  tokenOptionCostText: {
    color: '#FFF3C2',
    fontSize: 16,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 18,
  },
  tokenOptionBody: {
    flex: 1,
  },
  tokenOptionTitle: {
    color: '#210505',
    fontSize: 16,
    fontFamily: gameFontBlack,
    fontWeight: '900',
  },
  tokenOptionDescription: {
    color: '#7A220D',
    fontSize: 11,
    fontFamily: gameFontExtraBold,
    fontWeight: '800',
    lineHeight: 14,
  },
  disabledTokenOptionText: {
    color: '#7A5A45',
  },
  buttonGloss: {
    backgroundColor: '#FFFFFF',
    height: 18,
    left: 0,
    opacity: 0.24,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  buttonInnerShade: {
    backgroundColor: '#5A1308',
    bottom: 0,
    height: 9,
    left: 0,
    opacity: 0.18,
    position: 'absolute',
    right: 0,
  },
  rollText: {
    color: '#210505',
    fontSize: 32,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textShadowColor: '#FFF3C2',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  rollsLeftBadge: {
    alignItems: 'center',
    backgroundColor: '#E8B552',
    borderColor: '#9A3F0C',
    borderRadius: 5,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 3,
    height: 30,
    justifyContent: 'center',
    marginLeft: 12,
    minWidth: 58,
    paddingHorizontal: 7,
  },
  rollsLeftNumber: {
    color: '#7A220D',
    fontSize: 18,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 20,
  },
  rollsLeftLabel: {
    color: '#7A220D',
    fontSize: 9,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    lineHeight: 11,
  },
  playButton: {
    alignItems: 'center',
    backgroundColor: '#F12D22',
    borderColor: '#FFB000',
    borderRadius: 10,
    borderWidth: 3,
    height: 60,
    justifyContent: 'center',
    overflow: 'hidden',
    ...createBoxShadowStyle(0, 3, 0, 'rgba(5, 5, 5, 0.35)'),
  },
  playButtonWrap: {
    borderRadius: 10,
    flex: 1,
    height: 60,
  },
  playGloss: {
    backgroundColor: '#FFFFFF',
    height: 18,
    left: 0,
    opacity: 0.3,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  playText: {
    color: '#FFD329',
    fontSize: 28,
    fontFamily: gameFontBlack,
    fontWeight: '900',
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  disabledButton: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.72,
  },
});
