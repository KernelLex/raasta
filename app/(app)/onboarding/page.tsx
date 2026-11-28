import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { UploadCard } from "@/components/vault/upload-card";
import { requireUser } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Add your resume" };

export default async function OnboardingPage() {
  const user = await requireUser();
  return (
    <div className="mx-auto max-w-[680px]">
      <PageHeader
        title="Start with your resume"
        description="We'll read it and turn it into your Career Vault. You check everything before it's saved."
      />
      <UploadCard userId={user.id} />
      <p className="mt-6 text-center text-meta text-muted-foreground">
        No resume handy?{" "}
        <Link href="/vault" className="text-primary hover:underline">
          Fill in your vault by hand
        </Link>
      </p>
    </div>
  );
}
