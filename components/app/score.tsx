import { cn } from "@/lib/utils";

export type ScoreBand = { word: string; tone: "positive" | "warning" | "danger" };

export function scoreBand(score: number): ScoreBand {
  if (score >= 75) return { word: "Strong", tone: "positive" };
  if (score >= 50) return { word: "Getting there", tone: "warning" };
  return { word: "Needs work", tone: "danger" };
}

const toneStroke = { positive: "stroke-primary", warning: "stroke-warning", danger: "stroke-destructive" } as const;
const toneText = { positive: "text-primary", warning: "text-warning", danger: "text-destructive" } as const;

/** One calm number, a thin ring, and the band word, always shown (§3A.4). */
export function Score({ value, label, size = 96 }: { value: number; label: string; size?: number }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const band = scoreBand(v);
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} className="stroke-muted" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v / 100)}
            className={cn(toneStroke[band.tone], "transition-[stroke-dashoffset] duration-200")}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-title font-medium tabular-nums">{v}</span>
      </div>
      <div>
        <p className="text-meta text-muted-foreground">{label}</p>
        <p className={cn("text-body font-medium", toneText[band.tone])}>{band.word}</p>
      </div>
    </div>
  );
}
