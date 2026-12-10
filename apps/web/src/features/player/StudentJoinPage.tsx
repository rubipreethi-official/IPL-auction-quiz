import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Plus, X } from "lucide-react";
import type { JoinMatchResponse, PublicMatchInfoDto, TakeoverStatusResponse } from "@ipl-quiz/shared";
import { ApiClientError, apiRequest } from "../../lib/api.js";

const PLAYER_SESSION_KEY = "ipl_quiz_player_session";

export interface StoredPlayerSession {
  matchId: string;
  matchCode: string;
  playerId: string;
  rejoinToken: string;
  teamName?: string;
  teamJoinCode?: string;
  teamMembers?: readonly string[];
}

export function loadStoredPlayerSession(): StoredPlayerSession | null {
  try {
    const raw = localStorage.getItem(PLAYER_SESSION_KEY);
    return raw ? (JSON.parse(raw) as StoredPlayerSession) : null;
  } catch {
    return null;
  }
}

export function saveStoredPlayerSession(session: StoredPlayerSession) {
  localStorage.setItem(PLAYER_SESSION_KEY, JSON.stringify(session));
}

export function StudentJoinPage() {
  const { code: routeCode } = useParams<{ code?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialCode = routeCode ?? searchParams.get("code") ?? "";
  const [matchCode, setMatchCode] = useState(initialCode);
  const [name, setName] = useState("");
  const [teamMembers, setTeamMembers] = useState<string[]>([""]);
  const [rollNumber, setRollNumber] = useState("");
  const [college, setCollege] = useState("");
  const [teamName, setTeamName] = useState("");
  const [matchInfo, setMatchInfo] = useState<PublicMatchInfoDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingTakeover, setPendingTakeover] = useState<{
    matchId: string;
    requestId: string;
    message: string;
  } | null>(null);

  const savedSession = loadStoredPlayerSession();

  useEffect(() => {
    if (!/^\d{6}$/.test(matchCode.trim())) {
      setMatchInfo(null);
      return;
    }
    let active = true;
    apiRequest<PublicMatchInfoDto>(`/api/matches/code/${matchCode.trim()}`)
      .then((info) => {
        if (active) setMatchInfo(info);
      })
      .catch(() => {
        if (active) setMatchInfo(null);
      });
    return () => {
      active = false;
    };
  }, [matchCode]);

  useEffect(() => {
    if (!pendingTakeover) return;
    const interval = setInterval(() => {
      apiRequest<TakeoverStatusResponse>(
        `/api/matches/${pendingTakeover.matchId}/takeover/${pendingTakeover.requestId}`,
      )
        .then((res) => {
          if (res.status === "APPROVED") {
            saveStoredPlayerSession({
              matchId: res.matchId,
              matchCode: res.matchCode,
              playerId: res.playerId,
              rejoinToken: res.rejoinToken,
            });
            navigate(`/play/${res.matchId}`);
          } else if (res.status === "REJECTED" || res.status === "EXPIRED") {
            setPendingTakeover(null);
            setError(
              res.status === "REJECTED"
                ? "The host declined the device transfer request."
                : "Takeover request timed out. Please try joining again.",
            );
          }
        })
        .catch(() => {});
    }, 2000);

    return () => clearInterval(interval);
  }, [pendingTakeover, navigate]);

  function updateMember(index: number, value: string) {
    setTeamMembers((prev) => prev.map((m, i) => (i === index ? value : m)));
  }

  function addMemberField() {
    setTeamMembers((prev) => (prev.length >= 4 ? prev : [...prev, ""]));
  }

  function removeMemberField(index: number) {
    setTeamMembers((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const teamModeEnabled = matchInfo?.enableTeamMode ?? true;
      const cleanMembers = teamMembers.map((m) => m.trim()).filter((m) => m.length > 0);
      if (teamModeEnabled && cleanMembers.length === 0) {
        setError("Enter at least 1 team member name.");
        setSubmitting(false);
        return;
      }

      const payload = teamModeEnabled
        ? {
            matchCode: matchCode.trim(),
            name: cleanMembers[0]!,
            rollNumber: rollNumber.trim(),
            college: college.trim(),
            teamAction: "CREATE" as const,
            teamName: teamName.trim(),
            teamMembers: cleanMembers,
          }
        : {
            matchCode: matchCode.trim(),
            name: name.trim(),
            rollNumber: rollNumber.trim(),
            college: college.trim(),
            teamAction: "SOLO" as const,
          };

      const res = await apiRequest<JoinMatchResponse>("/api/matches/join", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (res.status === "JOINED") {
        saveStoredPlayerSession({
          matchId: res.matchId,
          matchCode: res.matchCode,
          playerId: res.playerId,
          rejoinToken: res.rejoinToken,
          teamName: res.teamName,
          teamJoinCode: res.teamJoinCode,
          teamMembers: res.teamMembers,
        });
        navigate(`/play/${res.matchId}`);
        return;
      }

      setPendingTakeover({
        matchId: res.matchId,
        requestId: res.requestId,
        message: res.message,
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not join match.");
    } finally {
      setSubmitting(false);
    }
  }

  const teamModeEnabled = matchInfo?.enableTeamMode ?? true;

  return (
    <main className="stadium-bg min-h-screen px-4 py-6">
      <div className="mx-auto max-w-lg">
        <div className="mb-4 flex items-center justify-between">
          <Link to="/" className="text-xs font-semibold text-slate-400 hover:text-amber-300">
            ← Stadium Home
          </Link>
          <span className="text-xs font-semibold text-amber-300">Player Entry</span>
        </div>

        {savedSession && !pendingTakeover && (
          <div className="mb-5 flex items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
            <div className="text-xs">
              <p className="font-bold text-emerald-300">Previous session found</p>
              <p className="text-slate-300">
                Match #{savedSession.matchCode}
                {savedSession.teamName ? ` • ${savedSession.teamName}` : ""}
              </p>
            </div>
            <Link
              to={`/play/${savedSession.matchId}`}
              className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950"
            >
              Rejoin Match
            </Link>
          </div>
        )}

        {pendingTakeover ? (
          <div className="rounded-2xl border border-amber-400/50 bg-slate-900/90 p-6 text-center">
            <h1 className="text-xl font-bold text-amber-300">Waiting for Host Approval</h1>
            <p className="mt-2 text-sm text-slate-300">{pendingTakeover.message}</p>
            <p className="mt-4 text-xs text-slate-400">
              Ask the quiz host to click Approve on your roll number takeover request...
            </p>
            <button
              type="button"
              onClick={() => setPendingTakeover(null)}
              className="mt-6 rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300"
            >
              Cancel
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-2xl"
          >
            <div>
              <h1 className="text-2xl font-extrabold text-white">Join Live Match</h1>
              {matchInfo && (
                <p className="mt-1 text-xs font-semibold text-emerald-300">
                  {matchInfo.quizTitle} • {matchInfo.playerCount} joined
                </p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="match-code" className="block text-xs font-semibold text-slate-300">
                6-Digit Match Code
              </label>
              <input
                id="match-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                value={matchCode}
                onChange={(e) => setMatchCode(e.target.value.replace(/\D/g, ""))}
                placeholder="482910"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center font-mono text-2xl font-extrabold tracking-widest text-amber-400"
              />
            </div>

            {teamModeEnabled ? (
              <>
                <div>
                  <label
                    htmlFor="custom-team-name"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Unique Team Name (1 device per team, shown on leaderboard)
                  </label>
                  <input
                    id="custom-team-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={40}
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="e.g. PSG Night Strikers"
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">
                      Team Members ({teamMembers.length}/4)
                    </span>
                    {teamMembers.length < 4 && (
                      <button
                        type="button"
                        onClick={addMemberField}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Member
                      </button>
                    )}
                  </div>

                  {teamMembers.map((memberVal, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <label htmlFor={`team-member-${idx}`} className="sr-only">
                        Member {idx + 1} Name
                      </label>
                      <input
                        id={`team-member-${idx}`}
                        type="text"
                        required
                        minLength={2}
                        maxLength={40}
                        value={memberVal}
                        onChange={(e) => updateMember(idx, e.target.value)}
                        placeholder={
                          idx === 0 ? "Member 1 Name (Captain)" : `Member ${idx + 1} Name`
                        }
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                      />
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => removeMemberField(idx)}
                          aria-label={`Remove Member ${idx + 1}`}
                          className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="roll-number"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Captain Roll / Reg Number
                    </label>
                    <input
                      id="roll-number"
                      type="text"
                      required
                      maxLength={32}
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="21CS045"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white uppercase"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="college-tag"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      College Tag (optional)
                    </label>
                    <input
                      id="college-tag"
                      type="text"
                      maxLength={64}
                      value={college}
                      onChange={(e) => setCollege(e.target.value)}
                      placeholder="e.g. PSG, NIT, CIT"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="player-name" className="block text-xs font-semibold text-slate-300">
                      Your Name
                    </label>
                    <input
                      id="player-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={40}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="roll-number" className="block text-xs font-semibold text-slate-300">
                      Roll / Reg Number
                    </label>
                    <input
                      id="roll-number"
                      type="text"
                      required
                      maxLength={32}
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="21CS045"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 text-base text-white uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="college-tag" className="block text-xs font-semibold text-slate-300">
                    College Tag (optional — prevents clashes across colleges)
                  </label>
                  <input
                    id="college-tag"
                    type="text"
                    maxLength={64}
                    value={college}
                    onChange={(e) => setCollege(e.target.value)}
                    placeholder="e.g. PSG, NIT, CIT"
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-2xl bg-amber-500 py-4 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400 disabled:opacity-60"
            >
              {submitting ? "Entering Stadium..." : "Enter Match Lobby"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
