import { Award, Crown, Flame, Zap } from "lucide-react";
import type { MatchAward } from "@ipl-quiz/shared";

interface AwardsPanelProps {
  awards: readonly MatchAward[];
}

const AWARD_STYLE: Record<
  MatchAward["type"],
  { border: string; bg: string; badge: string; icon: typeof Award }
> = {
  ORANGE_CAP: {
    border: "border-amber-400/60",
    bg: "bg-amber-500/15",
    badge: "text-amber-300",
    icon: Crown,
  },
  PURPLE_CAP: {
    border: "border-purple-400/60",
    bg: "bg-purple-500/15",
    badge: "text-purple-300",
    icon: Award,
  },
  FASTEST_FINGER: {
    border: "border-sky-400/60",
    bg: "bg-sky-500/15",
    badge: "text-sky-300",
    icon: Zap,
  },
  BEST_COMEBACK: {
    border: "border-emerald-400/60",
    bg: "bg-emerald-500/15",
    badge: "text-emerald-300",
    icon: Flame,
  },
};

export function AwardsPanel({ awards }: AwardsPanelProps) {
  if (awards.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-5">
      <h3 className="text-base font-extrabold tracking-wider text-amber-300 uppercase">
        Season Caps &amp; Special Awards
      </h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {awards.map((award) => {
          const style = AWARD_STYLE[award.type];
          const Icon = style.icon;
          return (
            <div
              key={award.type}
              className={`flex items-start gap-3 rounded-xl border ${style.border} ${style.bg} p-3.5`}
            >
              <div className={`mt-0.5 rounded-lg bg-slate-950/60 p-2 ${style.badge}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-xs font-black tracking-wider uppercase ${style.badge}`}>
                  {award.title}
                </p>
                <p className="truncate text-base font-extrabold text-white">{award.winnerName}</p>
                <p className="text-xs text-slate-300">{award.metricLabel}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{award.description}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
