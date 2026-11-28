import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { MissingChecklist } from "@/components/vault/missing-checklist";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { checkMissingInfo } from "@/lib/vault/missing-info";
import { loadVaultDraft } from "@/lib/vault/store";

export const metadata: Metadata = { title: "What's missing" };

export default async function MissingPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const report = checkMissingInfo(await loadVaultDraft(supabase, user.id));

  return (
    <div className="mx-auto flex max-w-[680px] flex-col gap-8">
      <PageHeader
        title="Your vault is saved"
        description="A few details would make your resumes stronger. Fill them in now or whenever you like."
      />
      <MissingChecklist report={report} />
      <Link href="/dashboard" className={buttonVariants({ variant: "primary", className: "self-start" })}>
        Continue to dashboard
      </Link>
    </div>
  );
}
