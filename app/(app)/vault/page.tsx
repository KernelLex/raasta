import { FileUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { GithubImport } from "@/components/vault/github-import";
import { MissingChecklist } from "@/components/vault/missing-checklist";
import { VaultEditor } from "@/components/vault/vault-editor";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { isDraftEmpty } from "@/lib/vault/draft";
import { checkMissingInfo } from "@/lib/vault/missing-info";
import { loadVaultDraft } from "@/lib/vault/store";

export const metadata: Metadata = { title: "Career Vault" };

export default async function VaultPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [draft, { data: gh }] = await Promise.all([
    loadVaultDraft(supabase, user.id),
    supabase.from("github_imports").select("username").eq("user_id", user.id).order("imported_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const report = checkMissingInfo(draft);
  const empty = isDraftEmpty(draft);

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        title="Career Vault"
        description="Everything about your work, in one place. Every resume we make for you comes only from here."
        action={
          <Link href="/onboarding" className={buttonVariants({ variant: "secondary" })}>
            <FileUp /> Import a resume
          </Link>
        }
      />
      {!empty ? <MissingChecklist report={report} hrefBase="" limit={5} /> : null}
      <GithubImport savedUsername={gh?.username ?? ""} />
      {/* Remount when projects are added from outside the editor (GitHub import). */}
      <VaultEditor key={draft.projects.map((p) => p.id).join(",")} initial={draft} mode="vault" />
    </div>
  );
}
