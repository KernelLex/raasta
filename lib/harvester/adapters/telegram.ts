import { htmlToText } from "@/lib/jobs/text";
import type { HttpGet } from "../http";
import { hrefs, telegramHandle } from "../links";
import { readableText } from "../text";
import type { Candidate, CapturedPost, HarvestSource, PollResult } from "../types";

/**
 * Public Telegram channels through the logged-out web preview, https://t.me/s/{channel} (BUILD.md §9A.2).
 * Each message is a `tgme_widget_message` block with data-post="{channel}/{id}"; text in
 * `tgme_widget_message_text`; time in <time datetime>; photos as background-image URLs; older pages via
 * ?before={id}. No login, no API, no bot account (§9A.9).
 */

const MAX_PAGES_FIRST_POLL = 2;

/** The inner HTML of the first element with this class, matching nested <div>s. */
function innerDiv(block: string, cls: string): string | null {
  const start = block.search(new RegExp(`<div[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`));
  if (start < 0) return null;
  const open = block.indexOf(">", start) + 1;
  let depth = 1;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = open;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) {
    depth += m[0] === "</div>" ? -1 : 1;
    if (depth === 0) return block.slice(open, m.index);
  }
  return block.slice(open);
}

export type TelegramPage = { posts: (CapturedPost & { id: number })[]; oldestId: number | null; messageBlocks: number };

export function parseTelegramPage(html: string, channel: string): TelegramPage {
  const handle = channel.toLowerCase();
  const blocks = html.split(/<div class="tgme_widget_message_wrap\b/).slice(1);
  const posts: TelegramPage["posts"] = [];
  for (const block of blocks) {
    const post = block.match(/data-post="([^"/]+)\/(\d+)"/);
    if (!post) continue;
    const id = Number(post[2]);
    const textHtml = innerDiv(block, "tgme_widget_message_text") ?? "";
    // Link previews carry the URL too (posts often end with a single link).
    const preview = block.match(/<a class="tgme_widget_message_link_preview" href="([^"]+)"/)?.[1];
    const links = [...hrefs(textHtml).map((l) => l.url), ...(preview ? [preview.replace(/&amp;/g, "&")] : [])].filter((u) => {
      // A channel's links to its own messages are navigation, not job links.
      const own = new RegExp(`^https?://(t|telegram)\\.me/${handle}/\\d+`, "i");
      return !own.test(u);
    });
    const images = [...block.matchAll(/tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/g)].map((m) => m[1]);
    const forwarded = block.match(/tgme_widget_message_forwarded_from_name"[^>]*href="([^"]+)"/)?.[1];
    const time = block.match(/<time datetime="([^"]+)"/)?.[1] ?? null;
    posts.push({
      id,
      externalId: String(id),
      url: `https://t.me/${handle}/${id}`,
      postedAt: time ? new Date(time).toISOString() : null,
      text: readableText(htmlToText(textHtml.replace(/<br\s*\/?>/gi, "\n"))),
      imageUrls: images,
      links: [...new Set(links)],
      forwardedFrom: forwarded ? telegramHandle(forwarded) : null,
    });
  }
  const ids = posts.map((p) => p.id);
  return { posts, oldestId: ids.length ? Math.min(...ids) : null, messageBlocks: blocks.length };
}

/** Channels this page points to: "Forwarded from" headers and t.me links in posts (§9A.3). */
export function telegramCandidates(posts: CapturedPost[], from: string): Candidate[] {
  const found = new Set<string>();
  for (const p of posts) {
    if (p.forwardedFrom) found.add(p.forwardedFrom);
    for (const l of p.links) {
      const h = telegramHandle(l);
      if (h) found.add(h);
    }
  }
  found.delete(from.toLowerCase());
  return [...found].map((handle) => ({ kind: "telegram_public" as const, handle, discoveredFrom: `telegram:${from.toLowerCase()}` }));
}

/** t.me is the canonical host; telegram.me serves the same preview and is used when t.me can't be reached. */
const HOSTS = ["https://t.me", "https://telegram.me"];

async function fetchPage(http: HttpGet, channel: string, before?: number) {
  let lastErr: unknown;
  for (const host of HOSTS) {
    try {
      const res = await http(`${host}/s/${encodeURIComponent(channel)}${before ? `?before=${before}` : ""}`, { accept: "text/html", follow: false });
      return res;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function pollTelegram(source: HarvestSource, http: HttpGet): Promise<PollResult> {
  const channel = source.handle;
  const lastId = Number(source.cursor.lastId ?? 0);
  const res = await fetchPage(http, channel);
  // A missing or private channel redirects to the join page instead of the preview.
  if (res.status >= 300 && res.status < 400) {
    return { httpStatus: res.status, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], status: "blocked" };
  }
  if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });

  const first = parseTelegramPage(res.text, channel);
  let page = first;
  const fresh = page.posts.filter((p) => p.id > lastId);
  // First poll: read one more page so a new channel starts with some history.
  for (let n = 1; lastId === 0 && n < MAX_PAGES_FIRST_POLL && page.oldestId && page.posts.length >= 15; n++) {
    const older = await fetchPage(http, channel, page.oldestId);
    if (older.status !== 200) break;
    page = parseTelegramPage(older.text, channel);
    fresh.push(...page.posts);
  }

  const maxId = Math.max(lastId, ...fresh.map((p) => p.id));
  // A real preview page always has message blocks; 0 parsed from a big page means the markup changed.
  const parserSuspect = res.text.length > 5_000 && res.text.includes("tgme_channel_info") && first.posts.length === 0;
  return {
    httpStatus: res.status,
    posts: fresh.map((p) => ({ externalId: p.externalId, url: p.url, postedAt: p.postedAt, text: p.text, imageUrls: p.imageUrls, links: p.links, forwardedFrom: p.forwardedFrom })),
    postings: [],
    cursor: { ...source.cursor, lastId: maxId },
    candidates: telegramCandidates(fresh, channel),
    boards: [],
    unchanged: fresh.length === 0,
    parserSuspect,
  };
}
