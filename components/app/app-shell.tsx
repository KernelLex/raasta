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
      <main className="flex-1 px-5 pb-24 pt-8 md:px-10 md:pb-12 md:pt-12">
        {/* Pages that need room (e.g. side-by-side review) mark themselves with data-wide. */}
        <div className="mx-auto max-w-[960px] has-[[data-wide]]:max-w-[1320px]">{children}</div>
      </main>
      <MobileTabBar />
    </div>
  );
}
