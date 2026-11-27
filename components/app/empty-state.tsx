import type { ReactNode } from "react";

/** One short line, one action (§3A.4). */
export function EmptyState({ icon, title, action }: { icon?: ReactNode; title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-card border border-dashed border-border px-6 py-12 text-center">
      {icon ? <div className="text-muted-foreground [&_svg]:size-6 [&_svg]:stroke-[1.5]">{icon}</div> : null}
      <p className="max-w-sm text-body text-muted-foreground">{title}</p>
      {action}
    </div>
  );
}
