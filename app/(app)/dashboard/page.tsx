import { Briefcase, FileUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { MissingChecklist } from "@/components/vault/missing-checklist";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { isDraftEmpty } from "@/lib/vault/draft";
import { checkMissingInfo } from "@/lib/vault/missing-info";
import { loadVaultDraft } from "@/lib/vault/store";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const draft = await loadVaultDraft(supabase, user.id);
  const empty = isDraftEmpty(draft);
  const firstName = (draft.basics.full_name || user.fullName || "").split(" ")[0];

  return (
    <div className="flex flex-col gap-10">
      <h1 className="font-serif text-title font-medium">
        {greeting()}
        {firstName ? `, ${firstName}` : ""}
      </h1>

      {/* At most three blocks (§3A.4) */}
      {empty ? (
        <Card>
          <CardTitle>Start with your resume</CardTitle>
          <CardDescription className="mt-1">Upload it once and we&apos;ll build your Career Vault from it.</CardDescription>
          <Link href="/onboarding" className={buttonVariants({ variant: "primary", className: "mt-5" })}>
            <FileUp /> Upload resume
          </Link>
        </Card>
      ) : (
        <section className="flex flex-col gap-4">
          <h2 className="text-section font-medium">Your Career Vault</h2>
          <MissingChecklist report={checkMissingInfo(draft)} limit={3} />
        </section>
      )}

      <section className="flex flex-col gap-4">
        <h2 className="text-section font-medium">Top matches</h2>
        <EmptyState icon={<Briefcase />} title="We're gathering jobs for you. New ones show up here all day." />
      </section>
    </div>
  );
}
