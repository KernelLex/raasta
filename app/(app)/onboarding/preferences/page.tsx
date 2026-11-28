import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { PreferencesForm } from "@/components/preferences/preferences-form";
import { requireUser } from "@/lib/auth/roles";
import { loadPreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your preferences" };

export default async function OnboardingPreferencesPage() {
  const user = await requireUser();
  const { prefs } = await loadPreferences(await createClient(), user.id);
  return (
    <div className="mx-auto max-w-[680px]">
      <PageHeader title="What are you looking for?" description="We use this to find jobs that fit and to check your resume against them. You can change it any time." />
      <PreferencesForm initial={prefs} mode="onboarding" />
    </div>
  );
}
