import { AnimatePresence, motion } from "framer-motion";
import { type LeaderboardEntry, type TeamLeaderboardEntry } from "@ipl-quiz/shared";
import { ScoreboardFlipNumber } from "../animations/ScoreboardFlipNumber.js";

interface LeaderboardPanelProps {
  top10: readonly LeaderboardEntry[];
  teamLeaderboard?: readonly TeamLeaderboardEntry[];
  yourRank?: LeaderboardEntry | null;
  enableTeamMode?: boolean;
  mode: "live" | "podium";
  questionNumber?: number;
  title?: string;
}

function formatTimeStat(
  entry: LeaderboardEntry,
  mode: "live" | "podium",
  questionNumber?: number,
): string {
  if (mode === "live") {
    if (entry.lastQuestionTimeMs === null) {
      return questionNumber ? `Q${questionNumber}: No ans` : "No ans";
    }
    const sec = (entry.lastQuestionTimeMs / 1000).toFixed(2);
    return questionNumber ? `Q${questionNumber}: ${sec}s` : `${sec}s`;
  }
  return `Avg: ${(entry.avgResponseMs / 1000).toFixed(2)}s`;
}

export function LeaderboardPanel({
  top10,
  yourRank,
  mode,
  questionNumber,
  title = "Live Standings",
}: LeaderboardPanelProps) {
  const yourInTop10 = yourRank ? top10.some((e) => e.playerId === yourRank.playerId) : false;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-amber-300">{title}</h2>
          <span className="text-[11px] text-slate-400">
            {mode === "live"
              ? `Time shown: Q${questionNumber ?? ""} response`
              : "Time shown: Avg per question"}
          </span>
        </div>

        {top10.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Waiting for scores...</p>
        ) : (
          <div className="mt-3 space-y-2">
            <AnimatePresence initial={false}>
              {top10.map((entry) => {
                const isYou = yourRank?.playerId === entry.playerId;
                const displayName = entry.teamName || entry.name;
                return (
                  <motion.div
                    layout
                    key={entry.playerId}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ type: "spring", stiffness: 280, damping: 24 }}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm ${
                      isYou
                        ? "border-amber-400 bg-amber-500/15"
                        : "border-slate-800 bg-slate-950/75"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 font-mono text-base font-extrabold text-amber-400">
                        #{entry.rank}
                      </span>
                      <div>
                        <p className="font-bold text-white">
                          {displayName}
                          {isYou ? " (You)" : ""}
                          {entry.currentStreak >= 2 ? ` • ${entry.currentStreak}🔥` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <ScoreboardFlipNumber
                        value={entry.totalScore}
                        className="text-base font-extrabold text-emerald-300"
                      />
                      <p className="text-[11px] text-slate-400">
                        {formatTimeStat(entry, mode, questionNumber)}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}

        {yourRank && !yourInTop10 && (
          <div className="mt-4 border-t border-slate-800 pt-3">
            <p className="mb-1.5 text-xs font-semibold text-slate-400">Your Team&apos;s Rank</p>
            <div className="flex items-center justify-between rounded-xl border border-amber-400 bg-amber-500/15 px-3.5 py-2.5 text-sm">
              <div className="flex items-center gap-3">
                <span className="font-mono text-base font-extrabold text-amber-400">
                  #{yourRank.rank}
                </span>
                <p className="font-bold text-white">{yourRank.teamName || yourRank.name}</p>
              </div>
              <div className="text-right">
                <ScoreboardFlipNumber
                  value={yourRank.totalScore}
                  className="text-base font-extrabold text-emerald-300"
                />
                <p className="text-[11px] text-slate-300">
                  {formatTimeStat(yourRank, mode, questionNumber)}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
