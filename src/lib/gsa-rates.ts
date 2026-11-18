/**
 * GSA per-diem helpers (frontend display only — the authoritative math
 * lives server-side in backend/app/services/deal_engine.py).
 *
 * GSA stipends always use 7 days per week, never worked days.
 */

export interface GsaRate {
  lodging: number;
  meals: number;
  area: string;
}

const GSA_RATES: Record<string, GsaRate> = {
  "denver, co": { lodging: 110, meals: 68, area: "Denver County, CO" },
  "houston, tx": { lodging: 116, meals: 79, area: "Houston, TX" },
  "dallas, tx": { lodging: 119, meals: 79, area: "Dallas, TX" },
  "phoenix, az": { lodging: 113, meals: 76, area: "Phoenix, AZ" },
  "los angeles, ca": { lodging: 160, meals: 87, area: "Los Angeles, CA" },
  "philadelphia, pa": { lodging: 145, meals: 84, area: "Philadelphia, PA" },
};

const GSA_STANDARD: GsaRate = { lodging: 110, meals: 76, area: "GSA Standard CONUS" };

export const STIPEND_DAYS = 7;

export function getGsaRate(location?: string | null): GsaRate {
  if (!location) return GSA_STANDARD;
  const key = location.trim().toLowerCase();
  if (GSA_RATES[key]) return GSA_RATES[key];
  for (const k of Object.keys(GSA_RATES)) {
    if (key.includes(k) || k.includes(key.split(",")[0])) return GSA_RATES[k];
  }
  return GSA_STANDARD;
}

/** GSA stipends are always × 7 days — never worked days. */
export function weeklyStipend(rate: GsaRate, days: number = STIPEND_DAYS): number {
  void days;
  return Math.round((rate.lodging + rate.meals) * STIPEND_DAYS);
}

/* ---------------- Deal Sheet API types (server-sanitized) ---------------- */

export interface DealCalcResult {
  weekly_bill: number;
  weekly_w2: number;
  weekly_ot: number;
  weekly_lodging: number;
  weekly_meals: number;
  weekly_travel: number;
  weekly_gross_pay: number;
  take_home: number;
  gross_profit: number;
  actual_gm: number;
  target_gm: number | null;
  achieved: boolean;
  errors: string[];
  warnings: string[];
}

export interface DealSheetDefaults {
  job_id: string;
  title: string;
  client: string | null;
  location: string | null;
  state: string | null;
  profession: string | null;
  specialty: string | null;
  employment_type: string | null;
  shift: string | null;
  shift_time: string | null;
  guaranteed_hours: number;
  bill_rate: number;
  weekly_pay?: number | null;
  min_wage: number;
  /** v152 — the org's own minimum W-2 floor (0 = off) + the orientation pay
   *  setup ride the job's deal-sheet defaults. */
  minimum_w2?: number;
  orientation_hours_default?: number;
  /** v153 — the initial editable orientation-hours value (defaults to
   *  orientation_hours_default). */
  initial_orientation_hours?: number;
  orientation_pay_mode?: "w2" | "custom";
  orientation_pay_rate?: number | null;
  overtime_rule?: "weekly_40" | "ca_daily_8";
  gsa_lodging_max: number;
  gsa_meals_max: number;
  gsa_area: string;
  ot_multiplier: number;
  target_gm: number | null;
  recommended_w2: number;
  recommended_result: DealCalcResult;
  initial_w2: number;
  initial_ot_hours: number;
  initial_ot_rate: number;
  initial_lodging: number;
  initial_meals: number;
}
