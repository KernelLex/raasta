import { Inngest } from "inngest";

// Locally, set INNGEST_DEV=1 and run `pnpm inngest:dev`. In production the event/signing keys are used.
export const inngest = new Inngest({ id: "raasta" });

export const EVENTS = {
  demoProgress: "app/demo.progress",
  resumeParse: "app/resume.parse",
  vaultSaved: "app/vault.saved",
  pulseRequested: "app/pulse.requested",
  careerFitRequested: "app/career-fit.requested",
  skillDemandRequested: "app/skill-demand.requested",
  roadmapRequested: "app/roadmap.requested",
  lettersRequested: "app/letters.requested",
  salaryRequested: "app/salary.requested",
  interviewRequested: "app/interview.requested",
  digestRequested: "app/digest.requested",
  jobsCrawlRequested: "jobs/crawl.requested",
  jobsIngested: "jobs/ingested",
  jobsMatchUser: "jobs/match.user",
  jobsExtractRequested: "jobs/extract.requested",
  tailorRequested: "app/tailor.requested",
  externalJobRequested: "app/external-job.requested",
  // Harvester (Phase 3b)
  harvestTickRequested: "harvest/tick.requested",
  harvestPostsCaptured: "harvest/raw_posts.batch",
} as const;
