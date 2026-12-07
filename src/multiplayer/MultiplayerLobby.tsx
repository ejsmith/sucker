import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { reportError, reportErrorMessage } from '../monitoring/exceptionless';
import { loadComputerSession } from '../game/computerSessionStorage';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  Linking,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  type StyleProp,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  cancelRemoteGame,
  createGameAgainst,
  createRematch,
  jabRemoteGame,
  removeRemoteGame,
  subscribeToGameListChanges,
} from './games';
import { blockPlayer, listBlockedPlayers, unblockPlayer, type BlockedPlayer } from './blocks';
import { acceptInviteCode, createInviteGame } from './invites';
import { recoverPendingAvatar, removeAvatar, selectAvatar, uploadAvatar, type AvatarSource } from './avatars';
import { deleteCurrentAccount } from './account';
import {
  canRegisterWebPush,
  countGamesAwaitingTurn,
  hasWebPushVapidPublicKey,
  registerWebPushSubscription,
  syncAppBadgeCount,
} from './notifications';
import { searchProfiles } from './profiles';
import { useProfileAvatars } from './useProfileAvatars';
import { useSaltLevels } from './useSaltLevels';
import { getAllTimeOpponentRecord, getHeadToHeadStats, type AllTimeOpponentRecord } from './stats';
import { useMultiplayerSession } from './useMultiplayerSession';
import { AppleAccountSection } from './AppleAccountSection';
import { isLocalMultiplayerDevelopment } from './env';
import type { LocalTestPlayer } from './auth';
import { AppleSignInButton } from './AppleSignInButton';
import type { ProfileInput, RemoteGameRow } from './types';
import { canJabGame } from './jab';
import { getWaitStartedAt, sortActiveGames } from './gameOrder';
import { categoryLabels, getWinnerId, scoreCategories, startingSuckerTokens, totalScore, upperBonus } from '../game';
import { getPhoneStageStyle, shouldFillWebViewport } from '../ui/phoneStage';
import { PlayerProfilePage, StatsPage } from '../ui/StatsPage';
import { useAppActivity } from '../ui/useAppActivity';
import { runWithCleanup } from '../ui/runWithCleanup';
import { startRecoveryRefresh } from './gameRefresh';
import { useKeyboardStableWindowDimensions } from '../ui/useKeyboardStableWindowDimensions';
import { PlayerAvatar } from '../ui/PlayerAvatar';
import { SaltBadge } from '../ui/RageQuit';
import { getRageQuitReplyText } from '../../shared/rageQuit';
import { formatTurnTimeoutCountdown, turnTimeoutDays } from '../../shared/turnTimeout';
import { getGameCancelRole, type GameCancelRole } from '../../shared/gameCancellation';
import { Pressable } from '../ui/Pressable';
import { formatRecord } from '../ui/statsFormat';
import { useNetworkStatus } from '../network/NetworkProvider';
import {
  getLeaderboard,
  getShowOnLeaderboards,
  setShowOnLeaderboards,
  type LeaderboardBoard,
  type LeaderboardRow,
} from './community';
import { LeaderboardPanel } from './CommunityPages';

type SearchProfile = Awaited<ReturnType<typeof searchProfiles>>[number];
type HeadToHeadStatsSnapshot = Awaited<ReturnType<typeof getHeadToHeadStats>>;
type LobbyPage =
  | 'games'
  | 'profile'
  | 'password'
  | 'startFriend'
  | 'completedGames'
  | 'completedGameDetail'
  | 'completedGameStats'
  | 'community'
  | 'playerProfile'
  | 'blockedPlayers';
type WebNotificationPermission = 'default' | 'denied' | 'granted';
const publicInviteBaseUrl = 'https://play.sucker.games/invite';
const privacyPolicyUrl = 'https://play.sucker.games/privacy.html';
const webPushPromptDismissedAtKey = 'sucker.webPushPromptDismissedAt';
const webPushPromptSnoozeMs = 7 * 24 * 60 * 60 * 1_000;
const gameListRemoveActionWidth = 96;
const minimumVisibleRefreshMs = 450;
const pullRefreshMinimumMove = 14;
const pullRefreshTriggerDistance = 44;
const pullRefreshMaxDistance = 72;
const gameCardBorderWidth = 3;
const gameCardPadding = 6;
const gameCardActionGap = 3;
const gameCardActionWidth = 108;
const gameCardActionHeight = 36;
const minimumPasswordLength = 8;
const lobbyHeaderImage = require('../../assets/sucker-lobby-header.png');

// Rebuilt every render on purpose so it always sees the latest lobby state.
function createPullRefreshResponder({
  onCancel,
  onPull,
  onRefresh,
  shouldStart,
}: {
  onCancel: () => void;
  onPull: (distance: number) => void;
  onRefresh: () => void;
  shouldStart: (gestureState: { dx: number; dy: number }) => boolean;
}) {
  return PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gestureState) => shouldStart(gestureState),
    onMoveShouldSetPanResponderCapture: (_event, gestureState) => shouldStart(gestureState),
    onPanResponderMove: (_event, gestureState) => {
      onPull(Math.min(pullRefreshMaxDistance, Math.max(0, gestureState.dy * 0.55)));
    },
    onPanResponderRelease: (_event, gestureState) => {
      const releaseDistance = Math.min(pullRefreshMaxDistance, Math.max(0, gestureState.dy * 0.55));
      const shouldRefresh = releaseDistance >= pullRefreshTriggerDistance || gestureState.vy > 0.85;
      if (shouldRefresh) {
        onRefresh();
        return;
      }
      onCancel();
    },
    onPanResponderTerminate: onCancel,
  });
}

export function MultiplayerLobby({
  games,
  gamesProfileId,
  onGamesChange,
  onOpenGame,
  onPlayLocalDemo,
  onRefreshGames,
  requestedLeaderboard = null,
}: {
  games: RemoteGameRow[];
  gamesProfileId: string | null;
  onGamesChange: (profileId: string | null, games: RemoteGameRow[]) => void;
  onOpenGame: (gameId: string) => void;
  onPlayLocalDemo: (profile: { avatarUrl: string | null; displayName: string }) => void;
  onRefreshGames: (profileId: string) => Promise<RemoteGameRow[]>;
  requestedLeaderboard?: LeaderboardBoard | null;
}) {
  const { height: windowHeight, width: windowWidth } = useKeyboardStableWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const isAppActive = useAppActivity();
  const isFocused = useIsFocused();
  const {
    continueWithApple,
    endSession,
    error,
    isAppleAuthenticating,
    isAppleConnected,
    isConfigured,
    isLoading,
    isRestoringSession,
    isReconnecting,
    isSessionUnavailable,
    profile,
    refreshProfile,
    reconnectSession,
    saveProfile,
    sendSignInCode,
    signInAsLocalTestUser,
    signInWithPassword,
    session,
    updatePassword,
    verifySignInCode,
  } = useMultiplayerSession();
  const { consumeRecoveredActions, isOffline, recoveredActions } = useNetworkStatus();
  const showConnectionNotice = isOffline || isSessionUnavailable;
  const [email, setEmail] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [password, setPassword] = useState('');
  const [usePasswordLogin, setUsePasswordLogin] = useState(false);
  const [sentCodeEmail, setSentCodeEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [generatedInviteCode, setGeneratedInviteCode] = useState<string | null>(null);
  const [allTimeOpponentRecord, setAllTimeOpponentRecord] = useState<AllTimeOpponentRecord | null>(null);
  const [completedGameStats, setCompletedGameStats] = useState<HeadToHeadStatsSnapshot | null>(null);
  const [completedGamePlayerStatsTarget, setCompletedGamePlayerStatsTarget] = useState<'opponent' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchProfile[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullRefreshDistance, setPullRefreshDistance] = useState(0);
  const [isPullRefreshActive, setIsPullRefreshActive] = useState(false);
  // Bumped by the pull gesture; an effect runs the refresh so the gesture
  // handlers only touch state.
  const [pullRefreshRequest, setPullRefreshRequest] = useState(0);
  const handledPullRefreshRequest = useRef(0);
  const [webPushPromptDismissed, setWebPushPromptDismissed] = useState(readWebPushPromptDismissed);
  const [removeGameToConfirm, setRemoveGameToConfirm] = useState<RemoteGameRow | null>(null);
  // Null until loaded for the profile or blocked players page.
  const [blockedPlayers, setBlockedPlayers] = useState<BlockedPlayer[] | null>(null);
  const [blockedPlayerQuery, setBlockedPlayerQuery] = useState('');
  // Players unblocked on the blocked players page stay listed until it reloads,
  // so a mistaken tap can be undone in place.
  const [unblockedPlayerIds, setUnblockedPlayerIds] = useState<ReadonlySet<string>>(() => new Set());
  const [playerProfileReturnPage, setPlayerProfileReturnPage] = useState<'blockedPlayers' | 'community'>('community');
  const [selectedCompletedGameId, setSelectedCompletedGameId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [page, setCurrentPage] = useState<LobbyPage>('games');
  const [avatarPickerVisible, setAvatarPickerVisible] = useState(false);
  const [deleteAccountVisible, setDeleteAccountVisible] = useState(false);
  const [pendingAvatarUri, setPendingAvatarUri] = useState<string | null>(null);
  const [isGamesScrolled, setIsGamesScrolled] = useState(false);
  const [leaderboardBoard, setLeaderboardBoard] = useState<LeaderboardBoard>('rating');
  // The last loaded board. It is stale while a different board is selected.
  const [leaderboard, setLeaderboard] = useState<{
    board: LeaderboardBoard;
    error: string | null;
    rows: LeaderboardRow[];
  } | null>(null);
  const [playerProfileId, setPlayerProfileId] = useState<string | null>(null);
  // A game screen asks for a leaderboard through the route. Adjust state while
  // rendering, as React recommends for props that drive state.
  const [handledLeaderboardRequest, setHandledLeaderboardRequest] = useState<LeaderboardBoard | null>(null);
  if (requestedLeaderboard !== handledLeaderboardRequest) {
    setHandledLeaderboardRequest(requestedLeaderboard);
    if (requestedLeaderboard) {
      setLeaderboardBoard(requestedLeaderboard);
      setCurrentPage('community');
    }
  }
  const [showOnLeaderboards, setShowOnLeaderboardsState] = useState<boolean | null>(null);
  const setPage = useCallback((nextPage: LobbyPage) => {
    if (nextPage !== 'password') {
      setNewPassword('');
      setConfirmPassword('');
    }
    if (nextPage === 'blockedPlayers') {
      setBlockedPlayerQuery('');
      setUnblockedPlayerIds(new Set());
    }
    setCurrentPage(nextPage);
  }, []);
  const pendingAvatarRecoveryProfileId = useRef<string | null>(null);
  const pendingAvatarSource = useRef<AvatarSource | null>(null);
  const completedGameStatsBackHandler = useRef<(() => void) | null>(null);
  const refreshGamesInFlight = useRef<Promise<boolean> | null>(null);
  const latestGamesRefresh = useRef(0);
  const realtimeRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const profileId = profile?.id ?? session?.user.id ?? null;
  const [hasComputerSave, setHasComputerSave] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadComputerSession(profileId)
        .then((saved) => {
          if (active) setHasComputerSave(Boolean(saved && saved.game.phase !== 'complete'));
        })
        .catch((loadError: unknown) => {
          void reportError(loadError, { Operation: 'Check computer save' });
          if (active) setHasComputerSave(true);
        });
      return () => {
        active = false;
      };
    }, [profileId]),
  );
  const isGamesProfileMismatch = Boolean(profileId && gamesProfileId && gamesProfileId !== profileId);
  const visibleGames = useMemo(() => (isGamesProfileMismatch ? [] : games), [games, isGamesProfileMismatch]);
  // Refetch avatars and salt only when a game is added, removed or changes
  // status (a rage quit completes it), not on every roll or score.
  const gameListKey = visibleGames.map((game) => `${game.id}:${game.status}`).join('|');
  const profileAvatars = useProfileAvatars(
    [
      ...visibleGames.flatMap((game) => game.state.players.map((player) => player.id)),
      ...(profileId ? [profileId] : []),
    ],
    Boolean(session) && !isReconnecting && !isSessionUnavailable,
    gameListKey,
  );
  const saltLevels = useSaltLevels(
    [
      ...visibleGames.flatMap((game) => game.state.players.map((player) => player.id)),
      ...searchResults.slice(0, 5).map((result) => result.id),
      ...(profileId ? [profileId] : []),
    ],
    Boolean(session) && !isReconnecting && !isSessionUnavailable,
    gameListKey,
  );
  const shellStyle = getPhoneStageStyle(windowWidth, windowHeight, {
    fillNarrowViewport: Platform.OS !== 'web' || shouldFillWebViewport(windowWidth),
  });
  const shellSafeAreaStyle: StyleProp<ViewStyle> = {
    paddingBottom: Math.max(12, safeAreaInsets.bottom + 12),
    paddingTop: Math.max(12, safeAreaInsets.top + 4),
  };
  // Insets belong to the scrollable content, not its clipping viewport. This
  // keeps the first/last controls safe while letting cards scroll to the edge.
  const scrollSafeAreaStyle: StyleProp<ViewStyle> = {
    paddingBottom: Math.max(12, safeAreaInsets.bottom + 12) + 18,
    paddingTop: Math.max(12, safeAreaInsets.top + 4) + 8,
  };
  const needsScrollableStage =
    Platform.OS === 'web' && (shellStyle.height > windowHeight || shellStyle.width > windowWidth);
  const stageHostStableStyle: StyleProp<ViewStyle> =
    Platform.OS === 'web' && !needsScrollableStage
      ? { minHeight: shellStyle.height, minWidth: shellStyle.width }
      : null;

  const passwordIsLongEnough = newPassword.length >= minimumPasswordLength;
  const passwordsMatch = newPassword === confirmPassword;
  const canUpdatePassword = passwordIsLongEnough && confirmPassword.length > 0 && passwordsMatch;

  function renderSoloGame() {
    return (
      <View style={lobbyStyles.loginActionGroup}>
        <Text style={lobbyStyles.loginSectionTitle}>Solo Game</Text>
        <Pressable
          onPress={() =>
            onPlayLocalDemo({
              avatarUrl: profile?.avatar_url ?? null,
              displayName: profile?.display_name ?? 'Player',
            })
          }
          style={({ pressed }) => [lobbyStyles.soloButton, pressed && lobbyStyles.pressed]}
          testID="play-computer-button"
        >
          <Text style={lobbyStyles.soloButtonText}>{hasComputerSave ? 'Resume Computer Game' : 'Play Computer'}</Text>
        </Pressable>
      </View>
    );
  }

  function renderConnectionNotice(showComputer = false) {
    if (!showConnectionNotice) return null;
    return (
      <View
        accessibilityLiveRegion="polite"
        role="status"
        style={lobbyStyles.connectionNotice}
        testID="session-connection-notice"
      >
        <View style={lobbyStyles.connectionNoticeHeader}>
          <Text style={lobbyStyles.connectionNoticeTitle}>
            {isOffline ? 'You’re offline' : 'Connection interrupted'}
          </Text>
          {!isOffline && (
            <Pressable
              accessibilityRole="button"
              disabled={isReconnecting}
              onPress={() => void reconnectSession()}
              style={({ pressed }) => [lobbyStyles.connectionRetry, pressed && lobbyStyles.pressed]}
              testID="retry-session-button"
            >
              <Text style={lobbyStyles.connectionRetryText}>{isReconnecting ? 'Retrying…' : 'Retry'}</Text>
            </Pressable>
          )}
        </View>
        <Text style={lobbyStyles.connectionNoticeText}>
          {isOffline
            ? session
              ? 'Your sign-in is saved. Games will refresh when you’re back online.'
              : 'You can play the computer without an internet connection.'
            : session
              ? 'Your sign-in is saved. We’ll reconnect automatically. You can still play the computer.'
              : 'We’ll check your sign-in when the connection returns. You can still play the computer.'}
        </Text>
        {showComputer && (
          <Pressable
            onPress={() =>
              onPlayLocalDemo({
                avatarUrl: profile?.avatar_url ?? null,
                displayName: profile?.display_name ?? 'Player',
              })
            }
            style={({ pressed }) => [lobbyStyles.primaryButton, pressed && lobbyStyles.pressed]}
            testID="play-computer-button"
          >
            <Text style={lobbyStyles.primaryButtonText}>
              {hasComputerSave ? 'Resume Computer Game' : 'Play Computer'}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  function renderShell(children: ReactNode, scrollable = true) {
    const shell = (
      <View
        style={[lobbyStyles.shell, shellStyle, scrollable ? lobbyStyles.scrollShell : shellSafeAreaStyle]}
        testID="multiplayer-lobby-shell"
      >
        {children}
      </View>
    );

    // Keep the same ancestors when the keyboard makes the stage scrollable.
    // Reparenting the shell remounts its inputs and dismisses the keyboard.
    return (
      <View
        style={[lobbyStyles.stageHost, stageHostStableStyle, needsScrollableStage && lobbyStyles.scrollableStageHost]}
        testID={needsScrollableStage ? 'lobby-stage-scroll' : undefined}
      >
        <View style={[lobbyStyles.stageScrollContent, { minHeight: shellStyle.height, minWidth: shellStyle.width }]}>
          {shell}
        </View>
      </View>
    );
  }

  // Resolves false when the games could not be loaded. `fresh` skips joining a
  // request already in flight: one sent before the app was suspended can
  // resolve after resume with the list as it was before.
  const refreshGames = useCallback(
    async ({ surfaceError = true, fresh = false }: { surfaceError?: boolean; fresh?: boolean } = {}) => {
      if (!profileId) {
        return false;
      }

      if (refreshGamesInFlight.current && !fresh) {
        return refreshGamesInFlight.current;
      }

      const loadGamesAndRecord = async () => {
        const request = ++latestGamesRefresh.current;
        const [gamesResult, recordResult] = await Promise.allSettled([
          onRefreshGames(profileId),
          getAllTimeOpponentRecord(),
        ]);
        // A newer refresh started meanwhile; let it set the badge, record, and
        // any error.
        if (request !== latestGamesRefresh.current) {
          return;
        }
        if (gamesResult.status === 'rejected') {
          throw gamesResult.reason;
        }
        const nextGames = gamesResult.value;
        setNow(Date.now());
        await syncAppBadgeCount(countGamesAwaitingTurn(nextGames, profileId), profileId);
        if (recordResult.status === 'fulfilled') {
          setAllTimeOpponentRecord(recordResult.value);
        } else if (surfaceError) {
          setMessage(
            recordResult.reason instanceof Error ? recordResult.reason.message : 'Unable to load all-time record.',
          );
        }
      };
      const refresh: Promise<boolean> = runWithCleanup(
        () =>
          loadGamesAndRecord().then(
            () => true,
            (refreshError: unknown) => {
              if (surfaceError) {
                setMessage(reportErrorMessage(refreshError, 'Unable to refresh games.'));
              }
              return false;
            },
          ),
        () => {
          if (refreshGamesInFlight.current === refresh) {
            refreshGamesInFlight.current = null;
          }
        },
      );
      refreshGamesInFlight.current = refresh;
      return refresh;
    },
    [onRefreshGames, profileId],
  );

  useFocusEffect(
    useCallback(() => {
      if (!profile) {
        return;
      }

      const recovered = recoveredActions.filter((item) => item.actorId === profile.id);
      if (recovered.length === 0) {
        return;
      }

      const recoveredInvite = recovered.find(
        (item) =>
          item.action.type === 'create_invite' &&
          'inviteCode' in item.result &&
          typeof item.result.inviteCode === 'string',
      );
      // The stack keeps the lobby mounted behind a game. Only the focused
      // screen may consume recovery, so it cannot cancel that game's retry.
      const timer = setTimeout(() => {
        consumeRecoveredActions(recovered.map((item) => item.requestId));
        if (recoveredInvite && 'inviteCode' in recoveredInvite.result && recoveredInvite.result.inviteCode) {
          setGeneratedInviteCode(recoveredInvite.result.inviteCode);
          setMessage('Your recovered invite is ready to share.');
          setPage('startFriend');
        }
        void refreshGames({ surfaceError: false });
      }, 0);
      return () => clearTimeout(timer);
    }, [consumeRecoveredActions, profile, recoveredActions, refreshGames, setPage]),
  );

  useEffect(() => {
    if (page !== 'community' || !session) return;
    let active = true;
    getLeaderboard(leaderboardBoard)
      .then((rows) => {
        if (active) setLeaderboard({ board: leaderboardBoard, error: null, rows });
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        setLeaderboard({
          board: leaderboardBoard,
          error: loadError instanceof Error ? loadError.message : 'Refresh and try again.',
          rows: [],
        });
      });
    return () => {
      active = false;
    };
  }, [leaderboardBoard, page, session]);

  useEffect(() => {
    if ((page !== 'profile' && page !== 'blockedPlayers') || !profileId || !session) return;
    let active = true;
    listBlockedPlayers(profileId)
      .then((players) => {
        if (active) setBlockedPlayers(players);
      })
      .catch((blocksError) => {
        void reportError(blocksError, { Operation: 'Load blocked players' });
        if (active) setBlockedPlayers(null);
      });
    return () => {
      active = false;
    };
  }, [page, profileId, session]);

  useEffect(() => {
    if (page !== 'profile' || !profileId || !session) return;
    let active = true;
    getShowOnLeaderboards(profileId)
      .then((visible) => {
        if (active) setShowOnLeaderboardsState(visible);
      })
      .catch((visibilityError) => {
        void reportError(visibilityError, { Operation: 'Load leaderboard visibility' });
        if (active) setShowOnLeaderboardsState(null);
      });
    return () => {
      active = false;
    };
  }, [page, profileId, session]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (avatarPickerVisible) {
        setAvatarPickerVisible(false);
        return true;
      }
      if (removeGameToConfirm) {
        setRemoveGameToConfirm(null);
        return true;
      }
      if ((page === 'completedGameStats' || page === 'playerProfile') && completedGameStatsBackHandler.current) {
        completedGameStatsBackHandler.current();
        return true;
      }
      if (page === 'password' || page === 'blockedPlayers') {
        setMessage(null);
        setPage('profile');
        return true;
      }
      if (page === 'playerProfile') {
        setPage(playerProfileReturnPage);
        return true;
      }
      if (page !== 'games') {
        setPage('games');
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [avatarPickerVisible, page, playerProfileReturnPage, removeGameToConfirm, setPage]);

  useEffect(() => {
    if (!isLoading && !isRestoringSession && !isSessionUnavailable && !session) {
      onGamesChange(null, []);
    }
  }, [isLoading, isRestoringSession, isSessionUnavailable, onGamesChange, session]);

  useEffect(() => {
    if (!profile || pendingAvatarRecoveryProfileId.current === profile.id) return;
    pendingAvatarRecoveryProfileId.current = profile.id;
    let active = true;
    void recoverPendingAvatar()
      .then(async (selected) => {
        if (!selected || !active) return;
        setIsBusy(true);
        setPendingAvatarUri(selected.uri);
        const uploadPendingAvatar = async () => {
          await uploadAvatar(selected.uri, profile.avatar_url);
          if (active) {
            setMessage('Profile photo updated.');
            setPendingAvatarUri(null);
            setIsBusy(false);
          }
          await refreshProfile();
        };
        await runWithCleanup(
          () =>
            uploadPendingAvatar().catch((pendingError: unknown) => {
              if (active) {
                setMessage(reportErrorMessage(pendingError, 'Unable to recover the selected photo.'));
              }
            }),
          () => {
            if (active) {
              setPendingAvatarUri(null);
              setIsBusy(false);
            }
          },
        );
      })
      .catch((pendingError: unknown) => {
        if (active) {
          setMessage(reportErrorMessage(pendingError, 'Unable to recover the selected photo.'));
        }
      });
    return () => {
      active = false;
    };
  }, [profile, refreshProfile]);

  useEffect(() => {
    void syncAppBadgeCount(
      profile && !isGamesProfileMismatch ? countGamesAwaitingTurn(games, profile.id) : 0,
      profileId,
    );
  }, [games, isGamesProfileMismatch, profile, profileId]);

  useEffect(() => {
    // Browser tabs and PWA windows still need live turn counts while hidden.
    // A game screen stacked on top keeps the lobby mounted; it updates the
    // list itself, so the lobby stops polling until it is focused again.
    if (!session || !isFocused || (!isAppActive && Platform.OS !== 'web') || isReconnecting || isSessionUnavailable) {
      return;
    }

    // Coming back to the list (app resume, screen focus) needs current games.
    // The network can lag behind a resume, so retry soon instead of waiting
    // for the next poll.
    const cancelResumeRefresh = startRecoveryRefresh({
      refresh: async () => {
        if (!(await refreshGames({ surfaceError: false, fresh: true }))) {
          throw new Error('Unable to refresh games.');
        }
      },
      complete: () => undefined,
      onFailure: () => undefined,
      retryDelayMs: 2_000,
    });
    const unsubscribe = subscribeToGameListChanges(session.user.id, () => {
      if (realtimeRefreshTimer.current) {
        clearTimeout(realtimeRefreshTimer.current);
      }
      realtimeRefreshTimer.current = setTimeout(() => {
        realtimeRefreshTimer.current = null;
        void refreshGames({ surfaceError: false });
      }, 250);
    });
    const timer = setInterval(() => void refreshGames({ surfaceError: false }), 15_000);
    return () => {
      cancelResumeRefresh();
      unsubscribe();
      clearInterval(timer);
      if (realtimeRefreshTimer.current) {
        clearTimeout(realtimeRefreshTimer.current);
        realtimeRefreshTimer.current = null;
      }
    };
  }, [isAppActive, isFocused, isReconnecting, isSessionUnavailable, refreshGames, session]);

  useEffect(() => {
    if (!isAppActive || !isFocused) {
      return;
    }

    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [isAppActive, isFocused]);

  useEffect(() => {
    let isMounted = true;

    function handleInviteUrl(url: string | null) {
      const nextInviteCode = getInviteCodeFromUrl(url);
      if (!nextInviteCode || !isMounted) {
        return;
      }

      setInviteCode(nextInviteCode);
      setPage('startFriend');
    }

    void Linking.getInitialURL().then(handleInviteUrl);
    const subscription = Linking.addEventListener('url', (event) => handleInviteUrl(event.url));

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, [setPage]);

  function openLeaderboard(board: LeaderboardBoard) {
    setLeaderboardBoard(board);
    setPage('community');
  }

  async function runAction(action: () => Promise<void>) {
    setIsBusy(true);
    setMessage(null);
    await runWithCleanup(
      () =>
        action().catch((actionError: unknown) => {
          setMessage(reportErrorMessage(actionError, 'Something went wrong.', { Operation: 'Lobby action' }));
        }),
      () => setIsBusy(false),
    );
  }

  async function handleEnableWebNotifications() {
    if (!profile) {
      return;
    }

    await runAction(async () => {
      const result = await registerWebPushSubscription(profile.id);
      if (result) {
        setMessage('Browser notifications enabled.');
      }
    });
  }

  async function handleVisibleRefreshGames() {
    if (isOffline || isRefreshing) {
      return;
    }
    setIsRefreshing(true);
    await runWithCleanup(
      () => Promise.all([refreshGames(), waitForVisibleRefresh()]),
      () => setIsRefreshing(false),
    );
  }

  async function handlePullRefreshGesture() {
    setIsPullRefreshActive(true);
    setPullRefreshDistance(42);
    await runWithCleanup(handleVisibleRefreshGames, () => {
      setIsPullRefreshActive(false);
      setPullRefreshDistance(0);
    });
  }

  useEffect(() => {
    if (pullRefreshRequest === handledPullRefreshRequest.current) return;
    handledPullRefreshRequest.current = pullRefreshRequest;
    void handlePullRefreshGesture();
  });

  function handleDismissWebPushPrompt() {
    rememberWebPushPromptDismissed();
    setWebPushPromptDismissed(true);
  }

  async function handleSearchProfiles() {
    await runAction(async () => {
      const results = await searchProfiles(query);
      setSearchResults(results.filter((result) => result.id !== profile?.id));
    });
  }

  function handleChooseAvatarSource(source: AvatarSource) {
    if (Platform.OS === 'ios') {
      // UIKit drops a picker presented while this modal is still dismissing,
      // so wait for onDismiss before launching it.
      pendingAvatarSource.current = source;
      setAvatarPickerVisible(false);
      return;
    }
    void handleSelectAvatar(source);
  }

  function handleAvatarPickerDismiss() {
    const source = pendingAvatarSource.current;
    pendingAvatarSource.current = null;
    if (source) void handleSelectAvatar(source);
  }

  async function handleSelectAvatar(source: AvatarSource) {
    setAvatarPickerVisible(false);
    await runAction(async () => {
      const selected = await selectAvatar(source);
      if (!selected) return;
      setPendingAvatarUri(selected.uri);
      await runWithCleanup(
        async () => {
          await uploadAvatar(selected.uri, profile?.avatar_url);
          await refreshProfile();
          setMessage('Profile photo updated.');
        },
        () => setPendingAvatarUri(null),
      );
    });
  }

  async function handleRemoveAvatar() {
    setAvatarPickerVisible(false);
    await runAction(async () => {
      await removeAvatar(profile?.avatar_url);
      await refreshProfile();
      setPendingAvatarUri(null);
      setMessage('Profile photo removed.');
    });
  }

  function handleRemoveGame(game: RemoteGameRow) {
    setRemoveGameToConfirm(game);
  }

  async function confirmRemoveGame({ blockOpponent = false } = {}) {
    if (!removeGameToConfirm) {
      return;
    }

    const game = removeGameToConfirm;
    const isInvite = game.status === 'inviting';
    const cancelRole = profileId ? getGameCancelRole(game, profileId, startingSuckerTokens) : null;
    const opponentName = game.state.players.find((player) => player.id !== profileId)?.name ?? 'They';
    setRemoveGameToConfirm(null);
    await runAction(async () => {
      if (cancelRole) {
        await cancelRemoteGame(game.id, { blockOpponent });
      } else {
        await removeRemoteGame(game.id);
      }
      if (profileId) {
        onGamesChange(
          profileId,
          visibleGames.filter((currentGame) => currentGame.id !== game.id),
        );
      }
      setMessage(
        cancelRole === 'starter'
          ? 'Game cancelled.'
          : cancelRole === 'recipient'
            ? blockOpponent
              ? `Game declined. ${opponentName} can't start games with you.`
              : 'Game declined.'
            : isInvite
              ? 'Invite removed.'
              : 'Game removed.',
      );
      await refreshGames({ surfaceError: false });
    });
  }

  async function setPlayerBlocked(player: BlockedPlayer, blocked: boolean) {
    if (!profileId) return;
    await runAction(async () => {
      await (blocked ? blockPlayer : unblockPlayer)(profileId, player.id);
      setUnblockedPlayerIds((current) => {
        const next = new Set(current);
        if (blocked) next.delete(player.id);
        else next.add(player.id);
        return next;
      });
    });
  }

  async function handleJabGame(game: RemoteGameRow) {
    await runAction(async () => {
      await jabRemoteGame(game.id);
      if (profileId) {
        onGamesChange(
          profileId,
          visibleGames.map((currentGame) =>
            currentGame.current_player_id === game.current_player_id
              ? { ...currentGame, last_nudged_at: new Date().toISOString() }
              : currentGame,
          ),
        );
      }
      setMessage('Jab sent.');
      await refreshGames({ surfaceError: false });
    });
  }

  async function handleRematchGame(game: RemoteGameRow) {
    await runAction(async () => {
      await createRematch(game.id);
      await refreshGames({ surfaceError: false });
      setMessage('Rematch sent.');
      setSelectedCompletedGameId(null);
      setPage('games');
    });
  }

  async function handleSendCode() {
    const normalizedEmail = email.trim();
    await runAction(async () => {
      await sendSignInCode(normalizedEmail);
      setSentCodeEmail(normalizedEmail);
      setLoginCode('');
      setMessage('Check your email for your 6-digit Sucker! code.');
    });
  }

  async function handleVerifyCode() {
    const normalizedEmail = (sentCodeEmail ?? email).trim();
    const normalizedCode = loginCode.trim();
    await runAction(async () => {
      await verifySignInCode(normalizedEmail, normalizedCode);
      setMessage(null);
    });
  }

  async function handleLocalTestLogin(player: LocalTestPlayer) {
    await runAction(async () => {
      await signInAsLocalTestUser(player);
      setSentCodeEmail(null);
      setLoginCode('');
      setMessage(null);
    });
  }

  async function handlePasswordLogin() {
    await runAction(async () => {
      await signInWithPassword(email.trim(), password);
      setPassword('');
      setMessage(null);
    });
  }

  async function handleAppleLogin() {
    await runAction(async () => {
      await continueWithApple();
      setMessage(null);
    });
  }

  async function handleUpdatePassword() {
    await runAction(async () => {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setMessage('Password updated. You can now sign in with your email and password.');
    });
  }

  async function shareInviteLink() {
    if (!generatedInviteCode) {
      return;
    }

    const inviteLink = getInviteLink(generatedInviteCode);
    const inviteMessage = `Play Sucker! with me: ${inviteLink}`;
    setMessage(null);

    try {
      if (Platform.OS === 'web') {
        try {
          const didShare = await shareInviteLinkOnWeb(inviteLink, inviteMessage);
          if (didShare) {
            return;
          }
        } catch (webShareError) {
          if (isWebShareAbort(webShareError)) {
            return;
          }
          void reportError(webShareError, { Operation: 'Share invite on web' });
        }

        await copyTextToWebClipboard(inviteLink);
        setMessage('Invite link copied.');
        return;
      }

      await Share.share({
        message: inviteMessage,
        url: inviteLink,
      });
    } catch (shareError) {
      if (isWebShareAbort(shareError)) {
        return;
      }

      setMessage(reportErrorMessage(shareError, 'Unable to share invite.'));
    }
  }

  if (isRestoringSession || (!session && isSessionUnavailable)) {
    return renderShell(
      <>
        <View style={lobbyStyles.sessionRestoring} testID="session-restoring-screen">
          <SuckerLobbyTitle />
          {renderConnectionNotice()}
          {isRestoringSession && <ActivityIndicator accessibilityLabel="Restoring your session" color="#FFD329" />}
        </View>
        {renderSoloGame()}
      </>,
      false,
    );
  }

  if (!session) {
    const showLocalTestLogin = isLocalMultiplayerDevelopment();
    const isCodeSent = sentCodeEmail !== null;
    const isLoginBusy = isBusy || isLoading;
    const loginMessage = message ?? error;
    const isLoginActionDisabled =
      isLoginBusy ||
      (usePasswordLogin
        ? email.trim().length === 0 || password.length === 0
        : isCodeSent
          ? loginCode.trim().length < 6
          : email.trim().length === 0);
    const isEmailLoginBusy = isLoginBusy && !isAppleAuthenticating;
    const loginButtonLabel = isEmailLoginBusy
      ? usePasswordLogin
        ? 'Signing In...'
        : isCodeSent
          ? 'Verifying...'
          : 'Sending...'
      : usePasswordLogin
        ? 'Sign In'
        : isCodeSent
          ? 'Verify Code'
          : 'Send Code';

    return renderShell(
      <>
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <View style={lobbyStyles.loginActionGroup}>
          <Text style={lobbyStyles.loginSectionTitle}>Play Friends</Text>
          {Platform.OS === 'ios' && (
            <>
              <AppleSignInButton disabled={isLoginBusy || !isConfigured} onPress={() => void handleAppleLogin()} />
              <Text style={lobbyStyles.accountHelpText}>
                Already play? Sign in with email, then connect Apple in Profile to keep your games.
              </Text>
              <Text style={lobbyStyles.loginDividerText}>or use email</Text>
            </>
          )}
          {!usePasswordLogin && isCodeSent && <Text style={lobbyStyles.subtleText}>Code sent to {sentCodeEmail}</Text>}
          <TextInput
            autoCapitalize="none"
            autoComplete="email"
            editable={usePasswordLogin || !isCodeSent}
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor="#8A4B12"
            style={lobbyStyles.input}
            testID="login-email-input"
            value={email}
          />
          {usePasswordLogin && (
            <TextInput
              autoCapitalize="none"
              autoComplete="current-password"
              editable={!isLoginBusy}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor="#8A4B12"
              secureTextEntry
              style={lobbyStyles.input}
              testID="login-password-input"
              textContentType="password"
              value={password}
            />
          )}
          {!usePasswordLogin && isCodeSent && (
            <TextInput
              autoCapitalize="none"
              editable={!isLoginBusy}
              autoComplete="one-time-code"
              keyboardType="number-pad"
              maxLength={6}
              onChangeText={(value) => setLoginCode(value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Sign-in code"
              placeholderTextColor="#8A4B12"
              style={[lobbyStyles.input, lobbyStyles.codeInput]}
              testID="login-code-input"
              textContentType="oneTimeCode"
              value={loginCode}
            />
          )}
          <Pressable
            disabled={isLoginActionDisabled}
            onPress={() =>
              void (usePasswordLogin ? handlePasswordLogin() : isCodeSent ? handleVerifyCode() : handleSendCode())
            }
            style={({ pressed }) => [
              lobbyStyles.primaryButton,
              isLoginActionDisabled && lobbyStyles.primaryButtonDisabled,
              pressed && lobbyStyles.pressed,
            ]}
            testID={
              usePasswordLogin ? 'password-sign-in-button' : isCodeSent ? 'verify-code-button' : 'send-code-button'
            }
          >
            <View style={lobbyStyles.primaryButtonContent}>
              {isEmailLoginBusy && <ActivityIndicator color="#210505" size="small" />}
              <Text style={lobbyStyles.primaryButtonText}>{loginButtonLabel}</Text>
            </View>
          </Pressable>
          {!usePasswordLogin && isCodeSent && (
            <View style={lobbyStyles.loginLinksRow}>
              <Pressable
                disabled={isLoginBusy}
                onPress={() => void handleSendCode()}
                style={({ pressed }) => [lobbyStyles.localLink, pressed && lobbyStyles.pressed]}
              >
                <Text style={lobbyStyles.localLinkText}>Resend code</Text>
              </Pressable>
              <Pressable
                disabled={isLoginBusy}
                onPress={() => {
                  setSentCodeEmail(null);
                  setLoginCode('');
                  setMessage(null);
                }}
                style={({ pressed }) => [lobbyStyles.localLink, pressed && lobbyStyles.pressed]}
              >
                <Text style={lobbyStyles.localLinkText}>Different email</Text>
              </Pressable>
            </View>
          )}
          {!isCodeSent && (
            <Pressable
              disabled={isLoginBusy}
              onPress={() => {
                setUsePasswordLogin((current) => !current);
                setPassword('');
                setMessage(null);
              }}
              style={({ pressed }) => [lobbyStyles.localLink, pressed && lobbyStyles.pressed]}
              testID="toggle-password-login"
            >
              <Text style={lobbyStyles.localLinkText}>
                {usePasswordLogin ? 'Use an email code' : 'Sign in with a password'}
              </Text>
            </Pressable>
          )}
          {loginMessage && <Text style={lobbyStyles.message}>{loginMessage}</Text>}
        </View>
        <View style={lobbyStyles.loginDividerRow}>
          <View style={lobbyStyles.loginDivider} />
          <Text style={lobbyStyles.loginDividerText}>or</Text>
          <View style={lobbyStyles.loginDivider} />
        </View>
        {renderSoloGame()}
        {showLocalTestLogin && (
          <View style={lobbyStyles.localTestLoginGroup} testID="local-test-login">
            <Text style={lobbyStyles.localTestLoginTitle}>Local Testing</Text>
            <View style={lobbyStyles.localTestLoginButtons}>
              {([1, 2] as const).map((player) => (
                <Pressable
                  disabled={isLoginBusy}
                  key={player}
                  onPress={() => void handleLocalTestLogin(player)}
                  style={({ pressed }) => [
                    lobbyStyles.localTestLoginButton,
                    isLoginBusy && lobbyStyles.primaryButtonDisabled,
                    pressed && lobbyStyles.pressed,
                  ]}
                  testID={`local-test-login-${player}`}
                >
                  <Text style={lobbyStyles.localTestLoginButtonText}>Login as Test {player}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </>,
      false,
    );
  }

  if (session.user.app_metadata.provider === 'apple' && (!profile || profile.id !== session.user.id)) {
    return renderShell(
      <View style={[lobbyStyles.scrollContent, lobbyStyles.sessionRestoring]} testID="apple-profile-loading">
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ActivityIndicator color="#FFD329" />
        <Text style={lobbyStyles.message}>{message ?? error ?? 'Loading your profile...'}</Text>
        <Pressable
          disabled={isBusy || isLoading}
          onPress={() =>
            void runAction(async () => {
              await refreshProfile();
            })
          }
          style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
          testID="retry-profile-button"
        >
          <Text style={lobbyStyles.signOutText}>Retry</Text>
        </Pressable>
        <Pressable
          disabled={isBusy || isLoading}
          onPress={() => void endSession()}
          style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
        >
          <Text style={lobbyStyles.signOutText}>Sign Out</Text>
        </Pressable>
        {renderSoloGame()}
      </View>,
      false,
    );
  }

  if (profile?.id === session.user.id && profile.needs_profile_setup === true) {
    return renderShell(
      <ScrollView
        key="profile-setup"
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
        testID="profile-setup-page"
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ProfileSetupForm
          key={session.user.id}
          onSave={async (input) => {
            await saveProfile(input);
            setMessage(null);
            if (page !== 'startFriend') setPage('games');
          }}
          onSignOut={endSession}
        />
        {renderSoloGame()}
      </ScrollView>,
    );
  }

  const activeProfileId = profileId ?? session.user.id;
  const isGameListReady = gamesProfileId === activeProfileId;
  // Finished games stay here until this player has seen how they ended.
  const activeGames = sortActiveGames(
    visibleGames.filter((game) => game.status !== 'complete' || game.has_unseen_result),
    activeProfileId,
  );
  const completedGames = sortCompletedGames(
    visibleGames.filter((game) => game.status === 'complete' && !game.has_unseen_result),
  ).slice(0, 25);
  const unfinishedGameCount = activeGames.filter((game) => game.status !== 'complete').length;
  const webPushPromptVisible = Boolean(
    profile &&
    !showConnectionNotice &&
    unfinishedGameCount > 0 &&
    !webPushPromptDismissed &&
    canOfferWebPushPrompt() &&
    getWebNotificationPermission() === 'default',
  );
  const selectedCompletedGame = selectedCompletedGameId
    ? visibleGames.find((game) => game.id === selectedCompletedGameId && game.status === 'complete')
    : null;
  async function handleOpenCompletedGameStats(game: RemoteGameRow, playerStatsTarget: 'opponent' | null) {
    const { opponent } = getGamePlayers(game, activeProfileId);
    if (!opponent) {
      setMessage('Stats are unavailable for this game.');
      return;
    }

    await runAction(async () => {
      setCompletedGameStats(await getHeadToHeadStats(opponent.id));
      setCompletedGamePlayerStatsTarget(playerStatsTarget);
      setSelectedCompletedGameId(game.id);
      setPage('completedGameStats');
    });
  }

  const playerName = profile?.display_name ?? getPlayerNameFromGames(visibleGames, activeProfileId) ?? 'Player';
  const usesWebPullRefresh = Platform.OS === 'web';
  const pullRefreshReady = pullRefreshDistance >= pullRefreshTriggerDistance;
  const pullRefreshVisible = usesWebPullRefresh && (pullRefreshDistance > 0 || isPullRefreshActive);
  const shouldStartPullRefreshGesture = (gestureState: { dx: number; dy: number }) => {
    if (!usesWebPullRefresh || page !== 'games' || isOffline || isRefreshing || isGamesScrolled) {
      return false;
    }

    const pullingDown = gestureState.dy > pullRefreshMinimumMove;
    const mostlyVertical = Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.25;
    return pullingDown && mostlyVertical;
  };
  const gamesPullRefreshResponder = createPullRefreshResponder({
    onCancel: () => {
      setIsPullRefreshActive(false);
      setPullRefreshDistance(0);
    },
    onPull: setPullRefreshDistance,
    onRefresh: () => setPullRefreshRequest((request) => request + 1),
    shouldStart: shouldStartPullRefreshGesture,
  });

  if (page === 'completedGames') {
    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        refreshControl={
          <RefreshControl
            colors={['#FFD329']}
            enabled={!isOffline}
            onRefresh={() => void handleVisibleRefreshGames()}
            progressBackgroundColor="#210505"
            refreshing={isRefreshing}
            tintColor="#FFD329"
          />
        }
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Completed Games" onBack={() => setPage('games')} />
        <AllTimeRecordCard record={allTimeOpponentRecord} />

        <View style={lobbyStyles.panel}>
          <View style={lobbyStyles.panelHeader}>
            <Text style={lobbyStyles.sectionTitle}>Last 25</Text>
            <Pressable
              disabled={isRefreshing}
              onPress={() => void handleVisibleRefreshGames()}
              style={({ pressed }) => [
                lobbyStyles.refreshButton,
                isRefreshing && lobbyStyles.refreshButtonRefreshing,
                pressed && !isRefreshing && lobbyStyles.pressed,
              ]}
              testID="refresh-completed-games-button"
            >
              {isRefreshing ? (
                <View style={lobbyStyles.refreshButtonContent}>
                  <ActivityIndicator color="#210505" size="small" />
                  <Text numberOfLines={1} style={lobbyStyles.refreshText}>
                    Refreshing
                  </Text>
                </View>
              ) : (
                <Text numberOfLines={1} style={lobbyStyles.refreshText}>
                  Refresh
                </Text>
              )}
            </Pressable>
          </View>

          {completedGames.length === 0 ? (
            <View style={lobbyStyles.emptyState}>
              <Text style={lobbyStyles.emptyTitle}>No completed games yet</Text>
              <Text style={lobbyStyles.emptyBody}>Finished games with friends will show up here.</Text>
            </View>
          ) : (
            completedGames.map((game) => (
              <CompletedGameListItem
                avatarUrl={profileAvatars[game.state.players.find((player) => player.id !== activeProfileId)?.id ?? '']}
                game={game}
                isBusy={isBusy || isLoading}
                key={game.id}
                onOpenGame={(completedGame) => {
                  setSelectedCompletedGameId(completedGame.id);
                  setPage('completedGameDetail');
                }}
                onRematchGame={handleRematchGame}
                opponentSaltLevel={saltLevels.get(getGamePlayers(game, activeProfileId).opponent?.id ?? '') ?? 0}
                profileId={activeProfileId}
              />
            ))
          )}
        </View>

        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
      </ScrollView>,
    );
  }

  if (page === 'completedGameDetail') {
    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Score Card" onBack={() => setPage('completedGames')} />

        {selectedCompletedGame ? (
          <CompletedGameScorecard
            avatarUrl={profileAvatars[getGamePlayers(selectedCompletedGame, activeProfileId).opponent?.id ?? '']}
            game={selectedCompletedGame}
            isBusy={isBusy || isLoading}
            onOpenPlayerStats={(game) => void handleOpenCompletedGameStats(game, 'opponent')}
            onOpenStats={(game) => void handleOpenCompletedGameStats(game, null)}
            onRematchGame={handleRematchGame}
            opponentSaltLevel={
              saltLevels.get(getGamePlayers(selectedCompletedGame, activeProfileId).opponent?.id ?? '') ?? 0
            }
            profileId={activeProfileId}
          />
        ) : (
          <View style={lobbyStyles.panel}>
            <View style={lobbyStyles.emptyState}>
              <Text style={lobbyStyles.emptyTitle}>Game not found</Text>
              <Text style={lobbyStyles.emptyBody}>Refresh completed games and try again.</Text>
            </View>
          </View>
        )}

        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
      </ScrollView>,
    );
  }

  if (page === 'completedGameStats') {
    const { me, opponent } = selectedCompletedGame
      ? getGamePlayers(selectedCompletedGame, activeProfileId)
      : { me: null, opponent: null };

    if (selectedCompletedGame && me && opponent) {
      return renderShell(
        <View style={lobbyStyles.fullPageContent} testID="completed-game-stats-safe-host">
          <StatsPage
            currentOpponentAvatarUrl={profileAvatars[opponent.id]}
            currentOpponentName={opponent.name}
            currentOpponentProfileId={opponent.id}
            currentPlayerAvatarUrl={profileAvatars[me.id] ?? profile?.avatar_url}
            currentPlayerName={me.name}
            currentPlayerOverallStats={completedGameStats?.mineOverall ?? null}
            currentPlayerProfileId={me.id}
            currentScore={totalScore(me.scorecard)}
            nestedBackHandlerRef={completedGameStatsBackHandler}
            onClose={() => setPage('completedGameDetail')}
            onOpenLeaderboard={openLeaderboard}
            onStartGameAgainst={async (opponentProfileId) => {
              const result = await createGameAgainst(opponentProfileId);
              await refreshGames({ surfaceError: false });
              onOpenGame(result.game.id);
            }}
            opponentOverallStats={completedGameStats?.opponentOverall ?? null}
            opponentScore={totalScore(opponent.scorecard)}
            opponentStats={completedGameStats?.opponent ?? null}
            playerStatsTarget={completedGamePlayerStatsTarget}
            stats={completedGameStats?.mine ?? null}
            statsKind="headToHead"
          />
        </View>,
        false,
      );
    }

    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Stats" onBack={() => setPage('completedGames')} />
        <View style={lobbyStyles.panel}>
          <View style={lobbyStyles.emptyState}>
            <Text style={lobbyStyles.emptyTitle}>Stats unavailable</Text>
            <Text style={lobbyStyles.emptyBody}>Refresh completed games and try again.</Text>
          </View>
        </View>
      </ScrollView>,
    );
  }

  if (page === 'community') {
    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
        testID="community-page"
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Hall of Suckers" onBack={() => setPage('games')} />
        <LeaderboardPanel
          board={leaderboardBoard}
          error={leaderboard?.board === leaderboardBoard ? leaderboard.error : null}
          isLoading={leaderboard?.board !== leaderboardBoard}
          onBoardChange={setLeaderboardBoard}
          onOpenPlayer={(playerId) => {
            setMessage(null);
            setPlayerProfileId(playerId);
            setPlayerProfileReturnPage('community');
            setPage('playerProfile');
          }}
          rows={leaderboard?.board === leaderboardBoard ? leaderboard.rows : []}
        />
        <Text style={lobbyStyles.message}>
          Only multiplayer games count. Tap a player to see their stats and feats.
        </Text>
      </ScrollView>,
    );
  }

  if (page === 'playerProfile' && playerProfileId) {
    const row = leaderboard?.rows.find((candidate) => candidate.player_id === playerProfileId);
    const blockedPlayer = blockedPlayers?.find((candidate) => candidate.id === playerProfileId);
    return renderShell(
      <View style={lobbyStyles.fullPageContent} testID="player-profile-safe-host">
        <PlayerProfilePage
          currentUserProfileId={profileId ?? undefined}
          nestedBackHandlerRef={completedGameStatsBackHandler}
          onClose={() => setPage(playerProfileReturnPage)}
          onOpenLeaderboard={openLeaderboard}
          onStartGameAgainst={async (opponentProfileId) => {
            const result = await createGameAgainst(opponentProfileId);
            await refreshGames({ surfaceError: false });
            onOpenGame(result.game.id);
          }}
          profileAvatarUrl={row?.avatar_url ?? blockedPlayer?.avatarUrl ?? profileAvatars[playerProfileId]}
          profileId={playerProfileId}
          profileName={row?.display_name ?? blockedPlayer?.displayName ?? 'Player'}
        />
      </View>,
      false,
    );
  }

  if (page === 'startFriend') {
    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Start With Friend" onBack={() => setPage('games')} />

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Find By Username</Text>
          <View style={lobbyStyles.row}>
            <TextInput
              autoCapitalize="none"
              onChangeText={setQuery}
              placeholder="Username or name"
              placeholderTextColor="#8A4B12"
              style={[lobbyStyles.input, lobbyStyles.flexInput]}
              testID="profile-search-input"
              value={query}
            />
            <Pressable
              disabled={isBusy || query.trim().length < 2}
              onPress={() => void handleSearchProfiles()}
              style={({ pressed }) => [lobbyStyles.smallButton, pressed && lobbyStyles.pressed]}
              testID="profile-search-button"
            >
              <Text style={lobbyStyles.smallButtonText}>Find</Text>
            </Pressable>
          </View>
          {searchResults.slice(0, 5).map((result) => (
            <View key={result.id} style={lobbyStyles.resultRow}>
              <PlayerAvatar avatarUrl={result.avatar_url} name={result.display_name} size={34} />
              <View style={lobbyStyles.resultTextBlock}>
                <View style={lobbyStyles.nameRow}>
                  <Text numberOfLines={1} style={[lobbyStyles.resultName, lobbyStyles.nameRowText]}>
                    {result.display_name}
                  </Text>
                  <SaltBadge level={saltLevels.get(result.id) ?? 0} size={11} />
                </View>
                {result.username && (
                  <Text numberOfLines={1} style={lobbyStyles.resultUsername}>
                    @{result.username}
                  </Text>
                )}
              </View>
              <Pressable
                disabled={isBusy}
                onPress={() =>
                  void runAction(async () => {
                    await createGameAgainst(result.id);
                    await refreshGames();
                    setMessage(`Game started with ${result.display_name}.`);
                    setPage('games');
                  })
                }
                style={({ pressed }) => [lobbyStyles.smallButton, pressed && lobbyStyles.pressed]}
                testID={`profile-play-${result.id}`}
              >
                <Text style={lobbyStyles.smallButtonText}>Play</Text>
              </Pressable>
            </View>
          ))}
        </View>

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Join By Invite Code</Text>
          <View style={lobbyStyles.row}>
            <TextInput
              autoCapitalize="characters"
              onChangeText={setInviteCode}
              placeholder="Invite code"
              placeholderTextColor="#8A4B12"
              style={[lobbyStyles.input, lobbyStyles.flexInput]}
              testID="invite-code-input"
              value={inviteCode}
            />
            <Pressable
              disabled={isBusy || inviteCode.trim().length === 0}
              onPress={() =>
                void runAction(async () => {
                  await acceptInviteCode(inviteCode);
                  setInviteCode('');
                  await refreshGames();
                  setMessage('Invite accepted.');
                  setPage('games');
                })
              }
              style={({ pressed }) => [lobbyStyles.smallButton, pressed && lobbyStyles.pressed]}
              testID="join-invite-button"
            >
              <Text style={lobbyStyles.smallButtonText}>Join</Text>
            </Pressable>
          </View>
        </View>

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Create Invite Link</Text>
          <Pressable
            disabled={isBusy}
            onPress={() =>
              void runAction(async () => {
                const result = await createInviteGame();
                setGeneratedInviteCode(result.inviteCode ?? null);
                await refreshGames();
              })
            }
            style={({ pressed }) => [lobbyStyles.secondaryButton, pressed && lobbyStyles.pressed]}
            testID="create-invite-button"
          >
            <Text style={lobbyStyles.secondaryButtonText}>Create Link</Text>
          </Pressable>
          {generatedInviteCode && (
            <View style={lobbyStyles.inviteLinkBlock}>
              <Text style={lobbyStyles.inviteCode} testID="generated-invite-code">
                {generatedInviteCode}
              </Text>
              <Text selectable style={lobbyStyles.inviteLinkText}>
                {getInviteLink(generatedInviteCode)}
              </Text>
              <Pressable
                onPress={() => void shareInviteLink()}
                style={({ pressed }) => [lobbyStyles.primaryButton, pressed && lobbyStyles.pressed]}
                testID="share-invite-button"
              >
                <Text style={lobbyStyles.primaryButtonText}>Share Invite</Text>
              </Pressable>
            </View>
          )}
        </View>

        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
      </ScrollView>,
    );
  }

  if (page === 'blockedPlayers') {
    const query = blockedPlayerQuery.trim().toLowerCase().replace(/^@/, '');
    const visibleBlockedPlayers = (blockedPlayers ?? []).filter(
      (player) =>
        !query ||
        player.displayName.toLowerCase().includes(query) ||
        Boolean(player.username?.toLowerCase().includes(query)),
    );
    const stillBlockedCount = (blockedPlayers ?? []).filter((player) => !unblockedPlayerIds.has(player.id)).length;
    return renderShell(
      <ScrollView
        key="blockedPlayers"
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
        testID="blocked-players-page"
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader
          title="Blocked Players"
          onBack={() => {
            setMessage(null);
            setPage('profile');
          }}
        />
        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.blockedIntro}>
            {
              "Blocked players can't start games, rematches or invites with you, and you can't with them. Games already going keep going."
            }
          </Text>
          {blockedPlayers === null ? (
            <ActivityIndicator color="#FFD329" />
          ) : blockedPlayers.length === 0 ? (
            <View style={lobbyStyles.emptyState} testID="blocked-players-empty">
              <Text style={lobbyStyles.emptyTitle}>Nobody blocked</Text>
              <Text style={lobbyStyles.emptyBody}>
                Block someone from their player card, or when you decline a game they started.
              </Text>
            </View>
          ) : (
            <>
              <Text style={lobbyStyles.blockedCount} testID="blocked-players-count">
                {stillBlockedCount === 1 ? '1 player blocked' : `${stillBlockedCount} players blocked`}
              </Text>
              {blockedPlayers.length > 6 && (
                <TextInput
                  accessibilityLabel="Search blocked players"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setBlockedPlayerQuery}
                  placeholder="Search by name or @username"
                  placeholderTextColor="#8A4B12"
                  style={lobbyStyles.input}
                  testID="blocked-players-search"
                  value={blockedPlayerQuery}
                />
              )}
              <View style={lobbyStyles.blockedList}>
                {visibleBlockedPlayers.map((player, index) => {
                  const isUnblocked = unblockedPlayerIds.has(player.id);
                  return (
                    <View
                      key={player.id}
                      style={[lobbyStyles.blockedRow, index > 0 && lobbyStyles.blockedRowDivider]}
                      testID={`blocked-player-${player.id}`}
                    >
                      <Pressable
                        accessibilityHint="Opens their player card"
                        accessibilityLabel={player.displayName}
                        onPress={() => {
                          setMessage(null);
                          setPlayerProfileId(player.id);
                          setPlayerProfileReturnPage('blockedPlayers');
                          setPage('playerProfile');
                        }}
                        style={({ pressed }) => [
                          lobbyStyles.blockedRowIdentity,
                          isUnblocked && lobbyStyles.blockedRowUnblocked,
                          pressed && lobbyStyles.pressed,
                        ]}
                      >
                        <PlayerAvatar avatarUrl={player.avatarUrl} name={player.displayName} size={40} />
                        <View style={lobbyStyles.resultTextBlock}>
                          <Text numberOfLines={1} style={lobbyStyles.resultName}>
                            {player.displayName}
                          </Text>
                          {player.username && (
                            <Text numberOfLines={1} style={lobbyStyles.resultUsername}>
                              @{player.username}
                            </Text>
                          )}
                          <Text numberOfLines={1} style={lobbyStyles.blockedRowDetail}>
                            {isUnblocked ? 'Unblocked' : `Blocked ${formatBlockedDate(player.blockedAt)}`}
                          </Text>
                        </View>
                      </Pressable>
                      <Pressable
                        accessibilityLabel={
                          isUnblocked ? `Block ${player.displayName}` : `Unblock ${player.displayName}`
                        }
                        accessibilityRole="button"
                        disabled={isBusy}
                        onPress={() => void setPlayerBlocked(player, isUnblocked)}
                        style={({ pressed }) => [
                          lobbyStyles.blockedRowButton,
                          isUnblocked && lobbyStyles.blockedRowButtonBlock,
                          isBusy && lobbyStyles.primaryButtonDisabled,
                          pressed && lobbyStyles.pressed,
                        ]}
                        testID={`${isUnblocked ? 'block' : 'unblock'}-player-${player.id}`}
                      >
                        <Text
                          style={[
                            lobbyStyles.blockedRowButtonText,
                            isUnblocked && lobbyStyles.blockedRowButtonBlockText,
                          ]}
                        >
                          {isUnblocked ? 'Block' : 'Unblock'}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
                {visibleBlockedPlayers.length === 0 && (
                  <Text
                    style={lobbyStyles.blockedNoMatches}
                  >{`No blocked players match "${blockedPlayerQuery.trim()}".`}</Text>
                )}
              </View>
            </>
          )}
        </View>
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
      </ScrollView>,
    );
  }

  if (page === 'password') {
    return renderShell(
      <ScrollView
        key="password"
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
        testID="password-page"
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader
          title="Password"
          onBack={() => {
            setMessage(null);
            setPage('profile');
          }}
        />
        <View style={lobbyStyles.panel}>
          <View style={lobbyStyles.accountPasswordSection} testID="account-password-section">
            <Text style={lobbyStyles.accountHelpText}>
              Set a password to sign in with your email instead of a code. You can also use this form to change it.
            </Text>
            {session.user.email && (
              <Text
                ellipsizeMode="middle"
                numberOfLines={1}
                selectable
                style={lobbyStyles.accountEmail}
                testID="account-email"
              >
                {session.user.email}
              </Text>
            )}
            <View style={lobbyStyles.profileField}>
              <Text style={lobbyStyles.profileFieldLabel}>New password</Text>
              <TextInput
                accessibilityLabel="New password"
                autoCapitalize="none"
                autoComplete="new-password"
                editable={!isBusy}
                onChangeText={setNewPassword}
                placeholder="At least 8 characters"
                placeholderTextColor="#8A4B12"
                secureTextEntry
                style={lobbyStyles.input}
                testID="new-password-input"
                textContentType="newPassword"
                value={newPassword}
              />
            </View>
            <View style={lobbyStyles.profileField}>
              <Text style={lobbyStyles.profileFieldLabel}>Confirm password</Text>
              <TextInput
                accessibilityLabel="Confirm password"
                autoCapitalize="none"
                autoComplete="new-password"
                editable={!isBusy}
                onChangeText={setConfirmPassword}
                placeholder="Enter it again"
                placeholderTextColor="#8A4B12"
                secureTextEntry
                style={lobbyStyles.input}
                testID="confirm-password-input"
                textContentType="newPassword"
                value={confirmPassword}
              />
            </View>
            {newPassword.length > 0 && !passwordIsLongEnough && (
              <Text style={lobbyStyles.passwordHint}>Password must be at least 8 characters.</Text>
            )}
            {confirmPassword.length > 0 && !passwordsMatch && (
              <Text style={lobbyStyles.passwordHint}>Passwords do not match.</Text>
            )}
            <Pressable
              disabled={isBusy || !canUpdatePassword}
              onPress={() => void handleUpdatePassword()}
              style={({ pressed }) => [
                lobbyStyles.primaryButton,
                (isBusy || !canUpdatePassword) && lobbyStyles.primaryButtonDisabled,
                pressed && lobbyStyles.pressed,
              ]}
              testID="set-password-button"
            >
              <Text style={lobbyStyles.primaryButtonText}>Set or Change Password</Text>
            </Pressable>
          </View>
        </View>
        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
      </ScrollView>,
    );
  }

  if (page === 'profile') {
    return renderShell(
      <ScrollView
        contentContainerStyle={[lobbyStyles.scrollContent, scrollSafeAreaStyle]}
        refreshControl={
          <RefreshControl
            colors={['#FFD329']}
            onRefresh={() => void handleVisibleRefreshGames()}
            progressBackgroundColor="#210505"
            refreshing={isRefreshing}
            tintColor="#FFD329"
          />
        }
        showsVerticalScrollIndicator={false}
        style={lobbyStyles.scroll}
      >
        <SuckerLobbyTitle />
        {renderConnectionNotice()}
        <ScreenHeader title="Profile" onBack={() => setPage('games')} />

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Player Info</Text>
          <View style={lobbyStyles.profileAvatarSection} testID="profile-avatar-section">
            <Pressable
              accessibilityLabel="Change profile photo"
              disabled={isBusy}
              onPress={() => setAvatarPickerVisible(true)}
              style={({ pressed }) => [lobbyStyles.profileAvatarButton, pressed && lobbyStyles.pressed]}
              testID="profile-avatar-button"
            >
              <PlayerAvatar
                avatarUrl={pendingAvatarUri ?? profile?.avatar_url}
                name={displayName || 'Player'}
                size={92}
                testID="profile-avatar"
              />
              {isBusy && pendingAvatarUri ? (
                <View style={lobbyStyles.avatarBusyOverlay}>
                  <ActivityIndicator color="#FFD329" />
                </View>
              ) : (
                <View style={lobbyStyles.avatarEditBadge}>
                  <Text style={lobbyStyles.avatarEditBadgeText}>Edit</Text>
                </View>
              )}
            </Pressable>
            <Text style={lobbyStyles.avatarHelpText}>Tap to add or change your photo</Text>
          </View>
          <ProfileNameFields
            disabled={isBusy}
            displayName={displayName}
            setDisplayName={setDisplayName}
            setUsername={setUsername}
            username={username}
          />
          <Pressable
            disabled={isBusy || displayName.trim().length === 0}
            onPress={() =>
              void runAction(async () => {
                await saveProfile({
                  displayName: displayName.trim(),
                  username: username.trim() || null,
                });
                setMessage('Profile saved.');
                void refreshGames({ surfaceError: false });
              })
            }
            style={({ pressed }) => [lobbyStyles.primaryButton, pressed && lobbyStyles.pressed]}
            testID="save-profile-button"
          >
            <Text style={lobbyStyles.primaryButtonText}>Save Profile</Text>
          </Pressable>
        </View>

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Privacy</Text>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: showOnLeaderboards !== false }}
            disabled={isBusy || !profileId || showOnLeaderboards === null}
            onPress={() =>
              void runAction(async () => {
                if (!profileId || showOnLeaderboards === null) return;
                await setShowOnLeaderboards(profileId, !showOnLeaderboards);
                setShowOnLeaderboardsState(!showOnLeaderboards);
              })
            }
            style={({ pressed }) => [lobbyStyles.historyButton, pressed && lobbyStyles.pressed]}
            testID="leaderboard-visibility-toggle"
          >
            <View style={lobbyStyles.flexInput}>
              <Text style={lobbyStyles.historyButtonText}>Show me on leaderboards</Text>
              <Text style={lobbyStyles.historyButtonSubtext}>
                {showOnLeaderboards === false
                  ? 'Hidden. Players can still open your card from a game.'
                  : 'Other players can find and challenge you.'}
              </Text>
            </View>
            <Text style={lobbyStyles.historyButtonText}>{showOnLeaderboards === false ? 'Off' : 'On'}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Blocked players. ${formatBlockedPlayersSummary(blockedPlayers)}`}
            accessibilityRole="button"
            onPress={() => {
              setMessage(null);
              setPage('blockedPlayers');
            }}
            style={({ pressed }) => [lobbyStyles.historyButton, pressed && lobbyStyles.pressed]}
            testID="open-blocked-players-button"
          >
            <View style={lobbyStyles.flexInput}>
              <Text style={lobbyStyles.historyButtonText}>Blocked Players</Text>
              <Text style={lobbyStyles.historyButtonSubtext}>{formatBlockedPlayersSummary(blockedPlayers)}</Text>
            </View>
            <ForwardChevronIcon />
          </Pressable>
        </View>

        <View style={lobbyStyles.panel}>
          <Text style={lobbyStyles.sectionTitle}>Account</Text>
          {Platform.OS === 'ios' && (
            <>
              <AppleAccountSection
                user={session.user}
                connected={isAppleConnected}
                disabled={isBusy || isLoading}
                onConnect={() =>
                  void runAction(async () => {
                    const linkedSession = await continueWithApple('link');
                    if (linkedSession) setMessage('Apple connected. Your games stay with this account.');
                  })
                }
              />
              <View style={lobbyStyles.accountDivider} />
            </>
          )}
          {session.user.email && (
            <Text
              ellipsizeMode="middle"
              numberOfLines={1}
              selectable
              style={lobbyStyles.accountEmail}
              testID="account-email"
            >
              {session.user.email}
            </Text>
          )}
          <Pressable
            disabled={isBusy}
            onPress={() => {
              setMessage(null);
              setPage('password');
            }}
            style={({ pressed }) => [
              lobbyStyles.primaryButton,
              lobbyStyles.accountActionButton,
              isBusy && lobbyStyles.primaryButtonDisabled,
              pressed && lobbyStyles.pressed,
            ]}
            testID="open-password-page-button"
          >
            <Text style={[lobbyStyles.primaryButtonText, lobbyStyles.accountActionButtonText]}>
              Set or Change Password
            </Text>
          </Pressable>
          <View style={lobbyStyles.accountDivider} />
          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL(privacyPolicyUrl)}
            style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
            testID="privacy-policy-button"
          >
            <Text style={lobbyStyles.signOutText}>Privacy Policy</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => setDeleteAccountVisible(true)}
            style={({ pressed }) => [
              lobbyStyles.signOutButton,
              lobbyStyles.deleteAccountButton,
              pressed && lobbyStyles.pressed,
            ]}
            testID="delete-account-button"
          >
            <Text style={[lobbyStyles.signOutText, lobbyStyles.deleteAccountText]}>Delete Account</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => void endSession()}
          disabled={isLoading}
          style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
          testID="sign-out-button"
        >
          <Text style={lobbyStyles.signOutText}>Sign Out</Text>
        </Pressable>
        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && <Text style={lobbyStyles.message}>{message ?? error}</Text>}
        <Modal
          animationType="fade"
          onDismiss={handleAvatarPickerDismiss}
          onRequestClose={() => setAvatarPickerVisible(false)}
          transparent
          visible={avatarPickerVisible}
        >
          <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={lobbyStyles.modalBackdrop}>
            <Pressable
              accessible={false}
              onPress={() => setAvatarPickerVisible(false)}
              style={StyleSheet.absoluteFill}
            />
            <View accessibilityViewIsModal role="dialog" style={lobbyStyles.avatarPickerPanel}>
              <Text style={lobbyStyles.avatarPickerTitle}>Profile Photo</Text>
              <Pressable
                onPress={() => handleChooseAvatarSource('library')}
                style={({ pressed }) => [lobbyStyles.avatarPickerAction, pressed && lobbyStyles.pressed]}
                testID="choose-avatar-library"
              >
                <Text style={lobbyStyles.avatarPickerActionText}>Choose from Photos</Text>
              </Pressable>
              <Pressable
                onPress={() => handleChooseAvatarSource('camera')}
                style={({ pressed }) => [lobbyStyles.avatarPickerAction, pressed && lobbyStyles.pressed]}
                testID="choose-avatar-camera"
              >
                <Text style={lobbyStyles.avatarPickerActionText}>Take a Photo</Text>
              </Pressable>
              {profile?.avatar_url && (
                <Pressable
                  onPress={() => void handleRemoveAvatar()}
                  style={({ pressed }) => [lobbyStyles.avatarPickerAction, pressed && lobbyStyles.pressed]}
                  testID="remove-avatar"
                >
                  <Text style={lobbyStyles.avatarPickerRemoveText}>Remove Photo</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => setAvatarPickerVisible(false)}
                style={({ pressed }) => [lobbyStyles.avatarPickerCancel, pressed && lobbyStyles.pressed]}
              >
                <Text style={lobbyStyles.avatarPickerCancelText}>Cancel</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </Modal>
        <Modal
          animationType="fade"
          onRequestClose={() => {
            if (!isBusy) setDeleteAccountVisible(false);
          }}
          transparent
          visible={deleteAccountVisible}
        >
          <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={lobbyStyles.modalBackdrop}>
            <View accessibilityViewIsModal role="dialog" style={lobbyStyles.deleteAccountPanel}>
              <Text style={lobbyStyles.avatarPickerTitle}>Delete Account?</Text>
              <Text style={lobbyStyles.deleteAccountBody}>
                This permanently deletes your profile, photo, invites, notifications, and games. Shared games will also
                disappear from your opponents&apos; history. This cannot be undone.
              </Text>
              <Pressable
                accessibilityLabel="Permanently delete my account"
                disabled={isBusy}
                onPress={() =>
                  void runAction(async () => {
                    await deleteCurrentAccount();
                    setDeleteAccountVisible(false);
                    onGamesChange(null, []);
                  })
                }
                style={({ pressed }) => [
                  lobbyStyles.avatarPickerAction,
                  lobbyStyles.deleteAccountConfirm,
                  pressed && lobbyStyles.pressed,
                ]}
                testID="confirm-delete-account-button"
              >
                <Text style={lobbyStyles.deleteAccountConfirmText}>Permanently Delete Account</Text>
              </Pressable>
              <Pressable
                disabled={isBusy}
                onPress={() => setDeleteAccountVisible(false)}
                style={({ pressed }) => [lobbyStyles.avatarPickerCancel, pressed && lobbyStyles.pressed]}
                testID="cancel-delete-account-button"
              >
                <Text style={lobbyStyles.avatarPickerCancelText}>Cancel</Text>
              </Pressable>
              {isBusy && <ActivityIndicator color="#FFD329" />}
            </View>
          </SafeAreaView>
        </Modal>
      </ScrollView>,
    );
  }

  return renderShell(
    <>
      <ScrollView
        alwaysBounceVertical
        bounces
        contentContainerStyle={[lobbyStyles.scrollContent, lobbyStyles.gamesScrollContent, scrollSafeAreaStyle]}
        onScroll={(event) => {
          const nextIsScrolled = event.nativeEvent.contentOffset.y > 1;
          setIsGamesScrolled((current) => (current === nextIsScrolled ? current : nextIsScrolled));
        }}
        overScrollMode="always"
        refreshControl={
          <RefreshControl
            colors={['#FFD329']}
            onRefresh={() => void handleVisibleRefreshGames()}
            progressBackgroundColor="#210505"
            refreshing={isRefreshing}
            tintColor="#FFD329"
          />
        }
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        style={[lobbyStyles.scroll, lobbyStyles.gamesScroll]}
        testID="lobby-games-scroll"
        {...(usesWebPullRefresh ? gamesPullRefreshResponder.panHandlers : {})}
      >
        <SuckerLobbyTitle />
        {pullRefreshVisible && (
          <View style={[lobbyStyles.pullRefreshIndicator, { height: Math.max(34, pullRefreshDistance) }]}>
            <ActivityIndicator color="#FFD329" size="small" />
            <Text style={lobbyStyles.pullRefreshText}>
              {isRefreshing ? 'Refreshing' : pullRefreshReady ? 'Release to refresh' : 'Pull to refresh'}
            </Text>
          </View>
        )}
        <View style={lobbyStyles.topBar}>
          <View>
            <View style={lobbyStyles.nameRow}>
              <Text style={lobbyStyles.welcomeText}>Hi, {playerName}</Text>
              {profileId && <SaltBadge level={saltLevels.get(profileId) ?? 0} size={12} />}
            </View>
            <Text style={lobbyStyles.subtleText}>
              {unfinishedGameCount} active {unfinishedGameCount === 1 ? 'game' : 'games'}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setDisplayName(profile?.display_name ?? '');
              setUsername(profile?.username ?? '');
              setMessage(null);
              setPage('profile');
            }}
            style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
            testID="profile-button"
          >
            <Text style={lobbyStyles.signOutText}>Profile</Text>
          </Pressable>
        </View>

        {renderConnectionNotice(true)}

        <View style={lobbyStyles.panel}>
          <View style={lobbyStyles.panelHeader}>
            <Text style={lobbyStyles.sectionTitle}>{showConnectionNotice ? 'Saved games' : 'Games'}</Text>
            {!isOffline && (
              <Pressable
                disabled={isRefreshing}
                onPress={() => void handleVisibleRefreshGames()}
                style={({ pressed }) => [
                  lobbyStyles.refreshButton,
                  isRefreshing && lobbyStyles.refreshButtonRefreshing,
                  pressed && !isRefreshing && lobbyStyles.pressed,
                ]}
                testID="refresh-games-button"
              >
                {isRefreshing ? (
                  <View style={lobbyStyles.refreshButtonContent}>
                    <ActivityIndicator color="#210505" size="small" />
                    <Text numberOfLines={1} style={lobbyStyles.refreshText}>
                      Refreshing
                    </Text>
                  </View>
                ) : (
                  <Text numberOfLines={1} style={lobbyStyles.refreshText}>
                    Refresh
                  </Text>
                )}
              </Pressable>
            )}
          </View>
          {!isGameListReady ? (
            <View style={lobbyStyles.emptyState} testID="games-loading-state">
              <ActivityIndicator color="#FFD329" size="small" />
              <Text style={lobbyStyles.emptyBody}>Loading games...</Text>
            </View>
          ) : activeGames.length === 0 ? (
            <View style={lobbyStyles.emptyState}>
              <Text style={lobbyStyles.emptyTitle}>No games yet</Text>
              <Text style={lobbyStyles.emptyBody}>Start one with a friend or play the computer.</Text>
            </View>
          ) : (
            activeGames.map((game) => (
              <GameListItem
                avatarUrl={profileAvatars[game.state.players.find((player) => player.id !== activeProfileId)?.id ?? '']}
                game={game}
                key={game.id}
                now={now}
                onOpenGame={onOpenGame}
                onRemoveGame={handleRemoveGame}
                onJabGame={handleJabGame}
                profileId={activeProfileId}
                isBusy={isBusy || isLoading}
                opponentSaltLevel={saltLevels.get(getGamePlayers(game, activeProfileId).opponent?.id ?? '') ?? 0}
              />
            ))
          )}
        </View>

        <Pressable
          onPress={() => {
            setSelectedCompletedGameId(null);
            setPage('completedGames');
          }}
          style={({ pressed }) => [lobbyStyles.historyButton, pressed && lobbyStyles.pressed]}
          testID="completed-games-button"
        >
          <View>
            <Text style={lobbyStyles.historyButtonText}>Completed Games</Text>
          </View>
          <ForwardChevronIcon />
        </Pressable>

        {!showConnectionNotice && (
          <Pressable
            onPress={() => setPage('community')}
            style={({ pressed }) => [lobbyStyles.historyButton, pressed && lobbyStyles.pressed]}
            testID="community-button"
          >
            <View>
              <Text style={lobbyStyles.historyButtonText}>Hall of Suckers</Text>
              <Text style={lobbyStyles.historyButtonSubtext}>Leaderboards, feats, new rivals</Text>
            </View>
            <ForwardChevronIcon />
          </Pressable>
        )}

        <View style={lobbyStyles.actionGrid}>
          <Pressable
            onPress={() => setPage('startFriend')}
            style={({ pressed }) => [
              lobbyStyles.primaryButton,
              lobbyStyles.actionButton,
              pressed && lobbyStyles.pressed,
            ]}
            testID="start-with-friend-button"
          >
            <Text style={[lobbyStyles.primaryButtonText, lobbyStyles.actionButtonText]}>Start With Friend</Text>
          </Pressable>
          {!showConnectionNotice && (
            <Pressable
              onPress={() =>
                onPlayLocalDemo({
                  avatarUrl: profile?.avatar_url ?? null,
                  displayName: profile?.display_name ?? 'Player',
                })
              }
              style={({ pressed }) => [
                lobbyStyles.secondaryButton,
                lobbyStyles.actionButton,
                pressed && lobbyStyles.pressed,
              ]}
              testID="play-computer-button"
            >
              <Text style={[lobbyStyles.secondaryButtonText, lobbyStyles.actionButtonText]}>
                {hasComputerSave ? 'Resume Computer Game' : 'Play Computer'}
              </Text>
            </Pressable>
          )}
        </View>

        {(isBusy || isLoading) && <ActivityIndicator color="#FFD329" />}
        {(message || error) && (
          <Text accessibilityLiveRegion="polite" role="alert" style={lobbyStyles.message}>
            {message ?? error}
          </Text>
        )}
      </ScrollView>

      {webPushPromptVisible && profile && (
        <View style={lobbyStyles.notificationPromptOverlay} testID="turn-notification-prompt">
          <View accessibilityViewIsModal role="dialog" style={lobbyStyles.notificationPromptCard}>
            <Text accessibilityRole="header" style={lobbyStyles.notificationPromptTitle}>
              Turn notifications?
            </Text>
            <Text style={lobbyStyles.notificationPromptBody}>Get notified when a friend is waiting on you.</Text>
            <View style={lobbyStyles.notificationPromptActions}>
              <Pressable
                disabled={isBusy || isLoading}
                onPress={handleDismissWebPushPrompt}
                style={({ pressed }) => [lobbyStyles.notificationPromptSecondaryButton, pressed && lobbyStyles.pressed]}
                testID="turn-notification-not-now"
              >
                <Text style={lobbyStyles.notificationPromptSecondaryText}>Not Now</Text>
              </Pressable>
              <Pressable
                disabled={isBusy || isLoading}
                onPress={() => void handleEnableWebNotifications()}
                style={({ pressed }) => [lobbyStyles.notificationPromptPrimaryButton, pressed && lobbyStyles.pressed]}
                testID="turn-notification-enable"
              >
                <Text style={lobbyStyles.notificationPromptPrimaryText}>Enable</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {removeGameToConfirm &&
        (() => {
          const cancelRole = getGameCancelRole(removeGameToConfirm, activeProfileId, startingSuckerTokens);
          const opponentName =
            removeGameToConfirm.state.players.find((player) => player.id !== activeProfileId)?.name ?? 'Opponent';
          const copy = getRemoveGameCopy(removeGameToConfirm, cancelRole, opponentName);
          return (
            <View style={lobbyStyles.notificationPromptOverlay} testID="remove-game-confirmation">
              <View accessibilityViewIsModal role="dialog" style={lobbyStyles.notificationPromptCard}>
                <Text accessibilityRole="header" style={lobbyStyles.notificationPromptTitle}>
                  {copy.title}
                </Text>
                <Text style={lobbyStyles.notificationPromptBody}>{copy.body}</Text>
                {cancelRole === 'recipient' ? (
                  // Three choices read best stacked, strongest first.
                  <View style={lobbyStyles.dialogStackedActions}>
                    <Pressable
                      disabled={isBusy || isLoading}
                      onPress={() => void confirmRemoveGame()}
                      style={({ pressed }) => [
                        lobbyStyles.notificationPromptPrimaryButton,
                        lobbyStyles.removeConfirmButton,
                        lobbyStyles.dialogStackedButton,
                        pressed && lobbyStyles.pressed,
                      ]}
                      testID="confirm-remove-game"
                    >
                      <Text style={[lobbyStyles.notificationPromptPrimaryText, lobbyStyles.removeConfirmText]}>
                        {copy.confirm}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Decline and block ${opponentName}`}
                      disabled={isBusy || isLoading}
                      onPress={() => void confirmRemoveGame({ blockOpponent: true })}
                      style={({ pressed }) => [
                        lobbyStyles.notificationPromptSecondaryButton,
                        lobbyStyles.dialogStackedButton,
                        pressed && lobbyStyles.pressed,
                      ]}
                      testID="confirm-decline-and-block"
                    >
                      <Text style={lobbyStyles.declineBlockText}>Decline & Block</Text>
                    </Pressable>
                    <Pressable
                      disabled={isBusy || isLoading}
                      onPress={() => setRemoveGameToConfirm(null)}
                      style={({ pressed }) => [lobbyStyles.dialogTextButton, pressed && lobbyStyles.pressed]}
                      testID="cancel-remove-game"
                    >
                      <Text style={lobbyStyles.dialogTextButtonText}>Keep Game</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={lobbyStyles.notificationPromptActions}>
                    <Pressable
                      disabled={isBusy || isLoading}
                      onPress={() => setRemoveGameToConfirm(null)}
                      style={({ pressed }) => [
                        lobbyStyles.notificationPromptSecondaryButton,
                        pressed && lobbyStyles.pressed,
                      ]}
                      testID="cancel-remove-game"
                    >
                      <Text style={lobbyStyles.notificationPromptSecondaryText}>
                        {cancelRole ? 'Keep Game' : 'Cancel'}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={isBusy || isLoading}
                      onPress={() => void confirmRemoveGame()}
                      style={({ pressed }) => [
                        lobbyStyles.notificationPromptPrimaryButton,
                        lobbyStyles.removeConfirmButton,
                        pressed && lobbyStyles.pressed,
                      ]}
                      testID="confirm-remove-game"
                    >
                      <Text style={[lobbyStyles.notificationPromptPrimaryText, lobbyStyles.removeConfirmText]}>
                        {copy.confirm}
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          );
        })()}
    </>,
  );
}

async function shareInviteLinkOnWeb(inviteLink: string, inviteMessage: string) {
  const webNavigator = getWebNavigator();
  if (!webNavigator?.share) {
    return false;
  }

  await webNavigator.share({
    text: inviteMessage,
    title: 'Play Sucker!',
    url: inviteLink,
  });
  return true;
}

async function copyTextToWebClipboard(text: string) {
  const webNavigator = getWebNavigator();
  if (!webNavigator?.clipboard?.writeText) {
    throw new Error('Copy is not available in this browser. Select the invite link to copy it.');
  }

  await webNavigator.clipboard.writeText(text);
}

function getWebNavigator() {
  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    (
      globalThis as typeof globalThis & {
        navigator?: Navigator & {
          clipboard?: {
            writeText?: (text: string) => Promise<void>;
          };
          share?: (data: { text?: string; title?: string; url?: string }) => Promise<void>;
        };
      }
    ).navigator ?? null
  );
}

function isWebShareAbort(error: unknown) {
  return Platform.OS === 'web' && error instanceof DOMException && error.name === 'AbortError';
}

function getRemoveGameCopy(game: RemoteGameRow, cancelRole: GameCancelRole | null, opponentName: string) {
  if (cancelRole === 'starter') {
    return {
      body: `Neither of you has played yet. This deletes the game for you and ${opponentName}, and it won't count.`,
      confirm: 'Cancel Game',
      title: 'Cancel game?',
    };
  }
  if (cancelRole === 'recipient') {
    return {
      body: `Declining deletes ${opponentName}'s game for both of you, and it won't count. Blocking also stops new games between you.`,
      confirm: 'Decline',
      title: 'Decline game?',
    };
  }
  if (game.status === 'inviting') {
    return {
      body: 'This cancels the open invite and removes it from your games list.',
      confirm: 'Remove',
      title: 'Remove invite?',
    };
  }
  return {
    body: `This removes the game from your games list. It still counts, and you forfeit if you don't play your turn within ${turnTimeoutDays} days.`,
    confirm: 'Remove',
    title: 'Remove game?',
  };
}

function canOfferWebPushPrompt() {
  return Platform.OS === 'web' && canRegisterWebPush() && hasWebPushVapidPublicKey();
}

function getWebNotificationPermission(): WebNotificationPermission {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }

  return window.Notification.permission;
}

function readWebPushPromptDismissed() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }

  const dismissedAt = Number(window.localStorage.getItem(webPushPromptDismissedAtKey));
  return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < webPushPromptSnoozeMs;
}

function rememberWebPushPromptDismissed() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(webPushPromptDismissedAtKey, String(Date.now()));
}

function ProfileNameFields({
  disabled,
  displayName,
  setDisplayName,
  setUsername,
  username,
}: {
  disabled: boolean;
  displayName: string;
  setDisplayName: (value: string) => void;
  setUsername: (value: string) => void;
  username: string;
}) {
  return (
    <>
      <View style={lobbyStyles.profileField}>
        <Text style={lobbyStyles.profileFieldLabel}>Name shown in games</Text>
        <TextInput
          editable={!disabled}
          accessibilityHint="Use your name or a nickname."
          accessibilityLabel="Name shown in games"
          onChangeText={setDisplayName}
          placeholder="e.g. Alex or Lucky Roller"
          placeholderTextColor="#8A4B12"
          style={lobbyStyles.input}
          testID="display-name-input"
          value={displayName}
        />
        <Text style={lobbyStyles.profileFieldHelp}>Use your name or a nickname.</Text>
      </View>
      <View style={lobbyStyles.profileField}>
        <Text style={lobbyStyles.profileFieldLabel}>Username (optional)</Text>
        <View style={lobbyStyles.usernameField}>
          <TextInput
            editable={!disabled}
            accessibilityHint="Unique handle friends can search for. No spaces."
            accessibilityLabel="Username (optional)"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setUsername}
            placeholder="e.g. alex_rolls"
            placeholderTextColor="#8A4B12"
            style={[lobbyStyles.input, lobbyStyles.usernameInput]}
            testID="username-input"
            value={username}
          />
          <View accessible={false} pointerEvents="none" style={lobbyStyles.usernamePrefix}>
            <Text accessible={false} style={lobbyStyles.usernamePrefixText}>
              @
            </Text>
          </View>
        </View>
        <Text style={lobbyStyles.profileFieldHelp}>Unique handle friends can search for. No spaces.</Text>
      </View>
    </>
  );
}

function ProfileSetupForm({
  onSave,
  onSignOut,
}: {
  onSave: (input: ProfileInput) => Promise<unknown>;
  onSignOut: () => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (isSaving || !displayName.trim()) return;
    setIsSaving(true);
    setError(null);
    await runWithCleanup(
      () =>
        onSave({ displayName, username, completeSetup: true }).catch((saveError: unknown) => {
          setError(reportErrorMessage(saveError, 'Unable to save your name. Please try again.'));
        }),
      () => setIsSaving(false),
    );
  }

  return (
    <>
      <View style={[lobbyStyles.panel, lobbyStyles.profileSetupPanel]} testID="profile-setup-form">
        <Text accessibilityRole="header" style={lobbyStyles.profileSetupTitle}>
          Choose your player name
        </Text>
        <Text style={lobbyStyles.accountHelpText}>
          Let friends know who they’re playing. You can change this later.
        </Text>
        <ProfileNameFields
          disabled={isSaving}
          displayName={displayName}
          setDisplayName={setDisplayName}
          setUsername={setUsername}
          username={username}
        />
        {error && (
          <Text accessibilityRole="alert" style={lobbyStyles.message}>
            {error}
          </Text>
        )}
        <Pressable
          disabled={isSaving || !displayName.trim()}
          onPress={() => void save()}
          style={({ pressed }) => [
            lobbyStyles.primaryButton,
            (isSaving || !displayName.trim()) && lobbyStyles.primaryButtonDisabled,
            pressed && lobbyStyles.pressed,
          ]}
          testID="complete-profile-setup-button"
        >
          <View style={lobbyStyles.primaryButtonContent}>
            {isSaving && <ActivityIndicator color="#210505" size="small" />}
            <Text style={lobbyStyles.primaryButtonText}>{isSaving ? 'Saving...' : 'Continue'}</Text>
          </View>
        </Pressable>
      </View>
      <Pressable
        disabled={isSaving}
        onPress={() => void onSignOut()}
        style={({ pressed }) => [lobbyStyles.signOutButton, pressed && lobbyStyles.pressed]}
        testID="setup-sign-out-button"
      >
        <Text style={lobbyStyles.signOutText}>Sign Out</Text>
      </Pressable>
    </>
  );
}

function ScreenHeader({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <View style={lobbyStyles.screenHeader}>
      <Pressable
        accessibilityLabel={`Back from ${title}`}
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => [lobbyStyles.backButton, pressed && lobbyStyles.pressed]}
        testID="screen-header-back-button"
      >
        <BackChevronIcon />
      </Pressable>
      <Text style={lobbyStyles.screenTitle}>{title}</Text>
      <View style={lobbyStyles.backButtonSpacer} />
    </View>
  );
}

function BackChevronIcon() {
  return (
    <Svg height={20} viewBox="0 0 24 24" width={20}>
      <Path
        d="M15 18 9 12l6-6"
        fill="none"
        stroke="#210505"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={5}
      />
    </Svg>
  );
}

function ForwardChevronIcon() {
  return (
    <Svg height={24} viewBox="0 0 24 24" width={24}>
      <Path
        d="m9 6 6 6-6 6"
        fill="none"
        stroke="#FFD329"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={4}
      />
    </Svg>
  );
}

function GameListItem({
  avatarUrl,
  game,
  isBusy,
  opponentSaltLevel,
  now,
  onOpenGame,
  onRemoveGame,
  onJabGame,
  profileId,
}: {
  avatarUrl?: string | null;
  game: RemoteGameRow;
  isBusy: boolean;
  opponentSaltLevel: number;
  now: number;
  onOpenGame: (gameId: string) => void;
  onRemoveGame: (game: RemoteGameRow) => void;
  onJabGame: (game: RemoteGameRow) => void;
  profileId: string;
}) {
  const opponent = game.state.players.find((player) => player.id !== profileId);
  const me = game.state.players.find((player) => player.id === profileId);
  const opponentName = opponent?.name ?? (game.status === 'inviting' ? 'Waiting for friend' : 'Opponent');
  const myScore = me ? totalScore(me.scorecard) : 0;
  const opponentScore = opponent ? totalScore(opponent.scorecard) : 0;
  const isMyTurn = game.current_player_id === profileId;
  // Only finished games this player has not seen yet are listed here.
  const isUnseenResult = game.status === 'complete';
  const needsMe = isMyTurn || isUnseenResult;
  const showJab = canJabGame(game, profileId, now);
  const cancelRole = getGameCancelRole(game, profileId, startingSuckerTokens);
  const showDecline = cancelRole === 'recipient' && !showJab;
  const status = getGameStatusLabel(game, profileId);
  const waitPrefix = isMyTurn ? `${opponentName} has waited` : 'You have waited';
  const forfeitCountdown = isMyTurn ? formatTurnTimeoutCountdown(game.turn_started_at, now) : null;
  const waitText = isUnseenResult
    ? getUnseenResultHint(game, profileId, opponentName)
    : game.status === 'inviting'
      ? `Open invite for ${formatElapsed(now, game.updated_at)}`
      : (forfeitCountdown ??
        (showDecline
          ? `New game from ${opponentName}, ${formatElapsedAgo(now, game.created_at)}`
          : `${waitPrefix} ${formatElapsed(now, getWaitStartedAt(game))}`));
  const [translateX] = useState(() => new Animated.Value(0));
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dx) > 8 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.4,
        onPanResponderMove: (_event, gestureState) => {
          const nextX = Math.max(-gameListRemoveActionWidth, Math.min(0, gestureState.dx));
          translateX.setValue(nextX);
        },
        onPanResponderRelease: (_event, gestureState) => {
          const shouldOpen = gestureState.dx < -gameListRemoveActionWidth / 2 || gestureState.vx < -0.45;
          Animated.spring(translateX, {
            bounciness: 0,
            speed: 18,
            toValue: shouldOpen ? -gameListRemoveActionWidth : 0,
            useNativeDriver: true,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            bounciness: 0,
            speed: 18,
            toValue: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [translateX],
  );

  return (
    <View style={lobbyStyles.swipeGameWrap}>
      <Pressable
        onPress={() => onRemoveGame(game)}
        style={({ pressed }) => [lobbyStyles.swipeRemoveAction, pressed && lobbyStyles.pressed]}
        testID={`remove-game-${game.id}`}
      >
        <Text style={lobbyStyles.swipeRemoveText}>
          {cancelRole === 'starter' ? 'Cancel' : cancelRole === 'recipient' ? 'Decline' : 'Remove'}
        </Text>
      </Pressable>
      <Animated.View
        style={[lobbyStyles.swipeGameContent, { transform: [{ translateX }] }]}
        testID={`game-list-item-${game.id}`}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={() => onOpenGame(game.id)}
          style={({ pressed }) => [
            lobbyStyles.gameCard,
            needsMe && lobbyStyles.gameCardMyTurn,
            pressed && lobbyStyles.pressed,
          ]}
          testID={`game-card-${game.id}`}
        >
          <View style={lobbyStyles.gameCardTop}>
            <PlayerAvatar avatarUrl={avatarUrl} name={opponentName} size={50} />
            <View style={lobbyStyles.gameSummary}>
              <View style={lobbyStyles.nameRow}>
                <Text numberOfLines={1} style={[lobbyStyles.gameOpponent, lobbyStyles.nameRowText]}>
                  {opponentName}
                </Text>
                <SaltBadge level={opponentSaltLevel} />
              </View>
              <Text
                style={[
                  lobbyStyles.turnBadge,
                  needsMe ? lobbyStyles.turnBadgeYourTurn : status === 'Their turn' && lobbyStyles.turnBadgeTheirTurn,
                ]}
                testID={`game-status-${game.id}`}
              >
                {status}
              </Text>
            </View>
            <View style={lobbyStyles.gameCardActions}>
              <View style={lobbyStyles.scorePill} testID={`score-game-${game.id}`}>
                <Text style={lobbyStyles.scorePillText}>{myScore}</Text>
                <Text style={lobbyStyles.scoreDivider}>-</Text>
                <Text style={lobbyStyles.scorePillText}>{opponentScore}</Text>
              </View>
              <View style={lobbyStyles.jabButtonPlaceholder} />
            </View>
          </View>
          <Text style={lobbyStyles.waitText} testID={`game-hint-${game.id}`}>
            {waitText}
          </Text>
        </Pressable>
        {showJab && (
          <Pressable
            accessibilityLabel={`Jab ${opponentName}`}
            disabled={isBusy}
            onPress={() => onJabGame(game)}
            style={({ pressed }) => [
              lobbyStyles.jabButton,
              lobbyStyles.jabButtonOverlay,
              isBusy && lobbyStyles.primaryButtonDisabled,
              pressed && lobbyStyles.pressed,
            ]}
            testID={`jab-game-${game.id}`}
          >
            <Text style={lobbyStyles.jabButtonText}>Jab</Text>
          </Pressable>
        )}
        {showDecline && (
          <Pressable
            accessibilityLabel={`Decline game with ${opponentName}`}
            disabled={isBusy}
            onPress={() => onRemoveGame(game)}
            style={({ pressed }) => [
              lobbyStyles.jabButton,
              lobbyStyles.jabButtonOverlay,
              lobbyStyles.declineButton,
              isBusy && lobbyStyles.primaryButtonDisabled,
              pressed && lobbyStyles.pressed,
            ]}
            testID={`decline-game-${game.id}`}
          >
            <Text style={[lobbyStyles.jabButtonText, lobbyStyles.declineButtonText]}>Decline</Text>
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

function CompletedGameListItem({
  avatarUrl,
  game,
  isBusy,
  opponentSaltLevel,
  onOpenGame,
  onRematchGame,
  profileId,
}: {
  avatarUrl?: string | null;
  game: RemoteGameRow;
  isBusy: boolean;
  opponentSaltLevel: number;
  onOpenGame: (game: RemoteGameRow) => void;
  onRematchGame: (game: RemoteGameRow) => void;
  profileId: string;
}) {
  const { me, opponent } = getGamePlayers(game, profileId);
  const opponentName = opponent?.name ?? 'Opponent';
  const myScore = me ? totalScore(me.scorecard) : 0;
  const opponentScore = opponent ? totalScore(opponent.scorecard) : 0;
  const resultTone = getCompletedResultTone(game, profileId);

  return (
    <View
      style={[
        lobbyStyles.gameCard,
        resultTone === 'win' && lobbyStyles.completedGameWin,
        resultTone === 'loss' && lobbyStyles.completedGameLoss,
        resultTone === 'tie' && lobbyStyles.completedGameTie,
      ]}
    >
      <Pressable
        onPress={() => onOpenGame(game)}
        style={({ pressed }) => [lobbyStyles.completedGameOpenButton, pressed && lobbyStyles.pressed]}
        testID={`completed-game-${game.id}`}
      >
        <View style={lobbyStyles.gameCardTop}>
          <PlayerAvatar avatarUrl={avatarUrl} name={opponentName} size={50} />
          <View style={lobbyStyles.gameSummary}>
            <View style={lobbyStyles.nameRow}>
              <Text numberOfLines={1} style={[lobbyStyles.gameOpponent, lobbyStyles.nameRowText]}>
                {opponentName}
              </Text>
              <SaltBadge level={opponentSaltLevel} />
            </View>
            <Text
              style={[
                lobbyStyles.resultBadge,
                resultTone === 'win' && lobbyStyles.resultBadgeWin,
                resultTone === 'loss' && lobbyStyles.resultBadgeLoss,
                resultTone === 'tie' && lobbyStyles.resultBadgeTie,
              ]}
            >
              {getCompletedResultLabel(game, profileId)}
            </Text>
          </View>
          <View
            style={[
              lobbyStyles.scorePill,
              resultTone === 'win' && lobbyStyles.completedScorePillWin,
              resultTone === 'loss' && lobbyStyles.completedScorePillLoss,
              resultTone === 'tie' && lobbyStyles.completedScorePillTie,
            ]}
          >
            <Text style={lobbyStyles.scorePillText}>{myScore}</Text>
            <Text style={lobbyStyles.scoreDivider}>-</Text>
            <Text style={lobbyStyles.scorePillText}>{opponentScore}</Text>
          </View>
        </View>
        <View style={lobbyStyles.completedGameFooter}>
          <Text numberOfLines={1} style={lobbyStyles.waitText}>
            {formatCompletedDate(game.completed_at ?? game.updated_at)}
          </Text>
        </View>
      </Pressable>
      <Pressable
        disabled={isBusy}
        onPress={() => onRematchGame(game)}
        style={({ pressed }) => [lobbyStyles.completedRematchButton, pressed && lobbyStyles.pressed]}
        testID={`rematch-completed-game-${game.id}`}
      >
        <Text style={lobbyStyles.completedRematchText}>Rematch</Text>
      </Pressable>
    </View>
  );
}

function CompletedGameScorecard({
  avatarUrl,
  game,
  isBusy,
  opponentSaltLevel,
  onOpenPlayerStats,
  onOpenStats,
  onRematchGame,
  profileId,
}: {
  avatarUrl?: string | null;
  game: RemoteGameRow;
  isBusy: boolean;
  opponentSaltLevel: number;
  onOpenPlayerStats: (game: RemoteGameRow) => void;
  onOpenStats: (game: RemoteGameRow) => void;
  onRematchGame: (game: RemoteGameRow) => void;
  profileId: string;
}) {
  const { me, opponent } = getGamePlayers(game, profileId);
  if (!me || !opponent) {
    return (
      <View style={lobbyStyles.panel}>
        <View style={lobbyStyles.emptyState}>
          <Text style={lobbyStyles.emptyTitle}>Scorecard unavailable</Text>
          <Text style={lobbyStyles.emptyBody}>This completed game is missing player data.</Text>
        </View>
      </View>
    );
  }

  const myScore = totalScore(me.scorecard);
  const opponentScore = totalScore(opponent.scorecard);
  const resultTone = getCompletedResultTone(game, profileId);

  return (
    <View
      style={[
        lobbyStyles.panel,
        resultTone === 'win' && lobbyStyles.completedDetailWin,
        resultTone === 'loss' && lobbyStyles.completedDetailLoss,
        resultTone === 'tie' && lobbyStyles.completedDetailTie,
      ]}
    >
      <View style={lobbyStyles.completedScoreHeader}>
        <Pressable
          accessibilityLabel={`View ${opponent.name}'s stats`}
          onPress={() => void onOpenPlayerStats(game)}
          style={({ pressed }) => [lobbyStyles.completedScorePlayer, pressed && lobbyStyles.pressed]}
          testID={`completed-scorecard-opponent-${game.id}`}
        >
          <PlayerAvatar avatarUrl={avatarUrl} decorative name={opponent.name} size={48} />
          <View style={lobbyStyles.completedScoreTitleBlock}>
            <View style={lobbyStyles.nameRow}>
              <Text numberOfLines={1} style={[lobbyStyles.completedScoreTitle, lobbyStyles.nameRowText]}>
                {opponent.name}
              </Text>
              <SaltBadge level={opponentSaltLevel} />
            </View>
            <Text style={lobbyStyles.completedScoreDate}>
              {formatCompletedDate(game.completed_at ?? game.updated_at)}
            </Text>
          </View>
        </Pressable>
        <Text
          style={[
            lobbyStyles.resultBadge,
            resultTone === 'win' && lobbyStyles.resultBadgeWin,
            resultTone === 'loss' && lobbyStyles.resultBadgeLoss,
            resultTone === 'tie' && lobbyStyles.resultBadgeTie,
          ]}
        >
          {getCompletedResultLabel(game, profileId)}
        </Text>
      </View>

      <View style={lobbyStyles.statGrid}>
        <StatTile label="You" value={String(myScore)} />
        <StatTile label="Them" value={String(opponentScore)} />
      </View>

      <View style={lobbyStyles.scorecardTable}>
        <View style={[lobbyStyles.scorecardRow, lobbyStyles.scorecardHeaderRow]}>
          <Text style={[lobbyStyles.scorecardCategoryText, lobbyStyles.scorecardHeaderText]}>Category</Text>
          <Text style={[lobbyStyles.scorecardValueText, lobbyStyles.scorecardHeaderText]}>You</Text>
          <Text style={[lobbyStyles.scorecardValueText, lobbyStyles.scorecardHeaderText]}>Them</Text>
        </View>
        {scoreCategories.map((category) => (
          <ScorecardComparisonRow
            key={category}
            label={categoryLabels[category]}
            themValue={formatScorecardScore(opponent.scorecard[category])}
            youValue={formatScorecardScore(me.scorecard[category])}
          />
        ))}
        <ScorecardComparisonRow
          emphasized
          label="Upper bonus"
          themValue={String(upperBonus(opponent.scorecard))}
          youValue={String(upperBonus(me.scorecard))}
        />
        <ScorecardComparisonRow emphasized label="Total" themValue={String(opponentScore)} youValue={String(myScore)} />
      </View>

      <View style={lobbyStyles.scorecardTable}>
        <View style={[lobbyStyles.scorecardRow, lobbyStyles.scorecardHeaderRow]}>
          <Text style={[lobbyStyles.scorecardCategoryText, lobbyStyles.scorecardHeaderText]}>Sucker tokens</Text>
          <Text style={[lobbyStyles.scorecardValueText, lobbyStyles.scorecardHeaderText]}>You</Text>
          <Text style={[lobbyStyles.scorecardValueText, lobbyStyles.scorecardHeaderText]}>Them</Text>
        </View>
        <ScorecardComparisonRow
          label="Used"
          themValue={String(game.sucker_tokens_spent[opponent.id] ?? 0)}
          youValue={String(game.sucker_tokens_spent[me.id] ?? 0)}
        />
        <ScorecardComparisonRow
          emphasized
          label="Leftover"
          themValue={String(opponent.suckerTokens)}
          youValue={String(me.suckerTokens)}
        />
      </View>

      <View style={lobbyStyles.completedDetailActions}>
        <Pressable
          disabled={isBusy}
          onPress={() => void onOpenStats(game)}
          style={({ pressed }) => [
            lobbyStyles.completedStatsButton,
            isBusy && lobbyStyles.primaryButtonDisabled,
            pressed && lobbyStyles.pressed,
          ]}
          testID={`stats-completed-detail-${game.id}`}
        >
          <Text style={lobbyStyles.completedStatsText}>Stats</Text>
        </Pressable>
        <Pressable
          disabled={isBusy}
          onPress={() => void onRematchGame(game)}
          style={({ pressed }) => [
            lobbyStyles.primaryButton,
            lobbyStyles.completedDetailActionButton,
            isBusy && lobbyStyles.primaryButtonDisabled,
            pressed && lobbyStyles.pressed,
          ]}
          testID={`rematch-completed-detail-${game.id}`}
        >
          <Text style={lobbyStyles.primaryButtonText}>Rematch</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ScorecardComparisonRow({
  emphasized = false,
  label,
  themValue,
  youValue,
}: {
  emphasized?: boolean;
  label: string;
  themValue: string;
  youValue: string;
}) {
  return (
    <View style={[lobbyStyles.scorecardRow, emphasized && lobbyStyles.scorecardTotalRow]}>
      <Text numberOfLines={1} style={[lobbyStyles.scorecardCategoryText, emphasized && lobbyStyles.scorecardTotalText]}>
        {label}
      </Text>
      <Text style={[lobbyStyles.scorecardValueText, emphasized && lobbyStyles.scorecardTotalText]}>{youValue}</Text>
      <Text style={[lobbyStyles.scorecardValueText, emphasized && lobbyStyles.scorecardTotalText]}>{themValue}</Text>
    </View>
  );
}

function AllTimeRecordCard({ record }: { record: AllTimeOpponentRecord | null }) {
  return (
    <View style={lobbyStyles.panel} testID="completed-all-time-record">
      <Text style={lobbyStyles.sectionTitle}>All Time Record</Text>
      <View style={lobbyStyles.statGrid}>
        <StatTile label="Record" value={record ? formatWinLossRecord(record) : '--'} />
        <StatTile label="Games" value={record ? String(record.gamesPlayed) : '--'} />
        <StatTile label="Win %" value={record ? formatWinRate(record) : '--'} />
      </View>
    </View>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={lobbyStyles.statTile}>
      <Text style={lobbyStyles.statValue}>{value}</Text>
      <Text style={lobbyStyles.statLabel}>{label}</Text>
    </View>
  );
}

function sortCompletedGames(games: RemoteGameRow[]) {
  return [...games].sort((left, right) => getCompletedGameTime(right) - getCompletedGameTime(left));
}

function getCompletedGameTime(game: RemoteGameRow) {
  return new Date(game.completed_at ?? game.updated_at).getTime();
}

function getPlayerNameFromGames(games: RemoteGameRow[], profileId: string) {
  for (const game of games) {
    const playerName = game.state.players.find((player) => player.id === profileId)?.name.trim();
    if (playerName) {
      return playerName;
    }
  }

  return null;
}

function getGamePlayers(game: RemoteGameRow, profileId: string) {
  const me = game.state.players.find((player) => player.id === profileId) ?? null;
  const opponent = game.state.players.find((player) => player.id !== profileId) ?? null;
  return { me, opponent };
}

function getCompletedResultLabel(game: RemoteGameRow, profileId: string) {
  const rageQuitterId = game.state.rageQuit?.playerId;
  if (rageQuitterId) {
    return rageQuitterId === profileId ? 'You rage quit' : 'They rage quit';
  }
  const timedOutPlayerId = game.state.timedOut?.playerId;
  if (timedOutPlayerId) {
    return timedOutPlayerId === profileId ? 'Out of time' : 'They ran out of time';
  }

  const tone = getCompletedResultTone(game, profileId);
  return tone === 'tie' ? 'Tie' : tone === 'win' ? 'You won' : 'You lost';
}

// A forfeit decides the winner regardless of the partial scores.
function getCompletedResultTone(game: RemoteGameRow, profileId: string) {
  const winnerId = getWinnerId(game.state);
  if (!winnerId) {
    return 'tie';
  }

  return winnerId === profileId ? 'win' : 'loss';
}

function getGameStatusLabel(game: RemoteGameRow, profileId: string) {
  if (game.status === 'inviting') {
    return 'Waiting for friend';
  }
  if (game.status === 'complete') {
    return getCompletedResultLabel(game, profileId);
  }

  return game.current_player_id === profileId ? 'Your turn' : 'Their turn';
}

function getUnseenResultHint(game: RemoteGameRow, profileId: string, opponentName: string) {
  const rageQuit = game.state.rageQuit;
  if (rageQuit?.replyId && rageQuit.playerId === profileId) {
    return `${opponentName}: “${getRageQuitReplyText(rageQuit.replyId)}”`;
  }
  if (rageQuit && rageQuit.playerId !== profileId && !rageQuit.replyId) {
    return 'Tap to send an insult.';
  }

  return 'Tap to see the final score.';
}

function formatElapsed(now: number, updatedAt: string) {
  const elapsedMs = Math.max(0, now - new Date(updatedAt).getTime());
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);
  if (elapsedMinutes < 1) {
    return 'just now';
  }
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes}m`;
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    return `${elapsedHours}h`;
  }

  return `${Math.floor(elapsedHours / 24)}d`;
}

function formatElapsedAgo(now: number, startedAt: string) {
  const elapsed = formatElapsed(now, startedAt);
  return elapsed === 'just now' ? elapsed : `${elapsed} ago`;
}

function waitForVisibleRefresh() {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, minimumVisibleRefreshMs);
  });
}

function formatWinLossRecord(record: AllTimeOpponentRecord) {
  return formatRecord(record.wins, record.losses, record.gamesPlayed);
}

function formatWinRate(record: AllTimeOpponentRecord) {
  if (record.gamesPlayed === 0) {
    return '0%';
  }

  return `${Math.round((record.wins / record.gamesPlayed) * 100)}%`;
}

function formatScorecardScore(value: number | null) {
  return value === null ? '-' : String(value);
}

function formatBlockedPlayersSummary(players: BlockedPlayer[] | null) {
  if (!players) return "Players who can't start games with you";
  if (players.length === 0) return 'Nobody blocked';
  return players.length === 1 ? '1 player blocked' : `${players.length} players blocked`;
}

function formatBlockedDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
}

function formatCompletedDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Completed game';
  }

  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getInviteLink(inviteCode: string) {
  return `${publicInviteBaseUrl}/${inviteCode.trim().toUpperCase()}`;
}

function getInviteCodeFromUrl(url: string | null) {
  if (!url) {
    return null;
  }

  try {
    const parsedUrl = new URL(url);
    const queryInviteCode = parsedUrl.searchParams.get('invite');
    if (queryInviteCode) {
      return queryInviteCode.trim().toUpperCase();
    }

    if (parsedUrl.protocol === 'sucker:' && parsedUrl.hostname === 'invite') {
      return parsedUrl.pathname.replace(/^\//, '').trim().toUpperCase() || null;
    }

    if (parsedUrl.hostname === 'play.sucker.games') {
      const pathParts = parsedUrl.pathname.split('/').filter(Boolean);
      if (pathParts[0] === 'invite' && pathParts[1]) {
        return pathParts[1].trim().toUpperCase();
      }
    }
  } catch {
    return null;
  }

  return null;
}

function SuckerLobbyTitle() {
  return (
    <View style={lobbyStyles.iconTitleWrap}>
      <Image source={lobbyHeaderImage} style={lobbyStyles.iconTitleImage} />
    </View>
  );
}

const lobbyStyles = StyleSheet.create({
  sessionRestoring: {
    gap: 8,
    width: '100%',
  },
  connectionNotice: {
    backgroundColor: '#210505',
    borderColor: '#FFD329',
    borderWidth: 1,
    borderRadius: 8,
    gap: 10,
    padding: 14,
    width: '100%',
  },
  connectionNoticeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  connectionNoticeTitle: {
    color: '#FFD329',
    flex: 1,
    fontSize: 20,
    fontWeight: '900',
  },
  connectionNoticeText: {
    color: '#FFF4CE',
    fontSize: 14,
    lineHeight: 20,
  },
  connectionRetry: {
    alignItems: 'center',
    borderColor: '#FFD329',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 10,
  },
  connectionRetryText: {
    color: '#FFD329',
    fontSize: 14,
    fontWeight: '800',
  },
  accountActionButton: {
    borderRadius: 8,
    borderWidth: 2,
    height: 44,
  },
  accountActionButtonText: {
    fontSize: 15,
    fontWeight: '800',
  },
  accountDivider: {
    backgroundColor: '#8F3B10',
    height: 1,
    marginVertical: 4,
    opacity: 0.8,
    width: '100%',
  },
  accountEmail: {
    color: '#FFD329',
    fontSize: 13,
    fontWeight: '800',
    minWidth: 0,
    width: '100%',
  },
  accountHelpText: {
    color: '#FFF3C2',
    fontSize: 13,
    lineHeight: 18,
    opacity: 0.88,
  },
  accountPasswordSection: {
    gap: 8,
    width: '100%',
  },
  actionButton: {
    height: 'auto',
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 12,
    width: '100%',
  },
  actionButtonText: {
    fontSize: 18,
    textAlign: 'center',
  },
  actionGrid: {
    alignItems: 'stretch',
    gap: 8,
    width: '100%',
  },
  avatarBusyOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(33, 5, 5, 0.72)',
    borderRadius: 46,
    height: 92,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    top: 0,
    width: 92,
  },
  avatarEditBadge: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 12,
    borderWidth: 2,
    bottom: -2,
    minWidth: 42,
    paddingHorizontal: 7,
    paddingVertical: 3,
    position: 'absolute',
    right: -8,
  },
  avatarEditBadgeText: {
    color: '#210505',
    fontSize: 11,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  avatarHelpText: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.85,
  },
  avatarPickerAction: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    minHeight: 48,
    justifyContent: 'center',
    width: '100%',
  },
  avatarPickerActionText: {
    color: '#210505',
    fontSize: 15,
    fontWeight: '900',
  },
  avatarPickerCancel: {
    alignItems: 'center',
    minHeight: 42,
    justifyContent: 'center',
    width: '100%',
  },
  avatarPickerCancelText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '900',
  },
  avatarPickerPanel: {
    alignItems: 'center',
    backgroundColor: '#5A1308',
    borderColor: '#FFD329',
    borderRadius: 12,
    borderWidth: 3,
    gap: 10,
    margin: 20,
    maxWidth: 420,
    padding: 16,
    width: '90%',
  },
  avatarPickerRemoveText: {
    color: '#8F0000',
    fontSize: 15,
    fontWeight: '900',
  },
  avatarPickerTitle: {
    color: '#FFD329',
    fontSize: 21,
    fontWeight: '900',
  },
  avatarLarge: {
    alignItems: 'center',
    backgroundColor: '#FFD76B',
    borderColor: '#FFF3C2',
    borderRadius: 24,
    borderWidth: 3,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  avatarLargeText: {
    color: '#8F0000',
    fontSize: 24,
    fontWeight: '900',
  },
  avatarSmall: {
    alignItems: 'center',
    backgroundColor: '#FFD76B',
    borderColor: '#FFF3C2',
    borderRadius: 16,
    borderWidth: 2,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  avatarSmallText: {
    color: '#8F0000',
    fontSize: 15,
    fontWeight: '900',
  },
  backButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 38,
    justifyContent: 'center',
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
    width: 42,
  },
  backButtonSpacer: {
    width: 42,
  },
  deleteAccountButton: {
    backgroundColor: '#3A0A05',
    borderColor: '#FFB000',
    width: '100%',
  },
  deleteAccountText: {
    color: '#FFF3C2',
  },
  deleteAccountBody: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    textAlign: 'center',
  },
  deleteAccountConfirm: {
    backgroundColor: '#B61C14',
    borderColor: '#FFD329',
  },
  deleteAccountConfirmText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  deleteAccountPanel: {
    alignItems: 'center',
    backgroundColor: '#5A1308',
    borderColor: '#FFD329',
    borderRadius: 12,
    borderWidth: 3,
    gap: 12,
    margin: 20,
    maxWidth: 420,
    padding: 18,
    width: '90%',
  },
  divider: {
    backgroundColor: '#8F3B10',
    height: 2,
    opacity: 0.7,
    width: '100%',
  },
  emptyBody: {
    color: '#FFF3C2',
    fontSize: 13,
    fontWeight: '800',
    opacity: 0.85,
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    padding: 12,
  },
  emptyTitle: {
    color: '#FFD329',
    fontSize: 17,
    fontWeight: '900',
  },
  flexInput: {
    flex: 1,
  },
  gameCard: {
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: gameCardBorderWidth,
    gap: 2,
    padding: gameCardPadding,
  },
  gameCardMyTurn: {
    backgroundColor: '#FFF8D5',
    borderColor: '#FFD329',
    shadowColor: '#5A1308',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 0,
  },
  gameCardActions: {
    alignItems: 'flex-end',
    gap: gameCardActionGap,
    width: gameCardActionWidth,
  },
  codeInput: {
    fontSize: 22,
    letterSpacing: 0,
    textAlign: 'center',
  },
  completedGameFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 40,
    paddingRight: 100,
  },
  completedGameOpenButton: {
    gap: 2,
  },
  completedGameLoss: {
    backgroundColor: '#FFE2D6',
    borderColor: '#C62B22',
  },
  completedGameTie: {
    backgroundColor: '#FFF3C2',
    borderColor: '#B97812',
  },
  completedGameWin: {
    backgroundColor: '#F1FFD8',
    borderColor: '#2F8F3E',
  },
  completedDetailLoss: {
    borderColor: '#F05A4A',
  },
  completedDetailActionButton: {
    flex: 1,
    width: 'auto',
  },
  completedDetailActions: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  completedDetailTie: {
    borderColor: '#FFB000',
  },
  completedDetailWin: {
    borderColor: '#7DD957',
  },
  completedRematchButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 40,
    justifyContent: 'center',
    minWidth: 92,
    paddingHorizontal: 10,
    position: 'absolute',
    right: gameCardPadding,
    bottom: gameCardPadding,
  },
  completedRematchText: {
    color: '#210505',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  completedScoreDate: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.86,
  },
  completedScoreHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
  },
  completedScorePlayer: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row',
    gap: 9,
    minHeight: 48,
    minWidth: 0,
  },
  completedScoreTitle: {
    color: '#FFD329',
    fontSize: 19,
    fontWeight: '900',
  },
  completedScoreTitleBlock: {
    flex: 1,
    gap: 2,
  },
  completedStatsButton: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#FFD329',
    borderRadius: 10,
    borderWidth: 2,
    flex: 1,
    height: 60,
    justifyContent: 'center',
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
  },
  completedStatsText: {
    color: '#FFD329',
    fontSize: 16,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  gameCardTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  gameLine: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 3,
  },
  gameOpponent: {
    color: '#210505',
    fontSize: 17,
    fontWeight: '900',
  },
  nameRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    minWidth: 0,
  },
  nameRowText: {
    flexShrink: 1,
  },
  gameSummary: {
    flex: 1,
    gap: 3,
  },
  gamesScroll: {
    flex: 1,
  },
  gamesScrollContent: {
    flexGrow: 1,
  },
  heading: {
    color: '#FFF3C2',
    fontSize: 19,
    fontWeight: '900',
    marginBottom: 8,
    textAlign: 'center',
  },
  historyButton: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 8,
    width: '100%',
  },
  historyButtonSubtext: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
  },
  historyButtonText: {
    color: '#FFD329',
    fontSize: 16,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  input: {
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    color: '#210505',
    fontSize: 16,
    fontWeight: '800',
    height: 42,
    paddingHorizontal: 10,
    width: '100%',
  },
  inviteCode: {
    color: '#FFD329',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 0,
    textAlign: 'center',
    textShadowColor: '#050505',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  inviteLinkBlock: {
    gap: 8,
    width: '100%',
  },
  inviteLinkText: {
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    color: '#210505',
    fontSize: 13,
    fontWeight: '800',
    padding: 8,
    textAlign: 'center',
  },
  localLink: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  localLinkText: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '900',
  },
  localTestLoginButton: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#FFD329',
    borderRadius: 8,
    borderWidth: 2,
    flex: 1,
    height: 42,
    justifyContent: 'center',
  },
  localTestLoginButtonText: {
    color: '#FFD329',
    fontSize: 12,
    fontWeight: '900',
  },
  localTestLoginButtons: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  localTestLoginGroup: {
    gap: 6,
    marginTop: 'auto',
    width: '100%',
  },
  localTestLoginTitle: {
    color: '#FFF3C2',
    fontSize: 10,
    fontWeight: '900',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  loginActionGroup: {
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    gap: 8,
    padding: 10,
    width: '100%',
  },
  loginDivider: {
    backgroundColor: '#FFB000',
    flex: 1,
    height: 2,
    opacity: 0.7,
  },
  loginDividerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  loginDividerText: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  loginLinksRow: {
    flexDirection: 'row',
    gap: 14,
  },
  loginSectionTitle: {
    color: '#FFD329',
    fontSize: 13,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  message: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(20, 0, 0, 0.72)',
    flex: 1,
    justifyContent: 'center',
  },
  notificationPromptActions: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  notificationPromptBody: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 18,
    textAlign: 'center',
  },
  notificationPromptCard: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    gap: 10,
    maxWidth: 330,
    padding: 14,
    width: '100%',
  },
  notificationPromptOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(33, 5, 5, 0.72)',
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    padding: 16,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  notificationPromptPrimaryButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    flex: 1,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  notificationPromptPrimaryText: {
    color: '#210505',
    fontSize: 16,
    fontWeight: '900',
  },
  notificationPromptSecondaryButton: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    flex: 1,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  notificationPromptSecondaryText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  notificationPromptTitle: {
    color: '#FFD329',
    fontSize: 21,
    fontWeight: '900',
    textAlign: 'center',
  },
  jabButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 2,
    height: gameCardActionHeight,
    justifyContent: 'center',
    width: gameCardActionWidth,
  },
  blockedCount: {
    color: '#FFD329',
    fontSize: 13,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  blockedIntro: {
    color: '#FFF3C2',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  blockedList: {
    width: '100%',
  },
  blockedNoMatches: {
    color: '#FFF3C2',
    fontSize: 13,
    fontWeight: '800',
    opacity: 0.85,
    paddingVertical: 12,
    textAlign: 'center',
  },
  blockedRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 8,
  },
  blockedRowButton: {
    alignItems: 'center',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    height: 34,
    justifyContent: 'center',
    minWidth: 84,
    paddingHorizontal: 10,
  },
  blockedRowButtonBlock: {
    borderColor: '#FF8A7A',
  },
  blockedRowButtonBlockText: {
    color: '#FF8A7A',
  },
  blockedRowButtonText: {
    color: '#FFD329',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  blockedRowDetail: {
    color: '#FFF3C2',
    fontSize: 11,
    fontWeight: '800',
    opacity: 0.75,
  },
  blockedRowDivider: {
    borderTopColor: 'rgba(255, 176, 0, 0.25)',
    borderTopWidth: 1,
  },
  blockedRowIdentity: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 10,
    minHeight: 44,
  },
  blockedRowUnblocked: {
    opacity: 0.55,
  },
  declineBlockText: {
    color: '#FFD329',
    fontSize: 16,
    fontWeight: '900',
  },
  dialogStackedActions: {
    gap: 8,
    width: '100%',
  },
  // Undo the side-by-side buttons' flex: 1, which collapses them in a column.
  dialogStackedButton: {
    flexBasis: 'auto',
    flexGrow: 0,
    flexShrink: 0,
    width: '100%',
  },
  dialogTextButton: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: '100%',
  },
  dialogTextButtonText: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  declineButton: {
    backgroundColor: '#3A0A05',
    borderColor: '#FFB000',
  },
  declineButtonText: {
    color: '#FFF3C2',
  },
  jabButtonOverlay: {
    position: 'absolute',
    right: gameCardBorderWidth + gameCardPadding,
    top: gameCardBorderWidth + gameCardPadding + gameCardActionHeight + gameCardActionGap,
  },
  jabButtonPlaceholder: {
    height: gameCardActionHeight,
    width: gameCardActionWidth,
  },
  jabButtonText: {
    color: '#210505',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  panel: {
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    gap: 6,
    padding: 8,
    width: '100%',
  },
  panelHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  pressed: {
    opacity: 0.72,
  },
  profileAvatarButton: {
    position: 'relative',
  },
  profileSetupPanel: {
    gap: 12,
    padding: 12,
  },
  profileSetupTitle: {
    color: '#FFD329',
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
  },
  profileAvatarSection: {
    alignItems: 'center',
    gap: 8,
    paddingBottom: 6,
  },
  profileField: {
    gap: 3,
    width: '100%',
  },
  profileFieldHelp: {
    color: '#FFF3C2',
    fontSize: 12,
    lineHeight: 16,
    opacity: 0.88,
  },
  profileFieldLabel: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  usernameField: {
    position: 'relative',
    width: '100%',
  },
  usernameInput: {
    paddingLeft: 30,
  },
  usernamePrefix: {
    bottom: 0,
    justifyContent: 'center',
    left: 12,
    position: 'absolute',
    top: 0,
  },
  usernamePrefixText: {
    color: '#8A4B12',
    fontSize: 16,
    fontWeight: '800',
  },
  passwordHint: {
    color: '#FFD329',
    fontSize: 12,
    fontWeight: '800',
  },
  pullRefreshIndicator: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    overflow: 'hidden',
    width: '100%',
  },
  pullRefreshText: {
    color: '#FFD329',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 10,
    borderWidth: 3,
    height: 60,
    justifyContent: 'center',
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
    width: '100%',
  },
  primaryButtonContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
  },
  primaryButtonDisabled: {
    opacity: 0.62,
  },
  primaryButtonText: {
    color: '#210505',
    fontSize: 18,
    fontWeight: '900',
  },
  resultName: {
    color: '#FFF3C2',
    fontSize: 14,
    fontWeight: '900',
  },
  resultRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 34,
  },
  resultTextBlock: {
    flex: 1,
  },
  resultUsername: {
    color: '#FFD76B',
    fontSize: 11,
    fontWeight: '800',
  },
  removeConfirmButton: {
    backgroundColor: '#B61C14',
  },
  // Dark text on the red button is too low contrast to read comfortably.
  removeConfirmText: {
    color: '#FFF3C2',
  },
  refreshButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 10,
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
    width: 116,
  },
  refreshButtonContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  refreshButtonRefreshing: {
    opacity: 0.88,
  },
  refreshText: {
    color: '#210505',
    fontSize: 12,
    fontWeight: '900',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  scorecardCategoryText: {
    color: '#FFF3C2',
    flex: 1,
    fontSize: 12,
    fontWeight: '900',
  },
  scorecardHeaderRow: {
    backgroundColor: '#8F3B10',
    borderBottomWidth: 0,
  },
  scorecardHeaderText: {
    color: '#FFD329',
    fontSize: 11,
    textTransform: 'uppercase',
  },
  scorecardRow: {
    alignItems: 'center',
    borderBottomColor: '#8F3B10',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 30,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  scorecardTable: {
    backgroundColor: '#3A0A05',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    overflow: 'hidden',
    width: '100%',
  },
  scorecardTotalRow: {
    backgroundColor: '#FFF3C2',
    borderBottomWidth: 0,
  },
  scorecardTotalText: {
    color: '#210505',
    fontSize: 13,
  },
  scorecardValueText: {
    color: '#FFF3C2',
    fontSize: 13,
    fontWeight: '900',
    textAlign: 'center',
    width: 54,
  },
  screenHeader: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 8,
    width: '100%',
  },
  screenTitle: {
    color: '#FFD329',
    fontSize: 17,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 10,
    borderWidth: 3,
    height: 60,
    justifyContent: 'center',
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
  },
  secondaryButtonText: {
    color: '#210505',
    fontSize: 16,
    fontWeight: '900',
  },
  sectionTitle: {
    color: '#FFD329',
    fontSize: 13,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  scoreDivider: {
    color: '#8F3B10',
    fontSize: 15,
    fontWeight: '900',
  },
  scorePill: {
    alignItems: 'center',
    backgroundColor: '#FFD76B',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    gap: 4,
    height: gameCardActionHeight,
    justifyContent: 'center',
    paddingHorizontal: 4,
    width: gameCardActionWidth,
  },
  scorePillText: {
    color: '#210505',
    fontSize: 18,
    fontWeight: '900',
  },
  completedScorePillLoss: {
    backgroundColor: '#FFB6A6',
    borderColor: '#C62B22',
  },
  completedScorePillTie: {
    backgroundColor: '#FFE08A',
    borderColor: '#B97812',
  },
  completedScorePillWin: {
    backgroundColor: '#DFF7A8',
    borderColor: '#2F8F3E',
  },
  fullPageContent: {
    flex: 1,
    position: 'relative',
    width: '100%',
  },
  scroll: {
    width: '100%',
  },
  scrollContent: {
    alignItems: 'center',
    gap: 8,
    paddingBottom: 18,
    paddingTop: 8,
  },
  scrollShell: {
    paddingVertical: 0,
  },
  shell: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    gap: 8,
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 12,
  },
  scrollableStageHost: {
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    overflow: 'scroll',
  },
  stageScrollContent: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    width: '100%',
  },
  stageHost: {
    alignItems: 'center',
    backgroundColor: '#8F0000',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  signOutButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 34,
    justifyContent: 'center',
    minWidth: 76,
    paddingHorizontal: 10,
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
  },
  signOutText: {
    color: '#210505',
    fontSize: 12,
    fontWeight: '900',
  },
  smallButton: {
    alignItems: 'center',
    backgroundColor: '#FFD329',
    borderColor: '#FFF3C2',
    borderRadius: 8,
    borderWidth: 3,
    height: 42,
    justifyContent: 'center',
    minWidth: 68,
    paddingHorizontal: 10,
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
  },
  smallButtonText: {
    color: '#210505',
    fontSize: 14,
    fontWeight: '900',
  },
  soloButton: {
    alignItems: 'center',
    backgroundColor: '#3A0A05',
    borderColor: '#FFD329',
    borderRadius: 10,
    borderWidth: 2,
    height: 54,
    justifyContent: 'center',
    shadowColor: '#050505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
    width: '100%',
  },
  soloButtonText: {
    color: '#FFD329',
    fontSize: 17,
    fontWeight: '900',
  },
  statGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  statLabel: {
    color: '#8F3B10',
    fontSize: 10,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  statLine: {
    color: '#FFF3C2',
    flex: 1,
    fontSize: 12,
    fontWeight: '900',
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statTile: {
    alignItems: 'center',
    backgroundColor: '#FFF3C2',
    borderColor: '#8F3B10',
    borderRadius: 8,
    borderWidth: 2,
    flex: 1,
    paddingVertical: 6,
  },
  statValue: {
    color: '#210505',
    fontSize: 18,
    fontWeight: '900',
  },
  swipeGameContent: {
    width: '100%',
  },
  swipeGameWrap: {
    borderRadius: 8,
    overflow: 'hidden',
    width: '100%',
  },
  swipeRemoveAction: {
    alignItems: 'center',
    backgroundColor: '#B61C14',
    bottom: 0,
    justifyContent: 'center',
    position: 'absolute',
    right: 0,
    top: 0,
    width: gameListRemoveActionWidth,
  },
  swipeRemoveText: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  subtleText: {
    color: '#FFF3C2',
    fontSize: 12,
    fontWeight: '800',
    opacity: 0.85,
  },
  iconTitleImage: {
    height: 122,
    resizeMode: 'contain',
    width: '100%',
  },
  iconTitleWrap: {
    alignItems: 'center',
    height: 128,
    justifyContent: 'center',
    width: '100%',
  },
  topBar: {
    alignItems: 'center',
    backgroundColor: '#210505',
    borderColor: '#FFB000',
    borderRadius: 8,
    borderWidth: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 10,
    width: '100%',
  },
  turnBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#5A1308',
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#8F3B10',
    color: '#D9A25B',
    fontSize: 12,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  turnBadgeTheirTurn: {
    backgroundColor: '#F3E6B3',
    borderColor: '#E0D29E',
    borderWidth: 1,
    color: '#6F633D',
    fontWeight: '700',
  },
  turnBadgeYourTurn: {
    backgroundColor: '#F12D22',
    borderColor: '#FFD329',
    color: '#FFF3C2',
    textShadowColor: '#7A1208',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 0,
  },
  resultBadge: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    borderWidth: 2,
    fontSize: 12,
    fontWeight: '900',
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  resultBadgeLoss: {
    backgroundColor: '#C62B22',
    borderColor: '#7A1208',
    color: '#FFF3C2',
  },
  resultBadgeTie: {
    backgroundColor: '#FFE08A',
    borderColor: '#B97812',
    color: '#5A1308',
  },
  resultBadgeWin: {
    backgroundColor: '#7DD957',
    borderColor: '#2F8F3E',
    color: '#183B12',
  },
  waitText: {
    color: '#806B56',
    fontSize: 11,
    fontWeight: '700',
  },
  welcomeText: {
    color: '#FFD329',
    fontSize: 16,
    fontWeight: '900',
  },
});
