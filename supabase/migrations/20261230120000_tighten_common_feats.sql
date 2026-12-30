-- Eleven feats and defeats turned up in about half of all games or more. Three
-- are gone and eight are harder to earn (see shared/feats.ts). Drop the awards
-- the new rules would not give, so profiles match the new descriptions. Every
-- new rule is stricter than the old one, so nothing needs to be added.
--
-- Deploy game-action before running this. The old version would keep awarding
-- these by the old rules.
with replayed as (
  -- Each player's own moves. A run is the rolls between one submission or
  -- Mulligan and the next, as in game-action.
  select
    action.id,
    action.game_id,
    action.actor_id,
    action.action_type,
    action.created_at,
    action.payload -> 'dice' as dice,
    10 + sum(
      case action.action_type
        when 'extra_roll' then -1
        -- Mulligans without a recorded price cost 3.
        when 'mulligan' then -case
          when action.payload ->> 'tokenCost' in ('1', '2', '3') then (action.payload ->> 'tokenCost')::integer
          else 3
        end
        when 'sucker_blocker' then -3
        when 'scratch_category' then 1
        when 'sucker_punch' then -case
          when action.payload ->> 'tokenCost' in ('1', '2', '3') then (action.payload ->> 'tokenCost')::integer
          when action.payload ->> 'isCounterPunch' = 'true' then 2
          else 3
        end
        else 0
      end
    ) over moves as tokens,
    count(*) filter (where action.action_type in ('score_category', 'scratch_category', 'mulligan')) over (
      partition by action.game_id, action.actor_id
      order by action.created_at, action.id
      rows between unbounded preceding and 1 preceding
    ) as run
  from public.turn_actions action
  where action.action_type in (
      'roll', 'extra_roll', 'mulligan', 'score_category', 'scratch_category', 'sucker_punch', 'sucker_blocker'
    )
    and exists (
      select 1
      from public.player_feats feat
      where feat.game_id = action.game_id
        and feat.player_id = action.actor_id
        and feat.feat_key in ('bought_it', 'straight_out_the_gate')
    )
  window moves as (partition by action.game_id, action.actor_id order by action.created_at, action.id)
),
rolls as (
  select
    replayed.*,
    count(*) filter (where action_type = 'roll') over turn as roll_number,
    count(*) filter (where action_type = 'extra_roll') over turn as extra_rolls
  from replayed
  window turn as (partition by game_id, actor_id, run order by created_at, id)
),
qualified (game_id, player_id, feat_key) as (
  -- Five of a kind on the Extra Roll the last token bought.
  select game_id, actor_id, 'bought_it'
  from rolls
  where action_type = 'roll'
    and extra_rolls > 0
    and tokens <= 0
    and roll_number >= 4 + extra_rolls
    and jsonb_array_length(dice) = 5
    and dice = jsonb_build_array(dice -> 0, dice -> 0, dice -> 0, dice -> 0, dice -> 0)
  union
  -- Two large straights on the first roll of a turn.
  select game_id, actor_id, 'straight_out_the_gate'
  from rolls
  where action_type = 'roll'
    and roll_number = 1
    and (dice @> '[1, 2, 3, 4, 5]' or dice @> '[2, 3, 4, 5, 6]')
  group by game_id, actor_id
  having count(*) >= 2
  union
  -- A Sucker scored, then punched away at 30% odds or worse.
  select turn.game_id, robbery.player_id, robbery.feat_key
  from public.turn_actions punch
  join public.turns turn on turn.id::text = punch.payload ->> 'turnId' and turn.game_id = punch.game_id
  cross join lateral (
    values (punch.actor_id, 'daylight_robbery'), (turn.player_id, 'sucker_punched')
  ) as robbery (player_id, feat_key)
  where punch.action_type = 'sucker_punch'
    and punch.payload ->> 'landed' is distinct from 'false'
    and punch.payload ->> 'chanceDie' in ('1', '2', '3')
    and turn.roll_count > 0
    and turn.dice = array_fill(turn.dice[1], array[5])
    and exists (
      select 1
      from public.turn_actions scored
      where scored.game_id = turn.game_id
        and scored.action_type = 'score_category'
        and scored.payload ->> 'turnId' = turn.id::text
    )
  union
  select result.game_id, result.player_id, spender.feat_key
  from public.game_player_results result
  cross join (values ('high_roller'), ('money_pit')) as spender (feat_key)
  where result.sucker_tokens_spent >= 12
  union
  select result.game_id, result.player_id, rout.feat_key
  from public.game_player_results result
  join public.game_player_results opponent
    on opponent.game_id = result.game_id and opponent.player_id = result.opponent_id
  cross join (values ('blowout'), ('blown_out')) as rout (feat_key)
  where abs(result.final_score - opponent.final_score) >= 150
)
delete from public.player_feats feat
where feat.feat_key in ('seeing_double', 'hat_trick', 'spotless')
  or (
    feat.feat_key in (
      'high_roller',
      'money_pit',
      'bought_it',
      'straight_out_the_gate',
      'daylight_robbery',
      'sucker_punched',
      'blowout',
      'blown_out'
    )
    and not exists (
      select 1
      from qualified
      where qualified.game_id = feat.game_id
        and qualified.player_id = feat.player_id
        and qualified.feat_key = feat.feat_key
    )
  );
