-- Rage-quit shame ladders. Lifetime: Crybaby (1), Table Flipper (5), Serial
-- Quitter (10), Salt Mine (25). Within 24 hours: Hothead (2), Meltdown (3),
-- Scorched Earth (5), the same rolling window as the salt shakers. Timeouts
-- never count. The per-game rage-quit defeats (Big Bang, Flipped a Winner,
-- Cold Feet, Can't Take a Punch) are awarded by game-action and need no SQL.
create or replace function public.apply_completed_game_standings(target_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  results public.game_player_results[];
  result public.game_player_results;
  completed timestamptz;
  player_games integer;
  opponent_games integer;
  beaten integer;
  player_lost boolean;
  loss_streak integer;
  win_streak integer;
  losses integer;
  quits integer;
  quits_in_day integer;
  forfeited boolean;
  first_roll timestamptz;
  rating_gap numeric;
begin
  select array_agg(r order by r.player_id) into results
  from public.game_player_results r
  where r.game_id = target_game_id;

  if coalesce(array_length(results, 1), 0) <> 2 or (results[1]).rating_after is not null then
    return;
  end if;

  completed := greatest((results[1]).completed_at, (results[2]).completed_at);

  -- Creates and locks both standings rows.
  perform public.rate_completed_game(target_game_id);

  forfeited := exists(select 1 from public.rage_quits quit where quit.game_id = target_game_id)
    or exists(select 1 from public.timeout_forfeits timeout where timeout.game_id = target_game_id);
  select min(action.created_at) into first_roll
  from public.turn_actions action
  where action.game_id = target_game_id and action.action_type = 'roll';

  -- Every Sucker face each player has rolled in a finished game, as bits 1 to 6.
  update public.player_standings standing set
    sucker_faces = standing.sucker_faces | faces.rolled
  from (
    select action.actor_id, bit_or(1 << ((action.payload -> 'dice' ->> 0)::integer - 1)) as rolled
    from public.turn_actions action
    where action.game_id = target_game_id
      and action.action_type = 'roll'
      and action.payload -> 'dice' ->> 0 in ('1', '2', '3', '4', '5', '6')
      and action.payload -> 'dice' = jsonb_build_array(
        action.payload -> 'dice' -> 0,
        action.payload -> 'dice' -> 0,
        action.payload -> 'dice' -> 0,
        action.payload -> 'dice' -> 0,
        action.payload -> 'dice' -> 0
      )
    group by action.actor_id
  ) faces
  where standing.player_id = faces.actor_id;

  update public.player_standings set
    current_win_streak = case when (results[1]).won then current_win_streak + 1 else 0 end,
    current_loss_streak = case when (results[2]).won then current_loss_streak + 1 else 0 end,
    best_win_streak = greatest(best_win_streak, case when (results[1]).won then current_win_streak + 1 else 0 end),
    updated_at = now()
  where player_id = (results[1]).player_id;

  update public.player_standings set
    current_win_streak = case when (results[2]).won then current_win_streak + 1 else 0 end,
    current_loss_streak = case when (results[1]).won then current_loss_streak + 1 else 0 end,
    best_win_streak = greatest(best_win_streak, case when (results[2]).won then current_win_streak + 1 else 0 end),
    updated_at = now()
  where player_id = (results[2]).player_id;

  foreach result in array results loop
    select count(*) into player_games from public.game_player_results r
    where r.player_id = result.player_id and r.completed_at <= completed;
    select count(*) into opponent_games from public.game_player_results r
    where r.player_id = result.opponent_id and r.completed_at <= completed;
    select count(distinct r.opponent_id) into beaten from public.game_player_results r
    where r.player_id = result.player_id and r.won and r.completed_at <= completed;

    if beaten >= 10 then perform public.award_milestone_feat(result.player_id, 'globetrotter_10', target_game_id, completed); end if;
    if beaten >= 25 then perform public.award_milestone_feat(result.player_id, 'globetrotter_25', target_game_id, completed); end if;
    if beaten >= 100 then perform public.award_milestone_feat(result.player_id, 'globetrotter_100', target_game_id, completed); end if;
    if player_games >= 100 then perform public.award_milestone_feat(result.player_id, 'centurion', target_game_id, completed); end if;
    select standing.current_win_streak into win_streak
    from public.player_standings standing where standing.player_id = result.player_id;
    if win_streak >= 5 then perform public.award_milestone_feat(result.player_id, 'hot_streak', target_game_id, completed); end if;
    if win_streak >= 10 then perform public.award_milestone_feat(result.player_id, 'on_fire', target_game_id, completed); end if;
    if (select standing.sucker_faces = 63 from public.player_standings standing where standing.player_id = result.player_id) then
      perform public.award_milestone_feat(result.player_id, 'sucker_collector', target_game_id, completed);
    end if;
    if opponent_games = 1 and player_games >= 6 then
      perform public.award_milestone_feat(result.player_id, 'welcome_wagon', target_game_id, completed);
    end if;
    if (
      select count(*) from public.game_player_results r
      where r.player_id = result.player_id and r.opponent_id = result.opponent_id and r.completed_at <= completed
    ) >= 10 then
      perform public.award_milestone_feat(result.player_id, 'nemesis', target_game_id, completed);
    end if;
    if result.won and (
      select count(*) = 5 and bool_and(recent.won)
      from (
        select r.won
        from public.game_player_results r
        where r.player_id = result.player_id and r.opponent_id = result.opponent_id and r.completed_at <= completed
        order by r.completed_at desc, r.game_id desc
        limit 5
      ) recent
    ) then
      perform public.award_milestone_feat(result.player_id, 'got_your_number', target_game_id, completed);
    end if;

    -- Defeats: a loss means the opponent won; ties are neither.
    player_lost := case when result.player_id = (results[1]).player_id then (results[2]).won else (results[1]).won end;

    -- Per-game feats that need ratings or timing. A forfeit awards none.
    -- Rating gaps use the shown ratings before the game, once both players
    -- have 5 earlier games, so new players' settling ratings never count.
    if not forfeited then
      if player_games >= 6 and opponent_games >= 6 then
        select opponent.rating_before - own.rating_before into rating_gap
        from public.game_player_results own
        join public.game_player_results opponent
          on opponent.game_id = own.game_id and opponent.player_id = own.opponent_id
        where own.game_id = target_game_id and own.player_id = result.player_id;
        if result.won and rating_gap >= 200 then
          insert into public.player_feats (game_id, player_id, feat_key, earned_at)
          values (target_game_id, result.player_id, 'giant_killer', completed)
          on conflict do nothing;
        end if;
        if player_lost and rating_gap <= -200 then
          insert into public.player_feats (game_id, player_id, feat_key, earned_at)
          values (target_game_id, result.player_id, 'banana_peel', completed)
          on conflict do nothing;
        end if;
      end if;
      if completed - first_roll <= interval '1 hour' then
        insert into public.player_feats (game_id, player_id, feat_key, earned_at)
        values (target_game_id, result.player_id, 'blitz', completed)
        on conflict do nothing;
      end if;
      if completed - first_roll >= interval '30 days' then
        insert into public.player_feats (game_id, player_id, feat_key, earned_at)
        values (target_game_id, result.player_id, 'the_long_game', completed)
        on conflict do nothing;
      end if;
    end if;
    select standing.current_loss_streak into loss_streak
    from public.player_standings standing where standing.player_id = result.player_id;
    if loss_streak >= 5 then perform public.award_milestone_feat(result.player_id, 'ice_cold', target_game_id, completed); end if;
    if loss_streak >= 10 then perform public.award_milestone_feat(result.player_id, 'deep_freeze', target_game_id, completed); end if;

    if player_lost then
      if (
        select count(*) = 5 and bool_and(recent.lost)
        from (
          select (not r.won and g.winner_id = r.opponent_id) as lost
          from public.game_player_results r
          join public.games g on g.id = r.game_id
          where r.player_id = result.player_id and r.opponent_id = result.opponent_id and r.completed_at <= completed
          order by r.completed_at desc, r.game_id desc
          limit 5
        ) recent
      ) then
        perform public.award_milestone_feat(result.player_id, 'pigeon', target_game_id, completed);
      end if;
      if opponent_games = 1 and player_games >= 6 then
        perform public.award_milestone_feat(result.player_id, 'welcome_mat', target_game_id, completed);
      end if;
      select count(*) into losses
      from public.game_player_results r
      join public.games g on g.id = r.game_id
      where r.player_id = result.player_id and not r.won and g.winner_id = r.opponent_id and r.completed_at <= completed;
      if losses >= 100 then
        perform public.award_milestone_feat(result.player_id, 'glutton_for_punishment', target_game_id, completed);
      end if;
    end if;

    select count(*) into quits
    from public.rage_quits quit
    join public.game_player_results r on r.game_id = quit.game_id and r.player_id = quit.player_id
    where quit.player_id = result.player_id and r.completed_at <= completed;
    if quits >= 1 then perform public.award_milestone_feat(result.player_id, 'crybaby', target_game_id, completed); end if;
    if quits >= 5 then perform public.award_milestone_feat(result.player_id, 'table_flipper', target_game_id, completed); end if;
    if quits >= 10 then perform public.award_milestone_feat(result.player_id, 'serial_quitter', target_game_id, completed); end if;
    if quits >= 25 then perform public.award_milestone_feat(result.player_id, 'salt_mine', target_game_id, completed); end if;

    -- This player's quits in the 24 hours up to and including this one.
    select count(*) into quits_in_day
    from public.rage_quits this_quit
    join public.rage_quits quit
      on quit.player_id = this_quit.player_id
      and quit.created_at > this_quit.created_at - interval '24 hours'
      and quit.created_at <= this_quit.created_at
    where this_quit.game_id = target_game_id and this_quit.player_id = result.player_id;
    if quits_in_day >= 2 then perform public.award_milestone_feat(result.player_id, 'hothead', target_game_id, completed); end if;
    if quits_in_day >= 3 then perform public.award_milestone_feat(result.player_id, 'meltdown', target_game_id, completed); end if;
    if quits_in_day >= 5 then perform public.award_milestone_feat(result.player_id, 'scorched_earth', target_game_id, completed); end if;
  end loop;
end;
$$;

-- Timeouts' partial scores stay off score and punch-rate boards.

-- Backfill both ladders from history, on the game that earned each one.
with quits as (
  select
    quit.player_id,
    quit.game_id,
    quit.created_at,
    r.completed_at,
    row_number() over (partition by quit.player_id order by r.completed_at, quit.game_id) as quit_number,
    (
      select count(*)
      from public.rage_quits earlier
      where earlier.player_id = quit.player_id
        and earlier.created_at > quit.created_at - interval '24 hours'
        and earlier.created_at <= quit.created_at
    ) as quits_in_day
  from public.rage_quits quit
  join public.game_player_results r on r.game_id = quit.game_id and r.player_id = quit.player_id
),
earned as (
  select quit.player_id, ladder.feat_key, quit.game_id, quit.completed_at
  from quits quit
  join (values ('crybaby', 1), ('serial_quitter', 10), ('salt_mine', 25)) as ladder(feat_key, threshold)
    on quit.quit_number >= ladder.threshold
  union all
  select quit.player_id, ladder.feat_key, quit.game_id, quit.completed_at
  from quits quit
  join (values ('hothead', 2), ('meltdown', 3), ('scorched_earth', 5)) as ladder(feat_key, threshold)
    on quit.quits_in_day >= ladder.threshold
),
first_earned as (
  select distinct on (earned.player_id, earned.feat_key) earned.*
  from earned
  order by earned.player_id, earned.feat_key, earned.completed_at, earned.game_id
)
insert into public.player_feats (game_id, player_id, feat_key, earned_at)
select first_earned.game_id, first_earned.player_id, first_earned.feat_key, first_earned.completed_at
from first_earned
where not exists (
  select 1 from public.player_feats feat
  where feat.player_id = first_earned.player_id and feat.feat_key = first_earned.feat_key
);
