/**
 * v101 — GSA Per Diem API settings (SUPER ADMIN controlled).
 *
 * Super Admin → Settings → "GSA Per Diem API" card me API key set hoti hai
 * (GSA registration se milti hai — 1,000 requests/hour limit).
 *
 * Storage: localStorage (mock-first app) — har GSA lookup call is key ko
 * `x-gsa-key` header me server route (/api/gsa/rate) ko bhejta hai, jo
 * upstream GSA API ko call karta hai. Key kabhi browser se GSA ko direct
 * nahi jaati — hamesha hamare server route ke through jaati hai.
 *
 * Lookup order (user ke rule ke mutabik — "jo db me ho wo use kro, warna API se"):
 *   1. Static offline cache  (gsa-rates-data.ts — 117 ZIPs, FY2026 verified)
 *   2. Persistent DB cache   (gsa_rate_cache table — API se ek baar aaya ZIP save)
 *   3. GSA public API        (sirf UNIQUE/naya ZIP jo kahin cache me nahi)
 */

export const GSA_KEY_LS = "ats_gsa_api_key";
export const GSA_FY_LS = "ats_gsa_fy";

/** GSA rate limit (docs): 1,000 hits per hour. */
export const GSA_HOURLY_LIMIT = 1000;

/** GSA fiscal year = Oct 1 → Sep 30. Sep 2026 ⇒ FY2026. */
export function currentGsaFy(now: Date = new Date()): number {
  const y = now.getFullYear();
  return now.getMonth() >= 9 ? y + 1 : y; // getMonth(): Oct = 9
}

export function getGsaApiKey(): string {
  if (typeof window === "undefined") return "";
  return (window.localStorage.getItem(GSA_KEY_LS) || "").trim();
}

export function setGsaApiKey(key: string) {
  if (typeof window === "undefined") return;
  const k = key.trim();
  if (k) window.localStorage.setItem(GSA_KEY_LS, k);
  else window.localStorage.removeItem(GSA_KEY_LS);
}

/** FY super admin ne chuni hui (default: current fiscal year). */
export function getGsaFy(): number {
  if (typeof window === "undefined") return currentGsaFy();
  const raw = Number(window.localStorage.getItem(GSA_FY_LS));
  return raw >= 2024 && raw <= 2028 ? raw : currentGsaFy();
}

export function setGsaFy(fy: number) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(GSA_FY_LS, String(fy));
}

/** Headers jo har /api/gsa/* call ke saath jaate hain. */
export function gsaHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const key = getGsaApiKey();
  if (key) h["x-gsa-key"] = key;
  return h;
}
