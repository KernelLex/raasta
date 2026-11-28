"use client";

import { Briefcase, Columns3, FileText, Gauge, Home, Lightbulb, Archive, MessagesSquare, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: Home, mobile: true },
  { href: "/jobs", label: "Jobs", icon: Briefcase, mobile: true },
  { href: "/resumes", label: "Resumes", icon: FileText, mobile: true },
  { href: "/applications", label: "Applications", icon: Columns3, mobile: true },
  { href: "/interview", label: "Interviews", icon: MessagesSquare, mobile: false },
  { href: "/insights", label: "Insights", icon: Lightbulb, mobile: false },
  { href: "/vault", label: "Vault", icon: Archive, mobile: false },
] as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function SidebarNav({ admin = false }: { admin?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex h-full flex-col justify-between">
      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <NavLink href={href} label={label} active={isActive(pathname, href)} icon={<Icon />} />
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        {admin ? <NavLink href="/admin" label="Admin" active={isActive(pathname, "/admin")} icon={<Gauge />} /> : null}
        <NavLink href="/settings" label="Settings" active={isActive(pathname, "/settings")} icon={<Settings />} />
      </div>
    </nav>
  );
}

function NavLink({ href, label, active, icon }: { href: string; label: string; active: boolean; icon: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center gap-3 rounded-control px-3 text-body transition-colors duration-150 [&_svg]:size-[18px] [&_svg]:stroke-[1.5]",
        active ? "bg-card font-medium text-foreground [&_svg]:text-primary" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </Link>
  );
}

export function MobileTabBar() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-muted md:hidden">
      <ul className="mx-auto flex max-w-md justify-around">
        {NAV_ITEMS.filter((i) => i.mobile).map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 px-3 py-2 text-meta [&_svg]:size-5 [&_svg]:stroke-[1.5]",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
