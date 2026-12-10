# IPL Auction Quiz

A production-ready, real-time multiplayer cricket-auction trivia platform built for live classroom and inter-college events (designed for **300+ concurrent players**, tested up to **1,000**).

## One-Command Local Setup (Docker Compose)

1. **Copy the environment template:**
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*

2. **Start the full stack:**
   ```bash
   docker compose up --build
   ```
   This starts PostgreSQL 17, Redis 7 (with AOF persistence), the Fastify + Socket.IO backend (auto-pushing schema and seeding the starter admin + 10 `[FACT-CHECK]` sample questions), the React frontend, and the Nginx reverse proxy.

3. **Open the app:**
   - **Landing / Student Join:** `http://localhost:8080` (`http://localhost:8080/join`)
   - **Admin Control Room:** `http://localhost:8080/admin`
     - Default seeded email: `admin@iplquiz.local`
     - Default seeded password: `ChangeMe123!` *(change in `.env` before production!)*
   - **Health / Readiness:** `http://localhost:8080/health` and `http://localhost:8080/ready`

---

## Developer Workflow (Hot Reload)

Prerequisites: **Node.js 22+**, **pnpm 10+**, and **Docker Desktop** (for Postgres & Redis).

```bash
# 1. Install dependencies
pnpm install

# 2. Start Postgres (host port 5433) and Redis (host port 6380)
docker compose up -d postgres redis

# 3. Generate Prisma client, migrate database, and seed starter quiz
pnpm db:generate
pnpm db:migrate -- --name init
pnpm db:seed

# 4. Run server (port 4000) and web (port 5173) in parallel
pnpm dev
```

*(Note: Docker host ports use `5433` for Postgres and `6380` for Redis so they never clash with a local Windows PostgreSQL service on `5432`.)*

---

## Quality, Tests & Load Harness

```bash
pnpm lint        # ESLint strict TypeScript check
pnpm typecheck   # Strict TS across shared, server, and web
pnpm test        # Vitest unit & integration suites
pnpm build       # Production builds
pnpm e2e         # Playwright full-match E2E (requires running dev/docker stack)

# Load test (300 or 1,000 simulated students joining + answering in 3s burst)
node load-tests/run-load-test.mjs --url http://localhost:4000 --players 300
```

---

### Optional: Word (`.docx`) & PDF (`.pdf`) Question Extraction
- The host dashboard supports importing questions from **CSV, Excel (`.xlsx`), Word (`.docx`), and PDF (`.pdf`)** in addition to adding questions one by one.
- Add `GEMINI_API_KEY=...` to `.env` to use Gemini (`gemini-2.5-flash` by default) for accurate AI extraction from any unstructured Word/PDF layout into an editable preview table before saving.
- Without `GEMINI_API_KEY`, the built-in pattern parser handles cleanly numbered questions (`1. Question ... A) ... B) ... Answer: B`).

### Hosting on Render
See `render.yaml` and [Cloud vs. Local Wi-Fi Deployment](docs/DEPLOYMENT.md) for the exact Build/Start commands (do **not** use `docker compose up`, `pnpm db:migrate -- --name init`, or `pnpm dev` in Render).

---

## Documentation
- [Architecture & State Machine](docs/ARCHITECTURE.md)
- [Socket.IO Events Contract](docs/SOCKET_EVENTS.md)
- [Debugging Runbook](docs/DEBUGGING.md)
- [Cloud vs. Local Wi-Fi Deployment](docs/DEPLOYMENT.md)
- [Event-Day Checklist](docs/EVENT_DAY_CHECKLIST.md)
