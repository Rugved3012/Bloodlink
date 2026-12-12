// BloodLink core logic: pure functions, no DOM. Used by the page (app.js) and by the tests.

export const GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
export const RARE = ["O-", "AB-", "A-", "B-"];
export const CATS = ["rbc", "plasma", "platelets"];
export const FRESH_H = 168; // stock older than 7 days is not counted towards shortages

// ---------- time ----------
export function ageHours(updated, now) {
  return (new Date(now) - new Date(updated)) / 3.6e6;
}
export function freshness(bank, now) {
  if (bank.live) return "live";
  const h = ageHours(bank.updated, now);
  if (h <= 24) return "fresh";
  if (h <= 72) return "recent";
  if (h <= FRESH_H) return "old";
  return "stale";
}
export const isCounted = (b, now) => ageHours(b.updated, now) <= FRESH_H;

// ---------- stock ----------
export function units(bank, cat, group) {
  const s = bank.stock[cat] || {};
  return group ? s[group] || 0 : GROUPS.reduce((a, g) => a + (s[g] || 0), 0);
}

/** Total units per group in a set of districts, counting only banks updated in the last 7 days. */
export function districtStock(banks, codes, cat, now) {
  const set = new Set(codes);
  const out = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  let reporting = 0, total = 0;
  for (const b of banks) {
    if (!set.has(b.district)) continue;
    total++;
    if (!isCounted(b, now)) continue;
    reporting++;
    for (const g of GROUPS) out[g] += b.stock[cat]?.[g] || 0;
  }
  return { units: out, reporting, total };
}

/**
 * Shortage level for a district.
 *  one group : 0 units critical · 1–9 low · 10–29 moderate · 30+ sufficient
 *  all groups: count the groups with zero units · 0 sufficient · 1–2 moderate · 3–4 low · 5+ critical
 *  no bank updated in 7 days: "nodata"
 */
export function severity(ds, group) {
  if (!ds.reporting) return "nodata";
  if (group) {
    const u = ds.units[group];
    return u === 0 ? "critical" : u < 10 ? "low" : u < 30 ? "moderate" : "ok";
  }
  const zero = GROUPS.filter((g) => ds.units[g] === 0).length;
  return zero === 0 ? "ok" : zero <= 2 ? "moderate" : zero <= 4 ? "low" : "critical";
}

// ---------- geography ----------
export function haversine([lon1, lat1], [lon2, lat2]) {
  const R = 6371, r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** District codes whose outline contains the point, else the nearest outline centre. */
export function locate(map, lonlat) {
  for (const s of map.shapes) if (s.rings.some((r) => inRing(lonlat, r))) return { codes: s.codes, inside: true };
  let best = null, bd = Infinity;
  for (const s of map.shapes) { const d = haversine(lonlat, s.c); if (d < bd) { bd = d; best = s; } }
  return { codes: best.codes, inside: false, km: bd };
}
export function centreOf(map, code) {
  return map.shapes.find((s) => s.codes.includes(code)).c;
}

/**
 * Banks with stock of `group` (or any group), closest districts first.
 * Distance is between district centres: e-RaktKosh does not publish bank coordinates.
 * With no `from`, banks across the state are ranked by freshness, then stock.
 */
export function findBanks({ banks, map, now }, { group, cat = "rbc", from = null, limit = 30 }) {
  const homeCodes = new Set(from ? (from.code ? [from.code] : from.codes || []) : []);
  const here = from && (from.lonlat || centreOf(map, from.code || from.codes[0]));
  const rows = [];
  for (const b of banks) {
    const u = units(b, cat, group);
    if (u <= 0) continue;
    const km = !from ? null : homeCodes.has(b.district) ? 0 : haversine(here, centreOf(map, b.district));
    rows.push({ bank: b, units: u, km, fresh: freshness(b, now) });
  }
  const rank = { live: 0, fresh: 0, recent: 1, old: 2, stale: 3 };
  // Within ~15 km (same or touching district centre) fresher stock wins over a few km.
  const band = (km) => (km == null ? 0 : Math.round(km / 15));
  rows.sort((a, b) => band(a.km) - band(b.km) || rank[a.fresh] - rank[b.fresh] || b.units - a.units);
  return rows.slice(0, limit);
}

// ---------- reporting audit ----------
export function audit(banks, now) {
  const buckets = { live: 0, fresh: 0, recent: 0, old: 0, stale: 0 };
  for (const b of banks) buckets[freshness(b, now)]++;
  const quiet = banks.filter((b) => freshness(b, now) === "stale")
    .sort((a, b) => new Date(a.updated) - new Date(b.updated));
  return { buckets, quiet, total: banks.length };
}

// ---------- language ----------
export function districtName(d, lang) {
  return d[lang] || d.en;
}

const NORM = (s) => s.toLowerCase().replace(/[−–—]/g, "-").replace(/\s+/g, " ").trim();
const DEV_GROUP = { "ए": "A", "बी": "B", "ओ": "O", "एबी": "AB", "ऐबी": "AB" };
const POS = "(?:\\+|\\+ ?ve|positive|pos|पॉझिटिव्ह|पॉजिटिव्ह|पॉजिटिव|पोझिटिव्ह|पॉज़िटिव|प्लस)";
const NEG = "(?:-|- ?ve|negative|neg|निगेटिव्ह|निगेटिव|नेगेटिव्ह|नेगेटिव|माइनस|मायनस)";

/** Find a blood group in free text: "O-", "o negative", "बी पॉझिटिव्ह", "AB +ve". */
export function parseGroup(text) {
  const t = NORM(text);
  const latin = new RegExp(`(?:^|[^a-z])(ab|a|b|o)\\s*(${POS}|${NEG})(?=$|[^a-z])`, "i").exec(t);
  if (latin) return latin[1].toUpperCase() + (new RegExp(`^${NEG}$`).test(latin[2]) ? "-" : "+");
  const dev = new RegExp(`(एबी|ऐबी|ए|बी|ओ)\\s*(${POS}|${NEG})`).exec(t);
  if (dev) return DEV_GROUP[dev[1]] + (new RegExp(`^${NEG}$`).test(dev[2]) ? "-" : "+");
  return null;
}

// Devanagari spellings mix long and short vowels (नागपूर, नागपुर, नागपुरात), so names are compared without that difference.
const VOWELS = (s) => s.replace(/ू/g, "ु").replace(/ी/g, "ि");
// Marathi changes the end of a place name before "in", "at" or "near": पुणे → पुण्यात, सातारा → साताऱ्यात.
function oblique(name) {
  const m = /^(.*[\u0900-\u097F])[ाे]$/.exec(name);
  if (!m) return [];
  const stem = m[1] + "्या";
  return stem.endsWith("र्या") ? [stem, stem.slice(0, -4) + "ऱ्या"] : [stem];
}

/** Find a district in free text using English, Marathi, Hindi names and old names (Aurangabad, Osmanabad…). */
export function parseDistrict(text, districts) {
  const t = VOWELS(NORM(text));
  const names = [];
  for (const d of districts) {
    for (const n of [d.en, d.mr, d.hi, d.portal, ...d.aliases]) {
      const base = NORM(n.replace(/\s*\(.*\)/, ""));
      for (const k of [base, ...oblique(base)].map(VOWELS)) if (k.length >= 3) names.push([k, d]);
    }
  }
  names.sort((a, b) => b[0].length - a[0].length);
  for (const [k, d] of names) {
    const i = t.indexOf(k);
    if (i < 0) continue;
    const before = t[i - 1], after = t[i + k.length];
    const edge = (c) => c === undefined || !/[a-z]/.test(c);
    if (edge(before) && edge(after)) return d;
  }
  return null;
}

const INTENTS = [
  ["donor", /donor|donate|register|रक्तदान|दान|नोंदणी|नोंद|रजिस्टर|पंजीकरण|डोनर/],
  ["updated", /updat|recent|latest|fresh|अपडेट|ताज|नवीन|हाल/],
  ["rare", /rare|दुर्मिळ|दुर्लभ/],
  ["shortage", /shortage|short|scarc|lack|\blow\b|कमतरता|तुटवडा|टंचाई|कमी|किल्लत|कमी है/],
  ["find", /where|find|need|available|near|bank|कुठे|कहाँ|कहां|मिळेल|मिलेगा|हवे|हवा|चाहिए|उपलब्ध|जवळ|पास/],
];

/** Turn a question into {intent, group, district}. */
export function parseQuestion(text, districts) {
  const t = NORM(text);
  const group = parseGroup(t);
  const district = parseDistrict(t, districts);
  let intent = (INTENTS.find(([, re]) => re.test(t)) || [null])[0];
  if (!intent && (group || district)) intent = "find";
  return { intent: intent || "help", group, district };
}
