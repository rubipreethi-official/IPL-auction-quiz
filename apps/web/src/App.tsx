import { MotionConfig } from "framer-motion";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AdminPortal } from "./features/admin/AdminPortal.js";
import { StudentArenaPage } from "./features/player/StudentArenaPage.js";
import { StudentJoinPage } from "./features/player/StudentJoinPage.js";
import { ProjectorPage } from "./features/projector/ProjectorPage.js";

function LandingPage() {
  return (
    <main className="stadium-bg min-h-screen px-4 py-10">
      <div className="mx-auto max-w-4xl text-center">
        <span className="inline-block rounded-full border border-amber-400/40 bg-amber-500/10 px-4 py-1 text-xs font-semibold tracking-wider text-amber-300 uppercase">
          Floodlights On • Match Ready
        </span>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
          IPL Auction Quiz
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-slate-300 sm:text-base">
          Live, multiplayer cricket-themed trivia under the floodlights. Enter with your 6-digit
          match code, pick your unique team name, and race the 30-second clock.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-4">
          <Link
            to="/join"
            className="rounded-xl bg-amber-500 px-6 py-3.5 text-base font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
          >
            Join as Student
          </Link>
          <Link
            to="/admin"
            className="rounded-xl border border-slate-700 bg-slate-900/80 px-6 py-3.5 text-base font-semibold text-white transition hover:border-emerald-400/60 hover:bg-slate-800"
          >
            Host Control Room
          </Link>
        </div>

        <section className="mt-12 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/75 p-5 text-left">
            <p className="text-xs font-bold text-amber-400 uppercase">1,000 Base + Speed</p>
            <h2 className="mt-1 text-base font-bold text-white">Fast Finger Scoring</h2>
            <p className="mt-1 text-xs text-slate-400">
              1,000 base points plus up to 500 speed bonus, streaks, and 2× Powerplay rounds.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/75 p-5 text-left">
            <p className="text-xs font-bold text-emerald-400 uppercase">Zero-Lag Flow</p>
            <h2 className="mt-1 text-base font-bold text-white">Auto-Advance Arena</h2>
            <p className="mt-1 text-xs text-slate-400">
              Automatically locks, reveals, shows live standings, and moves to the next question.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800/80 bg-slate-900/75 p-5 text-left">
            <p className="text-xs font-bold text-sky-400 uppercase">Fair Team Quiz</p>
            <h2 className="mt-1 text-base font-bold text-white">1-Device Team + 2nd Chance</h2>
            <p className="mt-1 text-xs text-slate-400">
              1 device per team (up to 4 members) plus an optional 50% Right to Match retry for misclicks.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/join" element={<StudentJoinPage />} />
          <Route path="/join/:code" element={<StudentJoinPage />} />
          <Route path="/play/:matchId" element={<StudentArenaPage />} />
          <Route path="/admin/*" element={<AdminPortal />} />
          <Route path="/projector/:code" element={<ProjectorPage />} />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
