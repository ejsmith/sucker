import type { Dice, DieValue, GameState, ScoreCategory, SuckerPunchOutcome, TurnSpend } from '../game';
import type { TauntId, TauntScenario } from '../../shared/taunts';
import type { ErasedTurn, TauntPunch } from '../game/lineFacts';
import type { PartingShotLineId } from '../../shared/partingShots';
import type { RageQuitReplyId } from '../../shared/rageQuit';

export type RemoteGameStatus = 'inviting' | 'active' | 'response_window' | 'blocked_response' | 'complete';

export type RemoteGameRow = {
  completed_at: string | null;
  created_at: string;
  created_by: string;
  current_player_id: string | null;
  // Began as an invite link or code. Missing on rows cached before it existed.
  from_invite?: boolean;
  // Finished, but this viewer has not seen the final result yet. Undefined on
  // rows loaded outside the game list.
  has_unseen_result?: boolean;
  id: string;
  last_turn_id: string | null;
  // Latest Jab this viewer sent to current_player_id across all games.
  last_nudged_at: string | null;
  state: GameState;
  status: RemoteGameStatus;
  // When the current player's turn began. Older rows loaded before the
  // inactivity forfeit existed may lack it.
  turn_started_at?: string;
  updated_at: string;
  winner_id: string | null;
};

export type RemoteTurnRow = {
  category: ScoreCategory;
  created_at: string;
  dice: Dice;
  finalized_at: string | null;
  game_id: string;
  held: GameState['held'];
  id: string;
  player_id: string;
  roll_count: number;
  score: number;
  // A Sucker Deal: the box was sacrificed for a token, before or after rolling.
  scratched: boolean;
  // What the turn cost, or null on turns from before that was kept.
  spend: TurnSpend | null;
  status: 'submitted' | 'punched' | 'blocked' | 'mulliganed' | 'finalized';
  turn_index: number;
};

export type RemoteTaunt = {
  actorId: string;
  createdAt: string;
  id: string;
  // The play it answers. Null on taunts from before that was kept.
  scenario: TauntScenario | null;
  tauntId: TauntId;
  turnId: string | null;
};

export type RemoteTauntOpportunity = {
  // The turn a punch erased, when the latest turn replayed it.
  erased: ErasedTurn | null;
  hasTaunted: boolean;
  // What a punched player had said about the turn before the punch.
  myEarlierTauntId: TauntId | null;
  // The punch this taunt follows, or null when it follows the player's own turn.
  punch: TauntPunch | null;
  scenario: TauntScenario;
  // They threw a punch, were hit by one, or finished a turn.
  source: 'punch' | 'punched' | 'turn';
  // The opponent has taunted about this turn.
  theyTaunted: boolean;
  turnId: string;
};

export type MultiplayerAction =
  | { type: 'prepare_sucker_punch'; gameId: string; turnId: string }
  | {
      type: 'create_game';
      opponentProfileId: string;
    }
  | {
      type: 'create_invite';
    }
  | {
      type: 'accept_invite';
      inviteCode: string;
    }
  | {
      type: 'remove_game';
      gameId: string;
    }
  | {
      type: 'cancel_game';
      gameId: string;
      blockOpponent?: boolean;
    }
  | {
      type: 'rematch_game';
      gameId: string;
    }
  | {
      type: 'nudge_turn';
      gameId: string;
    }
  | {
      type: 'taunt';
      gameId: string;
      tauntId: TauntId;
    }
  | {
      type: 'extra_roll';
      gameId: string;
      held?: GameState['held'];
    }
  | {
      type: 'roll';
      gameId: string;
      held?: GameState['held'];
    }
  | {
      type: 'score_category';
      gameId: string;
      category: ScoreCategory;
      held?: GameState['held'];
    }
  | {
      type: 'scratch_category';
      gameId: string;
      category: ScoreCategory;
      held?: GameState['held'];
    }
  | {
      type: 'pass_response';
      gameId: string;
    }
  | {
      type: 'mulligan';
      gameId: string;
    }
  | {
      type: 'sucker_punch';
      gameId: string;
      turnId: string;
      chanceDie?: DieValue;
      chanceProtocol?: 'prepared';
    }
  | {
      type: 'rage_quit';
      gameId: string;
    }
  | {
      type: 'rage_quit_reply';
      gameId: string;
      replyId: RageQuitReplyId;
    }
  | {
      type: 'parting_shot';
      gameId: string;
      lineId: PartingShotLineId;
    };

export type MultiplayerActionResult = {
  game: RemoteGameRow;
  dice?: Dice;
  inviteCode?: string;
  notificationProfileIds?: string[];
  suckerPunchOutcome?: SuckerPunchOutcome;
  suckerPunchChanceDie?: DieValue;
};

export type RemoveGameActionResult = {
  removedGameId?: string;
};

export type ProfileInput = {
  avatarUrl?: string | null;
  completeSetup?: boolean;
  displayName: string;
  username?: string | null;
};
