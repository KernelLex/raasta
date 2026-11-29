import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { hnCommentsToPosts, needsIndiaRelevance, parseHimalayas, parseRemoteOk } from "@/lib/harvester/adapters/apis";
import { atsBoardsInHtml, jobPostingsFromHtml } from "@/lib/harvester/adapters/career";
import { feedItemToPost, parseFeed, pollFeed } from "@/lib/harvester/adapters/feed";
import { parseTelegramPage, pollTelegram, telegramCandidates } from "@/lib/harvester/adapters/telegram";
import { healthAlerts } from "@/lib/harvester/health";
import { assertPublicUrl, BlockedUrlError, createHttp, isPublicAddress, parseRobots, robotsAllows, type HttpGet } from "@/lib/harvester/http";
import { canonicalUrl, classifyLink, outboundApplyLinks, telegramHandle } from "@/lib/harvester/links";
import { describeSource, readPost, triagePost, type PipelineDeps, type SourceInfo } from "@/lib/harvester/pipeline";
import { prefilter } from "@/lib/harvester/prefilter";
import { ruleLabel, scoreScam } from "@/lib/harvester/scam";
import { candidateDecision, failureBackoffMinutes, nextInterval, TIER_RANGE } from "@/lib/harvester/schedule";
import type { HarvestStore, JobVerdict, StoredPost } from "@/lib/harvester/store";
import { contentHash, looksLikePhone, readableText, scrubForDisplay } from "@/lib/harvester/text";
import type { HarvestSource } from "@/lib/harvester/types";
import { boardFromUrl } from "@/lib/jobs/discover-boards";
import { fetchBoard, parseRecruitee, parseSmartRecruiters, parseWorkable } from "@/lib/jobs/sources/ats";
import { normalizePosting, type NormalizedJob, type RawPosting } from "@/lib/jobs/types";

const fx = (f: string) => readFileSync(path.resolve(__dirname, "../fixtures/harvester", f), "utf8");
const fxJson = (f: string) => JSON.parse(fx(f));

const source = (over: Partial<HarvestSource> = {}): HarvestSource => ({
  id: "src-1", kind: "telegram_public", handle: "raasta_test_jobs", status: "active", tier: "A", poll_interval_min: 30,
  cursor: {}, quality: {}, consecutive_failures: 0, last_success_at: null, ...over,
});
const res = (url: string, text: string, status = 200, headers: Record<string, string> = {}) => ({ status, url, headers: new Headers(headers), text, redirects: [] });

// ── The safety layer ───────────────────────────────────
describe("harvester http (BUILD.md §9A.9)", () => {
  it("refuses private, loopback, link-local and metadata addresses", () => {
    for (const ip of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "172.16.3.4", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPublicAddress(ip)).toBe(false);
    for (const ip of ["8.8.8.8", "149.154.167.99", "2606:4700::1111"]) expect(isPublicAddress(ip)).toBe(true);
  });

  it("checks scheme, port, credentials and the resolved address", async () => {
    const lookup = async (h: string) => [{ address: h === "evil.example" ? "10.1.2.3" : "93.184.216.34" }];
    await expect(assertPublicUrl("ftp://x.example/", lookup)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://x.example:8443/", lookup)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://user:pw@x.example/", lookup)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("http://localhost/", lookup)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://evil.example/", lookup)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(assertPublicUrl("https://jobs.example/", lookup)).resolves.toBeInstanceOf(URL);
  });

  it("checks every redirect hop, so a link can't bounce to a private address", async () => {
    const lookup = async () => [{ address: "93.184.216.34" }];
    const fetchImpl = vi.fn(async (url: URL | RequestInfo) => {
      const u = String(url);
      if (u.includes("short.example")) return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } });
      return new Response("ok");
    }) as unknown as typeof fetch;
    const http = createHttp({ userAgent: "RaastaBot/test", lookup, fetchImpl, gapMs: 0 });
    await expect(http("https://short.example/abc")).rejects.toBeInstanceOf(BlockedUrlError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reads robots.txt like Google: our group or *, longest rule wins", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/jobs\n\nUser-agent: OtherBot\nDisallow: /", "RaastaBot");
    expect(robotsAllows(rules, "/jobs/123")).toBe(true);
    expect(robotsAllows(rules, "/private/x")).toBe(false);
    expect(robotsAllows(rules, "/private/jobs/1")).toBe(true);
    expect(robotsAllows(parseRobots("User-agent: RaastaBot\nDisallow: /\n", "RaastaBot/1.0"), "/anything")).toBe(false);
  });
});

// ── Adapters ───────────────────────────────────────────
describe("Telegram adapter (t.me/s preview)", () => {
  it("reads posts, dates, links, photos and forwards from the preview markup", () => {
    const page = parseTelegramPage(fx("telegram.html"), "raasta_test_jobs");
    expect(page.posts.map((p) => p.externalId)).toEqual(["101", "102", "103", "104"]);
    const multi = page.posts[0];
    expect(multi.postedAt).toBe("2026-11-27T09:30:00.000Z");
    expect(multi.text).toContain("Off Campus Hiring"); // NFKC folded the bold Unicode
    expect(multi.links).toContain("https://boards.greenhouse.io/bluefinanalytics/jobs/4455667");
    expect(page.posts[1].forwardedFrom).toBe("raasta_partner_jobs");
    expect(page.posts[2].imageUrls).toEqual(["https://cdn1.telesco.pe/file/synthetic-poster.jpg"]);
    expect(page.posts[2].links).toContain("https://garnetretail.example/walkin"); // link preview
    expect(page.oldestId).toBe(101);
  });

  it("finds other channels from forwards and t.me links, never bots or itself", () => {
    const page = parseTelegramPage(fx("telegram.html"), "raasta_test_jobs");
    expect(telegramCandidates(page.posts, "raasta_test_jobs").map((c) => c.handle)).toEqual(["raasta_partner_jobs"]);
  });

  it("polls only posts newer than the cursor", async () => {
    const http: HttpGet = async (url) => res(url, fx("telegram.html"));
    const r = await pollTelegram(source({ cursor: { lastId: 102 } }), http);
    expect(r.posts.map((p) => p.externalId)).toEqual(["103", "104"]);
    expect(r.cursor.lastId).toBe(104);
  });

  it("marks a missing channel (redirect to the join page) as blocked", async () => {
    const http: HttpGet = async (url) => res(url, "", 302, { location: "https://t.me/nope" });
    expect((await pollTelegram(source(), http)).status).toBe("blocked");
  });

  it("a changed page layout raises a parser alert within one poll (§9A.7)", async () => {
    const http: HttpGet = async (url) => res(url, fx("telegram-changed.html"));
    const r = await pollTelegram(source({ cursor: { lastId: 50 } }), http);
    expect(r.posts).toEqual([]);
    expect(r.parserSuspect).toBe(true);
    const alerts = healthAlerts({ handle: "raasta_test_jobs", kind: "telegram_public", ok: true, parserSuspect: true, bestItemsEver: 4, consecutiveFailures: 0 });
    expect(alerts.map((a) => a.code)).toEqual(["parser_broke"]);
  });
});

describe("feed, API and careers-page adapters", () => {
  it("parses RSS with full content and Atom", () => {
    const rss = parseFeed(fx("feed-rss.xml"));
    expect(rss).toHaveLength(2);
    const post = feedItemToPost(rss[0]);
    expect(post.text).toMatch(/Acme Robotics.*Backend Intern/);
    expect(post.links).toEqual(["https://jobblog.example/acme-robotics-backend-intern/", "https://careers.acmerobotics.example/jobs/backend-intern", "https://t.me/raasta_test_jobs"]);
    const atom = parseFeed(fx("feed-atom.xml"));
    expect(atom[0]).toMatchObject({ link: "https://atomjobs.example/bluefin-data-analyst", publishedAt: "2026-11-28T03:00:00.000Z" });
    expect(feedItemToPost(atom[0]).links).toContain("https://boards.greenhouse.io/bluefinanalytics/jobs/4455667");
  });

  it("feeds: conditional requests, seen items skipped, and a hijacked domain is blocked", async () => {
    const seen = parseFeed(fx("feed-rss.xml")).map((i) => i.guid).slice(0, 1);
    const http: HttpGet = async (url, req) => {
      expect(req?.headers?.["if-none-match"]).toBe('"abc"');
      return res(url, fx("feed-rss.xml"), 200, { etag: '"def"' });
    };
    const r = await pollFeed(source({ kind: "blog_feed", handle: "https://jobblog.example/feed/", cursor: { etag: '"abc"', seen } }), http);
    expect(r.posts).toHaveLength(1);
    expect(r.cursor.etag).toBe('"def"');
    const moved: HttpGet = async () => res("https://some-shop.example/feed/", fx("feed-rss.xml"));
    expect((await pollFeed(source({ kind: "blog_feed", handle: "https://jobblog.example/feed/" }), moved)).status).toBe("blocked");
    // robots.txt is respected for blogs, feeds included
    const never = vi.fn(http);
    expect((await pollFeed(source({ kind: "blog_feed", handle: "https://jobblog.example/feed/" }), never, async () => false)).status).toBe("blocked");
    expect(never).not.toHaveBeenCalled();
  });

  it("Himalayas and Remote OK keep their required link back and credit; foreign-only jobs drop out", () => {
    const him = parseHimalayas(fxJson("himalayas.json"));
    expect(him[0]).toMatchObject({ applyUrl: "https://himalayas.app/companies/juniper-cloud/jobs/senior-platform-engineer?utm_source=api", raw: { attribution: "Himalayas" } });
    expect(him[0].extra?.deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(him.map((p) => normalizePosting(p, ["IN"])).filter(Boolean)).toHaveLength(1); // the US-only role is dropped
    const rok = parseRemoteOk(fxJson("remoteok.json"));
    expect(rok).toHaveLength(2); // the legal notice isn't a job
    expect(rok[0]).toMatchObject({ applyUrl: "https://remoteOK.com/remote-jobs/remote-react-developer-lark-1001", raw: { attribution: "Remote OK" } });
    expect(rok.map((p) => normalizePosting(p, ["IN"])).filter(Boolean).map((n) => n!.title)).toEqual(["React Developer"]);
  });

  it("HN: top-level comments become posts; deleted ones are skipped; India relevance is required", () => {
    const posts = hnCommentsToPosts(fxJson("hn-item.json"), 0);
    expect(posts.map((p) => p.externalId)).toEqual(["91000001", "91000002"]);
    expect(posts[0].links[0]).toMatch(/jobs\.ashbyhq\.com\/nimbusdata/);
    expect(needsIndiaRelevance({ kind: "aggregator_api", handle: "hn:whoishiring" })).toBe(true);
    const hn = describeSource("aggregator_api", "hn:whoishiring", null);
    const opts = { requireIndiaRelevance: hn.requireIndiaRelevance, hiringThread: hn.hiringThread };
    expect(prefilter(posts[0].text, opts).pass).toBe(true);
    // "Company | Role | Place" with no hiring words is still a job in this thread; it's dropped only for being US-only.
    expect(prefilter(posts[1].text, opts)).toEqual({ pass: false, reason: "not_india_relevant" });
  });

  it("careers pages: JSON-LD JobPostings (incl. @graph, broken blocks) or the ATS behind the page", () => {
    const jobs = jobPostingsFromHtml(fx("career-jsonld.html"), "https://hollisbank.example/careers");
    expect(jobs.map((j) => j.title)).toEqual(["Graduate Engineer Trainee", "Remote Support Engineer"]);
    expect(jobs[0]).toMatchObject({ company: "Hollis Bank", sourceJobId: "GET-2026-01", applyPriority: 3, salary: { min: 600000, max: 800000, currency: "INR", period: "year" }, extra: { deadline: "2026-12-31" } });
    expect(normalizePosting(jobs[1], ["IN"])?.remote).toBe("remote");
    expect(atsBoardsInHtml(fx("career-embed.html"), "https://ivorylabs.example/careers")).toEqual([
      { ats: "lever", token: "ivorylabs-research" },
      { ats: "greenhouse", token: "ivorylabs" },
    ]);
  });
});

describe("new ATS boards (Workable, SmartRecruiters, Recruitee)", () => {
  it("parse into postings that normalise like the others", () => {
    const wk = parseWorkable(fxJson("workable.json"), "pebblepay", "pebblepay");
    expect(wk[0]).toMatchObject({ company: "Pebble Pay", applyUrl: "https://apply.workable.com/j/AB12CD34EF", applyPriority: 3 });
    expect(wk.map((p) => normalizePosting(p, ["IN"])).filter(Boolean)).toHaveLength(1); // EMEA-only dropped
    const rc = parseRecruitee(fxJson("recruitee.json"), "quillbooks", "quillbooks");
    expect(rc[0]).toMatchObject({ postedAt: "2026-11-24T10:10:44.000Z", salary: { min: 400000, max: 550000, currency: "INR", period: "year" } });
    expect(normalizePosting(rc[0], ["IN"])?.city).toBe("Hyderabad");
  });

  it("SmartRecruiters fetches details for the newest postings only", async () => {
    const fetchJson = vi.fn(async (url: string) => (url.includes("/postings/744000100000001") ? fxJson("smartrecruiters-detail.json") : url.includes("/postings/") ? Promise.reject(new Error("404")) : fxJson("smartrecruiters-list.json")));
    const jobs = await fetchBoard("smartrecruiters", "quartzauto", "Quartz Auto", fetchJson);
    expect(jobs[0].description).toContain("Write C and C++ for ECUs");
    expect(jobs[0].applyUrl).toBe("https://jobs.smartrecruiters.com/QuartzAuto/744000100000001-embedded-software-engineer");
    expect(jobs[1].description).toBe("Quality Assurance · Entry Level"); // detail failed: short description, job kept
    expect(parseSmartRecruiters(fxJson("smartrecruiters-list.json"), "quartzauto", "Quartz Auto")).toHaveLength(2);
  });

  it("discovers the new boards from links", () => {
    expect(boardFromUrl("https://apply.workable.com/pebblepay/j/AB12CD34EF")).toEqual({ ats: "workable", token: "pebblepay" });
    expect(boardFromUrl("https://apply.workable.com/j/AB12CD34EF")).toBeNull(); // short link names no account
    expect(boardFromUrl("https://jobs.smartrecruiters.com/QuartzAuto/744000100000001-x")).toEqual({ ats: "smartrecruiters", token: "quartzauto" });
    expect(boardFromUrl("https://quillbooks.recruitee.com/o/customer-success-associate")).toEqual({ ats: "recruitee", token: "quillbooks" });
  });
});

// ── Links, text, prefilter ─────────────────────────────
describe("links (§9A.4 step 4)", () => {
  it("classifies the links job channels use", () => {
    expect(classifyLink("https://www.linkedin.com/jobs/view/1")).toBe("banned");
    expect(classifyLink("https://lnkd.in/abc")).toBe("banned");
    expect(classifyLink("https://boards.greenhouse.io/acme/jobs/123")).toBe("ats_job");
    expect(classifyLink("https://acme.wd3.myworkdayjobs.com/en-US/External/job/x")).toBe("ats");
    expect(classifyLink("https://eabw.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/30697")).toBe("ats");
    expect(classifyLink("https://careers.acmerobotics.example/jobs/1", { company: "Acme Robotics Pvt Ltd" })).toBe("employer_site");
    expect(classifyLink("https://freshersdunia.in/x/")).toBe("aggregator");
    expect(classifyLink("https://forms.gle/abc")).toBe("form");
    expect(classifyLink("https://docs.google.com/forms/d/e/x/viewform")).toBe("form");
    expect(classifyLink("https://bit.ly/x")).toBe("shortener");
    expect(classifyLink("https://wa.me/91980000000")).toBe("whatsapp");
  });

  it("judges the employer's own site by its domain, and refuses lookalikes", () => {
    const own = (host: string, company: string) => classifyLink(`https://${host}/job/1`, { company }) === "employer_site";
    expect(own("usijobs.deloitte.com", "Deloitte Consulting")).toBe(true);
    expect(own("careers.hcltech.com", "HCL Tech")).toBe(true);
    expect(own("surveys.infosysapps.com", "Infosys")).toBe(true);
    expect(own("www.tcs.com", "Tata Consultancy Services")).toBe(true);
    expect(own("careers.acme.co.in", "Acme")).toBe(true);
    // Scam sites borrow the brand: lookalike labels and throwaway TLDs are never "official".
    expect(own("infosys-careers.com", "Infosys")).toBe(false);
    expect(own("hiring-amazon.in", "Amazon")).toBe(false);
    expect(own("tcs-offer.xyz", "TCS")).toBe(false);
    expect(own("wipro.top", "Wipro")).toBe(false);
    expect(own("randomjobs.example", "Deloitte")).toBe(false);
    expect(classifyLink("https://larsentoubrocareers.peoplestrong.com/job/1", { company: "L&T" })).toBe("ats");
  });

  it("canonical URLs drop tracking parameters", () => {
    expect(canonicalUrl("https://WWW.Example.com/job/1/?utm_source=blog&ref=x&id=7#apply")).toBe("https://example.com/job/1?id=7");
  });

  it("telegram handles: public channels only", () => {
    expect(telegramHandle("https://t.me/freshersdunia")).toBe("freshersdunia");
    expect(telegramHandle("https://t.me/FreshersDunia/123")).toBe("freshersdunia");
    for (const u of ["https://t.me/+AbCdEf", "https://t.me/joinchat/xyz", "https://t.me/jobs_helper_bot", "https://t.me/s/abc"]) expect(telegramHandle(u)).toBeNull();
  });

  it("finds the real apply link on a job-blog article, never banned or social links", () => {
    const out = outboundApplyLinks(fx("article.html"), "https://freshersdunia.in/dunmore-foods-sales-trainee/", "Dunmore Foods");
    expect(out).toEqual(["https://careers.dunmorefoods.example/job/sales-trainee-2026?utm_source=freshersdunia&ref=blog"]);
  });
});

describe("post text", () => {
  it("folds 'fancy' Unicode back to plain letters", () => {
    expect(readableText("🚀 𝗛𝗶𝗿𝗶𝗻𝗴 𝐅𝐫𝐞𝐬𝐡𝐞𝐫𝐬")).toBe("🚀 Hiring Freshers");
  });

  it("the same post forwarded by different channels gets one hash", () => {
    const body = "Helio Energy is hiring Graduate Engineers in Pune. Batch 2026.\nApply: https://careers.helioenergy.example/get";
    const links = ["https://careers.helioenergy.example/get"];
    const a = contentHash(`${body}\nJoin @channel_one for daily jobs`, [...links, "https://t.me/channel_one"]);
    const b = contentHash(`🔥 ${body}\nFollow our telegram channel t.me/channel_two`, [...links, "https://t.me/channel_two"]);
    expect(a).toBe(b);
    expect(contentHash(body.replace("Pune", "Chennai"), links)).not.toBe(a);
  });

  it("removes phone numbers, emails and invite links from descriptions, keeps batch years", () => {
    const out = scrubForDisplay("Batch 2024 2025 2026. Call HR 98000 00001 or +91-98000-00002.\nMail jobs@acme.example\nJoin https://chat.whatsapp.com/ABC");
    expect(out).toContain("Batch 2024 2025 2026");
    expect(out).not.toMatch(/98000|@acme|whatsapp/);
    expect(looksLikePhone("2024 2025 2026")).toBe(false);
  });
});

describe("prefilter (§9A.4 step 2)", () => {
  it("passes job posts and drops courses and chatter", () => {
    expect(prefilter("Acme is hiring Backend Interns in Pune. Batch 2026. Stipend 25k. Apply now!").pass).toBe(true);
    expect(prefilter("🔥 Full Stack course starts Monday! Enroll now, apply code RAASTA for 50% off.")).toEqual({ pass: false, reason: "course_or_promo" });
    expect(prefilter("Good morning everyone! Have a great day ahead.")).toEqual({ pass: false, reason: "not_a_job" });
    expect(prefilter("Hi")).toEqual({ pass: false, reason: "too_short" });
  });

  it("lets scam-looking job posts through: they get labelled, not skipped", () => {
    expect(prefilter("TCS hiring freshers, no interview. Pay ₹2,500 registration fee to confirm.").pass).toBe(true);
  });
});

describe("adaptive polling (§9A.6)", () => {
  it("speeds up busy sources and slows quiet ones, within the tier", () => {
    expect(nextInterval("B", 200, 5)).toBe(140);
    expect(nextInterval("B", 130, 5)).toBe(TIER_RANGE.B.min);
    expect(nextInterval("B", 300, 0)).toBe(TIER_RANGE.B.max);
    expect(nextInterval("A", 0, 0)).toBe(45);
    expect(failureBackoffMinutes(1)).toBe(60);
    expect(failureBackoffMinutes(9)).toBe(1_440);
  });

  it("keeps candidates that post jobs and few scams, after the 7-day trial", () => {
    expect(candidateDecision({ ageDays: 3, posts: 50, jobPosts: 40, scams: 0 })).toBe("wait");
    expect(candidateDecision({ ageDays: 8, posts: 50, jobPosts: 40, scams: 1 })).toBe("promote");
    expect(candidateDecision({ ageDays: 8, posts: 50, jobPosts: 5, scams: 0 })).toBe("pause");
    expect(candidateDecision({ ageDays: 8, posts: 40, jobPosts: 20, scams: 10 })).toBe("pause");
  });
});

// ── Scam scoring: the labelled set ─────────────────────
describe("scam scoring (§9A.5)", () => {
  const set = (JSON.parse(readFileSync(path.resolve(__dirname, "../fixtures/scam/posts.json"), "utf8")) as { posts: { label: "scam" | "real"; company: string; employment_type: string; text: string; links: string[] }[] }).posts;
  const flagged = (p: (typeof set)[number]) => {
    const r = scoreScam({ text: p.text, company: p.company, employmentType: p.employment_type, linkKinds: p.links.map((l) => classifyLink(l, { company: p.company })) });
    const label = ruleLabel(r);
    return label === "likely_scam" || label === "borderline";
  };

  it("flags ≥ 90% of scams and ≤ 5% of real jobs (rules alone, no model)", () => {
    const scams = set.filter((p) => p.label === "scam");
    const real = set.filter((p) => p.label === "real");
    expect(scams.length).toBeGreaterThanOrEqual(30);
    expect(real.length).toBeGreaterThanOrEqual(30);
    const caught = scams.filter(flagged);
    const falseAlarms = real.filter(flagged);
    expect(caught.length / scams.length, `missed: ${scams.filter((p) => !flagged(p)).map((p) => p.text.slice(0, 50)).join(" | ")}`).toBeGreaterThanOrEqual(0.9);
    expect(falseAlarms.length / real.length, `false alarms: ${falseAlarms.map((p) => p.text.slice(0, 50)).join(" | ")}`).toBeLessThanOrEqual(0.05);
  });

  it("an employer link is the green flag, but fees still make it a scam", () => {
    expect(ruleLabel(scoreScam({ text: "Acme hiring interns", company: "Acme", linkKinds: ["ats_job"] }))).toBe("verified_official");
    expect(ruleLabel(scoreScam({ text: "Acme hiring. Pay registration fee ₹500 to apply.", company: "Acme", linkKinds: ["employer_site"] }))).toBe("likely_scam");
  });
});

// ── The pipeline, end to end on fixtures ───────────────
type MemJob = Omit<NormalizedJob, "verification" | "scam_score"> & { id: string; places: Set<string>; verification: string; scam_score: number };

function memoryStore(opts: { official?: (company: string, title: string) => { id: string; apply_url: string | null; score: number } | null } = {}) {
  const jobs = new Map<string, MemJob>();
  const byKey = new Map<string, string>();
  const sightings = new Set<string>();
  const posts = new Map<string, StoredPost>();
  const boards: string[] = [];
  let n = 0;
  const store: HarvestStore = {
    insertPosts: async () => 0,
    async ingestJobs(items) {
      return items.map((it) => {
        const place = it.place ?? it.source;
        // Mirrors ingest_jobs: a likely scam never merges into another job.
        const key = it.verification === "likely_scam" ? `scam:${it.dedupe_key}` : it.dedupe_key;
        const existing = byKey.get(key);
        if (existing) {
          const j = jobs.get(existing)!;
          j.places.add(place);
          if (it.apply_priority >= 3 && ["likely_scam", "suspicious"].includes(j.verification)) j.verification = "unverified";
          j.apply_priority = Math.max(j.apply_priority, it.apply_priority);
          return { id: existing, created: false };
        }
        const id = `job-${++n}`;
        jobs.set(id, { ...it, id, places: new Set([place]), verification: it.verification ?? "unverified", scam_score: it.scam_score ?? 0 });
        byKey.set(key, id);
        return { id, created: true };
      });
    },
    async recordSightings(rows) {
      for (const r of rows) {
        sightings.add(`${r.job_id}|${r.raw_post_id}`);
        jobs.get(r.job_id)?.places.add(r.place);
      }
    },
    async setVerdict(id: string, v: JobVerdict, created: boolean) {
      const j = jobs.get(id)!;
      if (j.apply_priority >= 3) return;
      if (created) Object.assign(j, { verification: v.verification, scam_score: v.scam_score });
      else if (v.verification === "verified_official" && j.verification !== "likely_scam") j.verification = v.verification;
    },
    findOfficial: async (c, t) => opts.official?.(c, t) ?? null,
    upsertCompany: async () => "company-1",
    addBoards: async (b) => void boards.push(...b.map((x) => `${x.ats}:${x.token}`)),
    addCandidates: async (c) => c.length,
    postsInStage: async (stage, limit) => [...posts.values()].filter((p) => p.stage === stage).slice(0, limit),
    async earlierWithHash(hash, beforeId) {
      const e = [...posts.values()].find((p) => p.content_hash === hash && p.id !== beforeId && !["captured", "failed", "stale"].includes(p.stage));
      if (!e) return null;
      return { id: e.id, stage: e.stage, jobIds: [...new Set([...sightings].filter((s) => s.endsWith(`|${e.id}`)).map((s) => s.split("|")[0]))] };
    },
    duplicatesOf: async (hash) => [...posts.values()].filter((p) => p.content_hash === hash && p.stage === "duplicate").map((p) => ({ id: p.id, source_id: p.source_id })),
    async setStage(id, stage, patch) {
      const p = posts.get(id)!;
      p.stage = stage;
      if (patch?.attempts !== undefined) p.attempts = patch.attempts;
    },
    source: async () => null,
  };
  const addPost = (id: string, sourceId: string, text: string, links: string[], url = `https://t.me/${sourceId}/${id}`) => {
    posts.set(id, { id, source_id: sourceId, external_id: id, url, posted_at: "2026-11-27T09:30:00.000Z", text, links, content_hash: contentHash(text, links), stage: "captured", attempts: 0 });
  };
  return { store, jobs, sightings, posts, boards, addPost, seenCount: (id: string) => jobs.get(id)!.places.size };
}

/** A mocked Groq that answers post_extract from a table and calls scam_judge "legit". */
function mockGroq(answers: (userText: string) => unknown) {
  const calls: string[] = [];
  const groq: ProviderCall = async (route, request) => {
    calls.push(route.model);
    const text = request.messages[0].content;
    const out = request.system.startsWith("You judge") ? { label: "legit", reasons: [] } : answers(text);
    return { text: JSON.stringify(out), model: route.model, usage: { ...emptyUsage(), inputTokens: 900, outputTokens: 300 }, stopReason: "stop" };
  };
  const run: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: async () => { throw new Error("no Claude for the harvester"); }, xai: async () => { throw new Error("no Grok"); }, groq }, xaiEnabled: false, now: () => 0 };
  return { run, calls };
}

const job = (over: Record<string, unknown>) => ({
  company: "", role: "", locations: [], work_mode: "onsite", employment_type: "full_time", batches: [], degrees: [], branches: [], min_cgpa: null,
  experience_min_years: null, experience_max_years: null, pay_text: "", pay_min: null, pay_max: null, pay_currency: null, pay_period: "unknown",
  deadline: null, skills: [], link_refs: [], summary: "", ...over,
});

const atsPosting = (ats: "greenhouse" | "lever" | "ashby", token: string, jobId: string): RawPosting => {
  const table: Record<string, Partial<RawPosting>> = {
    "greenhouse:bluefinanalytics": { title: "Data Analyst", company: "Bluefin Analytics", locations: ["Bengaluru, India"], applyUrl: "https://boards.greenhouse.io/bluefinanalytics/jobs/4455667" },
    "lever:emberhealth": { title: "Support Associate", company: "Ember Health", locations: ["Remote - India"], isRemote: true, applyUrl: `https://jobs.lever.co/emberhealth/${jobId}` },
    "greenhouse:helioenergy": { title: "Graduate Engineer", company: "Helio Energy", locations: ["Pune, India"], applyUrl: "https://boards.greenhouse.io/helioenergy/jobs/1" },
  };
  const t = table[`${ats}:${token}`];
  if (!t) throw new Error("closed");
  return { source: ats, sourceJobId: jobId, description: "From the ATS.", atsType: ats, atsToken: token, applyPriority: 3, raw: {}, title: "", company: "", locations: [], applyUrl: "", ...t } as RawPosting;
};

function pipeline(mem: ReturnType<typeof memoryStore>, run: RunDeps | null, sources: Record<string, SourceInfo> = {}): PipelineDeps {
  const http: HttpGet = async (url) => {
    if (url.startsWith("https://bit.ly/cobalt-qa")) return res("https://careers.cobaltsystems.example/qa-engineer", "");
    if (url.startsWith("https://freshersdunia.in/dunmore")) return res(url, fx("article.html"));
    return res(url, "not found", 404);
  };
  return {
    store: mem.store,
    http,
    robots: async () => true,
    fetchAts: async (ats, token, jobId) => atsPosting(ats, token, jobId),
    run,
    countries: ["IN"],
    aggregatorHosts: new Set(["freshersdunia.in"]),
    sourceInfo: async (id) => sources[id ?? ""] ?? describeSource("telegram_public", id ?? "unknown", "IN"),
  };
}

describe("pipeline (§9A.4) on the fixture channel", () => {
  const page = parseTelegramPage(fx("telegram.html"), "raasta_test_jobs");

  it("a Telegram post listing 5 jobs becomes 5 jobs", async () => {
    const mem = memoryStore();
    const p = page.posts[0];
    mem.addPost("p101", "raasta_test_jobs", p.text, p.links);
    const { run, calls } = mockGroq(() => ({
      is_job_post: true,
      link_hidden: false,
      jobs: [
        job({ company: "Acme Robotics", role: "Backend Intern", locations: ["Pune"], employment_type: "intern", batches: [2026], pay_text: "₹25,000/month", pay_min: 25000, pay_max: 25000, pay_currency: "INR", pay_period: "month", link_refs: [1] }),
        job({ company: "Bluefin Analytics", role: "Data Analyst", locations: ["Bengaluru"], link_refs: [2] }),
        job({ company: "Cobalt Systems", role: "QA Engineer", locations: ["Hyderabad"], batches: [2025, 2026], link_refs: [3] }),
        job({ company: "Dunmore Foods", role: "Sales Trainee", locations: ["Mumbai"], link_refs: [4] }),
        job({ company: "Ember Health", role: "Support Associate", locations: ["Remote, India"], work_mode: "remote", link_refs: [5] }),
      ],
    }));
    const deps = pipeline(mem, run);
    expect((await triagePost(deps, mem.posts.get("p101")!)).outcome).toBe("queued_ai");
    const out = await readPost(deps, mem.posts.get("p101")!);
    expect(out).toMatchObject({ status: "done", jobs: 5 });
    expect(mem.jobs.size).toBe(5);
    expect(calls).toEqual(["openai/gpt-oss-20b"]); // one free call for the whole post, never Claude
    const byTitle = Object.fromEntries([...mem.jobs.values()].map((j) => [j.title, j]));
    expect(byTitle["Data Analyst"]).toMatchObject({ source: "greenhouse", apply_priority: 3 }); // read from the ATS itself
    expect(byTitle["QA Engineer"].apply_url).toBe("https://careers.cobaltsystems.example/qa-engineer"); // shortener followed
    expect(byTitle["Sales Trainee"].apply_url).toBe("https://careers.dunmorefoods.example/job/sales-trainee-2026"); // blog unwrapped, tracking dropped
    expect(byTitle["Backend Intern"]).toMatchObject({ verification: "verified_official", deadline: null, eligibility: { batches: [2026] } });
    expect((byTitle["Backend Intern"].req as { salary_in_text: string }).salary_in_text).toBe("₹25,000/month"); // jd_extract (paid) won't run
    expect(mem.boards).toEqual(expect.arrayContaining(["greenhouse:bluefinanalytics", "lever:emberhealth"]));
    expect(mem.posts.get("p101")!.stage).toBe("done");
  });

  it("the same job posted in 10 channels is 1 job with seen_count 10, read once", async () => {
    const mem = memoryStore();
    const base = "Helio Energy is hiring Graduate Engineers in Pune. Batch 2026. Apply on the careers page.";
    const links = ["https://careers.helioenergy.example/get-2026"];
    const sources: Record<string, SourceInfo> = {};
    for (let i = 1; i <= 10; i++) {
      sources[`ch${i}`] = describeSource("telegram_public", `channel_${i}`, "IN");
      mem.addPost(`post${i}`, `ch${i}`, `${i % 2 ? "🔥 " : ""}${base}\nJoin @channel_${i} for more jobs`, [...links, `https://t.me/channel_${i}`]);
    }
    const { run, calls } = mockGroq(() => ({ is_job_post: true, link_hidden: false, jobs: [job({ company: "Helio Energy", role: "Graduate Engineer", locations: ["Pune"], batches: [2026], link_refs: [1] })] }));
    const deps = pipeline(mem, run, sources);
    // Arrival order: 4 copies come in before the first is read, 6 after.
    for (const i of [1, 2, 3, 4]) await triagePost(deps, mem.posts.get(`post${i}`)!);
    await readPost(deps, mem.posts.get("post1")!);
    for (const i of [5, 6, 7, 8, 9, 10]) await triagePost(deps, mem.posts.get(`post${i}`)!);
    expect(mem.jobs.size).toBe(1);
    const [only] = mem.jobs.keys();
    expect(mem.seenCount(only)).toBe(10);
    expect(calls).toHaveLength(1);
    expect([...mem.posts.values()].filter((p) => p.stage === "duplicate")).toHaveLength(9);
  });

  it("a 'comment LINK' post gets the employer's official listing automatically", async () => {
    const mem = memoryStore({ official: (c, t) => (c === "Fennel Labs" && /frontend/i.test(t) ? { id: "job-official", apply_url: "https://boards.greenhouse.io/fennellabs/jobs/42", score: 0.82 } : null) });
    mem.jobs.set("job-official", { id: "job-official", places: new Set(["greenhouse"]), verification: "unverified", scam_score: 0, apply_priority: 3, title: "Frontend Developer", company: "Fennel Labs" } as unknown as MemJob);
    const p = page.posts[1];
    mem.addPost("p102", "raasta_test_jobs", p.text, p.links);
    const { run } = mockGroq(() => ({ is_job_post: true, link_hidden: true, jobs: [job({ company: "Fennel Labs", role: "Frontend Developer (React)", locations: ["Chennai"], batches: [2025, 2026] })] }));
    const deps = pipeline(mem, run);
    await triagePost(deps, mem.posts.get("p102")!);
    expect(await readPost(deps, mem.posts.get("p102")!)).toMatchObject({ status: "done", jobs: 1 });
    expect(mem.jobs.size).toBe(1); // no second copy: the post is a sighting of the official job
    expect(mem.seenCount("job-official")).toBe(2);
    expect(mem.sightings.has("job-official|p102")).toBe(true);
  });

  it("a post whose only job links are employer-ATS jobs needs no AI at all", async () => {
    const mem = memoryStore();
    mem.addPost("p9", "raasta_test_jobs", "Helio Energy hiring Graduate Engineers, Pune. Apply: https://boards.greenhouse.io/helioenergy/jobs/1 . Join @raasta_test_jobs", ["https://boards.greenhouse.io/helioenergy/jobs/1", "https://t.me/raasta_test_jobs"]);
    const { run, calls } = mockGroq(() => ({ is_job_post: false, link_hidden: false, jobs: [] }));
    const r = await triagePost(pipeline(mem, run), mem.posts.get("p9")!);
    expect(r).toEqual({ outcome: "done", jobs: 1 });
    expect(calls).toHaveLength(0);
    expect([...mem.jobs.values()][0]).toMatchObject({ source: "greenhouse", title: "Graduate Engineer" });
  });

  it("a scam post copying a real job never marks the real job as a scam", async () => {
    const mem = memoryStore();
    const real = normalizePosting({ source: "jsearch", sourceJobId: "js1", title: "Systems Engineer", company: "Infosys", locations: ["Bengaluru, India"], description: "Real listing.", applyUrl: "https://career.infosys.com/jobdesc?x=1", applyPriority: 2, raw: {} }, ["IN"])!;
    const [{ id: realId }] = await mem.store.ingestJobs([real]);
    mem.addPost("scam1", "raasta_test_jobs", "Infosys hiring Systems Engineer in Bengaluru, no interview! Pay ₹2,500 registration fee to confirm your seat. WhatsApp 98000 00001", ["https://wa.me/919800000001"]);
    const { run } = mockGroq(() => ({ is_job_post: true, link_hidden: false, jobs: [job({ company: "Infosys", role: "Systems Engineer", locations: ["Bengaluru"], link_refs: [1] })] }));
    const deps = pipeline(mem, run);
    await triagePost(deps, mem.posts.get("scam1")!);
    await readPost(deps, mem.posts.get("scam1")!);
    expect(mem.jobs.get(realId!)!.verification).toBe("unverified");
    expect(mem.seenCount(realId!)).toBe(1); // the scam post isn't counted as another place it was posted
    const scamRow = [...mem.jobs.values()].find((j) => j.id !== realId)!;
    expect(scamRow).toMatchObject({ verification: "likely_scam" }); // kept apart, and hidden from feeds
    expect(scamRow.dedupe_key).toBe(real.dedupe_key); // same job key, separate row (ingest_jobs prefixes "scam:")
  });

  it("stops when Groq's free allowance is used up; the post waits for the next run", async () => {
    const mem = memoryStore();
    const p = page.posts[0];
    mem.addPost("p101", "raasta_test_jobs", p.text, p.links);
    const limited: ProviderCall = async () => { throw Object.assign(new Error("rate limited"), { status: 429 }); };
    const run: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: limited, xai: limited, groq: limited }, xaiEnabled: false, now: () => 0 };
    const deps = pipeline(mem, run);
    await triagePost(deps, mem.posts.get("p101")!);
    expect((await readPost(deps, mem.posts.get("p101")!)).status).toBe("stop");
    expect(mem.posts.get("p101")!.stage).toBe("queued_ai");
  });

  it("courses never reach the model", async () => {
    const mem = memoryStore();
    const p = page.posts[3];
    mem.addPost("p104", "raasta_test_jobs", p.text, p.links);
    expect((await triagePost(pipeline(mem, null), mem.posts.get("p104")!)).outcome).toBe("filtered_out");
  });
});
