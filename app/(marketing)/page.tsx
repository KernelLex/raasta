import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

const STEPS = [
  "Upload your old resume once. We turn it into your Career Vault.",
  "We gather jobs from all over, all day, and flag the ones that look fake.",
  "For each job, we tailor a one-page resume from your real experience. Nothing made up.",
];

/** One headline, one line, one CTA, three how-it-works lines (§3A.4). */
export default function LandingPage() {
  return (
    <main className="mx-auto flex max-w-[680px] flex-col gap-16 px-5 py-16 md:py-24">
      <section className="flex flex-col gap-6">
        <h1 className="font-serif text-hero font-medium">Find work that fits. Apply with a resume that&apos;s honest.</h1>
        <p className="text-lead text-muted-foreground">
          A calm job search for students and freshers in India: real jobs, honest matches, one-page resumes made for each role.
        </p>
        <Link href="/login?mode=signup" className={buttonVariants({ variant: "primary", className: "self-start" })}>
          Get started
        </Link>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-section font-medium">How it works</h2>
        <ol className="flex flex-col gap-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-4 text-body">
              <span className="text-muted-foreground tabular-nums">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
