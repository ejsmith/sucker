-- Marks games that began as an invite link or code. The player who joined one
-- chose to play, so it cannot be declined the way a game started against them
-- can.

alter table public.games add column from_invite boolean not null default false;

-- Only unfinished games can still be declined. The backfill skips the
-- updated_at touch and the realtime broadcast so it doesn't reorder or ping
-- anyone's games list.
alter table public.games disable trigger games_touch_updated_at;
alter table public.games disable trigger games_broadcast_change;

update public.games
set from_invite = true
where status <> 'complete'
  and exists (select 1 from public.game_invites where game_invites.game_id = games.id);

alter table public.games enable trigger games_touch_updated_at;
alter table public.games enable trigger games_broadcast_change;
