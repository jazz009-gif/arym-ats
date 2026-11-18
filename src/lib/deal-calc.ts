/**
 * v145 — DEAL SHEET CALCULATOR MATH (single source of truth)
 *
 * The org's deal-sheet spreadsheet rebuilt as pure functions, shared by the
 * Deal Sheets tab calculator UI (admin-views.tsx) and the tests. Nothing here
 * touches a submission or the DB — this is the what-if layer.
 *
 * Formulas (verified against the org's spreadsheet):
 *   weekly stipend      = (housing/day + meals/day) × 7        → tax-free
 *   weekly W-2 pay      = pay rate × guaranteed hours
 *   weekly gross comp   = weekly W-2 + weekly stipend
 *   OT rate             = pay rate × OT multiplier
 *   training cost       = training hours × pay rate  (training hours sit
 *                         OUTSIDE the guaranteed hours — paid, never billed)
 *   gross billings      = bill rate × guaranteed hours × weeks
 *   project revenue     = gross billings − MSP fee (bill × hrs × wks × (1 − MSP%))
 *   burden amount       = (W-2 wages + training cost) × burden %
 *                         (stipends are reimbursements, not wages — no burden)
 *   company total cost  = wages + training + burden + stipends
 *   ATS cost            = one-time, or per-week × weeks
 *   fixed costs         = background check + credentialing + drug screen
 *                         (one-time per deal, fed by the admin — v147)
 *   gross profit        = project revenue − total cost (ATS + fixed)
 *   GP / hr             = gross profit ÷ (guaranteed hours × weeks)
 *   GM %                = gross profit ÷ project revenue × 100
 *
 * v148 — PROFITABILITY REDESIGN (all ADDITIVE — every pre-v148 caller and
 * test keeps its exact numbers when the new inputs stay at their defaults):
 *
 *   effective bill rate = bill rate × (1 − MSP%)          (MSP fee/hr = bill × MSP%)
 *   OT bill rate        = bill rate × OT BILL multiplier  (separate from the
 *                         pay-side multiplier — the client does not
 *                         necessarily bill OT at the worker's OT multiplier)
 *   weekly stipends     = (housing + M&IE) × working days per week
 *                         (default 7 = the org sheet's ×7; editable per deal)
 *   weekly bonus / reimb = contract total ÷ weeks         (entered once,
 *                         allocated across the contract — never double-counted)
 *   orientation comp    = orientation hours × orientation pay rate
 *                         (defaults to the pay rate; hours outside GH —
 *                         paid, never billed; one-time)
 *   OT wages carry burden (they are W-2 wages); bonus carries burden;
 *   reimbursements / stipends do not.
 *   custom costs        = amount × (1 | weeks | weeks×12/52 | total billable
 *                         hours) by frequency — one_time / per_week /
 *                         per_month / per_hour
 *   loaded worker pay/hr = total worker comp ÷ total billable hours
 *   company costs/hr     = (ATS + fixed + custom) ÷ total billable hours
 *   gross spread/hr      = gross profit ÷ total billable hours  (blended —
 *                         equals effective bill − loaded − company when OT
 *                         bills at the regular rate)
 *   dealSheetVerdict     = the final deal decision: Missing Information →
 *                         Negative Margin → Low Margin (admin threshold) →
 *                         Needs Review (MSP not configured) → Approved / Ready.
 *                         ADVISORY ONLY — nothing auto-approves.
 */

export type DealCostFrequency = "one_time" | "per_week" | "per_month" | "per_hour";

/** v148 — one "Additional Company Costs" line (ATS fee, VATS fee, onboarding,
 *  or any custom admin-entered cost). Amounts are NEVER invented — the admin
 *  feeds every value. */
export interface DealCostItem {
  id: string;
  label: string;
  amount: number;
  frequency: DealCostFrequency;
}

export interface DealCalcInputs {
  msp_pct: number;
  bill_rate: number;
  pay_rate: number;
  ot_multiplier: number;
  guaranteed_hours: number;
  weeks: number;
  training_hours: number;
  housing_day: number;
  meals_day: number;
  burden_pct: number;
  min_gm_pct: number;
  ats_cost: number;
  ats_basis: "one_time" | "per_week";
  /** v147 — the org's FIXED costs, fed once by the admin (Deal Sheets tab,
   *  top panel) and applied one-time to every deal. Defaults 0 so every
   *  pre-v147 caller and test keeps its exact numbers. */
  background_check_cost: number;
  credentialing_cost: number;
  drug_screen_cost: number;
  /** v149 — the org's LEAD fee, fed by the admin beside the fixed trio
   *  (one-time per deal — e.g. the lead-generation cost of sourcing this
   *  deal). Default 0 so every pre-v149 caller and test keeps its numbers. */
  lead_cost: number;
  /** v150 — the org's weekly OVERHEAD (rent, tools, licenses — the agency's
   *  fixed cost of doing business), fed by the admin in the "Deal Sheet
   *  Calculation — Fixed Cost" panel and applied weekly to every deal.
   *  Default 0 so every pre-v150 caller and test keeps its numbers. */
  overhead_weekly: number;
  // ---- v148 — all OPTIONAL: pre-v148 literal inputs still typecheck ----
  /** Overtime is JOB-SPECIFIC — never assumed. Disabled → no OT revenue,
   *  no OT cost, OT rows hidden. */
  ot_eligible?: boolean;
  ot_hours_per_week?: number;
  /** v151 — "weekly_40" (default) | "ca_daily_8": California pays/bills the
   *  first 8 hours of each work day as regular and everything beyond as OT —
   *  the same total hours, re-split on BOTH sides. */
  overtime_rule?: "weekly_40" | "ca_daily_8";
  /** v151 — the job state's minimum wage ($/hr, 0 = none on file): a W-2 pay
   *  below it is a GAP — the sheet shows Incomplete, never a fake margin. */
  state_min_wage?: number;
  /** v152 — the org's own minimum W-2 rate ($/hr, 0 = off) — the pay must
   *  sit above it as well ("state minimum wage or set minimum w2"). */
  minimum_w2?: number;
  /** Bill-side OT multiplier — the client may bill OT differently than the
   *  worker is paid. Editable; never silently copied from the pay side. */
  ot_bill_multiplier?: number;
  /** Working days per week — drives daily→weekly allowance math
   *  (housing, M&IE). Default 7 matches the org sheet. */
  working_days_per_week?: number;
  /** Orientation pay rate when it differs from the W-2 rate; null → pay rate. */
  orientation_pay_rate?: number | null;
  /** One-time contract totals, allocated weekly (÷ weeks) in the breakdown. */
  bonus_total?: number;
  reimbursement_total?: number;
  /** Recurring weekly "other compensation" (care-free: defaults 0). */
  other_comp_weekly?: number;
  /** v148 — Additional Company Costs lines (admin-fed; never invented). */
  costs?: DealCostItem[];
}

/** Defaults mirror the org's worked example (BR $63 / pay $17.90 / 40 hrs / 26 wks). */
export const DEAL_CALC_DEFAULTS: DealCalcInputs = {
  msp_pct: 1,
  bill_rate: 63,
  pay_rate: 17.9,
  ot_multiplier: 1.5,
  guaranteed_hours: 40,
  weeks: 26,
  training_hours: 16,
  housing_day: 110,
  meals_day: 68,
  burden_pct: 23,
  min_gm_pct: 15,
  ats_cost: 0,
  ats_basis: "one_time",
  background_check_cost: 0,
  credentialing_cost: 0,
  drug_screen_cost: 0,
  lead_cost: 0, // v149 — the admin feeds it; the app never invents an amount
  overhead_weekly: 0, // v150 — fed by the admin; nothing is invented here
  // v148 defaults — OT off (never assumed), stipends ×7 days (the org sheet),
  // no bonus / reimbursement / other comp / custom costs.
  ot_eligible: false,
  ot_hours_per_week: 0,
  ot_bill_multiplier: 1.5,
  // v151 — overtime rule: "weekly_40" (default) | "ca_daily_8" (California —
  // the first 8 hours of each work day are regular, beyond that is OT).
  overtime_rule: "weekly_40",
  // v151 — the job state's minimum wage ($/hr, 0 = none on file): the W-2 pay
  // must sit ABOVE it or the sheet refuses to show a margin.
  state_min_wage: 0,
  // v152 — the org's own minimum W-2 rate ($/hr, 0 = off).
  minimum_w2: 0,
  working_days_per_week: 7,
  orientation_pay_rate: null,
  bonus_total: 0,
  reimbursement_total: 0,
  other_comp_weekly: 0,
  costs: [],
};

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "string" ? parseFloat(v) : (v as number);
  return Number.isFinite(n) ? (n as number) : fallback;
};

export interface DealCalcResult {
  // ---- hourly rates ----
  otRate: number; // pay-side OT rate (pay × pay multiplier)
  otBillRate: number; // bill-side OT rate (bill × bill multiplier)
  effectiveBillRate: number; // bill × (1 − MSP%)
  mspPerHour: number; // bill × MSP%
  // ---- weekly ----
  weeklyStipend: number; // (housing + meals) × working days — tax-free
  weeklyW2: number; // pay × guaranteed hours
  weeklyOtPay: number; // OT rate × OT hours (0 when OT not eligible)
  weeklyLodging: number;
  weeklyMeals: number;
  weeklyBonus: number; // contract bonus ÷ weeks
  weeklyReimbursement: number; // contract reimbursement ÷ weeks
  weeklyOtherComp: number;
  weeklyGross: number; // v145 field — W-2 + stipend (legacy display)
  totalWeeklyComp: number; // every weekly worker-comp line summed
  weeklyRevenue: number; // effective regular bill × GH + effective OT bill × OT hrs
  // ---- one-time ----
  orientationCost: number; // orientation hours × orientation pay rate (outside GH)
  trainingCost: number; // v145 name — equals orientationCost (kept for tests)
  // ---- contract totals ----
  grossBillings: number; // regular billings (bill × GH × weeks) — v145 field
  otBillings: number; // OT bill rate × OT hours × weeks (0 when OT off)
  mspFee: number; // MSP on ALL billings (v145 exact when OT off)
  revenue: number; // v145 field — all billings − MSP fee
  wagesTotal: number; // regular W-2 × weeks — v145 field
  otWagesTotal: number; // OT pay × weeks
  stipendTotal: number; // v145 field — lodging + meals only
  bonusTotal: number; // the entered contract bonus
  reimbursementTotal: number;
  otherCompTotal: number;
  burdenAmt: number; // (wages + OT wages + training + bonus) × burden%
  companyCost: number; // v145 field — TOTAL WORKER COMP over the contract
  workerCompTotal: number; // alias of companyCost under its spec name
  costsTotal: number; // custom cost lines over the contract
  atsTotal: number; // v145 field
  fixedCostsTotal: number; // v147 field
  overheadTotal: number; // v150 field — weekly overhead × weeks
  companyCostsTotal: number; // ATS + fixed + overhead + custom — the spec's "Additional Company Costs"
  totalCost: number; // worker comp + company costs — v145 field
  // ---- spread & margin ----
  grossProfit: number; // v145 field — revenue − totalCost
  totalHours: number; // (GH + OT hrs) × weeks
  gpPerHour: number; // gross profit ÷ total billable hours (v145 exact when OT off)
  gmPct: number; // gross profit ÷ revenue × 100 — v145 field
  loadedWorkerPerHour: number; // worker comp ÷ total billable hours
  companyCostPerHour: number; // company costs ÷ total billable hours
  grossSpreadPerHour: number; // gross profit ÷ total billable hours (blended)
  estWeeklyRevenue: number;
  estWeeklyCompCost: number; // worker comp ÷ weeks (one-time orientation amortized)
  estWeeklyCompanyCost: number; // company costs ÷ weeks
  estWeeklySpread: number; // × weeks == gross profit — always ties
  // ---- integrity ----
  gaps: string[]; // missing required inputs, human-readable
  belowMinWage: boolean; // v151 — W-2 pay sits under the state's minimum wage
  belowMinW2: boolean; // v152 — W-2 pay sits under the org's minimum W-2 rate
  complete: boolean; // false → show "Incomplete", never a misleading margin
}

export function dealCalcResult(i: DealCalcInputs): DealCalcResult {
  const mspPct = num(i.msp_pct);
  const bill = num(i.bill_rate);
  const pay = num(i.pay_rate);
  const gh = num(i.guaranteed_hours);
  const weeks = num(i.weeks);
  const housingDay = num(i.housing_day);
  const mealsDay = num(i.meals_day);
  const burdenPct = num(i.burden_pct);
  const workingDays = i.working_days_per_week != null && num(i.working_days_per_week) > 0 ? num(i.working_days_per_week) : 7;
  const orientationRate = i.orientation_pay_rate != null && `${i.orientation_pay_rate}`.trim() !== "" ? num(i.orientation_pay_rate) : pay;
  const bonusTotal = num(i.bonus_total);
  const reimbursementTotal = num(i.reimbursement_total);
  const otherWeekly = num(i.other_comp_weekly);
  const costItems = Array.isArray(i.costs) ? i.costs : [];

  // ---- OT: job-specific, never assumed ----
  const otEligible = !!i.ot_eligible;
  const otHrs = otEligible ? num(i.ot_hours_per_week) : 0;
  const otMult = num(i.ot_multiplier) || 0;
  const otBillMult = i.ot_bill_multiplier != null && num(i.ot_bill_multiplier) > 0 ? num(i.ot_bill_multiplier) : 1.5;
  const otRate = pay * otMult;
  const otBillRate = bill * otBillMult;

  // v151 — OVERTIME RULE. "weekly_40" (default): OT is whatever the sheet
  // says. "ca_daily_8" (CALIFORNIA — "8hr tak regular uske baad OT"): the
  // first 8 hours of each WORK day are regular and everything beyond is OT —
  // the split moves on BOTH sides (worker pay AND the client bill). The total
  // hours never change; only how they divide. Default keeps every earlier
  // number EXACT.
  const caDaily = i.overtime_rule === "ca_daily_8";
  const caDays = i.working_days_per_week != null && num(i.working_days_per_week) > 0 ? num(i.working_days_per_week) : 5;
  const caCap = 8 * caDays;
  const caTotal = gh + otHrs;
  const effRegHrs = caDaily && otEligible ? Math.min(caTotal, caCap) : gh;
  const effOtHrs = caDaily && otEligible ? Math.max(0, caTotal - caCap) : otHrs;

  // ---- hourly bill economics ----
  const effectiveBillRate = bill * (1 - mspPct / 100);
  const mspPerHour = bill * (mspPct / 100);
  const effectiveOtBill = otBillRate * (1 - mspPct / 100);

  // ---- weekly worker compensation (the CA rule re-splits the same hours) ----
  const weeklyW2 = pay * effRegHrs;
  const weeklyOtPay = otRate * effOtHrs;
  const weeklyLodging = housingDay * workingDays;
  const weeklyMeals = mealsDay * workingDays;
  const weeklyStipend = weeklyLodging + weeklyMeals; // v145 exact (days=7)
  const weeklyBonus = weeks > 0 ? bonusTotal / weeks : 0;
  const weeklyReimbursement = weeks > 0 ? reimbursementTotal / weeks : 0;
  const weeklyOtherComp = otherWeekly;
  const weeklyGross = weeklyW2 + weeklyStipend; // v145 field
  const totalWeeklyComp = weeklyW2 + weeklyOtPay + weeklyLodging + weeklyMeals + weeklyBonus + weeklyReimbursement + weeklyOtherComp;

  // ---- weekly revenue (OT bills under its OWN rule; CA re-splits) ----
  const weeklyRevenue = effectiveBillRate * effRegHrs + effectiveOtBill * effOtHrs;

  // ---- one-time ----
  const orientationHours = num(i.training_hours);
  const orientationCost = orientationHours * orientationRate;

  // ---- contract totals ----
  const grossBillings = bill * effRegHrs * weeks; // v145 field (regular only; CA rule re-splits)
  const otBillings = otEligible ? otBillRate * effOtHrs * weeks : 0;
  const mspFee = (grossBillings + otBillings) * (mspPct / 100);
  const revenue = grossBillings + otBillings - mspFee;
  const wagesTotal = weeklyW2 * weeks; // v145 field
  const otWagesTotal = weeklyOtPay * weeks;
  const stipendTotal = weeklyStipend * weeks; // v145 field
  const burdenAmt = (wagesTotal + otWagesTotal + orientationCost + bonusTotal) * (burdenPct / 100);
  const companyCost = wagesTotal + otWagesTotal + orientationCost + burdenAmt + stipendTotal + bonusTotal + reimbursementTotal + otherWeekly * weeks;
  const workerCompTotal = companyCost;

  const atsTotal = i.ats_basis === "per_week" ? num(i.ats_cost) * weeks : num(i.ats_cost);
  const fixedCostsTotal =
    (Number(i.background_check_cost) || 0) +
    (Number(i.credentialing_cost) || 0) +
    (Number(i.drug_screen_cost) || 0) +
    (Number(i.lead_cost) || 0); // v149 — the lead fee rides the same one-time bucket
  // v150 — the org's weekly overhead applies EVERY week of the contract.
  const overheadWeeklyTotal = num(i.overhead_weekly) * weeks;
  // v148 — custom cost lines by frequency. per_month spreads as weeks × 12/52
  // (a month is 4.333… weeks); per_hour spreads over EVERY billable hour.
  const totalHoursPerWeek = gh + otHrs;
  const totalHours = totalHoursPerWeek * weeks;
  const costsTotal = costItems.reduce((sum, c) => {
    if (!c || typeof c !== "object") return sum;
    const amt = num((c as DealCostItem).amount);
    if (amt <= 0) return sum;
    switch ((c as DealCostItem).frequency) {
      case "per_week": return sum + amt * weeks;
      case "per_month": return sum + amt * ((weeks * 12) / 52);
      case "per_hour": return sum + amt * totalHours;
      default: return sum + amt; // one_time
    }
  }, 0);
  const companyCostsTotal = atsTotal + fixedCostsTotal + overheadWeeklyTotal + costsTotal;
  const totalCost = companyCost + companyCostsTotal;

  // ---- spread & margin ----
  const grossProfit = revenue - totalCost;
  const gpPerHour = totalHours > 0 ? grossProfit / totalHours : 0;
  const gmPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;
  const loadedWorkerPerHour = totalHours > 0 ? workerCompTotal / totalHours : 0;
  const companyCostPerHour = totalHours > 0 ? companyCostsTotal / totalHours : 0;
  const grossSpreadPerHour = gpPerHour;
  const estWeeklyRevenue = weeklyRevenue;
  const estWeeklyCompCost = weeks > 0 ? workerCompTotal / weeks : 0;
  const estWeeklyCompanyCost = weeks > 0 ? companyCostsTotal / weeks : 0;
  const estWeeklySpread = estWeeklyRevenue - estWeeklyCompCost - estWeeklyCompanyCost;

  // ---- integrity: missing required inputs are FLAGGED, never faked ----
  const gaps: string[] = [];
  if (bill <= 0) gaps.push("Bill rate");
  if (pay <= 0) gaps.push("W-2 pay rate");
  if (gh <= 0) gaps.push("Guaranteed hours");
  if (weeks <= 0) gaps.push("Contract duration");
  if (otEligible && otHrs <= 0) gaps.push("Overtime hours per week");
  // v151 — "har state ka minimum wage se zyada hona chahiye": the org keeps a
  // per-state wage table (the fixed-cost panel edits it); a pay below the
  // state's wage is a GAP — the sheet shows Incomplete, never a fake margin.
  const belowMinWage = num(i.state_min_wage) > 0 && pay > 0 && pay < num(i.state_min_wage);
  if (belowMinWage) {
    gaps.push(`W-2 pay $${pay.toFixed(2)}/hr is below the state minimum wage $${num(i.state_min_wage).toFixed(2)}/hr`);
  }
  // v152 — "deal sheet me state minimum wage or set minimum w2": the org can
  // ALSO set its own minimum W-2 rate — the same GAP treatment (0 = off).
  const belowMinW2 = num(i.minimum_w2) > 0 && pay > 0 && pay < num(i.minimum_w2);
  if (belowMinW2) {
    gaps.push(`W-2 pay $${pay.toFixed(2)}/hr is below the minimum W-2 $${num(i.minimum_w2).toFixed(2)}/hr set by admin`);
  }

  return {
    otRate,
    otBillRate,
    belowMinWage,
    belowMinW2,
    effectiveBillRate,
    mspPerHour,
    weeklyStipend,
    weeklyW2,
    weeklyOtPay,
    weeklyLodging,
    weeklyMeals,
    weeklyBonus,
    weeklyReimbursement,
    weeklyOtherComp,
    weeklyGross,
    totalWeeklyComp,
    weeklyRevenue,
    orientationCost,
    trainingCost: orientationCost,
    grossBillings,
    otBillings,
    mspFee,
    revenue,
    wagesTotal,
    otWagesTotal,
    stipendTotal,
    bonusTotal,
    reimbursementTotal,
    otherCompTotal: otherWeekly * weeks,
    burdenAmt,
    companyCost,
    workerCompTotal,
    costsTotal,
    atsTotal,
    fixedCostsTotal,
    overheadTotal: overheadWeeklyTotal, // v150
    companyCostsTotal,
    totalCost,
    grossProfit,
    totalHours,
    gpPerHour,
    gmPct,
    loadedWorkerPerHour,
    companyCostPerHour,
    grossSpreadPerHour,
    estWeeklyRevenue,
    estWeeklyCompCost,
    estWeeklyCompanyCost,
    estWeeklySpread,
    gaps,
    complete: gaps.length === 0,
  };
}

// ==================== v148 — FINAL DEAL DECISION ====================

export type DealVerdict = "ready" | "needs_review" | "low_margin" | "negative_margin" | "missing_info";

/**
 * The final deal assessment. ADVISORY ONLY — nothing here approves or
 * rejects anything automatically; the manual approval workflow stays the
 * only path to an approved deal sheet.
 *
 * Priority: missing inputs → negative margin → low margin (below the
 * ADMIN-CONFIGURED threshold for the deal type — no universal number) →
 * MSP not configured on the client (review required, never silently 0) →
 * approved / ready.
 */
export function dealSheetVerdict(
  complete: boolean,
  gmPct: number,
  thresholdPct: number,
  mspConfigured: boolean,
): { verdict: DealVerdict; headline: string } {
  if (!complete) return { verdict: "missing_info", headline: "Missing information — complete the highlighted inputs before deciding" };
  if (gmPct < 0) return { verdict: "negative_margin", headline: "Negative margin — this deal loses money as entered" };
  if (Number.isFinite(thresholdPct) && gmPct < thresholdPct) return { verdict: "low_margin", headline: `Low margin — ${gmPct.toFixed(2)}% is below the ${thresholdPct}% floor set for this deal type` };
  if (!mspConfigured) return { verdict: "needs_review", headline: "MSP fee is not configured on the client record — review required" };
  return { verdict: "ready", headline: "Approved / Ready — margin clears the floor, proceed with this candidate" };
}

export const usd2 = (n: number) =>
  (Number.isFinite(n) ? n : 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
