import Link from "next/link";
import type { ReactNode } from "react";
import { MobileTabBar, SidebarNav } from "./nav";

/** Slim sidebar on --muted, content on --background, no busy top bar (§3A.4). */
export function AppShell({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-56 shrink-0 flex-col gap-8 border-r border-border bg-muted px-3 py-6 md:sticky md:top-0 md:flex md:h-dvh">
        <Link href="/dashboard" className="px-3 font-serif text-section font-medium">
          Raasta
        </Link>
        <div className="flex-1">
          <SidebarNav admin={admin} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-5 pb-24 pt-8 md:px-10 md:pb-12 md:pt-12">
        {/* Pages lay themselves out in this width (owner decision D-029: use wide screens; forms and single-task
            flows keep their own narrower column). Pages that need even more room mark themselves with data-wide. */}
        <div className="mx-auto max-w-[1600px] has-[[data-wide]]:max-w-[1760px]">{children}</div>
      </main>
      <MobileTabBar />
    </div>
  );
}
