import { useEffect } from "react";
import { motion } from "framer-motion";
import type { LeaderboardEntry } from "@ipl-quiz/shared";

/**
 * Original SVG cricket ball flying across screen on question transitions.
 * Animates transform & opacity only for smooth low-end mobile performance.
 */
export function CricketBallTransition() {
  return (
    <motion.div
      aria-hidden="true"
      initial={{ x: "-20vw", y: "12vh", opacity: 0, rotate: -180, scale: 0.7 }}
      animate={{ x: "110vw", y: "-14vh", opacity: [0, 1, 1, 0], rotate: 540, scale: 1.1 }}
      transition={{ duration: 0.75, ease: "easeOut" }}
      className="pointer-events-none fixed top-1/2 left-0 z-50"
    >
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="28" fill="#B91C1C" stroke="#F59E0B" strokeWidth="3" />
        <path
          d="M16 14C28 26 28 38 16 50M48 14C36 26 36 38 48 50"
          stroke="#FEF3C7"
          strokeWidth="2.5"
          strokeDasharray="4 3"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
}

/**
 * Original SVG shattering stumps for wrong answers.
 */
export function StumpsShatter() {
  return (
    <div className="mx-auto flex h-24 w-32 items-center justify-center overflow-visible">
      <svg width="110" height="84" viewBox="0 0 110 84" fill="none">
        {/* Left stump */}
        <motion.rect
          x="26"
          y="22"
          width="8"
          height="56"
          rx="3"
          fill="#FBBF24"
          initial={{ rotate: 0, x: 0, y: 0 }}
          animate={{ rotate: -34, x: -16, y: 6 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
          style={{ originX: "30px", originY: "78px" }}
        />
        {/* Middle stump */}
        <motion.rect
          x="51"
          y="22"
          width="8"
          height="56"
          rx="3"
          fill="#F59E0B"
          initial={{ rotate: 0, y: 0, opacity: 1 }}
          animate={{ rotate: 16, y: -6, opacity: 0.9 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          style={{ originX: "55px", originY: "78px" }}
        />
        {/* Off stump */}
        <motion.rect
          x="76"
          y="22"
          width="8"
          height="56"
          rx="3"
          fill="#FBBF24"
          initial={{ rotate: 0, x: 0, y: 0 }}
          animate={{ rotate: 42, x: 18, y: 8 }}
          transition={{ duration: 0.48, ease: "easeOut" }}
          style={{ originX: "80px", originY: "78px" }}
        />
        {/* Flying bails */}
        <motion.rect
          x="32"
          y="15"
          width="18"
          height="5"
          rx="2"
          fill="#FEF3C7"
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: -24, y: -20, rotate: -110, opacity: 0 }}
          transition={{ duration: 0.55 }}
        />
        <motion.rect
          x="58"
          y="15"
          width="18"
          height="5"
          rx="2"
          fill="#FEF3C7"
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
          animate={{ x: 26, y: -24, rotate: 125, opacity: 0 }}
          transition={{ duration: 0.55 }}
        />
      </svg>
    </div>
  );
}

/**
 * Six celebration with lazy-loaded fireworks confetti.
 */
export function SixCelebration({ points }: { points: number }) {
  useEffect(() => {
    let cancelled = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    void import("canvas-confetti").then(({ default: confetti }) => {
      if (cancelled) return;
      void confetti({
        particleCount: 55,
        spread: 70,
        origin: { y: 0.65 },
        colors: ["#F59E0B", "#10B981", "#38BDF8", "#FEF08A"],
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <motion.div
      initial={{ scale: 0.7, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 18 }}
      className="mb-2 text-center"
    >
      <span className="inline-block rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 px-4 py-1 text-xs font-black tracking-widest text-slate-950 uppercase shadow-lg">
        MAXIMUM SIX! +{points} PTS
      </span>
    </motion.div>
  );
}

/**
 * Cricket reveal hammer badge (pure quiz wording, no bidding terms).
 */
export function GavelSoldBadge({ label = "UMPIRE'S CALL!" }: { label?: string }) {
  return (
    <motion.div
      initial={{ scale: 0.85, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      className="inline-flex items-center gap-2.5 rounded-xl border border-amber-400/60 bg-amber-500/15 px-3.5 py-1.5"
    >
      <motion.svg
        width="28"
        height="28"
        viewBox="0 0 36 36"
        fill="none"
        initial={{ rotate: -45 }}
        animate={{ rotate: [0, -35, 5, 0] }}
        transition={{ duration: 0.45, ease: "easeOut" }}
      >
        <rect x="8" y="6" width="16" height="8" rx="2" fill="#F59E0B" />
        <rect x="14" y="14" width="4" height="16" rx="1.5" fill="#FDE68A" />
        <rect x="6" y="30" width="24" height="4" rx="2" fill="#92400E" />
      </motion.svg>
      <motion.span
        initial={{ scale: 1.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.18, duration: 0.25 }}
        className="font-mono text-sm font-black tracking-widest text-amber-300 uppercase"
      >
        {label}
      </motion.span>
    </motion.div>
  );
}

/**
 * Final 1st / 2nd / 3rd trophy podium with lazy-loaded confetti.
 */
export function TrophyPodium({ podium }: { podium: readonly LeaderboardEntry[] }) {
  useEffect(() => {
    let cancelled = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    void import("canvas-confetti").then(({ default: confetti }) => {
      if (cancelled) return;
      void confetti({
        particleCount: 90,
        spread: 95,
        origin: { y: 0.55 },
        colors: ["#F59E0B", "#10B981", "#FDE047", "#38BDF8"],
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const first = podium[0];
  const second = podium[1];
  const third = podium[2];

  if (!first) return null;

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-3 items-end gap-3 pt-4 text-center">
      {/* 2nd Place */}
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.15 }}
        className="rounded-t-2xl border border-slate-600 bg-slate-800/80 p-3"
      >
        <p className="text-xs font-bold text-slate-300">2ND</p>
        <p className="mt-1 truncate text-sm font-extrabold text-white">
          {second ? second.teamName || second.name : "—"}
        </p>
        <p className="mt-2 font-mono text-lg font-black text-sky-300">
          {second?.totalScore ?? 0}
        </p>
        <div className="mt-2 h-14 rounded-lg bg-slate-700/70" />
      </motion.div>

      {/* 1st Place */}
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="rounded-t-2xl border-2 border-amber-400 bg-gradient-to-b from-amber-500/25 to-slate-900 p-4 shadow-xl shadow-amber-500/15"
      >
        <p className="text-xs font-black tracking-widest text-amber-300 uppercase">CHAMPION</p>
        <p className="mt-1 truncate text-base font-black text-white sm:text-lg">
          {first.teamName || first.name}
        </p>
        <p className="mt-2 font-mono text-2xl font-black text-amber-300">{first.totalScore}</p>
        <div className="mt-2 h-24 rounded-lg bg-amber-500/25" />
      </motion.div>

      {/* 3rd Place */}
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.25 }}
        className="rounded-t-2xl border border-amber-700/60 bg-slate-900/80 p-3"
      >
        <p className="text-xs font-bold text-amber-500">3RD</p>
        <p className="mt-1 truncate text-sm font-extrabold text-white">
          {third ? third.teamName || third.name : "—"}
        </p>
        <p className="mt-2 font-mono text-lg font-black text-emerald-300">
          {third?.totalScore ?? 0}
        </p>
        <div className="mt-2 h-10 rounded-lg bg-amber-900/30" />
      </motion.div>
    </div>
  );
}
