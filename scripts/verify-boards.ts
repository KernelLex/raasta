/**
 * Probes candidate company boards on Greenhouse, Lever and Ashby (public, no-auth job APIs) and keeps
 * the live ones that have India or remote jobs. Writes data/ats_boards.seed.json.
 * Run: pnpm tsx scripts/verify-boards.ts
 */
import { writeFileSync } from "node:fs";
import { isRelevantLocation, parseLocation } from "../lib/jobs/location";

const UA = "RaastaBot/1.0 (job board discovery; contact via app)";

const CANDIDATES: Record<"greenhouse" | "lever" | "ashby", string[]> = {
  greenhouse: [
    "stripe", "databricks", "cloudflare", "twilio", "gitlab", "elastic", "mongodb", "okta", "coinbase", "robinhood", "figma",
    "hashicorp", "confluent", "postman", "browserstack", "druva", "thoughtspot", "rubrik", "samsara", "toast", "intercom",
    "airbnb", "dropbox", "pinterest", "lyft", "doordash", "instacart", "reddit", "discord", "asana", "airtable", "gusto",
    "brex", "plaid", "chime", "affirm", "datadog", "newrelic", "pagerduty", "zscaler", "cohesity", "harness", "sprinklr",
    "innovaccer", "mindtickle", "chargebee", "razorpaysoftwareprivatelimited", "phonepe", "groww", "meesho", "swiggy",
    "sharechat", "unacademy", "upgrad", "practo", "urbancompany", "nykaa", "dream11", "games24x7", "glance", "inmobi",
    "paytm", "policybazaar", "cars24", "spinny", "oyo", "makemytrip", "cleartax", "zetwerk", "udaan", "delhivery",
    "hackerrank", "atlan", "whatfix", "freshworks", "zomato", "blinkit", "zepto", "cred", "slice", "jupiter", "khatabook",
    "acko", "digit", "smallcase", "upstox", "zerodha", "coindcx", "coinswitch", "bharatpe", "pinelabs", "juspay",
    "perfios", "setu", "darwinbox", "leadsquared", "rocketlane", "postmanlabs", "agoda", "grab", "gojek", "canva",
    "atlassian", "hubspot", "zendesk", "shopify", "wise", "revolut", "monzo", "klarna", "spotify", "squarespace",
    "vimeo", "grammarly", "duolingo", "calendly", "webflow", "notion", "miro", "zapier", "automattic", "sourcegraph",
    "fivetran", "dbtlabsinc", "snowflake", "mixpanel", "amplitude", "segment", "launchdarkly", "netlify", "vercel",
    "planetscale", "cockroachlabs", "yugabyte", "redpanda", "temporal", "grafanalabs", "chainalysis", "anchorage",
    "ripple", "kraken", "consensys", "alchemy", "phantom", "nium", "airwallex", "thoughtworks", "epam", "globallogic",
    "nagarro", "publicissapient", "tekion", "highradius", "icertis", "uniphore", "observeai", "gupshup", "haptik",
    "yellowai", "eightfoldai", "sigmoid", "fractal", "tredence", "mu-sigma", "latentview", "tiger-analytics", "quantiphi",
  ],
  lever: [
    "cred", "meesho", "zeta", "plivo", "hasura", "jupiter", "fampay", "smallcase", "razorpay", "upstox", "paytm",
    "gojek", "grab", "netflix", "palantir", "spotify", "kraken", "whatfix", "darwinbox", "leadsquared", "sigmoid",
    "tekion", "juspay", "perfios", "signzy", "setu", "niyo", "coindcx", "coinswitch", "bharatpe", "pinelabs", "apna",
    "eightfold", "observeai", "uniphore", "gupshup", "haptik", "yellowai", "rocketlane", "chargebee", "zomato",
    "swiggy", "dunzo", "rapido", "licious", "urbancompany", "nobroker", "housing", "sharechat", "dailyhunt", "mpl",
    "games24x7", "winzo", "probo", "groww", "zerodha", "ola", "olaelectric", "ather", "boat", "lenskart", "mamaearth",
    "purplle", "sugarcosmetics", "curefit", "healthifyme", "pristyncare", "innovaccer", "mfine", "pharmeasy", "1mg",
    "physicswallah", "vedantu", "classplus", "teachmint", "leap", "cuemath", "scaler", "masaischool", "newtonschool",
    "browserstack", "postman", "freshworks", "zoho", "atlan", "clevertap", "moengage", "webengage", "netcore",
    "capillary", "lambdatest", "testsigma", "druva", "hevodata", "dataweave", "fyle", "zenoti", "mindtickle",
    "outplay", "vymo", "loco", "pocketfm", "kukufm", "stage", "glance", "inmobi", "verse", "josh", "moj",
    "spinny", "cars24", "cardekho", "droom", "blackbuck", "rivigo", "porter", "shadowfax", "ecomexpress", "shiprocket",
    "infra-market", "ofbusiness", "zetwerk", "moglix", "udaan", "jumbotail", "dealshare", "citymall", "meesho-1",
    "aircall", "binance", "crypto", "gemini", "anyscale", "scale", "attentive", "lever", "wealthsimple", "matchgroup",
  ],
  ashby: [
    "notion", "ramp", "linear", "deel", "posthog", "supabase", "vercel", "replit", "openai", "anthropic", "cursor",
    "anysphere", "perplexity", "clerk", "resend", "retool", "mercury", "sardine", "multiplier", "skuad", "oyster",
    "remote", "sarvam", "krutrim", "atlan", "rocketlane", "plane", "dub", "cal", "neon", "railway", "fly", "modal",
    "elevenlabs", "runway", "langchain", "pinecone", "weaviate", "sourcegraph", "gitbook", "zepto", "jar", "fi",
    "smallest", "glean", "harvey", "decagon", "sierra", "cognition", "mistral", "cohere", "together", "fireworks",
    "baseten", "replicate", "huggingface", "wandb", "hex", "airbyte", "dagster", "prefect", "astronomer", "materialize",
    "clickhouse", "tinybird", "turso", "convex", "liveblocks", "tldraw", "raycast", "warp", "zed", "graphite",
    "codeium", "tabnine", "sentry", "honeycomb", "chronosphere", "axiom", "betterstack", "incident", "rootly",
    "vanta", "drata", "secureframe", "tailscale", "1password", "bitwarden", "snyk", "semgrep", "socket", "chainguard",
    "browserbase", "e2b", "daytona", "coder", "gitpod", "loom", "pitch", "tome", "gamma", "beautifulai", "descript",
    "captions", "opus", "synthesia", "heygen", "deepgram", "assemblyai", "speechmatics", "lago", "stigg", "orb",
    "metronome", "paddle", "lemonsqueezy", "chargeflow", "brex", "rippling", "gusto", "lattice", "cultureamp",
    "zocks", "freshpaint", "june", "attio", "folk", "twenty", "airtable", "coda", "craft", "superhuman", "shortwave",
  ],
};

type Probe = { ats: "greenhouse" | "lever" | "ashby"; token: string; company: string; total: number; relevant: number; india: number };

async function get(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function probe(ats: Probe["ats"], token: string): Promise<Probe | null> {
  const locs: { raw: string; isRemote?: boolean; workplace?: string | null }[] = [];
  let company = token;
  if (ats === "greenhouse") {
    const data = (await get(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`)) as { jobs?: { location?: { name?: string } }[] } | null;
    if (!data?.jobs) return null;
    const meta = (await get(`https://boards-api.greenhouse.io/v1/boards/${token}`)) as { name?: string } | null;
    company = meta?.name ?? token;
    for (const j of data.jobs) locs.push({ raw: j.location?.name ?? "" });
  } else if (ats === "lever") {
    const data = (await get(`https://api.lever.co/v0/postings/${token}?mode=json`)) as { categories?: { location?: string; allLocations?: string[] }; workplaceType?: string }[] | null;
    if (!Array.isArray(data)) return null;
    for (const j of data) locs.push({ raw: [j.categories?.location, ...(j.categories?.allLocations ?? [])].filter(Boolean).join(", "), workplace: j.workplaceType });
  } else {
    const data = (await get(`https://api.ashbyhq.com/posting-api/job-board/${token}`)) as { jobs?: { location?: string; isRemote?: boolean; secondaryLocations?: { location?: string }[] }[] } | null;
    if (!data?.jobs) return null;
    for (const j of data.jobs) locs.push({ raw: [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean).join(", "), isRemote: j.isRemote });
  }
  if (locs.length === 0) return null;
  let relevant = 0;
  let india = 0;
  for (const l of locs) {
    const p = parseLocation(l.raw, { isRemote: l.isRemote, workplace: l.workplace });
    if (p.country === "IN") india++;
    if (isRelevantLocation(p, l.raw, ["IN"])) relevant++;
  }
  return { ats, token, company, total: locs.length, relevant, india };
}

async function main() {
  const jobs = (Object.entries(CANDIDATES) as [Probe["ats"], string[]][]).flatMap(([ats, tokens]) => [...new Set(tokens)].map((t) => [ats, t] as const));
  const found: Probe[] = [];
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const [ats, token] = jobs[i++];
      const p = await probe(ats, token);
      if (p && p.relevant > 0) {
        found.push(p);
        console.log(`✓ ${ats}:${token} (${p.company}) ${p.relevant}/${p.total} relevant, ${p.india} in India`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  found.sort((a, b) => b.india - a.india || b.relevant - a.relevant);
  const seed = found.map((p) => ({ company: p.company, ats_type: p.ats, token: p.token, country_hint: p.india > 0 ? "IN" : "REMOTE", relevant_jobs_at_check: p.relevant }));
  writeFileSync("data/ats_boards.seed.json", JSON.stringify({ checked_at: new Date().toISOString(), boards: seed }, null, 2) + "\n");
  console.log(`\n${found.length} live boards with India/remote jobs; ${found.reduce((s, p) => s + p.relevant, 0)} relevant jobs total`);
}

void main();
