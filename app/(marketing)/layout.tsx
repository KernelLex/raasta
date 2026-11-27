import Link from "next/link";
import type { ReactNode } from "react";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-[960px] items-center justify-between px-5 py-6">
        <Link href="/" className="font-serif text-section font-medium">
          Raasta
        </Link>
        <Link href="/login" className="text-body text-muted-foreground hover:text-foreground">
          Sign in
        </Link>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="mx-auto flex w-full max-w-[960px] flex-wrap gap-6 px-5 py-10 text-meta text-muted-foreground">
        <span>© {new Date().getFullYear()} Raasta</span>
        <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
        <Link href="/terms" className="hover:text-foreground">Terms</Link>
      </footer>
    </div>
  );
}
