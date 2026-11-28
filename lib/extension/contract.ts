import { z } from "zod";
import { applicationDefaultsSchema } from "@/lib/applications/questions";

/**
 * The /api/extension/* contract (BUILD.md §12.3). Pure zod: imported by the route handlers AND the extension,
 * so both sides validate the same shapes.
 */
export const EXTENSION_TOKEN_PREFIX = "rst_";
export const extensionTokenSchema = z.string().trim().regex(/^rst_[A-Za-z0-9_-]{43}$/, "That doesn't look like a Raasta extension token.");

export const meSchema = z.object({ name: z.string(), appUrl: z.string() });
export type Me = z.infer<typeof meSchema>;

/** Standard form fields come from the vault; personal/legal answers only from what the user typed. */
export const profileSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  linkedin: z.string(),
  github: z.string(),
  portfolio: z.string(),
  currentCompany: z.string(),
  currentTitle: z.string(),
  defaults: applicationDefaultsSchema,
});
export type Profile = z.infer<typeof profileSchema>;

export const matchJobInput = z.object({
  url: z.url().max(2000),
  title: z.string().trim().max(300).default(""),
  company: z.string().trim().max(200).default(""),
  text: z.string().max(30_000).default(""),
});

export const versionSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.string(),
  atsScore: z.number().nullable(),
  unverified: z.number(),
  createdAt: z.string(),
});
export type VersionSummary = z.infer<typeof versionSummarySchema>;

export const matchJobOutput = z.object({
  job: z.object({ id: z.uuid(), title: z.string(), company: z.string() }),
  versions: z.array(versionSummarySchema),
  application: z.object({ status: z.string(), versionId: z.uuid().nullable() }).nullable(),
  profile: profileSchema,
  /** The cover letter for this job (Phase 8); ready = nothing left to check. */
  coverLetter: z.object({ id: z.uuid(), ready: z.boolean(), text: z.string() }).nullable(),
});
export type MatchJobOutput = z.infer<typeof matchJobOutput>;

export const tailorInput = z.object({ jobId: z.uuid() });
export const tailorOutput = z.object({ taskId: z.uuid(), versionId: z.uuid() });

export const taskOutput = z.object({ status: z.string(), progress: z.number(), message: z.string().nullable() });
export type TaskOutput = z.infer<typeof taskOutput>;

export const answersInput = z.object({
  jobId: z.uuid(),
  questions: z.array(z.object({ id: z.string().max(40), label: z.string().trim().min(1).max(500) })).min(1).max(12),
});
export const answerSchema = z.object({
  id: z.string(),
  kind: z.enum(["sensitive", "standard", "open"]),
  answer: z.string().nullable(),
  status: z.enum(["ok", "check", "sensitive", "missing"]),
  reasons: z.array(z.string()),
});
export type FormAnswer = z.infer<typeof answerSchema>;
export const answersOutput = z.object({ answers: z.array(answerSchema) });

export const appliedInput = z.object({ jobId: z.uuid(), versionId: z.uuid().nullable(), url: z.url().max(2000) });
export const appliedOutput = z.object({ applicationId: z.uuid() });

export const apiErrorSchema = z.object({ error: z.string() });
