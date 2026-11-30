import type { MatchBreakdown } from "./match";

export type FitBand = "strong" | "good" | "medium" | "stretch";

export const FIT_LABEL: Record<FitBand, string> = { strong: "Strong fit", good: "Good fit", medium: "Medium fit", stretch: "Stretch" };

/** The order the jobs list shows its groups in: best fit first, down to the stretches. */
export const FIT_BANDS: FitBand[] = ["strong", "good", "medium", "stretch"];

export function fitBand(score: number): FitBand {
  if (score >= 75) return "strong";
  if (score >= 60) return "good";
  if (score >= 45) return "medium";
  return "stretch";
}

export type FitAdvice = {
  band: FitBand;
  /** Skills the job asks for that your experience shows but your skills list doesn't name: Raasta's tailored resume names them. */
  reframe: string[];
  /** Skills the job asks for that your vault doesn't show anywhere: what to learn or build to fit it best. */
  focus: string[];
  /** One plain sentence for the job page. */
  summary: string;
  /** True when wording is all that stands between you and the job's skill list: tailoring closes the gap by itself. */
  reframeOnly: boolean;
};

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * What to do about one match, from its stored breakdown (no AI): reframe what you already have, focus on what you
 * don't. Must-haves come first; nice-to-haves only matter when nothing required is missing.
 */
export function fitAdvice(score: number, b: MatchBreakdown | null | undefined): FitAdvice {
  const band = fitBand(score);
  const reframe = (b?.reframe_skills ?? []).slice(0, 4);
  const mustGaps = b?.missing_must_haves ?? [];
  const focus = (mustGaps.length ? mustGaps : band === "strong" ? [] : (b?.missing_nice ?? [])).slice(0, 3);
  const reframeOnly = reframe.length > 0 && mustGaps.length === 0;

  const skillsListed = (b?.matched_skills.length ?? 0) + mustGaps.length + (b?.missing_nice.length ?? 0) > 0;
  let summary: string;
  if (!skillsListed) summary = "This posting doesn't list specific skills, so the match rests on the role, your level, the location and the pay. Read the description for what they want.";
  else if (reframeOnly) summary = `Your experience already shows ${list(reframe)}; your skills list just doesn't name ${reframe.length > 1 ? "them" : "it"}. Raasta names ${reframe.length > 1 ? "them" : "it"} in the tailored resume for this job, so you don't have to change anything.`;
  else if (focus.length && reframe.length) summary = `Raasta brings forward your ${list(reframe)} work in the tailored resume. To fit this job best, focus on ${list(focus)}.`;
  else if (focus.length) summary = `To fit this job best, focus on ${list(focus)}${mustGaps.length ? ", which it asks for" : ""}.`;
  else if (band === "strong" || band === "good") summary = "Your vault covers the skills this job asks for.";
  else summary = `Your skills cover what this job lists; ${weakestPart(b)} pulls the score down.`;
  return { band, reframe, focus, summary, reframeOnly };
}

/** The part that lost the most points (other than skills), in words: "the experience level", "the location". */
function weakestPart(b: MatchBreakdown | null | undefined): string {
  const words: Record<string, string> = { semantic: "how closely your background matches the role", experience: "the experience level", location: "the location", salary: "the pay", recency: "how old the posting is" };
  const lost = (b?.components ?? []).filter((c) => c.key in words).map((c) => ({ key: c.key, lost: Math.round(c.weight * 100) - c.points }));
  lost.sort((x, y) => y.lost - x.lost);
  return lost[0] && lost[0].lost > 0 ? words[lost[0].key] : "the rest of the match";
}
