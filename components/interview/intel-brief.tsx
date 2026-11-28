import { INTEL_LABEL, INTEL_SECTIONS } from "@/lib/ai/tasks/company-intel";
import type { Intel } from "@/lib/interview/store";

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** Company brief (BUILD.md §14/E3): every fact shows its numbered sources. */
export function IntelBrief({ intel }: { intel: Intel }) {
  const urls = [...new Set(intel.facts.flatMap((f) => f.urls))];
  const n = (u: string) => urls.indexOf(u) + 1;
  const title = new Map(intel.citations.map((c) => [c.url, c.title]));
  return (
    <div className="flex flex-col gap-5">
      {INTEL_SECTIONS.filter((s) => intel.facts.some((f) => f.section === s)).map((s) => (
        <div key={s} className="flex flex-col gap-1.5">
          <h3 className="text-meta font-medium text-muted-foreground">{INTEL_LABEL[s]}</h3>
          <ul className="flex flex-col gap-1.5">
            {intel.facts
              .filter((f) => f.section === s)
              .map((f, i) => (
                <li key={i} className="text-body">
                  {f.text}
                  {f.date ? <span className="text-meta text-muted-foreground"> · {f.date}</span> : null}{" "}
                  {f.urls.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" className="align-super text-meta text-primary hover:underline" aria-label={`Source ${n(u)}: ${host(u)}`}>
                      [{n(u)}]
                    </a>
                  ))}
                </li>
              ))}
          </ul>
        </div>
      ))}
      <details className="text-meta">
        <summary className="cursor-pointer select-none text-muted-foreground">Sources ({urls.length})</summary>
        <ol className="mt-2 flex flex-col gap-1">
          {urls.map((u) => (
            <li key={u}>
              <span className="tabular-nums text-muted-foreground">{n(u)}.</span>{" "}
              <a href={u} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {title.get(u) || host(u)}
              </a>
            </li>
          ))}
        </ol>
      </details>
      <p className="text-meta text-muted-foreground">
        Researched from public pages on {new Date(intel.fetchedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}. Check anything important at the source.
      </p>
    </div>
  );
}
