-- A player can block someone from starting games with them. A block works both
-- ways for new games: neither player can start a game, rematch or join an
-- invite with the other. Games already underway are left alone. Only the
-- blocker can see or remove their block; the game-action function checks
-- blocks with the service role.

create table public.player_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index player_blocks_blocked_idx on public.player_blocks (blocked_id);

alter table public.player_blocks enable row level security;
revoke all on public.player_blocks from anon, authenticated;
grant select, insert, delete on public.player_blocks to authenticated;
grant all on public.player_blocks to service_role;

create policy "Players can see who they blocked"
on public.player_blocks for select
to authenticated
using ((select auth.uid()) = blocker_id);

create policy "Players can block other players"
on public.player_blocks for insert
to authenticated
with check ((select auth.uid()) = blocker_id);

create policy "Players can unblock players"
on public.player_blocks for delete
to authenticated
using ((select auth.uid()) = blocker_id);
