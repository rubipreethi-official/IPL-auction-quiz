import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { SCORING_CONSTANTS, type MatchSettingsInput } from "@ipl-quiz/shared";

interface HostMatchSettingsModalProps {
  quizTitle: string;
  launching: boolean;
  onClose: () => void;
  onLaunch: (settings: MatchSettingsInput) => Promise<void>;
}

export function HostMatchSettingsModal({
  quizTitle,
  launching,
  onClose,
  onLaunch,
}: HostMatchSettingsModalProps) {
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [enablePowerUps, setEnablePowerUps] = useState(true);
  const [enablePowerplay, setEnablePowerplay] = useState(true);
  const [enableHammer, setEnableHammer] = useState(true);
  const [enableTeamMode, setEnableTeamMode] = useState(true);
  const maxTeamSize = 1; // 1 device per team; up to 4 member names entered on join
  const [enablePurse, setEnablePurse] = useState(false);
  const [startingPurse, setStartingPurse] = useState<number>(
    SCORING_CONSTANTS.DEFAULT_STARTING_PURSE,
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await onLaunch({
      enablePurse,
      startingPurse,
      enablePowerUps,
      enablePowerplay,
      enableHammer,
      enableTeamMode,
      autoAdvance,
      maxTeamSize,
      lobbyLocked: false,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-lg font-bold text-white">Host Live Match Settings</h2>
            <p className="text-xs text-slate-400">{quizTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-sm">
          <label className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-white">Auto-Advance Quiz Flow (Recommended)</p>
              <p className="text-xs text-slate-300">
                Auto-locks early when everyone answers, reveals, shows leaderboard, and advances
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-white">Right to Match (1× Misclick 2nd Chance)</p>
              <p className="text-xs text-slate-400">
                Allows a team 1 retry per match for 50% points if they tap an option by mistake
              </p>
            </div>
            <input
              type="checkbox"
              checked={enablePowerUps}
              onChange={(e) => setEnablePowerUps(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-white">Powerplay Rounds (2× Points)</p>
              <p className="text-xs text-slate-400">Doubles points on Powerplay-tagged questions</p>
            </div>
            <input
              type="checkbox"
              checked={enablePowerplay}
              onChange={(e) => setEnablePowerplay(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-white">Cricket Reveal Animation</p>
              <p className="text-xs text-slate-400">Celebration &amp; hammer verdict on reveal</p>
            </div>
            <input
              type="checkbox"
              checked={enableHammer}
              onChange={(e) => setEnableHammer(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-white">Team Mode (1 Device / Team, 1–4 Members)</p>
              <p className="text-xs text-slate-400">
                One unique team per device with up to 4 member names; team name shown on leaderboard
              </p>
            </div>
            <input
              type="checkbox"
              checked={enableTeamMode}
              onChange={(e) => setEnableTeamMode(e.target.checked)}
            />
          </label>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-3.5 py-2.5">
            <div>
              <p className="font-semibold text-slate-200">Optional: Virtual Purse Bidding</p>
              <p className="text-xs text-slate-400">Keep off for pure Quiz mode; enable for Auction mode</p>
            </div>
            <input
              type="checkbox"
              checked={enablePurse}
              onChange={(e) => setEnablePurse(e.target.checked)}
            />
          </label>

          {enablePurse && (
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-3.5 py-2">
              <span className="text-xs font-semibold text-slate-300">Starting Purse</span>
              <input
                type="number"
                min={100}
                max={10000}
                step={100}
                value={startingPurse}
                onChange={(e) => setStartingPurse(Number(e.target.value))}
                className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-right font-mono text-xs text-amber-300"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={launching}
              className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {launching ? "Creating Match..." : "Launch Live Lobby"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
