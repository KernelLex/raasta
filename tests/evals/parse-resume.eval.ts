import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { draftFromParsed, parseResumeFile, unknownSkills } from "@/lib/resume/parse";
import { normalizeUnknownSkills } from "@/lib/skills/normalize";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "../integration/helpers";
import { grade } from "./parse-grade";

/**
 * Phase 1 acceptance eval (BUILD.md §17): 5 synthetic fixtures parse into the right sections with
 * ZERO invented fields, parseability flags catch the two-column fixture, missing-info is correct.
 * Real Claude calls (~$0.03 per resume). Run: pnpm eval:parse
 */
let userId = "";
const results: { name: string; checks: number; failures: string[]; invented: string[]; cost: number }[] = [];

beforeAll(async () => {
  const u = await createTestUser("eval", { signIn: false });
  userId = u.id;
  // Admin, so free-user task limits don't stop the eval (the $10 hard cap still applies).
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId);
});

afterAll(async () => {
  console.table(results.map((r) => ({ fixture: r.name, checks: r.checks, failures: r.failures.length, invented: r.invented.length, cost_usd: r.cost.toFixed(4) })));
  for (const r of results) for (const f of [...r.failures, ...r.invented]) console.log(`  ${r.name}: ${f}`);
  await deleteTestUsers();
});

describe("parse_resume eval", () => {
  for (const f of FIXTURES) {
    it(`${f.name}: correct sections, zero invented fields`, async () => {
      const bytes = new Uint8Array(readFileSync(path.resolve(__dirname, "../fixtures/resumes", f.file)));
      const res = await parseResumeFile({ bytes, kind: f.kind, fileName: f.file, userId }, defaultRunDeps());
      const skillMap = await normalizeUnknownSkills(unknownSkills(res.parsed), userId);
      const got = draftFromParsed(res.parsed, skillMap);
      const { checks, failures, invented } = grade(f, res, got);
      results.push({ name: f.name, checks, failures, invented, cost: res.costUsd });
      expect(invented, "invented fields").toEqual([]);
      expect(failures, "wrong fields").toEqual([]);
    });
  }
});
