# Event-Day Host Checklist

## 24 Hours Before Event (Dry Run)
- [ ] Run `pnpm lint && pnpm typecheck && pnpm test` and confirm green.
- [ ] Verify Admin login works with your production password (not the default `ChangeMe123!`).
- [ ] Fact-check all quiz questions, timers, Powerplay flags, and image URLs.
- [ ] Run a 5-phone dry run on the **exact venue Wi-Fi + mobile data** using the Projector screen (`/projector/<code>`).
- [ ] Test **1 refresh/reconnect** on a phone mid-question and **1 CSV export** after ending the test match.

## 1 Hour Before Kickoff
- [ ] Confirm `/ready` returns `{"status":"ready","checks":{"db":true,"redis":true}}`.
- [ ] Open **Admin Control Room** on host laptop and **Projector View** on classroom display (enable Projector audio if desired).
- [ ] Create the live match, verify the 6-digit code & QR are clearly legible from the back row, and check configured toggles (Virtual Purse, Power-Ups, Team Mode max 4).

## Backups & Live Safeguards
- [ ] Take a pre-event DB backup:
  ```bash
  docker compose exec postgres pg_dump -U iplquiz ipl_auction_quiz > backup_pre_event.sql
  ```
- [ ] Keep **Lobby Lock** ready once all contestants have joined.
- [ ] Watch the Admin Control Room for **Second-Device Takeover** banners if a student's phone dies and they switch devices.

## Fallback Plan
- If venue Wi-Fi saturates: ask students to switch to **4G/5G mobile data** (works seamlessly if hosted on a public HTTPS domain).
- If a host laptop disconnects: log back into `/admin/matches/<matchId>` from a backup laptop—all match state, scores, and timers persist in Redis & PostgreSQL.
- Immediately after `FINAL_PODIUM`, click **Results & CSV → Export CSV** to archive official standings locally before clearing any match data.
