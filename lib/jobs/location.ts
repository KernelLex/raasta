/**
 * Turns messy job location strings ("Bangalore, KA, India", "Remote - India", "Hybrid (Gurgaon)",
 * "Remote, APAC") into { country, city, remote }. Country is ISO-3166 alpha-2. Global-ready:
 * India is just the best-covered country.
 */
export type RemoteType = "onsite" | "hybrid" | "remote" | "unknown";
export type ParsedLocation = { country: string | null; city: string | null; remote: RemoteType };

const CITY_ALIASES: Record<string, { city: string; country: string }> = {};
const addCity = (country: string, city: string, ...aliases: string[]) => {
  for (const a of [city, ...aliases]) CITY_ALIASES[a.toLowerCase()] = { city, country };
};
// India
addCity("IN", "Bengaluru", "bangalore", "bengaluru urban", "blr");
addCity("IN", "Mumbai", "bombay", "navi mumbai", "thane");
addCity("IN", "Delhi", "new delhi", "delhi ncr", "ncr");
addCity("IN", "Gurugram", "gurgaon");
addCity("IN", "Noida", "greater noida");
addCity("IN", "Hyderabad", "secunderabad");
addCity("IN", "Chennai", "madras");
addCity("IN", "Pune");
addCity("IN", "Kolkata", "calcutta");
addCity("IN", "Ahmedabad", "gandhinagar");
addCity("IN", "Kochi", "cochin", "ernakulam");
addCity("IN", "Thiruvananthapuram", "trivandrum");
addCity("IN", "Jaipur");
addCity("IN", "Chandigarh", "mohali");
addCity("IN", "Indore");
addCity("IN", "Coimbatore");
addCity("IN", "Mysuru", "mysore");
addCity("IN", "Bhubaneswar");
addCity("IN", "Nagpur");
addCity("IN", "Visakhapatnam", "vizag");
addCity("IN", "Mangaluru", "mangalore");
addCity("IN", "Vadodara", "baroda");
addCity("IN", "Lucknow");
// A few frequent global ones (so "London" isn't mistaken for unknown)
addCity("US", "San Francisco", "sf", "bay area");
addCity("US", "New York", "nyc", "new york city");
addCity("US", "Seattle");
addCity("US", "Austin");
addCity("US", "Boston");
addCity("GB", "London");
addCity("SG", "Singapore");
addCity("AE", "Dubai");
addCity("CA", "Toronto");
addCity("CA", "Vancouver");
addCity("DE", "Berlin");
addCity("DE", "Munich");
addCity("NL", "Amsterdam");
addCity("IE", "Dublin");
addCity("AU", "Sydney");

const COUNTRY_NAMES: Record<string, string> = {
  india: "IN", in: "IN", ind: "IN", bharat: "IN",
  "united states": "US", usa: "US", "u.s.": "US", us: "US", america: "US",
  "united kingdom": "GB", uk: "GB", england: "GB", "great britain": "GB",
  singapore: "SG", "united arab emirates": "AE", uae: "AE",
  canada: "CA", australia: "AU", germany: "DE", deutschland: "DE",
  netherlands: "NL", ireland: "IE", france: "FR", spain: "ES", poland: "PL", japan: "JP",
  brazil: "BR", mexico: "MX", philippines: "PH", indonesia: "ID", vietnam: "VN", israel: "IL",
};
const INDIAN_STATES = /\b(karnataka|maharashtra|telangana|tamil nadu|haryana|uttar pradesh|west bengal|gujarat|kerala|rajasthan|punjab|madhya pradesh|odisha|andhra pradesh)\b/i;
/** Region words that mean "remote, open to people in India" too. */
const INDIA_FRIENDLY_REGIONS = /\b(india|apac|asia|asia[- ]pacific|south asia|worldwide|anywhere|global)\b/i;
/** Regions that exclude India when a remote job names them (in its location or its title). */
const OTHER_REGIONS = /\b(mena|emea|europe|eu|uk|dach|nordics|latam|americas|north america|us|usa|canada|anz|australia|japan|korea|africa|middle east)\b/i;

const words = (s: string) => s.toLowerCase().replace(/[()[\]|/•·]/g, ",").split(/[,;\-–]+/).map((x) => x.trim()).filter(Boolean);

export function parseLocation(raw: string | null | undefined, opts: { isRemote?: boolean; workplace?: string | null } = {}): ParsedLocation {
  const text = (raw ?? "").trim();
  const lower = text.toLowerCase();

  let remote: RemoteType = "unknown";
  const wp = (opts.workplace ?? "").toLowerCase();
  if (opts.isRemote || wp === "remote" || /\bremote\b|work from home|\bwfh\b/.test(lower)) remote = "remote";
  else if (wp === "hybrid" || /\bhybrid\b/.test(lower)) remote = "hybrid";
  else if (wp === "onsite" || wp === "on-site" || /\bon[- ]?site\b|\boffice\b/.test(lower)) remote = "onsite";

  let city: string | null = null;
  let country: string | null = null;
  for (const part of words(text)) {
    const c = CITY_ALIASES[part];
    if (c && !city) {
      city = c.city;
      country ??= c.country;
    }
    const k = COUNTRY_NAMES[part];
    if (k && !country) country = k;
  }
  if (!city) {
    // City names inside longer phrases ("Bengaluru Office", "Greater Bangalore Area").
    for (const [alias, c] of Object.entries(CITY_ALIASES)) {
      if (alias.length > 3 && new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower)) {
        city = c.city;
        country ??= c.country;
        break;
      }
    }
  }
  if (!country && INDIAN_STATES.test(lower)) country = "IN";
  if (!country) {
    for (const [name, code] of Object.entries(COUNTRY_NAMES)) {
      if (name.length > 3 && lower.includes(name)) {
        country = code;
        break;
      }
    }
  }
  if (remote === "unknown" && city) remote = "onsite";
  return { country, city, remote };
}

/**
 * Should we keep this job for users who want `countries`? Keeps jobs in those countries, plus
 * remote jobs with no country, an India-friendly region, or one of those countries (BUILD.md §9.3).
 */
export function isRelevantLocation(loc: ParsedLocation, raw: string, countries: string[], title = ""): boolean {
  if (loc.country && countries.includes(loc.country)) return true;
  if (loc.remote === "remote") {
    const text = `${raw} ${title}`;
    if (INDIA_FRIENDLY_REGIONS.test(text) && countries.includes("IN")) return true;
    if (!loc.country && !OTHER_REGIONS.test(text)) return true;
  }
  return false;
}
