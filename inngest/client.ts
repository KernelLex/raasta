import { Inngest } from "inngest";

// Locally, set INNGEST_DEV=1 and run `pnpm inngest:dev`. In production the event/signing keys are used.
export const inngest = new Inngest({ id: "raasta" });

export const EVENTS = {
  demoProgress: "app/demo.progress",
  resumeParse: "app/resume.parse",
  vaultSaved: "app/vault.saved",
  pulseRequested: "app/pulse.requested",
  careerFitRequested: "app/career-fit.requested",
} as const;
