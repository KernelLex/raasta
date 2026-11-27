import { MailCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <MailCheck className="size-8 stroke-[1.5] text-primary" aria-hidden />
        <h1 className="font-serif text-title font-medium">Check your email</h1>
        <p className="text-body text-muted-foreground">
          We sent you a link to confirm your account. Open it on this device and you&apos;ll be signed in.
        </p>
        <Link href="/login" className="text-meta text-primary hover:underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
