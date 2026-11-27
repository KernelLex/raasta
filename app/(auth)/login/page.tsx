import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { publicEnv } from "@/lib/env.public";
import { safeNextPath } from "@/lib/utils";
import { googleSignInAction } from "../actions";
import { SignInForm, SignUpForm } from "./auth-forms";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  link: "That link didn't work or has expired. Please try again.",
  google: "Google sign-in isn't available right now. Use your email instead.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const signup = params.mode === "signup";
  const next = safeNextPath(params.next);
  const error = params.error ? ERRORS[params.error] : undefined;

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-10 block text-center font-serif text-section font-medium">
          Raasta
        </Link>
        <h1 className="mb-6 text-center font-serif text-title font-medium">{signup ? "Create your account" : "Welcome back"}</h1>

        {error ? <p className="mb-4 rounded-control bg-destructive/12 px-3 py-2 text-meta text-destructive">{error}</p> : null}

        {publicEnv.googleSignIn ? (
          <>
            <form action={googleSignInAction}>
              <input type="hidden" name="next" value={next} />
              <Button type="submit" variant="secondary" className="w-full">
                Continue with Google
              </Button>
            </form>
            <div className="my-6 flex items-center gap-3 text-meta text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              or
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        ) : null}

        {signup ? <SignUpForm /> : <SignInForm next={next} />}
      </div>
    </main>
  );
}
