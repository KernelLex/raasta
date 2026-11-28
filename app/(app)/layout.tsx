import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";
import { isAdmin, requireUser } from "@/lib/auth/roles";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <AppShell admin={isAdmin(user)}>{children}</AppShell>;
}
