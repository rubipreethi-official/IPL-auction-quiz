# Socket.IO Events Contract

All events are strictly typed in `packages/shared/src/events.ts` and validated with Zod schemas at runtime in `apps/server/src/modules/match/match.socket.ts`.

## Connection Authentication (`socket.handshake.auth`)

| Role | Auth Payload | Verification |
| :--- | :--- | :--- |
| `admin` | `{ role: "admin", matchId }` | Verifies `httpOnly` `ipl_admin_session` cookie |
| `player` | `{ role: "player", matchId, rejoinToken }` | Verifies HMAC-SHA256 `rejoinToken` + checks `sessionVersion` & `!kicked` |
| `projector` | `{ role: "projector", matchCode }` | Read-only access to public match room by 6-digit code |

## Client → Server Events

| Event | Role | Payload | Notes |
| :--- | :--- | :--- | :--- |
| `match:resync` | Any | `{ matchId }` | Triggers full `match:state_sync` (plus `match:reveal` / `match:final_podium` if active) |
| `admin:lobby_lock` | Admin | `{ matchId, locked }` | Locks/unlocks new joins |
| `admin:kick_player` | Admin | `{ matchId, playerId }` | Marks kicked, disconnects socket with `player:kicked` |
| `admin:approve_takeover` | Admin | `{ matchId, requestId, approve }` | Approves/rejects 2nd device for same roll number |
| `admin:match_transition` | Admin | `{ matchId, action }` | `START \| PAUSE \| RESUME \| SKIP \| REVEAL \| NEXT \| END` |
| `player:use_powerup` | Player | `{ matchId, questionIdx, powerUp }` | `FIFTY_FIFTY \| STRATEGIC_TIMEOUT \| RIGHT_TO_MATCH` (once per match) |
| `player:submit_answer` | Player | `{ matchId, questionIdx, answer, bidAmount, isRtmRetry }` | Atomic Redis Lua lock + purse escrow deduction |

## Server → Client Events

| Event | Target | Purpose |
| :--- | :--- | :--- |
| `match:state_sync` | Socket | Full resync state (sanitized question, purse, remaining power-ups, top 10, rank) |
| `lobby:player_joined` | Admin, Projector | Live lobby roster + player count |
| `admin:takeover_request` | Admin | Prompts host when duplicate roll number attempts login from new device |
| `match:phase_changed` | Match Room | Authoritative server timestamps + sanitized question (never includes `correctAnswer`) |
| `answer:ack` | Player Socket | Fast acknowledgement (`accepted`, `duplicate`, `purseRemaining`) |
| `answer:powerup_result` | Player Socket | Eliminated indices (`50-50`), `+5000` extraMs (`Timeout`), or `rtmUnlocked` |
| `admin:answer_stats` | Admin, Projector | Throttled (~450 ms) live answered count and option distribution |
| `match:reveal` | Match Room / Player | Correct answer, explanation, distribution, and personalized `playerOutcome` |
| `match:leaderboard` | Match Room / Player | Top 10 + team standings + `yourRank` (with per-question response time) |
| `match:final_podium` | Match Room / Player | Final Top 10, team standings, and 4 Season Caps/Awards (with avg response time) |
| `player:kicked` | Player Socket | Disconnect notice when kicked or transferred to approved device |
| `app:error` | Socket | Structured `ApiErrorPayload` (`code`, `message`, `details`) |
