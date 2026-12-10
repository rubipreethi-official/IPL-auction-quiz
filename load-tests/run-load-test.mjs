import { performance } from "node:perf_hooks";
import { io } from "socket.io-client";

/**
 * Self-contained Node.js Socket.IO + HTTP load test harness.
 * Simulates N students (300 or 1000) joining within 30s, receiving the live question broadcast,
 * and answering within the same 3s window. Reports p50, p95, p99, error rate, and lost answers.
 *
 * Usage:
 *   node load-tests/run-load-test.mjs --url http://localhost:4000 --players 300 --email admin@iplquiz.local --password ChangeMe123!
 */

function parseArgs(argv) {
  const opts = {
    url: "http://localhost:4000",
    players: 300,
    email: process.env.SEED_ADMIN_EMAIL || "admin@iplquiz.local",
    password: process.env.SEED_ADMIN_PASSWORD || "ChangeMe123!",
    joinSpreadMs: 25_000,
    answerSpreadMs: 2_800,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--url" && next) opts.url = next;
    if (arg === "--players" && next) opts.players = Number(next);
    if (arg === "--email" && next) opts.email = next;
    if (arg === "--password" && next) opts.password = next;
  }
  return opts;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function statsSummary(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
  };
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  console.log(`\n=== IPL Auction Quiz Load Test: ${opts.players} players -> ${opts.url} ===`);

  const preHealth = await fetch(`${opts.url}/health`).then((r) => r.json()).catch(() => ({}));
  console.log("Server pre-test health:", preHealth);

  // 1. Admin Login
  const loginRes = await fetch(`${opts.url}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: opts.email, password: opts.password }),
  });
  if (!loginRes.ok) {
    throw new Error(`Admin login failed: ${loginRes.status} ${await loginRes.text()}`);
  }
  const setCookies = loginRes.headers.getSetCookie?.() ?? [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
  const loginBody = await loginRes.json();
  const csrfToken = loginBody.csrfToken;

  // 2. Pick first quiz with >= 1 question
  const quizzesRes = await fetch(`${opts.url}/api/quizzes`, {
    headers: { Cookie: cookieHeader },
  });
  const { quizzes } = await quizzesRes.json();
  const targetQuiz = quizzes.find((q) => q.questionCount > 0);
  if (!targetQuiz) throw new Error("No quiz with questions found. Run pnpm db:seed first.");

  // 3. Create match
  const matchRes = await fetch(`${opts.url}/api/matches`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
      "x-csrf-token": csrfToken,
    },
    body: JSON.stringify({ quizId: targetQuiz.id }),
  });
  const { match } = await matchRes.json();
  console.log(`Created load-test match #${match.code} (${match.id})`);

  // Connect admin socket
  const adminSocket = io(opts.url, {
    transports: ["websocket"],
    extraHeaders: { Cookie: cookieHeader },
    auth: { role: "admin", matchId: match.id },
  });
  await new Promise((resolve) => adminSocket.on("connect", resolve));

  // 4. Ramp up N students joining within <= 30s
  const joinLatencies = [];
  const ackLatencies = [];
  let joinErrors = 0;
  let ackErrors = 0;
  const studentSockets = [];
  const runId = Date.now();

  const concurrencyBatch = 25;
  const delayPerBatch = Math.max(
    10,
    Math.floor((opts.joinSpreadMs / Math.max(1, opts.players)) * concurrencyBatch),
  );

  for (let start = 0; start < opts.players; start += concurrencyBatch) {
    const batchPromises = [];
    for (let i = start; i < Math.min(opts.players, start + concurrencyBatch); i++) {
      batchPromises.push(
        (async () => {
          const t0 = performance.now();
          try {
            const res = await fetch(`${opts.url}/api/matches/join`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "User-Agent": `LoadStudent-${i}`,
              },
              body: JSON.stringify({
                matchCode: match.code,
                name: `Student ${i}`,
                rollNumber: `LT${runId}_${i}`,
                college: `COL${i % 10}`,
                teamAction: "CREATE",
                teamName: `LoadTeam_${runId}_${i}`,
                teamId: "deccan-mavericks",
                avatarId: "slugger",
              }),
            });
            joinLatencies.push(performance.now() - t0);
            if (!res.ok) {
              joinErrors++;
              return;
            }
            const joined = await res.json();
            const sock = io(opts.url, {
              transports: ["websocket"],
              auth: {
                role: "player",
                matchId: match.id,
                rejoinToken: joined.rejoinToken,
              },
            });
            studentSockets.push(sock);
          } catch {
            joinErrors++;
          }
        })(),
      );
    }
    await Promise.all(batchPromises);
    await new Promise((r) => setTimeout(r, delayPerBatch));
  }

  await new Promise((r) => setTimeout(r, 1500));
  const connectedCount = studentSockets.filter((s) => s.connected).length;
  console.log(`Connected sockets: ${connectedCount}/${opts.players} (join errors: ${joinErrors})`);

  // 5. Start Match -> Skip countdown -> ANSWERING & trigger 3-second answer burst
  const broadcastTimes = [];
  let answeringTriggerTime = 0;

  const answerPromises = studentSockets.map((sock, idx) => {
    return new Promise((resolve) => {
      let acked = false;
      sock.on("answer:ack", () => {
        if (!acked) {
          acked = true;
          resolve(true);
        }
      });
      sock.on("match:phase_changed", (payload) => {
        if (payload.status === "ANSWERING") {
          broadcastTimes.push(performance.now() - answeringTriggerTime);
          const jitter = Math.floor((idx / opts.players) * opts.answerSpreadMs);
          setTimeout(() => {
            const sendAt = performance.now();
            sock.once("answer:ack", () => {
              ackLatencies.push(performance.now() - sendAt);
            });
            sock.emit("player:submit_answer", {
              matchId: match.id,
              questionIdx: 0,
              answer: { kind: "OPTION_INDEX", index: idx % 4 },
              bidAmount: 0,
              isRtmRetry: false,
            });
          }, jitter);
        }
      });
      setTimeout(() => {
        if (!acked) {
          ackErrors++;
          resolve(false);
        }
      }, 15_000);
    });
  });

  adminSocket.emit("admin:match_transition", { matchId: match.id, action: "START" });
  await new Promise((r) => setTimeout(r, 600));
  answeringTriggerTime = performance.now();
  adminSocket.emit("admin:match_transition", { matchId: match.id, action: "SKIP" });

  await Promise.all(answerPromises);

  // Reveal & verify persisted count
  adminSocket.emit("admin:match_transition", { matchId: match.id, action: "REVEAL" });
  await new Promise((r) => setTimeout(r, 1500));

  const resultsRes = await fetch(`${opts.url}/api/matches/${match.id}/results`, {
    headers: { Cookie: cookieHeader },
  });
  const results = await resultsRes.json();

  console.log("\n--- Latency & Reliability Report ---");
  console.log("HTTP Join:", statsSummary(joinLatencies));
  console.log("Question Broadcast:", statsSummary(broadcastTimes));
  console.log("Answer Ack:", statsSummary(ackLatencies));
  console.log("Join Errors:", joinErrors, "Ack Timeouts:", ackErrors);
  console.log("Players in Results:", results.totalPlayers);
  console.log("Hardest Q1 answers:", results.hardestQuestions?.[0]?.totalAnswers ?? "n/a");
  const postHealth = await fetch(`${opts.url}/health`).then((r) => r.json()).catch(() => ({}));
  console.log("Server post-test health:", postHealth);
  console.log("Client harness memory MB:", Math.round(process.memoryUsage().rss / 1024 / 1024));

  // Cleanup test match data
  for (const s of studentSockets) s.disconnect();
  adminSocket.disconnect();
  await fetch(`${opts.url}/api/matches/${match.id}`, {
    method: "DELETE",
    headers: { Cookie: cookieHeader, "x-csrf-token": csrfToken },
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
