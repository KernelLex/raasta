import type { Metadata } from "next";
import { signOutAction } from "@/app/(auth)/actions";
import { PageHeader } from "@/components/app/page-header";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { PreferencesForm } from "@/components/preferences/preferences-form";
import { ExtensionTokens } from "@/components/settings/extension-tokens";
import { DigestToggle, YourData } from "@/components/settings/your-data";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/roles";
import { loadPreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ prefs }, { data: tokens }, { data: profile }] = await Promise.all([
    loadPreferences(supabase, user.id),
    supabase.from("extension_tokens").select("id, label, created_at, last_used_at").eq("user_id", user.id).is("revoked_at", null).order("created_at", { ascending: false }),
    supabase.from("profiles").select("email_digest").eq("id", user.id).maybeSingle(),
  ]);
  return (
    <div>
      <PageHeader title="Settings" />
      {/* Wide screens: the preferences form on the left, the shorter sections on the right. */}
      <div className="grid grid-cols-1 gap-12 xl:grid-cols-2 xl:items-start">
        <section id="preferences" className="flex min-w-0 scroll-mt-8 flex-col gap-6">
          <div>
            <h2 className="font-serif text-title font-medium">Job preferences</h2>
            <p className="mt-1 text-body text-muted-foreground">What you&apos;re looking for. Matches and your resume score use this.</p>
          </div>
          <PreferencesForm initial={prefs} mode="settings" />
        </section>
        <div className="flex min-w-0 flex-col gap-12">
        <section id="extension" className="flex scroll-mt-8 flex-col gap-6">
          <div>
            <h2 className="font-serif text-title font-medium">Chrome extension</h2>
            <p className="mt-1 text-body text-muted-foreground">
              Fills Greenhouse, Lever and Ashby application forms with your details and tailored resume. You always click Submit yourself.
            </p>
          </div>
          <ExtensionTokens tokens={(tokens ?? []).map((t) => ({ id: t.id, label: t.label ?? "Chrome", createdAt: t.created_at ?? "", lastUsedAt: t.last_used_at }))} />
        </section>
        <section id="notifications" className="flex scroll-mt-8 flex-col gap-6">
          <h2 className="font-serif text-title font-medium">Notifications</h2>
          <Card>
            <DigestToggle initial={profile?.email_digest ?? false} />
          </Card>
        </section>
        <section id="data" className="flex scroll-mt-8 flex-col gap-6">
          <div>
            <h2 className="font-serif text-title font-medium">Your data</h2>
            <p className="mt-1 text-body text-muted-foreground">It&apos;s yours. Take a copy any time, or delete everything.</p>
          </div>
          <YourData email={user.email ?? ""} />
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
    </div>
  );
}
