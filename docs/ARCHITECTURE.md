# Architecture Overview

## High-Level Topology

```text
Students (Mobile) ──┐
Admin Host ─────────┼──▶ Nginx (:8080) ──▶ Fastify + Socket.IO (:4000) ──▶ Redis (AOF)
Projector View ─────┘      (WS + gzip)         │                              │
                                               ▼                              ▼
                                         PostgreSQL ◀── Redis Streams Batch Worker
```

## Key Design Decisions

1. **Zero DB Reads During Live Play:** When a match is created (or hydrated after a restart), the entire quiz and question list is cached in Redis under `match:{id}:quiz`. Incoming answers hit Redis Lua scripts only.
2. **Atomic Answer & Team Concurrency (Lua Scripts):**
   - `RECORD_ANSWER_LUA` atomically enforces one answer per player per question (`HEXISTS` + `HSET` + `HINCRBY` on distribution bucket) so retries are 100% idempotent.
   - `JOIN_TEAM_SLOT_LUA` atomically caps custom teams at `maxTeamSize` (default `4`), while PostgreSQL `@@unique([matchId, normalizedName])` guarantees unique team names per match.
3. **Explicit Finite-State Machine (`match-state-machine.ts`):**
   `LOBBY → QUESTION_COUNTDOWN → ANSWERING → LOCKED → REVEAL → LEADERBOARD → QUESTION_COUNTDOWN | FINAL_PODIUM → ENDED` (plus `PAUSED` preserving remaining milliseconds). Every invalid transition throws `409 INVALID_STATE_TRANSITION`.
4. **Redis Sorted Sets (`match:{id}:lb` & `match:{id}:team_lb`):**
   Scores encode `(totalScore * 1e9) + (999_999_999 - totalResponseMs)` so higher points rank first and exact ties break automatically by lower response time. Players receive only the Top 10 plus their own rank.
5. **Durable Batch Persistence (`stream:answers`):**
   Scored answers and updated player totals are pushed to a Redis Stream and flushed to PostgreSQL in batches of 50 via `XREADGROUP` consumer groups, recovering unacknowledged messages automatically on restart.
6. **Shared College Wi-Fi Compatibility:**
   - Nginx uses `least_conn` + WebSocket upgrade instead of `ip_hash` so 300+ students behind a single college NAT IP distribute evenly across API workers.
   - Join rate limits key on `(IP + User-Agent + RollNumber)` and bad-code counters rather than raw IP alone.
