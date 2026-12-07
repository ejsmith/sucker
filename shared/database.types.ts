export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      sucker_punch_attempts: {
        Row: { game_id: string; actor_id: string; turn_id: string; chance_die: number; created_at: string };
        Insert: { game_id: string; actor_id: string; turn_id: string; chance_die: number; created_at?: string };
        Update: { chance_die?: number };
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string;
          id: string;
          needs_profile_setup: boolean;
          show_on_leaderboards: boolean;
          updated_at: string;
          username: string | null;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name: string;
          id: string;
          needs_profile_setup?: boolean;
          show_on_leaderboards?: boolean;
          updated_at?: string;
          username?: string | null;
        };
        Update: {
          avatar_url?: string | null;
          display_name?: string;
          needs_profile_setup?: boolean;
          show_on_leaderboards?: boolean;
          updated_at?: string;
          username?: string | null;
        };
      };
      player_standings: {
        Row: {
          best_win_streak: number;
          current_loss_streak: number;
          current_win_streak: number;
          peak_rating: number;
          player_id: string;
          rated_at: string | null;
          rated_games: number;
          rating: number;
          rating_deviation: number;
          sucker_faces: number;
          updated_at: string;
        };
        Insert: { player_id: string };
        Update: never;
      };
      player_feats: {
        Row: { earned_at: string; feat_key: string; game_id: string; player_id: string };
        Insert: { earned_at?: string; feat_key: string; game_id: string; player_id: string };
        Update: never;
      };
      player_blocks: {
        Row: { blocked_id: string; blocker_id: string; created_at: string };
        Insert: { blocked_id: string; blocker_id: string; created_at?: string };
        Update: never;
      };
      friendships: {
        Row: {
          addressee_id: string;
          created_at: string;
          id: string;
          requester_id: string;
          status: 'pending' | 'accepted' | 'blocked';
          updated_at: string;
        };
        Insert: {
          addressee_id: string;
          id?: string;
          requester_id: string;
          status?: 'pending' | 'accepted' | 'blocked';
        };
        Update: {
          status?: 'pending' | 'accepted' | 'blocked';
          updated_at?: string;
        };
      };
      games: {
        Row: {
          completed_at: string | null;
          created_at: string;
          created_by: string;
          current_player_id: string | null;
          id: string;
          last_turn_id: string | null;
          from_invite: boolean;
          rematch_of_game_id: string | null;
          state: Json;
          status: 'inviting' | 'active' | 'response_window' | 'blocked_response' | 'complete';
          // When the current player's turn began. Only a turn change resets it.
          turn_started_at: string;
          updated_at: string;
          winner_id: string | null;
        };
        Insert: {
          created_by: string;
          current_player_id?: string | null;
          id?: string;
          from_invite?: boolean;
          rematch_of_game_id?: string | null;
          state: Json;
          status?: 'inviting' | 'active' | 'response_window' | 'blocked_response' | 'complete';
          winner_id?: string | null;
        };
        Update: {
          completed_at?: string | null;
          current_player_id?: string | null;
          last_turn_id?: string | null;
          rematch_of_game_id?: string | null;
          state?: Json;
          status?: 'inviting' | 'active' | 'response_window' | 'blocked_response' | 'complete';
          turn_started_at?: string;
          updated_at?: string;
          winner_id?: string | null;
        };
      };
      game_players: {
        Row: {
          final_score: number | null;
          game_id: string;
          hidden_at: string | null;
          joined_at: string;
          player_id: string;
          result_seen_at: string | null;
          seat_index: number;
          sucker_tokens: number;
          upper_bonus_awarded: boolean;
        };
        Insert: {
          final_score?: number | null;
          game_id: string;
          hidden_at?: string | null;
          player_id: string;
          result_seen_at?: string | null;
          seat_index: number;
          sucker_tokens?: number;
          upper_bonus_awarded?: boolean;
        };
        Update: {
          final_score?: number | null;
          hidden_at?: string | null;
          result_seen_at?: string | null;
          sucker_tokens?: number;
          upper_bonus_awarded?: boolean;
        };
      };
      turns: {
        Row: {
          category: string;
          created_at: string;
          dice: number[];
          extra_rolls: number | null;
          finalized_at: string | null;
          game_id: string;
          held: boolean[];
          id: string;
          mulligans: number | null;
          player_id: string;
          roll_count: number;
          rolled_sucker: boolean;
          score: number;
          scratched: boolean;
          status: 'submitted' | 'punched' | 'blocked' | 'mulliganed' | 'finalized';
          turn_index: number;
        };
        Insert: {
          category: string;
          dice: number[];
          extra_rolls?: number | null;
          finalized_at?: string | null;
          game_id: string;
          held: boolean[];
          id?: string;
          mulligans?: number | null;
          player_id: string;
          roll_count: number;
          rolled_sucker?: boolean;
          score: number;
          scratched?: boolean;
          status?: 'submitted' | 'punched' | 'blocked' | 'mulliganed' | 'finalized';
          turn_index: number;
        };
        Update: {
          finalized_at?: string | null;
          status?: 'submitted' | 'punched' | 'blocked' | 'mulliganed' | 'finalized';
        };
      };
      turn_actions: {
        Row: {
          action_type:
            | 'create_game'
            | 'create_invite'
            | 'accept_invite'
            | 'rematch_game'
            | 'nudge_turn'
            | 'extra_roll'
            | 'roll'
            | 'score_category'
            | 'scratch_category'
            | 'pass_response'
            | 'mulligan'
            | 'sucker_punch'
            | 'sucker_blocker'
            | 'taunt'
            | 'rage_quit'
            | 'rage_quit_reply'
            | 'turn_timeout'
            | 'parting_shot';
          actor_id: string;
          created_at: string;
          game_id: string;
          id: string;
          payload: Json;
          turn_id: string | null;
        };
        Insert: {
          action_type:
            | 'create_game'
            | 'create_invite'
            | 'accept_invite'
            | 'rematch_game'
            | 'nudge_turn'
            | 'extra_roll'
            | 'roll'
            | 'score_category'
            | 'scratch_category'
            | 'pass_response'
            | 'mulligan'
            | 'sucker_punch'
            | 'sucker_blocker'
            | 'taunt'
            | 'rage_quit'
            | 'rage_quit_reply'
            | 'turn_timeout'
            | 'parting_shot';
          actor_id: string;
          game_id: string;
          id?: string;
          payload?: Json;
          turn_id?: string | null;
        };
        Update: never;
      };
      game_action_requests: {
        Row: {
          notification_claimed_at: string | null;
          notification_sent_at: string | null;
          action_type: string;
          actor_id: string;
          created_at: string;
          game_id: string | null;
          http_status: number | null;
          request_id: string;
          response: Json | null;
          status: 'processing' | 'completed';
          updated_at: string;
        };
        Insert: {
          notification_claimed_at?: string | null;
          notification_sent_at?: string | null;
          action_type: string;
          actor_id: string;
          created_at?: string;
          game_id?: string | null;
          http_status?: number | null;
          request_id: string;
          response?: Json | null;
          status?: 'processing' | 'completed';
          updated_at?: string;
        };
        Update: {
          notification_claimed_at?: string | null;
          notification_sent_at?: string | null;
          http_status?: number | null;
          response?: Json | null;
          status?: 'processing' | 'completed';
          updated_at?: string;
        };
      };
      game_invites: {
        Row: {
          created_at: string;
          game_id: string;
          id: string;
          invite_code: string;
          invitee_id: string | null;
          inviter_id: string;
          status: 'pending' | 'accepted' | 'declined' | 'expired';
          updated_at: string;
        };
        Insert: {
          game_id: string;
          id?: string;
          invite_code?: string;
          invitee_id?: string | null;
          inviter_id: string;
          status?: 'pending' | 'accepted' | 'declined' | 'expired';
        };
        Update: {
          invitee_id?: string | null;
          status?: 'pending' | 'accepted' | 'declined' | 'expired';
          updated_at?: string;
        };
      };
      push_tokens: {
        Row: {
          created_at: string;
          device_name: string | null;
          expo_push_token: string;
          id: string;
          platform: 'ios' | 'android';
          profile_id: string;
          updated_at: string;
        };
        Insert: {
          device_name?: string | null;
          expo_push_token: string;
          id?: string;
          platform: 'ios' | 'android';
          profile_id: string;
        };
        Update: {
          device_name?: string | null;
          expo_push_token?: string;
          platform?: 'ios' | 'android';
          updated_at?: string;
        };
      };
      web_push_subscriptions: {
        Row: {
          auth_key: string;
          created_at: string;
          endpoint: string;
          expiration_time: string | null;
          id: string;
          p256dh_key: string;
          platform: 'web';
          profile_id: string;
          updated_at: string;
          user_agent: string | null;
        };
        Insert: {
          auth_key: string;
          endpoint: string;
          expiration_time?: string | null;
          id?: string;
          p256dh_key: string;
          platform?: 'web';
          profile_id: string;
          user_agent?: string | null;
        };
        Update: {
          auth_key?: string;
          endpoint?: string;
          expiration_time?: string | null;
          p256dh_key?: string;
          platform?: 'web';
          updated_at?: string;
          user_agent?: string | null;
        };
      };
      head_to_head_stats: {
        Row: {
          average_score: number;
          average_sucker_tokens_leftover: number;
          average_sucker_tokens_spent: number;
          blowout_losses: number;
          blowout_wins: number;
          buzzer_beater_wins: number;
          comeback_wins: number;
          extra_rolls_used: number;
          forced_rerolls: number;
          four_of_a_kind_games: number;
          full_house_games: number;
          games_played: number;
          highest_score: number;
          large_straight_games: number;
          losses: number;
          mulligans_used: number;
          opponent_id: string;
          player_id: string;
          small_straight_games: number;
          sucker_blockers_used: number;
          sucker_games: number;
          sucker_hunt_misses: number;
          sucker_hunts: number;
          sucker_punches_received: number;
          sucker_punches_landed: number;
          sucker_punches_used: number;
          sucker_tokens_leftover: number;
          sucker_tokens_spent: number;
          rage_quit_games: number;
          rage_quits: number;
          three_of_a_kind_games: number;
          total_score: number;
          upper_bonus_games: number;
          updated_at: string;
          wins: number;
        };
        Insert: never;
        Update: never;
      };
      computer_game_results: {
        Row: { profile_id: string; game_id: string; result: Json; recorded_at: string };
        Insert: { profile_id: string; game_id: string; result: Json; recorded_at?: string };
        Update: { result?: Json };
        Relationships: [
          {
            foreignKeyName: 'computer_game_results_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      computer_stats: {
        Row: {
          average_score: number;
          average_sucker_tokens_leftover: number;
          average_sucker_tokens_spent: number;
          blowout_losses: number;
          blowout_wins: number;
          buzzer_beater_wins: number;
          comeback_wins: number;
          computer_average_score: number;
          computer_four_of_a_kind_games: number;
          computer_full_house_games: number;
          computer_highest_score: number;
          computer_large_straight_games: number;
          computer_small_straight_games: number;
          computer_sucker_games: number;
          computer_three_of_a_kind_games: number;
          computer_total_score: number;
          computer_upper_bonus_games: number;
          extra_rolls_used: number;
          four_of_a_kind_games: number;
          full_house_games: number;
          games_played: number;
          highest_score: number;
          large_straight_games: number;
          losses: number;
          mulligans_used: number;
          profile_id: string;
          small_straight_games: number;
          sucker_games: number;
          sucker_blockers_used: number;
          sucker_punches_landed: number;
          sucker_punches_used: number;
          sucker_hunt_misses: number;
          sucker_hunts: number;
          sucker_tokens_leftover: number;
          sucker_tokens_spent: number;
          three_of_a_kind_games: number;
          total_score: number;
          updated_at: string;
          upper_bonus_games: number;
          wins: number;
        };
        Insert: {
          average_score?: number;
          average_sucker_tokens_leftover?: number;
          average_sucker_tokens_spent?: number;
          blowout_losses?: number;
          blowout_wins?: number;
          buzzer_beater_wins?: number;
          comeback_wins?: number;
          computer_average_score?: number;
          computer_four_of_a_kind_games?: number;
          computer_full_house_games?: number;
          computer_highest_score?: number;
          computer_large_straight_games?: number;
          computer_small_straight_games?: number;
          computer_sucker_games?: number;
          computer_three_of_a_kind_games?: number;
          computer_total_score?: number;
          computer_upper_bonus_games?: number;
          extra_rolls_used?: number;
          four_of_a_kind_games?: number;
          full_house_games?: number;
          games_played?: number;
          highest_score?: number;
          large_straight_games?: number;
          losses?: number;
          mulligans_used?: number;
          profile_id: string;
          small_straight_games?: number;
          sucker_games?: number;
          sucker_blockers_used?: number;
          sucker_punches_landed?: number;
          sucker_punches_used?: number;
          sucker_hunt_misses?: number;
          sucker_hunts?: number;
          sucker_tokens_leftover?: number;
          sucker_tokens_spent?: number;
          three_of_a_kind_games?: number;
          total_score?: number;
          upper_bonus_games?: number;
          wins?: number;
        };
        Update: {
          average_score?: number;
          average_sucker_tokens_leftover?: number;
          average_sucker_tokens_spent?: number;
          blowout_losses?: number;
          blowout_wins?: number;
          buzzer_beater_wins?: number;
          comeback_wins?: number;
          computer_average_score?: number;
          computer_four_of_a_kind_games?: number;
          computer_full_house_games?: number;
          computer_highest_score?: number;
          computer_large_straight_games?: number;
          computer_small_straight_games?: number;
          computer_sucker_games?: number;
          computer_three_of_a_kind_games?: number;
          computer_total_score?: number;
          computer_upper_bonus_games?: number;
          extra_rolls_used?: number;
          four_of_a_kind_games?: number;
          full_house_games?: number;
          games_played?: number;
          highest_score?: number;
          large_straight_games?: number;
          losses?: number;
          mulligans_used?: number;
          small_straight_games?: number;
          sucker_games?: number;
          sucker_blockers_used?: number;
          sucker_punches_landed?: number;
          sucker_punches_used?: number;
          sucker_hunt_misses?: number;
          sucker_hunts?: number;
          sucker_tokens_leftover?: number;
          sucker_tokens_spent?: number;
          three_of_a_kind_games?: number;
          total_score?: number;
          upper_bonus_games?: number;
          wins?: number;
        };
      };
      head_to_head_stat_rates: {
        Row: {
          average_score: number;
          average_sucker_tokens_leftover: number;
          average_sucker_tokens_spent: number;
          blowout_losses: number;
          blowout_wins: number;
          buzzer_beater_wins: number;
          comeback_wins: number;
          extra_rolls_used: number;
          forced_rerolls: number;
          four_of_a_kind_pct: number;
          full_house_pct: number;
          games_played: number;
          highest_score: number;
          large_straight_pct: number;
          losses: number;
          mulligans_used: number;
          opponent_id: string;
          player_id: string;
          small_straight_pct: number;
          sucker_blockers_used: number;
          sucker_hunt_misses: number;
          sucker_hunts: number;
          sucker_pct: number;
          sucker_punches_received: number;
          sucker_punch_landed_pct: number;
          sucker_punches_used: number;
          rage_quit_games: number;
          rage_quits: number;
          three_of_a_kind_pct: number;
          upper_bonus_pct: number;
          wins: number;
        };
        Insert: never;
        Update: never;
      };
      rage_quits: {
        Row: { created_at: string; game_id: string; player_id: string };
        Insert: { created_at?: string; game_id: string; player_id: string };
        Update: never;
      };
      timeout_forfeits: {
        Row: { created_at: string; game_id: string; player_id: string };
        Insert: { created_at?: string; game_id: string; player_id: string };
        Update: never;
      };
      turn_timeout_warnings: {
        Row: { days_left: number; game_id: string; sent_at: string; turn_started_at: string };
        Insert: { days_left: number; game_id: string; sent_at?: string; turn_started_at: string };
        Update: never;
      };
    };
    Views: Record<string, never>;
    Functions: {
      claim_game_action_request: {
        Args: {
          p_actor_id: string;
          p_request_id: string;
          p_action_type: string;
          p_game_id: string | null;
        };
        Returns: Json;
      };
      claim_turn_timeout_warnings: {
        Args: { p_limit?: number; p_timeout_days: number; p_warning_days: number[] };
        Returns: { days_left: number; game_id: string; player_id: string }[];
      };
      commit_game_move: {
        Args: {
          p_actor_id: string;
          p_request_id: string;
          p_game_id: string;
          p_expected_updated_at: string;
          p_game_patch: Json;
          p_writes: Json;
          p_result: Json;
        };
        Returns: Json;
      };
      commit_game_mutation: {
        Args: {
          target_game_id: string;
          expected_updated_at: string;
          next_game: Json;
          player_updates: Json;
          submitted_turn?: Json;
        };
        Returns: Json;
      };
      insert_taunt_if_open: {
        Args: {
          target_actor_id: string;
          target_game_id: string;
          target_payload: Json;
          target_source: string;
          target_turn_id: string;
        };
        Returns: boolean;
      };
      get_profile_recent_games: {
        Args: {
          game_limit?: number;
          target_profile_id: string;
        };
        Returns: {
          completed_at: string;
          game_id: string;
          opponent_avatar_url: string | null;
          opponent_id: string;
          opponent_name: string;
          opponent_score: number;
          opponent_scorecard: Json;
          opponent_sucker_tokens: number;
          opponent_sucker_tokens_spent: number;
          player_avatar_url: string | null;
          player_id: string;
          player_name: string;
          player_score: number;
          player_scorecard: Json;
          player_sucker_tokens: number;
          player_sucker_tokens_spent: number;
          rage_quitter_id: string | null;
          timed_out_player_id: string | null;
          winner_id: string | null;
        }[];
      };
      get_leaderboard: {
        Args: { board: string; max_rows?: number };
        Returns: {
          avatar_url: string | null;
          display_name: string;
          game_id: string | null;
          is_me: boolean;
          player_id: string;
          rank: number;
          sample_size: number;
          username: string | null;
          value: number;
        }[];
      };
      get_player_rankings: {
        Args: { target_profile_id: string };
        Returns: {
          board: string;
          rank: number;
          ranked_players: number;
          sample_size: number;
          value: number;
        }[];
      };
      get_player_card: {
        Args: { target_profile_id: string };
        Returns: {
          avatar_url: string | null;
          best_win_streak: number;
          current_win_streak: number;
          display_name: string;
          feats_earned: number;
          games_played: number;
          highest_score: number;
          losses: number;
          peak_rating: number | null;
          player_id: string;
          rated_games: number;
          rating: number | null;
          rating_rank: number | null;
          show_on_leaderboards: boolean;
          username: string | null;
          wins: number;
        }[];
      };
      get_game_recap: {
        Args: { target_game_id: string };
        Returns: Json;
      };
      get_player_feats: {
        Args: { target_profile_id: string };
        Returns: {
          earned_pct: number | null;
          feat_key: string;
          first_earned_at: string | null;
          last_earned_at: string | null;
          times_earned: number;
        }[];
      };
      get_profile_stat_rates: {
        Args: {
          target_profile_id: string;
        };
        Returns: {
          average_score: number;
          average_sucker_tokens_leftover: number;
          average_sucker_tokens_spent: number;
          blowout_losses: number;
          blowout_wins: number;
          buzzer_beater_wins: number;
          comeback_wins: number;
          extra_rolls_used: number;
          forced_rerolls: number;
          four_of_a_kind_pct: number;
          full_house_pct: number;
          games_played: number;
          highest_score: number;
          large_straight_pct: number;
          losses: number;
          mulligans_used: number;
          small_straight_pct: number;
          sucker_blockers_used: number;
          sucker_hunt_misses: number;
          sucker_hunts: number;
          sucker_pct: number;
          sucker_punch_landed_pct: number;
          sucker_punches_received: number;
          sucker_punches_used: number;
          rage_quits: number;
          three_of_a_kind_pct: number;
          upper_bonus_pct: number;
          wins: number;
        }[];
      };
      claim_push_token: {
        Args: { push_token: string; push_platform: 'ios' | 'android'; push_device_name?: string | null };
        Returns: Database['public']['Tables']['push_tokens']['Row'];
      };
      claim_web_push_subscription: {
        Args: {
          push_endpoint: string;
          push_p256dh_key: string;
          push_auth_key: string;
          push_expiration_time?: string | null;
          push_user_agent?: string | null;
        };
        Returns: Database['public']['Tables']['web_push_subscriptions']['Row'];
      };
      delete_old_game_action_requests: {
        Args: { max_rows?: number };
        Returns: number;
      };
      get_unseen_game_results: {
        Args: Record<PropertyKey, never>;
        Returns: { game_id: string }[];
      };
      mark_game_result_seen: {
        Args: { target_game_id: string; seen_updated_at: string };
        Returns: undefined;
      };
      my_visible_game_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      record_computer_game_result_once: {
        Args: { p_owner_id: string; p_game_id: string; p_result: Json };
        Returns: Database['public']['Tables']['computer_stats']['Row'];
      };
      record_computer_game_result: {
        Args: {
          computer_scored_four_of_a_kind: boolean;
          computer_scored_full_house: boolean;
          computer_scored_large_straight: boolean;
          computer_scored_small_straight: boolean;
          computer_scored_sucker: boolean;
          computer_scored_three_of_a_kind: boolean;
          computer_score: number;
          computer_upper_bonus_awarded: boolean;
          buzzer_beater_wins: number;
          comeback_wins: number;
          extra_rolls_used: number;
          mulligans_used: number;
          player_score: number;
          scored_four_of_a_kind: boolean;
          scored_full_house: boolean;
          scored_large_straight: boolean;
          scored_small_straight: boolean;
          scored_sucker: boolean;
          scored_three_of_a_kind: boolean;
          sucker_blockers_used: number;
          sucker_hunt_misses: number;
          sucker_hunts: number;
          sucker_punches_landed: number;
          sucker_punches_used: number;
          sucker_tokens_leftover: number;
          sucker_tokens_spent: number;
          upper_bonus_awarded: boolean;
        };
        Returns: Database['public']['Tables']['computer_stats']['Row'];
      };
    };
    Enums: Record<string, never>;
  };
};
