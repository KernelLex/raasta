// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ATS_MATCHES, BLOCKED_HOST, BLOCKED_MATCHES, detectAts, readJob } from "../../extension/src/ats";
import { looksSubmitted } from "../../extension/src/confirm";
import { scanFields, type ScannedField } from "../../extension/src/fields";
import { fillFields, pickOption } from "../../extension/src/fill";
import { shouldLog, SUBMIT_WINDOW_MS } from "../../extension/src/tab-state";
import type { RunDeps } from "@/lib/ai/run";
import { runFormAnswers } from "@/lib/ai/tasks/form-answer";
import { SensitiveQuestionError } from "@/lib/ai/tasks/application-answers";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { planField } from "@/lib/extension/answers";
import { extensionTokenSchema, type Profile } from "@/lib/extension/contract";
import { generateExtensionToken, hashExtensionToken } from "@/lib/extension/token";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/** Phase 6 (BUILD.md §12.3): field detection, filling, never submitting, never running on banned sites. */
const ROOT = path.resolve(__dirname, "../..");
const fixture = (name: string) => readFileSync(path.join(ROOT, "tests/fixtures/ats", name), "utf8");

function load(name: string) {
  const html = fixture(name).replace(/<script[\s\S]*?<\/script>/gi, "");
  document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  document.title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
}

const byLabel = (fields: ScannedField[]) => Object.fromEntries(fields.map((f) => [f.label, f.kind]));

const profile: Profile = {
  firstName: "Asha",
  lastName: "Verma",
  fullName: "Asha Verma",
  email: "asha.verma@example.com",
  phone: "+91 98765 43210",
  location: "Pune, Maharashtra",
  linkedin: "https://www.linkedin.com/in/asha-verma-example",
  github: "https://github.com/asha-example",
  portfolio: "https://asha.example.com",
  currentCompany: "Synthetic Labs",
  currentTitle: "Software Engineering Intern",
  defaults: { notice_period: "Immediate joiner", expected_pay: "8–10 LPA", current_pay: "", work_authorization: "No, I don't need sponsorship", relocation: "Yes, anywhere in India", earliest_start: "June 2027" },
};

describe("field detection on saved ATS forms", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = "<head></head><body></body>";
  });

  it("Greenhouse: standard fields, resume, custom questions; EEO marked sensitive; dropdown widgets left to the user", () => {
    load("greenhouse.html");
    const f = scanFields(document);
    expect(byLabel(f)).toMatchObject({
      "First Name": "first_name",
      "Last Name": "last_name",
      Email: "email",
      Phone: "phone",
      Website: "portfolio",
      "LinkedIn Profile": "linkedin",
      "In what city and state is your primary residence? (e.g. Pune, Maharashtra)": "location",
      "Current Company": "current_company",
      "Current Title": "current_title",
      "What is your notice period?": "question",
      "Why do you want to work at Synthetic Fintech?": "question",
      Gender: "sensitive",
      Race: "sensitive",
      "Veteran Status": "sensitive",
      "Disability Status": "sensitive",
    });
    expect(f.find((x) => x.label === "Country")?.control).toBe("combobox");
    expect(f.filter((x) => x.kind === "resume")).toHaveLength(1);
    expect(f.filter((x) => x.kind === "cover_letter")).toHaveLength(1);
    expect(f.find((x) => x.control === "checkbox")?.label).toMatch(/privacy notice/i);
    // The hidden "required" helper input next to each dropdown is skipped.
    expect(f.filter((x) => x.control === "text" && !x.label)).toHaveLength(0);
    expect(readJob(document, "greenhouse")).toMatchObject({ title: "Software Engineer Intern", company: "Synthetic Fintech" });
  });

  it("Lever: label-wrapped fields and custom question cards", () => {
    load("lever.html");
    const f = scanFields(document);
    expect(byLabel(f)).toMatchObject({
      "Resume/CV": "resume",
      "Full name": "full_name",
      Email: "email",
      Phone: "phone",
      "Current location": "location",
      "Current company": "current_company",
      "LinkedIn URL": "linkedin",
      "GitHub URL": "github",
      "Portfolio URL": "portfolio",
      "Why are you interested in this role?": "question",
      "Are you willing to relocate to Pune?": "question",
      "Expected CTC (in LPA)": "question",
      Gender: "sensitive",
      Race: "sensitive",
      "Veteran status": "sensitive",
    });
    expect(f.find((x) => x.label === "Are you willing to relocate to Pune?")?.options).toEqual(["Yes", "No"]);
    expect(readJob(document, "lever")).toMatchObject({ title: "Backend Developer", company: "Synthetic Fintech" });
  });

  it("Ashby: system fields, radio groups by legend, EEO radios sensitive", () => {
    load("ashby.html");
    const f = scanFields(document);
    expect(byLabel(f)).toMatchObject({
      Name: "full_name",
      Email: "email",
      Resume: "resume",
      "Phone number": "phone",
      "LinkedIn Profile": "linkedin",
      GitHub: "github",
      "Will you now or in the future require visa sponsorship?": "question",
      "Tell us about a project you're proud of.": "question",
      "When can you start?": "question",
      "What gender do you identify as?": "sensitive",
    });
    expect(f.find((x) => x.label === "Will you now or in the future require visa sponsorship?")).toMatchObject({ control: "radio", options: ["Yes", "No"] });
    expect(readJob(document, "ashby")).toMatchObject({ title: "Data Analyst", company: "Synthetic Fintech" });
  });

  it("Workday (6b): data-automation-id fields", () => {
    load("workday.html");
    expect(byLabel(scanFields(document))).toMatchObject({ "Given Name(s)": "first_name", "Family Name": "last_name", "Email Address": "email", "Phone Number": "phone", City: "location", "Upload resume": "resume" });
  });
});

describe("planning and filling", () => {
  it("fills standard fields and the user's own answers, never sensitive questions or checkboxes, and never submits", () => {
    load("lever.html");
    const submits = vi.fn();
    const clicks = vi.fn();
    document.addEventListener("submit", submits, true);
    document.addEventListener("click", clicks, true);
    const fields = scanFields(document);
    const values = fields.map((f) => ({ id: f.id, value: planField(f, profile).value }));
    // Even if something asks to fill a sensitive field, the filler refuses.
    const gender = fields.find((f) => f.label === "Gender")!;
    values.push({ id: gender.id, value: "Female" });

    const res = fillFields(document, values);
    const val = (sel: string) => document.querySelector<HTMLInputElement>(sel)!.value;
    expect(val('input[name="name"]')).toBe("Asha Verma");
    expect(val('input[name="email"]')).toBe("asha.verma@example.com");
    expect(val('input[name="org"]')).toBe("Synthetic Labs");
    expect(val('input[name="urls[GitHub]"]')).toBe("https://github.com/asha-example");
    expect(val('input[name="cards[c1][field2]"]')).toBe("8–10 LPA"); // expected CTC: user-typed standard answer
    expect(document.querySelector<HTMLSelectElement>('select[name="cards[c1][field1]"]')!.selectedOptions[0].text).toBe("Yes");
    expect(document.querySelector<HTMLSelectElement>('select[name="eeo[gender]"]')!.value).toBe("");
    expect(document.querySelector<HTMLInputElement>('input[name="consent[marketing]"]')!.checked).toBe(false);
    expect(val('textarea[name="cards[c1][field0]"]')).toBe(""); // open question: empty until the user drafts or types
    expect(res.skipped).toContainEqual({ id: gender.id, reason: "sensitive" });
    expect(submits).not.toHaveBeenCalled();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("keeps what the user already typed unless asked to replace it", () => {
    load("greenhouse.html");
    const fields = scanFields(document);
    const email = fields.find((f) => f.kind === "email")!;
    document.querySelector<HTMLInputElement>("#email")!.value = "typed@example.com";
    const r1 = fillFields(document, [{ id: email.id, value: profile.email }]);
    expect(r1.skipped).toEqual([{ id: email.id, reason: "already_filled" }]);
    expect(document.querySelector<HTMLInputElement>("#email")!.value).toBe("typed@example.com");
    fillFields(document, [{ id: email.id, value: profile.email }], { overwrite: true });
    expect(document.querySelector<HTMLInputElement>("#email")!.value).toBe(profile.email);
  });

  it("radio answers come only from the user's standard answers", () => {
    load("ashby.html");
    const fields = scanFields(document);
    const visa = fields.find((f) => f.control === "radio" && f.kind === "question")!;
    expect(planField(visa, profile)).toEqual({ value: "No, I don't need sponsorship", source: "standard" });
    fillFields(document, [{ id: visa.id, value: planField(visa, profile).value }]);
    expect(document.querySelector<HTMLInputElement>('input[value="no"]')!.checked).toBe(true);
    const gender = fields.find((f) => f.kind === "sensitive")!;
    expect(planField(gender, profile).source).toBe("sensitive");
  });

  it("matches answers to options", () => {
    expect(pickOption(["Yes", "No"], "Yes, anywhere in India")).toBe(0);
    expect(pickOption(["Yes", "No"], "No, I don't need sponsorship")).toBe(1);
    expect(pickOption(["Yes", "No"], "Indian citizen")).toBe(-1);
    expect(pickOption(["Immediate", "30 days"], "30 days")).toBe(1);
  });
});

describe("submit detection", () => {
  it("recognises confirmation pages, not the form itself", () => {
    load("greenhouse.html");
    expect(looksSubmitted("https://job-boards.greenhouse.io/raastasynthetic/jobs/4000001", document)).toBe(false);
    load("greenhouse-confirmation.html");
    expect(looksSubmitted("https://job-boards.greenhouse.io/raastasynthetic/jobs/4000001/confirmation", document)).toBe(true);
    load("lever-thanks.html");
    expect(looksSubmitted("https://jobs.lever.co/raastasynthetic/11111111-2222-4333-8444-555555555555/thanks", document)).toBe(true);
    load("ashby.html");
    const url = "https://jobs.ashbyhq.com/raastasynthetic/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/application";
    expect(looksSubmitted(url, document)).toBe(false);
    document.getElementById("app-form")!.outerHTML = "<div><h2>Thanks for applying!</h2><p>Your application was successfully submitted.</p></div>";
    expect(looksSubmitted(url, document)).toBe(true);
  });

  it("logs only after the user's own submit in that tab, once, within 30 minutes", () => {
    const now = 1_000_000_000;
    expect(shouldLog(null, now)).toBe(false);
    expect(shouldLog({ jobId: "j", versionId: null }, now)).toBe(false);
    expect(shouldLog({ jobId: "j", versionId: null, submittedAt: now - 1000 }, now)).toBe(true);
    expect(shouldLog({ jobId: "j", versionId: null, submittedAt: now - SUBMIT_WINDOW_MS - 1 }, now)).toBe(false);
    expect(shouldLog({ jobId: "j", versionId: null, submittedAt: now - 1000, loggedAt: now }, now)).toBe(false);
  });
});

describe("where the extension runs", () => {
  it("only on Greenhouse, Lever, Ashby (and Workday behind a flag); never on LinkedIn, Indeed, Naukri or Glassdoor", () => {
    expect(detectAts("https://job-boards.greenhouse.io/acme/jobs/1", false)).toBe("greenhouse");
    expect(detectAts("https://boards.greenhouse.io/embed/job_app?for=acme&token=1", false)).toBe("greenhouse");
    expect(detectAts("https://jobs.lever.co/acme/1/apply", false)).toBe("lever");
    expect(detectAts("https://jobs.ashbyhq.com/acme/1/application", false)).toBe("ashby");
    expect(detectAts("https://acme.wd3.myworkdayjobs.com/en-US/careers/job/1", false)).toBeNull();
    expect(detectAts("https://acme.wd3.myworkdayjobs.com/en-US/careers/job/1", true)).toBe("workday");
    for (const url of ["https://www.linkedin.com/jobs/view/1", "https://in.indeed.com/viewjob?jk=1", "https://www.naukri.com/job-listings-1", "https://www.glassdoor.co.in/job-listing/1", "https://wellfound.com/jobs/1"]) {
      expect(detectAts(url, true)).toBeNull();
      expect(BLOCKED_HOST.test(new URL(url).hostname)).toBe(true);
    }
    for (const host of ["linkedin.com", "indeed.com", "naukri.com", "glassdoor.com"]) expect(BLOCKED_MATCHES.some((m) => m.includes(host))).toBe(true);
    expect(ATS_MATCHES.some((m) => /linkedin|indeed|naukri|glassdoor/.test(m))).toBe(false);
  });

  it("the extension's code never clicks, submits or requests submit", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    walk(path.join(ROOT, "extension/src"));
    walk(path.join(ROOT, "extension/entrypoints"));
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const src = readFileSync(file, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
      expect(src, file).not.toMatch(/\.click\(\)|\.submit\(|requestSubmit|new (\w+\.)?(MouseEvent|SubmitEvent|PointerEvent)\(/);
      expect(src, file).not.toMatch(/fire\([^)]*["'](submit|click)["']/);
    }
  });
});

describe("tokens and form_answer", () => {
  it("tokens: 'rst_' + 43 chars, stored as a SHA-256 hash", () => {
    const { token, hash } = generateExtensionToken();
    expect(extensionTokenSchema.safeParse(token).success).toBe(true);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashExtensionToken(token)).toBe(hash);
    expect(hash).not.toContain(token.slice(4, 20));
    expect(extensionTokenSchema.safeParse("rst_short").success).toBe(false);
  });

  const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
  const job = { title: "Backend Developer", company: "Synthetic Fintech", description: "Java and Spring Boot.", req: null };

  it("form_answer refuses sensitive questions before any AI call", async () => {
    const provider = vi.fn<ProviderCall>();
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    await expect(runFormAnswers({ vault, job, questions: ["Why us?", "Disability status"] }, "u1", deps)).rejects.toBeInstanceOf(SensitiveQuestionError);
    expect(provider).not.toHaveBeenCalled();
  });

  it("form_answer drafts with the form_answer task and checks answers against the vault", async () => {
    const reply = { answers: [{ question: "q1", answer: "I built REST APIs in Spring Boot for a college project." }] };
    const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(reply), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
    const recordUsage = vi.fn(async () => {});
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    const r = await runFormAnswers({ vault, job, questions: ["Why are you interested in this role?"] }, "u1", deps);
    expect(r.answers[0]).toMatchObject({ question: "Why are you interested in this role?", status: "ok" });
    expect(JSON.stringify(recordUsage.mock.calls)).toContain("form_answer");
    expect(provider.mock.calls[0][1].system).not.toContain(vault.basics.email);
  });
});
