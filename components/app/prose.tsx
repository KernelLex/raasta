import type { ReactNode } from "react";

/** Reading layout for legal and long-form pages. */
export function Prose({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-[680px] px-5 py-12 md:py-16">
      <h1 className="font-serif text-title font-medium">{title}</h1>
      <p className="mt-1 text-meta text-muted-foreground">Last updated {updated}</p>
      <div className="mt-10 flex flex-col gap-6 text-body [&_h2]:mt-4 [&_h2]:text-section [&_h2]:font-medium [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-2 [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline">
        {children}
      </div>
    </main>
  );
}
