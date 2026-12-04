# Sucker!

Sucker! is a mobile-first, head-to-head dice game built with Expo and React Native. It uses a familiar five-dice scorecard structure, then adds Sucker Tokens for extra rolls, mulligans, attacks, blocks, and tactical category scratches.

The gameplay source of truth is [docs/game-design-spec-v2.md](docs/game-design-spec-v2.md).

## Stack

- Expo SDK 57 with Expo Router and React Compiler
- React Native and React Native Web
- TypeScript
- Supabase for multiplayer state, database migrations, and Edge Functions
- Exceptionless for native and JavaScript error monitoring
- Node test runner for game-rule tests
- Playwright for web E2E coverage

## Local Setup

Install dependencies:

```sh
npm install
```

Copy the example environment file when working with multiplayer:

```sh
cp .env.example .env
```

Set these values in `.env` for a Supabase-backed session:

```sh
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
EXPO_PUBLIC_EXCEPTIONLESS_API_KEY=your-exceptionless-project-key
```

Without Supabase configuration, the app can still run the local demo game.

For the GitHub Pages deployment, add these repository variables before running the deploy workflow:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

The Pages workflow publishes `play.sucker.games` through `dist/CNAME`.

## Run The App

Start the Expo dev server:

```sh
npm start
```

Run the web build locally (port 8081 in the primary checkout, the worktree's own port in a linked worktree; `.build/dev-server.json` has the URL):

```sh
npm run web
```

Local Supabase runs in Docker. Every linked git worktree gets its own Supabase project and ports, so worktrees never share a database or fight over ports. Use the wrapper so the CLI targets this checkout's stack. Run hosted commands (link, `db push`, `functions deploy`) from the primary checkout:

```sh
npm run local-stack            # this checkout's Supabase project, ports, and web ports
npm run local-supabase -- start  # local Supabase CLI commands, e.g. status, stop, db reset, functions serve
npm run local-stack:prune        # stop and delete stacks of worktrees already removed
```

Platform shortcuts:

```sh
npm run ios
npm run android
```

## Validation

Core checks:

```sh
npm run typecheck
npm run test
```

Supabase Edge Function checks:

```sh
npm run typecheck:edge
npm run test:edge
```

Web E2E checks:

```sh
npm run test:e2e:web
```

Formatting and linting:

```sh
npm run lint
npm run format:check
```

Production web budget:

```sh
npm run build:web
npm run check:bundle-size
```

See [docs/release-quality.md](docs/release-quality.md) for native builds, device smoke tests, accessibility, performance profiling, Exceptionless verification, offline recovery, and staged updates.

## Useful Scripts

Computer strategy simulations:

```sh
npm run simulate:computer
npm run tournament:computer
npm run tournament:sucker-tokens
```

Supabase integration test setup:

```sh
npm run prepare:e2e-env
npm run test:integration:supabase
```

## Project Layout

- [App.tsx](App.tsx): main Expo app and game UI
- [app/](app): Expo Router screens and universal navigation
- [shared/](shared): platform-neutral game rules and shared types
- [src/multiplayer/](src/multiplayer): Supabase client-side multiplayer code
- [supabase/migrations/](supabase/migrations): database migrations
- [supabase/functions/](supabase/functions): Supabase Edge Functions
- [tests/](tests): game-rule tests
- [e2e/](e2e): browser E2E tests and snapshots
- [assets/](assets): game art and dice assets
- [docs/](docs): gameplay and UI reference documentation

## Gameplay Notes

- Two players per game
- One active turn at a time
- Five dice, up to four standard rolls per turn
- Sucker Tokens power extra rolls, mulligans, and chance-based Sucker Punch attempts
- Scratching a category awards one token
- Suckers do not award tokens

See the design spec for complete rules and balancing details.

## License

Sucker! is licensed under the [MIT License](LICENSE).
