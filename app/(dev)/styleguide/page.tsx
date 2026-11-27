import { AlertTriangle, Check, FileText, Minus, Plus } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { Score } from "@/components/app/score";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Field, Input } from "@/components/ui/field";
import { Progress, Skeleton } from "@/components/ui/progress";
import { isAdmin, requireUser } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import { DemoTask } from "./demo-task";

export const metadata: Metadata = { title: "Styleguide" };

const TOKENS = ["background", "card", "muted", "border", "foreground", "muted-foreground", "primary", "warning", "destructive"];
const TYPE = [
  ["text-hero font-serif", "32 · Landing only"],
  ["text-title font-serif", "24 · Page title"],
  ["text-section", "20 · Section"],
  ["text-lead", "17 · Lead"],
  ["text-body", "15 · Body (default)"],
  ["text-meta text-muted-foreground", "13 · Meta"],
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-meta font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Panel({ theme }: { theme: "light" | "dark" }) {
  return (
    <div className={cn(theme, "flex flex-col gap-10 rounded-card border border-border bg-background p-6 text-foreground")}>
      <p className="text-section font-medium capitalize">{theme}</p>

      <Section title="Tokens">
        <div className="grid grid-cols-3 gap-3">
          {TOKENS.map((t) => (
            <div key={t} className="flex flex-col gap-1.5">
              <div className="h-10 rounded-control border border-border" style={{ background: `var(--${t})` }} />
              <span className="text-meta text-muted-foreground">{t}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type">
        {TYPE.map(([cls, label]) => (
          <p key={label} className={cls}>
            {label}
          </p>
        ))}
        <p className="text-body tabular-nums">Tabular numbers: ₹12.5 LPA · 87% · 1,204</p>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap gap-3">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Delete</Button>
        </div>
      </Section>

      <Section title="Form">
        <Field id={`${theme}-email`} label="Email" hint="We'll never share it.">
          <Input id={`${theme}-email`} placeholder="you@example.com" />
        </Field>
        <Field id={`${theme}-city`} label="City" error="Pick a city.">
          <Input id={`${theme}-city`} aria-invalid />
        </Field>
      </Section>

      <Section title="Chips">
        <div className="flex flex-wrap gap-2">
          <Chip tone="positive"><Check /> Verified</Chip>
          <Chip>Unverified</Chip>
          <Chip tone="danger"><AlertTriangle /> Likely scam</Chip>
          <Chip>Posted in 4 places</Chip>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip tone="positive"><Check /> React</Chip>
          <Chip tone="warning"><Plus /> PostgreSQL</Chip>
          <Chip><Minus /> Kubernetes</Chip>
        </div>
      </Section>

      <Section title="Scores">
        <div className="flex flex-col gap-4">
          <Score value={86} label="Resume score" />
          <Score value={62} label="ATS score" />
          <Score value={38} label="Match" />
        </div>
      </Section>

      <Section title="Card">
        <Card className="transition-colors hover:bg-muted">
          <CardTitle>Frontend Engineer Intern</CardTitle>
          <CardDescription className="mt-1">Acme Labs · Bengaluru · 2d ago</CardDescription>
        </Card>
      </Section>

      <Section title="Loading & progress">
        <Progress value={64} label="Example" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </Section>

      <Section title="Empty state">
        <EmptyState icon={<FileText />} title="Nothing tracked yet. Apply to a job and it lands here." />
      </Section>
    </div>
  );
}

/** Design check page (BUILD.md §3A, Phase 0). Dev builds, or admins in production. */
export default async function StyleguidePage() {
  const user = await requireUser();
  if (process.env.NODE_ENV === "production" && !isAdmin(user)) notFound();

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-12">
      <header>
        <h1 className="font-serif text-title font-medium">Styleguide</h1>
        <p className="mt-1 text-body text-muted-foreground">Every token and base component, in both themes.</p>
      </header>
      <Card>
        <CardTitle>Background task demo</CardTitle>
        <CardDescription className="mb-4 mt-1">Runs a small Inngest pipeline and shows live progress via Realtime.</CardDescription>
        <DemoTask />
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel theme="light" />
        <Panel theme="dark" />
      </div>
    </main>
  );
}
