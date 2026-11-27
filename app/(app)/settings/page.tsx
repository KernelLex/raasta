import type { Metadata } from "next";
import { signOutAction } from "@/app/(auth)/actions";
import { PageHeader } from "@/components/app/page-header";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <div className="max-w-[680px]">
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-6">
        <Card>
          <CardTitle>Account</CardTitle>
          <CardDescription className="mt-1">{user.email}</CardDescription>
        </Card>
        <Card>
          <CardTitle>Appearance</CardTitle>
          <CardDescription className="mb-4 mt-1">Follows your device unless you pick one.</CardDescription>
          <ThemeToggle />
        </Card>
        <form action={signOutAction}>
          <Button type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}
