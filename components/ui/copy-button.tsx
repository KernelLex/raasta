"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-meta text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      aria-label={label}
    >
      {done ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5 stroke-[1.5]" />}
      {done ? "Copied" : label}
    </button>
  );
}
