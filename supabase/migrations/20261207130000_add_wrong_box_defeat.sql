-- Wrong Box: a Sucker played in another box, scored or dealt away, while the
-- Sucker box was still empty. game-action awards it on the move from now on;
-- this credits games already played, from each turn's final dice. The Sucker
-- box counts as filled once a kept turn holds it. A punch or Mulligan erases a
-- turn before its player's next one, so earlier kept turns are the ones that
-- stood at the time. The wasted turn counts even if it was erased later.
insert into public.player_feats (game_id, player_id, feat_key, earned_at)
select distinct on (turn.game_id, turn.player_id) turn.game_id, turn.player_id, 'wrong_box', turn.created_at
from public.turns turn
where turn.roll_count > 0
  and turn.category <> 'sucker'
  and turn.dice[1] between 1 and 6
  and turn.dice = array_fill(turn.dice[1], array[5])
  and not exists (
    select 1
    from public.turns earlier
    where earlier.game_id = turn.game_id
      and earlier.player_id = turn.player_id
      and earlier.category = 'sucker'
      and earlier.status in ('submitted', 'blocked', 'finalized')
      and earlier.turn_index < turn.turn_index
  )
order by turn.game_id, turn.player_id, turn.turn_index
on conflict (game_id, player_id, feat_key) do nothing;
