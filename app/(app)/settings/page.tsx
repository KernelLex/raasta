import type { Metadata } from "next";
import { signOutAction } from "@/app/(auth)/actions";
import { PageHeader } from "@/components/app/page-header";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { PreferencesForm } from "@/components/preferences/preferences-form";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/roles";
import { loadPreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const { prefs } = await loadPreferences(await createClient(), user.id);
  return (
    <div className="max-w-[680px]">
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-12">
        <section id="preferences" className="flex scroll-mt-8 flex-col gap-6">
          <div>
            <h2 className="font-serif text-title font-medium">Job preferences</h2>
            <p className="mt-1 text-body text-muted-foreground">What you&apos;re looking for. Matches and your resume score use this.</p>
          </div>
          <PreferencesForm initial={prefs} mode="settings" />
        </section>
        <section className="flex flex-col gap-6">
          <h2 className="font-serif text-title font-medium">Account</h2>
          <Card>
            <CardTitle>Signed in as</CardTitle>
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
        </section>
      </div>
    </div>
  );
}
