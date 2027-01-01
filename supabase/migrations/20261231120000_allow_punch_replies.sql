-- A punched player can answer before replaying the turn. They may already have
-- taunted on that same turn, so the reply gets its own slot.
drop index if exists public.turn_actions_one_taunt_per_turn;

create unique index turn_actions_one_taunt_per_turn
on public.turn_actions (
  game_id,
  actor_id,
  coalesce(turn_id, '00000000-0000-0000-0000-000000000000'::uuid),
  (coalesce(payload ->> 'scenario', '') = 'punched')
)
where action_type = 'taunt';

create or replace function public.insert_taunt_if_open(
  target_game_id uuid,
  target_actor_id uuid,
  target_turn_id uuid,
  target_payload jsonb,
  target_source text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  locked_game public.games%rowtype;
begin
  select game.*
  into locked_game
  from public.games game
  where game.id = target_game_id
  for update;

  if not found
    or locked_game.status in ('inviting', 'complete')
    or locked_game.last_turn_id is distinct from target_turn_id
    or target_source not in ('turn', 'punch', 'punched')
    or (target_source = 'turn' and locked_game.current_player_id is not distinct from target_actor_id)
    or (target_source in ('punch', 'punched') and locked_game.status <> 'active')
    or (target_source = 'punched' and locked_game.current_player_id is distinct from target_actor_id)
    -- A Mulligan takes the replay back to roll 0, but the moment has passed.
    or (
      target_source = 'punched'
      and coalesce((locked_game.state #>> '{turnSpend,mulligans}')::integer, 0) > 0
    )
    or coalesce((locked_game.state ->> 'rollNumber')::integer, 0) <> 0
  then
    return false;
  end if;

  insert into public.turn_actions (action_type, actor_id, game_id, payload, turn_id)
  values ('taunt', target_actor_id, target_game_id, target_payload, target_turn_id);

  return true;
end;
$$;
