import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * The harvester's only way onto the web (BUILD.md §9A.7, §9A.9). Links come from public posts, so every hop is
 * checked: http(s) only, default ports, public addresses only (no private, loopback, link-local or metadata
 * ranges). Redirects are followed by hand so each one is checked. Per-host concurrency ≤ 2 with a gap between
 * requests, an identifying user agent, a timeout and a body cap.
 * DNS is checked before connecting; a host that re-resolves between the check and the connect could still slip
 * through, which the serverless host's own network rules also cover.
 */

export type HttpResponse = { status: number; url: string; headers: Headers; text: string; redirects: string[] };
export type HttpRequest = {
  method?: "GET" | "HEAD" | "POST";
  accept?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Stop reading after this many bytes (default 2 MB). */
  maxBytes?: number;
  /** Follow redirects (default true, at most 5 hops). */
  follow?: boolean;
};
export type HttpGet = (url: string, req?: HttpRequest) => Promise<HttpResponse>;
type Lookup = (host: string) => Promise<{ address: string }[]>;

export class BlockedUrlError extends Error {
  constructor(reason: string) {
    super(`blocked url: ${reason}`);
    this.name = "BlockedUrlError";
  }
}

const MAX_REDIRECTS = 5;
const DEFAULT_MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 20_000;

/** True for addresses on the public internet. Everything else (RFC 1918, loopback, CGNAT, link-local, ...) is refused. */
export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false; // this-net, private, loopback, multicast/reserved
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 169 && b === 254) return false; // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false; // private, IETF protocol assignments
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    return true;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return false;
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    if (/^(fc|fd)/.test(x)) return false; // unique local
    if (/^fe[89ab]/.test(x)) return false; // link-local
    if (/^ff/.test(x)) return false; // multicast
    return true;
  }
  return false;
}

/** Throws unless the URL is http(s) on a default port and its host resolves only to public addresses. */
export async function assertPublicUrl(raw: string, lookup: Lookup = defaultLookup): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError("not a url");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new BlockedUrlError("scheme");
  if (url.port && url.port !== "80" && url.port !== "443") throw new BlockedUrlError("port");
  if (url.username || url.password) throw new BlockedUrlError("credentials in url");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new BlockedUrlError("local host name");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host);
  if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw new BlockedUrlError("non-public address");
  return url;
}

const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

/** Two requests at a time per host, at least `gapMs` apart. */
function hostLimiter(perHost: number, gapMs: number) {
  const state = new Map<string, { active: number; last: number; queue: (() => void)[] }>();
  return async function run<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const s = state.get(host) ?? { active: 0, last: 0, queue: [] };
    state.set(host, s);
    if (s.active >= perHost) await new Promise<void>((r) => s.queue.push(r));
    s.active++;
    const wait = s.last + gapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    s.last = Date.now();
    try {
      return await fn();
    } finally {
      s.active--;
      s.queue.shift()?.();
    }
  };
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(size, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, buf.byteLength - off);
    buf.set(c.subarray(0, take), off);
    off += take;
    if (off >= buf.byteLength) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

export function createHttp(opts: { userAgent: string; perHost?: number; gapMs?: number; lookup?: Lookup; fetchImpl?: typeof fetch }): HttpGet {
  const limit = hostLimiter(opts.perHost ?? 2, opts.gapMs ?? 800);
  const doFetch = opts.fetchImpl ?? fetch;
  return async (raw, req = {}) => {
    const redirects: string[] = [];
    let current = raw;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const url = await assertPublicUrl(current, opts.lookup);
      const res = await limit(url.hostname, () =>
        doFetch(url, {
          method: req.method ?? "GET",
          redirect: "manual",
          body: req.body,
          headers: { "user-agent": opts.userAgent, accept: req.accept ?? "*/*", ...req.headers },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
      );
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location && req.follow !== false) {
        await res.body?.cancel().catch(() => {});
        redirects.push(url.toString());
        current = new URL(location, url).toString();
        continue;
      }
      const text = req.method === "HEAD" ? "" : await readCapped(res, req.maxBytes ?? DEFAULT_MAX_BYTES);
      return { status: res.status, url: url.toString(), headers: res.headers, text, redirects };
    }
    throw new BlockedUrlError("too many redirects");
  };
}

// ── robots.txt (generic crawling only: careers pages and blog articles, §9A.9) ──
type Rules = { allow: string[]; disallow: string[] };

/** The rules that apply to us: our own group if present, else the `*` group. */
export function parseRobots(txt: string, agent: string): Rules {
  const groups: { agents: string[]; rules: Rules }[] = [];
  let cur: { agents: string[]; rules: Rules } | null = null;
  let lastWasAgent = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").trim().match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: { allow: [], disallow: [] } };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow" && value) cur.rules.allow.push(value);
    if (key === "disallow" && value) cur.rules.disallow.push(value);
  }
  const a = agent.toLowerCase();
  return (groups.find((g) => g.agents.some((x) => x !== "*" && a.includes(x))) ?? groups.find((g) => g.agents.includes("*")))?.rules ?? { allow: [], disallow: [] };
}

const ruleMatch = (rule: string, path: string) => {
  const re = new RegExp("^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
  return re.test(path);
};

/** Longest matching rule wins; Allow wins a tie (Google's reading of robots.txt). */
export function robotsAllows(rules: Rules, path: string): boolean {
  const best = (list: string[]) => Math.max(-1, ...list.filter((r) => ruleMatch(r, path)).map((r) => r.length));
  return best(rules.allow) >= best(rules.disallow);
}

/** Per-run robots.txt cache. A missing or unreadable robots.txt allows everything (the usual reading). */
export function createRobots(http: HttpGet, agent: string) {
  const cache = new Map<string, Promise<Rules>>();
  return async (raw: string): Promise<boolean> => {
    const url = new URL(raw);
    let rules = cache.get(url.origin);
    if (!rules) {
      rules = http(`${url.origin}/robots.txt`, { accept: "text/plain", maxBytes: 200_000 })
        .then((r) => (r.status === 200 ? parseRobots(r.text, agent) : { allow: [], disallow: [] }))
        .catch(() => ({ allow: [], disallow: [] }));
      cache.set(url.origin, rules);
    }
    return robotsAllows(await rules, url.pathname + url.search);
  };
}
