# Deployment Guide: Low-Cost Cloud vs. Local Laptop over Wi-Fi

## Option 1: Hosting on Render (Single Web Service + Managed Postgres & Redis)

A `render.yaml` Blueprint is included at the repository root. **Do not** run `docker compose up`, `pnpm db:migrate -- --name init`, or `pnpm dev` on Render — Render manages Postgres/Redis separately and runs production builds (`pnpm build` + `node dist/main.js`). In production mode (`NODE_ENV=production`), the Fastify backend automatically serves the built React app (`apps/web/dist`), so you only need **one** Web Service.

### Exact Render Commands
- **Build Command:**
  ```bash
  corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm db:generate && pnpm build
  ```
- **Start Command:**
  ```bash
  pnpm --filter @ipl-quiz/server exec prisma db push --accept-data-loss=false && pnpm db:seed && pnpm --filter @ipl-quiz/server start
  ```
- **Health Check Path:** `/ready`
- **Key Environment Variables:** `NODE_ENV=production`, `COOKIE_SECURE=true`, `DATABASE_URL` (from Render Postgres), `REDIS_URL` (from Render Key Value / Redis), `SESSION_SECRET`, `PLAYER_TOKEN_SECRET`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `CORS_ORIGINS=https://your-app.onrender.com`, and optionally `GEMINI_API_KEY` (for AI-powered `.docx` / `.pdf` question extraction).

> **Important for Live Events (30–100+ players):** Use the **Starter (\$7/mo)** instance tier (not Free) so the server never goes to sleep mid-quiz or disconnects Socket.IO clients, and set Redis eviction policy to `noeviction`.

## Option 2: Low-Cost Cloud VPS (Docker Compose)

Run the Docker Compose stack on a single **$10–$20/month VPS** (e.g., DigitalOcean, Hetzner, AWS Lightsail — 2 vCPU, 4 GB RAM) behind Caddy/Nginx TLS.

**Pros:**
- Public HTTPS URL + valid TLS certificate (required for `COOKIE_SECURE=true` and reliable mobile WebSockets).
- Students join over **both college Wi-Fi and 4G/5G mobile data** (critical when college Wi-Fi throttles or isolates clients).
- Zero single-laptop battery/sleep/OS-firewall hazards.

**Production `.env` Checklist:**
- Set `NODE_ENV=production`, `COOKIE_SECURE=true`.
- Generate strong 32+ char random secrets for `SESSION_SECRET` and `PLAYER_TOKEN_SECRET`.
- Set `CORS_ORIGINS=https://your-quiz-domain.com`.
- Change `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` before first boot.

---

## Option 2: Running on a Host Laptop over Local College Wi-Fi

Possible for a single classroom/auditorium without internet, **but carries significant real-world network risks**:

| Risk | What Happens in Practice | Mitigation |
| :--- | :--- | :--- |
| **AP Client Isolation** | College enterprise Wi-Fi (Eduroam/Captive Portal) often blocks device-to-device traffic on the same LAN, so phones cannot reach `http://192.168.x.x:8080`. | Test from a student phone on the exact venue Wi-Fi 24 hours before the event, or bring a dedicated travel router. |
| **Wi-Fi Channel Saturation** | 300 phones on one consumer router causes packet drops and DHCP exhaustion. | Use enterprise dual-band APs or cap per-AP clients; prefer cloud + 4G/5G fallback. |
| **Windows Defender Firewall** | Windows blocks inbound connections on ports `8080`/`4000`/`5173` on Public networks. | Allow inbound TCP `8080` on the host machine and verify from a phone beforehand. |
| **DHCP IP Change / Laptop Sleep** | Laptop sleeps or renews IP mid-event, breaking QR URLs and WebSockets. | Plug into AC power, disable sleep, and assign a static LAN IP. |
| **HTTP Cookie Secure Flag** | Plain `http://192.168.x.x` is not HTTPS. | Keep `COOKIE_SECURE=false` for plain HTTP LAN deployments (only enable `true` behind HTTPS). |
