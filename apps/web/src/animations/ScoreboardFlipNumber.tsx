interface ScoreboardFlipNumberProps {
  value: number;
  className?: string;
}

export function ScoreboardFlipNumber({ value, className = "" }: ScoreboardFlipNumberProps) {
  return (
    <span key={value} className={`scoreboard-flip inline-block font-mono ${className}`}>
      {value}
    </span>
  );
}
