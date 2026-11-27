"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { signInAction, signUpAction, type AuthFormState } from "../actions";

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signInAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <Field id="email" label="Email" error={state?.fields?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} required aria-invalid={Boolean(state?.fields?.email)} />
      </Field>
      <Field id="password" label="Password" error={state?.fields?.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={Boolean(state?.fields?.password)} />
      </Field>
      {state?.error ? <p className="text-meta text-destructive">{state.error}</p> : null}
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-meta text-muted-foreground">
        New here?{" "}
        <Link href="/login?mode=signup" className="text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signUpAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field id="fullName" label="Your name" error={state?.fields?.fullName}>
        <Input id="fullName" name="fullName" autoComplete="name" defaultValue={state?.values?.fullName} required aria-invalid={Boolean(state?.fields?.fullName)} />
      </Field>
      <Field id="email" label="Email" error={state?.fields?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.values?.email} required aria-invalid={Boolean(state?.fields?.email)} />
      </Field>
      <Field id="password" label="Password" hint="At least 8 characters." error={state?.fields?.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required aria-invalid={Boolean(state?.fields?.password)} />
      </Field>
      {state?.error ? <p className="text-meta text-destructive">{state.error}</p> : null}
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Creating your account…" : "Create account"}
      </Button>
      <p className="text-center text-meta text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
