/**
 * v101 — GSA Per Diem API server layer (cache-first, zero waste of quota).
 *
 * USER KA RULE: "jo zip code already database me ho wo use kro aur nhi h toh
 * wo unique wala api se nikal lo" — isliye lookup order:
 *
 *   L1  Static offline cache   (gsa-rates-data.ts — 117 ZIPs / 114 cities, gsa.gov verified)
 *   L2  Persistent DB cache    (gsa_rate_cache table — API se ek baar aaya ZIP yahan save)
 *   L3  GSA public API         https://api.gsa.gov/travel/perdiem/v2/rates/zip/{zip}/year/{fy}
 *                              → result L2 me save, taaki wo ZIP dobara kabhi quota na khaye
 *
 * Rate limit: GSA = 1,000 requests/hour. Hum 950 pe safety-stop karte hain
 * (sliding 60-min window), status route se super admin usage dekh sakta hai.
 *
 * API key: Super Admin Settings me set hoti hai → client `x-gsa-key` header
 * bhejta hai → ya GSA_API_KEY env var. Key sirf server-side use hoti hai.
 */

import { db } from "@/lib/db";
import { CITY_RATES, GSA_STANDARD_CONUS, GSA_ZIPS } from "@/lib/gsa-rates-data";

/** v172 build fix — the L1 static-cache resolvers. These helpers were lost from
 *  gsa-rates.ts in an earlier refactor while this module still imported them
 *  (broke `next build`). Restored here against the static data module, with the
 *  contract the call-sites below expect. */
export interface GsaStaticHit { lodging: number; meals: number; area: string; matchedOn: string }

export function getGsaRateByZip(zip: string): GsaStaticHit | null {
  const city = GSA_ZIPS[String(zip || "").replace(/\D/g, "").slice(0, 5)];
  if (!city) return null;
  const rate = CITY_RATES[city];
  if (!rate) return null;
  return { lodging: rate.lodging, meals: rate.meals, area: rate.area, matchedOn: "zip" };
}

export function getGsaRateDetailed(locText: string, _fy: number | null = null): GsaStaticHit {
  const key = String(locText || "").trim().toLowerCase();
  const direct = CITY_RATES[key];
  if (direct) return { lodging: direct.lodging, meals: direct.meals, area: direct.area, matchedOn: "city" };
  for (const [k, v] of Object.entries(CITY_RATES)) {
    if (k.includes(key) || key.includes(k.split(",")[0])) {
      return { lodging: v.lodging, meals: v.meals, area: v.area, matchedOn: "city" };
    }
  }
  // state-only match (e.g. "el paso, tx" where the city isn't cached) → the
  // standard CONUS rate matched on the state — same static-cache rule
  const st = key.split(",").pop()?.trim() || "";
  const conus = { lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: GSA_STANDARD_CONUS.area };
  if (/^[a-z]{2}$/.test(st)) return { ...conus, matchedOn: "state" };
  return { ...conus, matchedOn: "none" };
}

export const GSA_API_BASE = "https://api.gsa.gov/travel/perdiem/v2";
export const GSA_SAFE_HOURLY_LIMIT = 950; // docs limit 1000/hr — 50 ki safety margin

/* ---------------- sliding-window rate limiter (per server instance) ---------------- */

const hitTimes: number[] = [];
const WINDOW_MS = 60 * 60 * 1000;

function pruneHits() {
  const now = Date.now();
  while (hitTimes.length && now - hitTimes[0] > WINDOW_MS) hitTimes.shift();
}

export function gsaUsage() {
  pruneHits();
  const resetAt = hitTimes.length ? hitTimes[0] + WINDOW_MS : null;
  return { used: hitTimes.length, limit: GSA_SAFE_HOURLY_LIMIT, window_reset_at: resetAt };
}

function underLimit(): boolean {
  pruneHits();
  return hitTimes.length < GSA_SAFE_HOURLY_LIMIT;
}

/* ---------------- in-flight dedupe (same ZIP parallel calls = 1 upstream hit) ---------------- */

const inFlight = new Map<string, Promise<GsaServerResult>>();

/* ---------------- memory fallback when sqlite is unavailable ---------------- */

const memCache = new Map<string, GsaServerResult>();

function memKey(zip: string, fy: number) {
  return `${zip}:${fy}`;
}

/* ---------------- types ---------------- */

export type GsaSource = "static" | "db" | "api" | "api_standard" | "fallback";

export interface GsaServerResult {
  ok: true;
  zip: string | null;
  fy: number;
  lodging: number;
  meals: number;
  area: string;
  matchedOn: "zip" | "city" | "state" | "standard";
  source: GsaSource;
  /** true jab L1/L2 cache se aaya (quota bilkul nahi laga) */
  cached: boolean;
  peakMonth: string | null;
  county: string | null;
  city: string | null;
  state: string | null;
  fetched_at: string | null;
}

export interface GsaServerError {
  ok: false;
  error: "no_api_key" | "rate_limited" | "invalid_zip" | "gsa_auth_failed" | "gsa_rate_limited" | "gsa_error" | "upstream_unreachable";
  message: string;
  /** GSA error ya rate-limit hone par static fallback rate (UI kabhi toota hua na dikhe) */
  fallback?: { lodging: number; meals: number; area: string };
  used?: number;
  reset_at?: number | null;
}

export interface ResolveArgs {
  zip?: string | null;
  location?: string | null;
  fy?: number | null;
  apiKey?: string | null;
}

/* ---------------- upstream GSA call ---------------- */

interface GsaMonthRow {
  value?: number | string;
  meals?: number | string;
  short?: string;
  county?: string;
  city?: string;
  state?: string;
  year?: number;
}

async function callGsaApi(zip: string, fy: number, apiKey: string): Promise<{ kind: "ok"; rows: GsaMonthRow[] } | { kind: "empty" } | { kind: "error"; error: GsaServerError["error"]; message: string }> {
  const url = `${GSA_API_BASE}/rates/zip/${zip}/year/${fy}`;
  let resp: Response;
  try {
    resp = await fetch(url, {
      headers: { "x-api-key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    return { kind: "error", error: "upstream_unreachable", message: "GSA API tak request nahi pahunchi (network/timeout)." };
  }

  if (resp.status === 403) {
    return { kind: "error", error: "gsa_auth_failed", message: "GSA ne request reject ki (403) — API key galat/expired hai." };
  }
  if (resp.status === 429) {
    return { kind: "error", error: "gsa_rate_limited", message: "GSA hourly quota (1000/hr) khatam ho gaya — agle window me try karo." };
  }
  if (!resp.ok) {
    return { kind: "error", error: "gsa_error", message: `GSA API error (HTTP ${resp.status}).` };
  }

  let data: unknown;
  try {
    data = await resp.json();
  } catch {
    return { kind: "error", error: "gsa_error", message: "GSA API ka response JSON nahi hai." };
  }

  if (Array.isArray(data)) {
    // Endpoint-3 docs: 12 monthly rows (value = lodging for that month).
    // Empty array = ZIP kisi NSA me nahi → Standard CONUS lagta hai.
    return (data as GsaMonthRow[]).length ? { kind: "ok", rows: data as GsaMonthRow[] } : { kind: "empty" };
  }
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    // kuch responses single object ya { error } bhejte hain
    if (obj.error) return { kind: "error", error: "gsa_error", message: String(obj.error) };
    if ("value" in obj || "meals" in obj) return { kind: "ok", rows: [obj as GsaMonthRow] };
  }
  return { kind: "empty" };
}

/* ---------------- DB cache helpers (sqlite-safe) ---------------- */

async function dbGet(zip: string, fy: number): Promise<GsaServerResult | null> {
  try {
    const row = await db.gsaRateCache.findUnique({ where: { zip_fy: { zip, fy } } });
    if (!row) return null;
    return {
      ok: true, zip, fy,
      lodging: row.lodging, meals: row.meals, area: row.area,
      matchedOn: "zip",
      source: row.source === "api" ? "db" : "api_standard",
      cached: true,
      peakMonth: row.peakMonth, county: row.county, city: row.city, state: row.state,
      fetched_at: row.fetchedAt.toISOString(),
    };
  } catch {
    return memCache.get(memKey(zip, fy)) || null;
  }
}

async function dbPut(r: GsaServerResult): Promise<void> {
  memCache.set(memKey(r.zip || "", r.fy), r);
  if (!r.zip) return;
  try {
    await db.gsaRateCache.upsert({
      where: { zip_fy: { zip: r.zip, fy: r.fy } },
      create: {
        zip: r.zip, fy: r.fy, lodging: Math.round(r.lodging), meals: Math.round(r.meals),
        area: r.area, source: r.source === "api" ? "api" : "api_standard",
        peakMonth: r.peakMonth, county: r.county, city: r.city, state: r.state,
      },
      update: {
        lodging: Math.round(r.lodging), meals: Math.round(r.meals), area: r.area,
        source: r.source === "api" ? "api" : "api_standard",
        peakMonth: r.peakMonth, county: r.county, city: r.city, state: r.state,
      },
    });
  } catch {
    // sqlite unavailable — memory cache hi kaafi hai
  }
}

/* ---------------- MAIN: cache-first resolver ---------------- */

export async function resolveGsaRateServer(args: ResolveArgs): Promise<GsaServerResult | GsaServerError> {
  const fy = args.fy && args.fy >= 2024 && args.fy <= 2028 ? args.fy : 2026;
  const rawZip = (args.zip || "").replace(/\D/g, "");
  const embeddedZip = (args.location || "").match(/\b(\d{5})\b/);
  const zip = (rawZip || (embeddedZip ? embeddedZip[1] : "")).slice(0, 5);

  // L1a — static offline cache (ZIP index → city rates)
  if (zip) {
    const st = getGsaRateByZip(zip);
    if (st) return { ok: true, zip, fy, lodging: st.lodging, meals: st.meals, area: st.area, matchedOn: "zip", source: "static", cached: true, peakMonth: null, county: null, city: null, state: null, fetched_at: null };
  }

  // L1b — static city/state match from the location string (still OUR cache — no quota)
  const locText = (args.location || "").trim();
  if (locText) {
    const st = getGsaRateDetailed(locText, null);
    if (st.matchedOn === "city" || st.matchedOn === "state") {
      return { ok: true, zip: zip || null, fy, lodging: st.lodging, meals: st.meals, area: st.area, matchedOn: st.matchedOn, source: "static", cached: true, peakMonth: null, county: null, city: null, state: null, fetched_at: null };
    }
  }

  // ZIP hi nahi hai to API jaane ka koi matlab nahi — static fallback (standard CONUS)
  if (!zip) {
    return { ok: true, zip: null, fy, lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: GSA_STANDARD_CONUS.area, matchedOn: "standard", source: "static", cached: true, peakMonth: null, county: null, city: null, state: null, fetched_at: null };
  }

  // L2 — persistent DB cache (API se ek baar aaya ZIP)
  const cached = await dbGet(zip, fy);
  if (cached) return cached;

  // L3 — GSA public API (sirf UNIQUE/naya ZIP)
  const apiKey = (args.apiKey || process.env.GSA_API_KEY || "").trim();
  if (!apiKey) {
    return {
      ok: false, error: "no_api_key",
      message: "GSA API key set nahi hai — Super Admin → Settings me key add karo (ya static cache / Standard CONUS use hota hai).",
      fallback: { lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: GSA_STANDARD_CONUS.area },
    };
  }
  if (!underLimit()) {
    const u = gsaUsage();
    return { ok: false, error: "rate_limited", message: `Hamari safety limit (${GSA_SAFE_HOURLY_LIMIT}/hr) hit ho gayi — window reset ${u.window_reset_at ? new Date(u.window_reset_at).toLocaleTimeString() : "soon"} par hoga.`, used: u.used, reset_at: u.window_reset_at, fallback: { lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: GSA_STANDARD_CONUS.area } };
  }

  // dedupe — same ZIP+fy ke parallel requests ek hi upstream call karein
  const key = memKey(zip, fy);
  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<GsaServerResult | GsaServerError> => {
    hitTimes.push(Date.now());
    const res = await callGsaApi(zip, fy, apiKey);

    if (res.kind === "error") {
      return { ok: false, error: res.error, message: res.message, fallback: { lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: GSA_STANDARD_CONUS.area } };
    }

    if (res.kind === "empty") {
      // GSA ne NSA rate nahi diya → ZIP Standard CONUS me aata hai. Cache kar do
      // (warna har baar isi ZIP pe quota jalega).
      const std: GsaServerResult = { ok: true, zip, fy, lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals, area: `${GSA_STANDARD_CONUS.area} (ZIP ${zip} — non-NSA)`, matchedOn: "standard", source: "api_standard", cached: false, peakMonth: null, county: null, city: null, state: null, fetched_at: new Date().toISOString() };
      await dbPut(std);
      return std;
    }

    // Peak monthly lodging (travel staffing stipend cap me peak hi use hota hai) + M&IE tier
    const rows = res.rows;
    let peak = rows[0], peakVal = -1;
    for (const r of rows) {
      const v = Number(r.value) || 0;
      if (v > peakVal) { peakVal = v; peak = r; }
    }
    const meals = Math.max(...rows.map((r) => Number(r.meals) || 0));
    const areaFromCounty = peak.county ? `${peak.county}, ${peak.state || ""}`.trim() : "";
    const area = (areaFromCounty || `${peak.city || "GSA locality"}, ${peak.state || ""}`).trim();

    const out: GsaServerResult = {
      ok: true, zip, fy,
      lodging: peakVal, meals,
      area: area || GSA_STANDARD_CONUS.area,
      matchedOn: "zip", source: "api", cached: false,
      peakMonth: peak.short || null,
      county: peak.county || null, city: peak.city || null, state: peak.state || null,
      fetched_at: new Date().toISOString(),
    };
    await dbPut(out);
    return out;
  })();

  inFlight.set(key, task as Promise<GsaServerResult>);
  try {
    return await task;
  } finally {
    inFlight.delete(key);
  }
}

/* ---------------- status (Super Admin dashboard ke liye) ---------------- */

export function gsaStaticStats() {
  const cities = Object.keys(CITY_RATES);
  const real = cities.filter((k) => !CITY_RATES[k].area.includes("Standard CONUS"));
  return {
    static_zips: Object.keys(GSA_ZIPS).length,
    static_cities_total: cities.length,
    static_cities_priced: real.length,
    static_cities_standard: cities.length - real.length,
  };
}

export async function gsaDbStats() {
  try {
    return { db_rows: await db.gsaRateCache.count() };
  } catch {
    return { db_rows: memCache.size };
  }
}
