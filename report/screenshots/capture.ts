/**
 * Screenshots of the live platform for the report, taken with a synthetic test person (the "intern" fixture,
 * tests/fixtures/resumes). Runs one step at a time so the session carries over between steps:
 *   pnpm tsx --conditions=react-server report/screenshots/capture.ts <step> [args]
 * Steps: setup · shot <name> <path> [--full] · upload · click <name> <text> · fill <selector> <value> · admin · cleanup
 * The test user is deleted by "cleanup" (its ai_usage rows stay, so real spend still counts toward the cap).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const BASE = process.env.SHOT_URL ?? "https://raasta-silk.vercel.app";
const OUT = path.resolve("report/screenshots");
const STATE_DIR = process.env.SHOT_STATE_DIR ?? path.resolve(".shot-state"); // gitignored scratch: session + test user
const USER_FILE = path.join(STATE_DIR, "user.json");
const SESSION_FILE = path.join(STATE_DIR, "session.json");

type DemoUser = { id: string; email: string; password: string };

async function adminClient() {
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function browser(withSession: boolean) {
  const { chromium } = await import("@playwright/test");
  const b = await chromium.launch();
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
    colorScheme: "light",
    ...(withSession && existsSync(SESSION_FILE) ? { storageState: SESSION_FILE } : {}),
  });
  const page = await ctx.newPage();
  return { b, ctx, page };
}

/** Prints what is on the page (headings, buttons, links, inputs) so the next step can be chosen. */
async function describe(page: import("@playwright/test").Page) {
  // Plain JavaScript string: the TypeScript runner would otherwise inject helpers the browser doesn't have.
  const info = await page.evaluate(`(() => {
    const vis = (el) => el.offsetParent !== null;
    const txt = (el) => (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 60);
    return {
      url: location.pathname + location.search,
      headings: [...document.querySelectorAll("h1,h2,h3")].filter(vis).map(txt).slice(0, 12),
      buttons: [...document.querySelectorAll("button")].filter(vis).map(txt).filter(Boolean).slice(0, 25),
      links: [...document.querySelectorAll("main a")].filter(vis).map((a) => txt(a) + " -> " + a.getAttribute("href")).slice(0, 25),
      inputs: [...document.querySelectorAll("input,select,textarea")].filter(vis).map((i) => i.tagName.toLowerCase() + "[name=" + i.getAttribute("name") + "][type=" + i.getAttribute("type") + "] " + (i.getAttribute("aria-label") || i.getAttribute("placeholder") || "")).slice(0, 25),
    };
  })()`);
  console.log(JSON.stringify(info, null, 1));
}

async function shot(page: import("@playwright/test").Page, name: string, full = false) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(800);
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, fullPage: full });
  console.log(`saved ${file}`);
}

async function main() {
  const [step, ...args] = process.argv.slice(2);
  mkdirSync(STATE_DIR, { recursive: true });

  if (step === "setup") {
    const admin = await adminClient();
    const user: DemoUser = { id: "", email: `raasta-demo-${randomBytes(4).toString("hex")}@example.com`, password: randomBytes(18).toString("base64url") };
    const { data, error } = await admin.auth.admin.createUser({ email: user.email, password: user.password, email_confirm: true, user_metadata: { full_name: "Rohan Mehta" } });
    if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
    user.id = data.user.id;
    writeFileSync(USER_FILE, JSON.stringify(user));
    const { b, ctx, page } = await browser(false);
    await page.goto(BASE);
    await shot(page, "01-landing");
    await page.goto(`${BASE}/login`);
    await shot(page, "02-login");
    await page.fill('input[name="email"]', user.email);
    await page.fill('input[name="password"]', user.password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
    await ctx.storageState({ path: SESSION_FILE });
    await describe(page);
    await b.close();
    return;
  }

  if (step === "cleanup") {
    const admin = await adminClient();
    if (existsSync(USER_FILE)) {
      const user = JSON.parse(readFileSync(USER_FILE, "utf8")) as DemoUser;
      const files = await admin.storage.from("uploads").list(user.id);
      if (files.data?.length) await admin.storage.from("uploads").remove(files.data.map((f) => `${user.id}/${f.name}`));
      const { error } = await admin.auth.admin.deleteUser(user.id);
      console.log(error ? `delete failed: ${error.message}` : `deleted ${user.id}`);
    }
    rmSync(STATE_DIR, { recursive: true, force: true });
    return;
  }

  if (step === "admin") {
    // Signing in resets the role to match ADMIN_EMAILS, so the test user gets admin only for the admin screenshot.
    const admin = await adminClient();
    const user = JSON.parse(readFileSync(USER_FILE, "utf8")) as DemoUser;
    await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    console.log("role set to admin");
    return;
  }

  const { b, ctx, page } = await browser(true);
  try {
    if (step === "shot") {
      // shot <name> <path> [--full] [--scroll=<px>] [--wait=<ms>]
      const [name, p, ...flags] = args;
      await page.goto(`${BASE}${p}`);
      const opt = (k: string) => flags.find((f) => f.startsWith(`--${k}=`))?.split("=")[1];
      if (opt("wait")) await page.waitForTimeout(Number(opt("wait")));
      if (opt("scroll")) {
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.mouse.move(1000, 500);
        await page.mouse.wheel(0, Number(opt("scroll")));
      }
      await shot(page, name, flags.includes("--full"));
    } else if (step === "goto") {
      await page.goto(`${BASE}${args[0]}`);
      await page.waitForLoadState("networkidle").catch(() => {});
    } else if (step === "upload") {
      await page.goto(`${BASE}/onboarding`);
      await shot(page, "03-onboarding-upload");
      await page.setInputFiles('input[type="file"]', path.resolve("tests/fixtures/resumes/intern.pdf"));
      await page.waitForTimeout(6_000);
      await shot(page, "04-parsing-progress");
      await page.waitForURL(/\/onboarding\/review\//, { timeout: 240_000 });
      await shot(page, "05-review-parsed", true);
    } else if (step === "click") {
      // click <name|-> <path|-> <button or link text> [waitForUrlRegex]
      const [name, p, text, waitFor] = args;
      if (p !== "-") await page.goto(`${BASE}${p}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.getByRole("button", { name: text }).or(page.getByRole("link", { name: text })).first().click();
      if (waitFor) await page.waitForURL(new RegExp(waitFor), { timeout: 300_000 });
      else await page.waitForTimeout(3_000);
      if (name !== "-") await shot(page, name);
    } else if (step === "act") {
      // act <name|-> <path> '<json actions>' [waitForUrlRegex]
      // actions: {"click": "text"} · {"fill": [selector, value]} · {"press": "Enter"} · {"wait": ms} · {"shot": name} · {"scroll": px}
      const [name, p, json, waitFor] = args;
      await page.goto(`${BASE}${p}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      for (const a of JSON.parse(json) as Record<string, unknown>[]) {
        if (typeof a.click === "string") await page.getByRole("button", { name: a.click, exact: true }).or(page.getByRole("link", { name: a.click, exact: true })).first().click();
        if (Array.isArray(a.fill)) await page.fill(String(a.fill[0]), String(a.fill[1]));
        if (typeof a.press === "string") await page.keyboard.press(a.press);
        if (typeof a.wait === "number") await page.waitForTimeout(a.wait);
        if (typeof a.scroll === "number") { await page.mouse.move(1000, 500); await page.mouse.wheel(0, a.scroll); await page.waitForTimeout(500); }
        if (typeof a.shot === "string") await shot(page, a.shot);
      }
      if (waitFor) await page.waitForURL(new RegExp(waitFor), { timeout: 300_000 });
      if (name !== "-") await shot(page, name);
    } else if (step === "fill") {
      // fill <path> <selector> <value> [selector value ...]
      const [p, ...pairs] = args;
      await page.goto(`${BASE}${p}`);
      for (let i = 0; i + 1 < pairs.length; i += 2) await page.fill(pairs[i], pairs[i + 1]);
    }
    await describe(page);
    await ctx.storageState({ path: SESSION_FILE });
  } finally {
    await b.close();
  }
}

void main();
