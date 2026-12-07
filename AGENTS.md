# Sucker! Project Guide

Keep this file concise. Put durable project rules here; put detailed gameplay/design requirements in docs.

## Source Of Truth

- Use `docs/game-design-spec-v2.md` as the gameplay source of truth.
- Follow existing code patterns in `App.tsx`, `src/game`, `src/multiplayer`, and `supabase`.
- Keep platform-neutral game/database types in `shared/` when they must be used by both Expo and Supabase Edge Functions.
- Do not invent new gameplay rules from Yahtzee memory when the Sucker spec says otherwise.

## Current Gameplay Constants

- Exactly 2 players, asynchronous, one active turn at a time.
- 5 dice, up to 4 standard rolls per turn.
- Each player starts with 10 Sucker Tokens.
- Suckers do not award tokens.
- Extra Roll costs 1 token and can be chained while tokens remain.
- Mulligan costs 3 tokens.
- Regular Sucker Punch costs 3 tokens and targets the opponent's immediately previous submitted turn.
- Each landed punch received banks 1 token off the victim's next punch, to a minimum cost of 1 token. Revenge survives turns/reloads until any punch attempt consumes it, hit or miss, or the game ends. Use the cheaper of revenge and counterpunch prices; never combine them or advance the miss chain from revenge pricing.
- Every missed punch grants the target a counterpunch against the attacker's immediately following submitted turn, before starting their own turn. Consecutive misses reduce the cost from 3 to 2 to 1 token, staying at 1 until a punch hits or the opportunity expires. Game completion immediately expires unused counterpunches.
- Sucker Punch rolls one die for hit chance: 1 = 10%, 2 = 20%, 3 = 30%, 4 = 45%, 5 = 60%, 6 = 75%.
- Sucker Blocker is retired; do not add new blocker gameplay.
- Scratching a category awards 1 token.
- A player who does not finish their turn within 30 days of it becoming theirs forfeits; mid-turn actions never reset the clock, and hidden games still count. Push warnings go out at 7 days and 1 day left. Stats treat it like a Rage Quit forfeit (record and rating only), but it is not a rage quit: no salt, rage-quit counts, or rage-quit defeats. Constants live in `shared/turnTimeout.ts`.
- A game started against someone (`create_game`/`rematch_game`) goes to the challenged player first, so they decide before seeing any of the starter's dice. Until either player moves, the recipient can decline it and the starter can cancel it (no fishing for a good first roll, no dodging after one). Either way `cancel_game` deletes it for both and it never counts. The rule lives in `shared/gameCancellation.ts`.
- A player block (`player_blocks`) stops new games, rematches and invite joins in both directions; games already underway continue.
- Sucker Deal may sacrifice any unfilled category before rolling, including either player's first turn. Do not add warnings, confirmations, or restrictions to prevent poor strategic choices.

## App And Stack

- Expo React Native app, mobile-first, with React Native Web for local browser iteration.
- `package.json` currently uses Expo SDK 57; use the matching Expo version docs only when the task depends on Expo-specific APIs, configuration, build behavior, or compatibility.
- Do not check Expo docs for ordinary app code, styling, animation, or game-logic changes.
- Only run Expo/EAS builds when the user specifically asks for a build; the project is on a limited/free Expo plan.
- Multiplayer uses Supabase client code in `src/multiplayer`, SQL migrations in `supabase/migrations`, and Edge Functions in `supabase/functions`.
- Do not introduce a separate Deno app runtime. Supabase Edge Functions may use their normal Supabase runtime.

## Development Loop

- Prefer hot reload. Do not restart the dev server unless it died, dependencies/config changed, or Metro is stale.
- Local web command: `npm run web`. It uses Expo standard port `8081` in the primary checkout and the worktree's own port in linked worktrees, so multiple worktrees can run at the same time.
- Each linked worktree has its own local Supabase project and ports (`scripts/local-stack.cjs`); `npm run local-stack` prints them. Run local Supabase CLI commands as `npm run local-supabase -- <args>` (for example `npm run local-supabase -- start`), never `npx supabase`: `functions serve` ignores the worktree's settings when run directly and takes over the primary checkout's stack. The test scripts already use the worktree's stack. Run hosted commands (link, `db push`, `functions deploy`, secrets) from the primary checkout.
- To delete a worktree, first run `npm run local-supabase -- stop --no-backup` in it. `npm run local-stack:prune` stops and deletes stacks of worktrees that were already removed, and frees their ports.
- When starting the web app for browser QA, run `npm run web`, then read `.build/dev-server.json` and open its `url` in the integrated browser. Do not assume `8081` in a linked worktree.
- The user works from a Windows PC over SSH and opens the app through Tailscale, so `localhost` URLs are useless to them. After starting `npm run web`, leave that process running and read the assigned `port` from `.build/dev-server.json`.
- Give the user the MagicDNS URL, never a bare IP or `localhost`: `http://<Self.DNSName>:<port>/` from `tailscale status --json`. On the user's MacBook that is `http://ejsmbp25.tailbba5f0.ts.net:<port>/`. On macOS the CLI is `/Applications/Tailscale.app/Contents/MacOS/Tailscale`. Verify the URL with `curl --head` before reporting it ready. Expo must listen on more than loopback (`*:<port>`); the start script normally does this.
- When the app uses the local Supabase stack, the browser must reach it too: set `EXPO_PUBLIC_SUPABASE_URL=http://<tailscale ip -4>:<Supabase API port from npm run local-stack>` in `.env.local` and restart Metro with `--clear`. Keep the IP there, because only IP hosts count as a local backend (test logins).
- Direct Tailscale port access is sufficient and does not require Tailscale Serve. If the daemon socket is inaccessible in the sandbox, rerun only the required Tailscale inspection command with escalation. Do not enable or replace a Tailscale Serve configuration unless the user explicitly requests an HTTPS/MagicDNS Serve URL.
- Use an iPhone-sized browser viewport for UI checks: `393 x 852`.
- For code validation run:
  - `npm run typecheck`
  - `npm run typecheck:edge`
  - `npm run test`
  - `npm run test:edge`

## Visual And UX Rules

- The game screen should be fullscreen mobile with no vertical scrolling.
- The app is portrait-only. Keep native orientation locked and block landscape in mobile browsers and installed PWAs; keyboard-induced viewport changes are not device rotation.
- Software keyboards must overlay the full-size app on every text-entry screen, not shrink or rescale it. Use the shared keyboard-stable sizing policy; Android uses pan instead of resize.
- Use the integrated browser or a local browser screenshot for visual UI/animation work.
- Verify visual changes at the iPhone viewport before saying they are done.
- Preserve the current scorecard layout unless the user asks to redesign it.
- Dice slots should stay fixed during rolls; only dice should animate.
- Dice roll animations should feel like dice being thrown into slots, not UI elements sliding past and snapping back.
- Use existing art assets in `assets/` when possible, especially the Sucker icon/wordmark and dice assets.

## Supabase Changes

- Add database changes as migrations under `supabase/migrations`.
- Keep `supabase/schema.sql` aligned with migrations when changing schema.
- Supabase Edge Functions run on Deno; keep shared Edge Function helpers under `supabase/functions/_shared`.
- Do not import Expo/app modules directly into Edge Functions; use Deno-compatible shared files instead.
- When typing Edge Functions with `supabase-js`, include generated table `Relationships` fields or table types may collapse to `never`.
- Deploy Edge Function changes only when the hosted multiplayer behavior needs them.
- Networked Supabase CLI commands may require escalation in Codex.

## Git And Safety

- The worktree may contain user changes. Do not revert changes you did not make.
- Keep edits scoped to the user request.
- Use `apply_patch` for manual file edits.
- For PRs, use project-facing branch names and titles: do not add `codex/` branch prefixes, `[codex]` PR title prefixes, or draft PR status unless explicitly requested.
