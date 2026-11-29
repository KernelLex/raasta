import type { AtsType } from "@/lib/jobs/sources/ats";
import type { RawPosting } from "@/lib/jobs/types";

/** Source kinds the free harvester runs (D-024). ATS boards stay in `ats_boards` with the nightly crawl. */
export const SOURCE_KINDS = ["telegram_public", "blog_feed", "aggregator_api", "career_page"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type Tier = "A" | "B" | "C" | "D";
/** active: polled · candidate: found by discovery, polled slowly for 7 days · paused · blocked: the site refuses us · converted: became an ATS board */
export type SourceStatus = "active" | "candidate" | "paused" | "blocked" | "converted";

/** Which feature flag switches each kind off (admin kill switch, §9A.10). */
export const KIND_FLAG: Record<SourceKind, string> = {
  telegram_public: "harvester_telegram",
  blog_feed: "harvester_feeds",
  aggregator_api: "harvester_apis",
  career_page: "harvester_career_pages",
};

export type HarvestSource = {
  id: string;
  kind: SourceKind;
  handle: string;
  status: SourceStatus;
  tier: Tier;
  poll_interval_min: number;
  cursor: Record<string, unknown>;
  quality: Record<string, unknown>;
  consecutive_failures: number;
  last_success_at: string | null;
};

/** One post as captured (raw_posts row). Text is the readable post; links are every outbound link in it. */
export type CapturedPost = {
  externalId: string;
  url: string | null;
  postedAt: string | null;
  text: string;
  imageUrls: string[];
  links: string[];
  /** Telegram "Forwarded from" channel, if any (discovery). */
  forwardedFrom?: string | null;
};

export type Candidate = { kind: SourceKind; handle: string; discoveredFrom: string };
export type BoardHint = { ats: AtsType; token: string; company?: string | null };

/** What one poll of one source produced. Posts need reading; postings are already structured jobs. */
export type PollResult = {
  httpStatus: number | null;
  posts: CapturedPost[];
  postings: RawPosting[];
  cursor: Record<string, unknown>;
  candidates: Candidate[];
  boards: BoardHint[];
  /** A 304 or an unchanged page: nothing new, and nothing broken. */
  unchanged?: boolean;
  /** Set when the source should change status (e.g. a careers page that is really an ATS board). */
  status?: SourceStatus;
  /** True when the page came back fine but the parser found nothing it normally finds (parser may be broken). */
  parserSuspect?: boolean;
};
