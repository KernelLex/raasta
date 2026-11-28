/**
 * Query planner (BUILD.md §9.3 step 1): distinct (title, country, city|remote) triples across users'
 * preferences, most-wanted first, spread over the aggregator APIs within their daily caps.
 */
export type PlannerPrefs = { target_titles: string[]; countries: string[]; cities: string[]; remote_pref: string[] };
export type Query = { title: string; country: string; city: string | null; remote: boolean; users: number };

export function planQueries(prefs: PlannerPrefs[], maxQueries: number): Query[] {
  const counts = new Map<string, Query>();
  for (const p of prefs) {
    const seen = new Set<string>();
    for (const title of p.target_titles.slice(0, 3)) {
      for (const country of p.countries.slice(0, 2)) {
        const places: { city: string | null; remote: boolean }[] = [
          ...p.cities.slice(0, 2).map((city) => ({ city, remote: false })),
          ...(p.remote_pref.includes("remote") ? [{ city: null, remote: true }] : []),
        ];
        if (places.length === 0) places.push({ city: null, remote: false });
        for (const place of places) {
          const k = `${title.toLowerCase().trim()}|${country}|${place.city?.toLowerCase() ?? ""}|${place.remote}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const q = counts.get(k) ?? { title: title.trim(), country, city: place.city, remote: place.remote, users: 0 };
          q.users += 1;
          counts.set(k, q);
        }
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.users - a.users || a.title.localeCompare(b.title)).slice(0, maxQueries);
}

/** How many more calls a source may make today. */
export function remainingCalls(cap: number, usedToday: number) {
  return Math.max(0, cap - usedToday);
}
