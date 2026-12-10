# AGENTS.md

pnpm monorepo for a live, multiplayer IPL-auction trivia game. No README exists; this file and the configs are the source of truth.

## Layout
- `apps/server` — Fastify 5 API + Socket.IO. Feature modules in `src/modules/<domain>/` (`*.routes`, `*.service`, `*.repo`, `*.redis`, `*.socket`); infra in `src/infra/`. Entry: `src/main.ts`; Fastify/plugins/error handling: `src/app.ts`.
- `apps/web` — React 19 + React Router 7 + Vite 6 + Tailwind v4 (via `@tailwindcss/vite`, no `tailwind.config`). Pages in `src/features/{admin,player,projector}`. Entry: `src/main.tsx` / `src/App.tsx`.
- `packages/shared` — Zod schemas, DTOs, `SCORING_CONSTANTS`, `SOCKET_EVENTS`. Change cross-app contracts here first.

## Setup (from repo root)
1. `corepack`/pnpm and Node >= 22. CI and Docker use pnpm 12; never use npm/yarn.
2. Copy `.env.example` to `.env` (root only). Server loads the root `.env` via a relative path; do not create `apps/server/.env`.
3. Infra: `docker compose up -d postgres redis` (Postgres is on host port **5433**, Redis **6380**, not the defaults).
4. `pnpm install`
5. `pnpm --filter @ipl-quiz/shared build` (required before server/web can run or typecheck)
6. `pnpm db:generate` then `pnpm db:migrate` then `pnpm db:seed`
7. Seeded admin comes from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

## Commands
- `pnpm dev` — runs **only** server + web in parallel. Web on 5173 proxies `/api`, `/health`, `/ready`, `/socket.io` to server 4000.
- `pnpm build` — order is `shared -> server -> web`.
- `pnpm lint` / `pnpm typecheck` / `pnpm test` — run across all packages.
- Single test: `pnpm --filter @ipl-quiz/server test -- src/modules/scoring/scoring.test.ts` (Vitest file filter; same pattern for `web`/`shared`).
- Tests are unit-level (mocks + `app.inject`); `pnpm test` does **not** need Postgres/Redis.

## Critical gotchas
- `packages/shared` is consumed as compiled output (`dist`). `pnpm dev` does NOT watch/rebuild it — after editing shared, rerun `pnpm --filter @ipl-quiz/shared build` or apps use stale types.
- Prisma 7 uses the `pg` adapter and generates the client to `apps/server/src/generated/client` (gitignored), imported by relative path — **not** `@prisma/client`. Run `pnpm db:generate` after editing `schema.prisma`.
- Production migration command is `pnpm --filter @ipl-quiz/server db:migrate:deploy` (not exposed at root).
- ESM + TS: relative imports must include `.js` (e.g. `./config/env.js`) even in `.ts` files.
- `tsconfig.base.json` enables `strict` and `noUncheckedIndexedAccess`; handle possibly-undefined array/record reads.
- ESLint flat config: `@typescript-eslint/no-explicit-any` is an error; `console` only allows `warn`/`error` (seed additionally allows `info`).
- Prettier is installed but has no config/script; don't mass-reformat files.

## Architecture notes
- Redis is the live-match source of truth (match state, leaderboard ZSET, quiz cache, Socket.IO Redis adapter). Answer rows are persisted to Postgres asynchronously through a Redis Streams worker in `src/infra/queue/answer-stream.ts`.
- Scoring and match transitions are pure functions: `modules/scoring/scoring.service.ts`, `modules/match/match-state-machine.ts`. Keep new rules/constants in shared `SCORING_CONSTANTS` rather than scattering magic numbers.
- Questions are sanitized (strip `correctAnswer`/`explanation`) before being sent to players; never leak answers over REST/socket.
- Admin auth is a signed HMAC cookie (not JWT). Mutating admin requests require header `x-csrf-token` matching the `ipl_csrf_token` cookie (see `lib/api.ts` and `auth.guard.ts`). Player identity is an HMAC token + `sessionVersion` used to invalidate on kick/takeover.
- Socket contract lives in `packages/shared/src/events.ts` (`SOCKET_EVENTS` + typed payloads); update it for any new event.

## Environment notes
- This project directory has no `.git`; git resolves to `C:\Users\rubip` (the whole home dir). Never run repo-wide `git add -A` / `git commit` here — stage explicit paths only.
- Docker Compose exposes nginx on 8080. Load balancing intentionally uses `least_conn` (not `ip_hash`) because many students share one NAT IP.
