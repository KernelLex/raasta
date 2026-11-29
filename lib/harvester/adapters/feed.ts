import { createHash } from "node:crypto";
import { htmlToText } from "@/lib/jobs/text";
import type { HttpGet } from "../http";
import { hrefs } from "../links";
import { readableText } from "../text";
import type { CapturedPost, HarvestSource, PollResult } from "../types";

/**
 * Job blogs' RSS/Atom feeds (BUILD.md §9A.2 blog_feed). Most are WordPress (`/feed/`), whose items carry the
 * whole article, including the outbound employer link. Conditional requests (ETag / Last-Modified) keep polls
 * cheap. A feed whose final address moves to another domain is blocked: expired job blogs get bought and
 * repointed (seen during setup: one now redirects to an unrelated shop).
 */
export type FeedItem = { guid: string; link: string | null; title: string; publishedAt: string | null; html: string };

const cdata = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  return m ? cdata(m[1]).trim() : null;
};
const decode = (s: string) => htmlToText(s);

export function parseFeed(xml: string): FeedItem[] {
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const blocks = xml.split(isAtom ? /<entry[\s>]/i : /<item[\s>]/i).slice(1);
  return blocks.map((b) => {
    const body = b.split(isAtom ? /<\/entry>/i : /<\/item>/i)[0];
    const atomLink = body.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i)?.[1] ?? body.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] ?? null;
    const link = isAtom ? atomLink : (tag(body, "link") ?? atomLink);
    const html = tag(body, "content:encoded") ?? tag(body, "content") ?? tag(body, "description") ?? tag(body, "summary") ?? "";
    const date = tag(body, "pubDate") ?? tag(body, "published") ?? tag(body, "updated") ?? tag(body, "dc:date");
    const guid = tag(body, "guid") ?? tag(body, "id") ?? link ?? createHash("sha1").update(body.slice(0, 500)).digest("hex");
    const parsed = date ? new Date(date) : null;
    return {
      guid: decode(guid),
      link: link ? decode(link) : null,
      title: decode(tag(body, "title") ?? ""),
      publishedAt: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null,
      html: html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
    };
  });
}

export function feedItemToPost(item: FeedItem): CapturedPost {
  const text = readableText(`${item.title}\n\n${htmlToText(item.html)}`).slice(0, 6_000);
  const links = [...(item.link ? [item.link] : []), ...hrefs(item.html, item.link ?? undefined).map((l) => l.url)];
  return {
    externalId: createHash("sha1").update(item.guid).digest("hex").slice(0, 32),
    url: item.link,
    postedAt: item.publishedAt,
    text,
    imageUrls: [],
    links: [...new Set(links)].slice(0, 30),
  };
}

const bareHost = (u: string) => new URL(u).hostname.toLowerCase().replace(/^www\./, "");
const SEEN_KEEP = 300;

export async function pollFeed(source: HarvestSource, http: HttpGet, robotsAllows: (url: string) => Promise<boolean> = async () => true): Promise<PollResult> {
  if (!(await robotsAllows(source.handle))) {
    return { httpStatus: null, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], status: "blocked" };
  }
  const etag = typeof source.cursor.etag === "string" ? source.cursor.etag : undefined;
  const lastModified = typeof source.cursor.lastModified === "string" ? source.cursor.lastModified : undefined;
  const res = await http(source.handle, {
    accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5",
    headers: { ...(etag ? { "if-none-match": etag } : {}), ...(lastModified ? { "if-modified-since": lastModified } : {}) },
  });
  if (bareHost(res.url) !== bareHost(source.handle)) {
    return { httpStatus: res.status, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], status: "blocked" };
  }
  if (res.status === 304) return { httpStatus: 304, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], unchanged: true };
  if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });

  const items = parseFeed(res.text);
  const seen = new Set(Array.isArray(source.cursor.seen) ? (source.cursor.seen as string[]) : []);
  const fresh = items.filter((i) => !seen.has(i.guid));
  const nextSeen = [...fresh.map((i) => i.guid), ...seen].slice(0, SEEN_KEEP);
  const looksLikeFeed = /<(rss|feed|rdf:RDF)[\s>]/i.test(res.text);
  return {
    httpStatus: 200,
    posts: fresh.map(feedItemToPost),
    postings: [],
    cursor: { ...source.cursor, seen: nextSeen, etag: res.headers.get("etag") ?? undefined, lastModified: res.headers.get("last-modified") ?? undefined },
    candidates: [],
    boards: [],
    unchanged: fresh.length === 0,
    // A feed document with no items, or something that isn't a feed at all, means the parser (or the site) broke.
    parserSuspect: !looksLikeFeed || (looksLikeFeed && items.length === 0),
  };
}
