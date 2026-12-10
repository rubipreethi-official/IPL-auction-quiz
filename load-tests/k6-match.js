import http from "k6/http";
import ws from "k6/ws";
import { check, sleep } from "k6";

/**
 * k6 reference load script for IPL Auction Quiz.
 * Usage:
 *   k6 run -e MATCH_CODE=482910 -e BASE_URL=http://localhost:8080 load-tests/k6-match.js
 */
export const options = {
  stages: [
    { duration: "30s", target: Number(__ENV.VUS || 300) },
    { duration: "20s", target: Number(__ENV.VUS || 300) },
    { duration: "10s", target: 0 },
  ],
  thresholds: {
    http_req_duration: ["p(95)<500"],
    http_req_failed: ["rate<0.01"],
  },
};

export default function () {
  const baseUrl = __ENV.BASE_URL || "http://localhost:8080";
  const matchCode = __ENV.MATCH_CODE || "482910";
  const idx = __VU * 1000 + __ITER;

  const joinRes = http.post(
    `${baseUrl}/api/matches/join`,
    JSON.stringify({
      matchCode,
      name: `LoadUser_${idx}`,
      rollNumber: `LU${idx}`,
      college: "LOADTEST",
      teamAction: "CREATE",
      teamName: `Squad_${idx}`,
      teamId: "deccan-mavericks",
      avatarId: "slugger",
    }),
    { headers: { "Content-Type": "application/json" } },
  );

  check(joinRes, { "joined 200": (r) => r.status === 200 });

  const wsUrl = baseUrl.replace(/^http/, "ws") + "/socket.io/?EIO=4&transport=websocket";
  ws.connect(wsUrl, {}, (socket) => {
    socket.on("open", () => {
      socket.send("40");
    });
    sleep(3);
    socket.close();
  });
}
