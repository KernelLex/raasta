import { ArrowRight, Briefcase, FileUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage() {
  const user = await requireUser();
  const firstName = user.fullName?.split(" ")[0];

  return (
    <div className="flex flex-col gap-10">
      <h1 className="font-serif text-title font-medium">
        {greeting()}
        {firstName ? `, ${firstName}` : ""}
      </h1>

      {/* At most three blocks (§3A.4) */}
      <Card>
        <CardTitle>Your resume score</CardTitle>
        <CardDescription className="mt-1">Upload your resume and we&apos;ll show you a score with one clear fix.</CardDescription>
        <Link href="/vault" className={buttonVariants({ variant: "primary", className: "mt-5" })}>
          <FileUp /> Upload resume
        </Link>
      </Card>

      <section className="flex flex-col gap-4">
        <h2 className="text-section font-medium">Top matches</h2>
        <EmptyState icon={<Briefcase />} title="We're gathering jobs for you. New ones show up here all day." />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-section font-medium">Next steps</h2>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {[
            { href: "/vault", label: "Add your resume to your Career Vault" },
            { href: "/settings", label: "Set your job preferences" },
          ].map((step) => (
            <li key={step.href}>
              <Link href={step.href} className="flex items-center justify-between px-5 py-4 text-body transition-colors hover:bg-muted">
                {step.label}
                <ArrowRight className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
