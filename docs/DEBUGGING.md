# Debugging & Operations Runbook

## 1. Health & Readiness Endpoints
- **Liveness:** `GET /health` — returns `{ status: "ok", uptimeSec, rssMb, timestamp }`
- **Readiness:** `GET /ready` — verifies live `SELECT 1` on PostgreSQL and `PING` on Redis (`200` when ready, `503` when degraded)

## 2. Structured Logging (Pino)
Server logs are JSON-formatted with `requestId`, `matchId`, `playerId`, `role`, and `socketId`. Secrets (`cookie`, `authorization`, `password`, `passwordHash`) are redacted automatically.

## 3. Common Issues & Fixes

### `P1000: Authentication failed against database server` on Windows
- **Cause:** A local Windows PostgreSQL service is listening on `127.0.0.1:5432` and shadowing Docker Postgres.
- **Fix:** Ensure `.env` uses port **`5433`** for Postgres (`localhost:5433`) and **`6380`** for Redis (`localhost:6380`), matching `docker-compose.yml`.

### Students on Same College Wi-Fi Getting Rate Limited
- `POST /api/matches/join` keys on `(IP + User-Agent + RollNumber)`, not raw IP alone.
- Only repeated **invalid** 6-digit match code guesses trigger `ratelimit:badcode:{fingerprint}`.
- If testing from one browser tab repeatedly, change `RollNumber` or wait 60 seconds.

### Inspecting Live Redis State
```bash
docker compose exec redis redis-cli
> HGETALL match:<matchId>:state
> ZREVRANGE match:<matchId>:lb 0 9 WITHSCORES
> XINFO STREAM stream:answers
```

### Server Restart Mid-Match
- Redis runs with `--appendonly yes` (AOF persistence).
- Even if Redis is cold/empty, `match.service.ts` (`ensureHydrated`) automatically reloads match progress, quiz questions, teams, and players from PostgreSQL and rebuilds sorted-set leaderboards.
- Unacknowledged `stream:answers` messages are automatically recovered via `XREADGROUP ... 0-0` on server boot.
