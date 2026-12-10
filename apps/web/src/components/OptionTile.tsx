interface OptionTileProps {
  index: number;
  label: string;
  selected: boolean;
  disabled: boolean;
  isCorrect?: boolean;
  isWrongSelected?: boolean;
  onSelect: () => void;
}

const OPTION_THEMES = [
  { letter: "A", shape: "▲", bg: "border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/25" },
  { letter: "B", shape: "◆", bg: "border-sky-500/50 bg-sky-500/15 hover:bg-sky-500/25" },
  { letter: "C", shape: "●", bg: "border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25" },
  { letter: "D", shape: "■", bg: "border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25" },
] as const;

export function OptionTile({
  index,
  label,
  selected,
  disabled,
  isCorrect,
  isWrongSelected,
  onSelect,
}: OptionTileProps) {
  const theme = OPTION_THEMES[index % OPTION_THEMES.length]!;

  let stateClasses: string = theme.bg;
  if (isCorrect) {
    stateClasses = "border-emerald-400 bg-emerald-500/30 ring-2 ring-emerald-400";
  } else if (isWrongSelected) {
    stateClasses = "border-rose-500 bg-rose-500/25 ring-2 ring-rose-500";
  } else if (selected) {
    stateClasses = "border-amber-400 bg-amber-500/25 ring-2 ring-amber-400";
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      className={`flex min-h-[68px] w-full items-center gap-3.5 rounded-2xl border-2 px-4 py-3.5 text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65 ${stateClasses}`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-950/80 text-sm font-extrabold text-white">
        {theme.shape} {theme.letter}
      </span>
      <span className="text-base font-bold text-white sm:text-lg">{label}</span>
    </button>
  );
}
