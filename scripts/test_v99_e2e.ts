/** E2E: simulate the browser import flow against mock-db (bun + tiny window shim). */
const store = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
(globalThis as any).localStorage = (globalThis as any).window.localStorage;

async function main() {
  const { mockApi, IS_MOCK } = await import("../src/lib/mock-db");
  console.log("IS_MOCK:", IS_MOCK);

  // 1) jobs list starts EMPTY ("saari job hta de")
  const before = mockApi.jobs.list({ page: 1, page_size: 20 });
  console.log(`jobs before import: ${before.total} (expect 0)`);

  // 2) import 2 rows exactly like buildPayload would send
  const rows = [
    { title: "RN ICU", client_id: "HMW-7701", client: "HWL", clients: ["HWL"], facility: "Houston Methodist", profession: "RN", specialty: "ICU", city: "Houston", location: "Houston", state: "TX", zipcode: "77002", country: "United States", shift_time: "Night 3x12", employment_type: "travel", bill_rate: 84, guaranteed_hours: 36, job_posted: "2026-09-26", hot_job: true, holiday_rate: 168, overtime_rate: 126, callback_rate: 90, oncall_rate: null, status: "open", added_by: "Sarim (VMS manager)" },
    { title: "PTA OP", client_id: "OSV-2210", client: "OSM", clients: ["OSM"], facility: "Valley Rehab", profession: "Allied", specialty: "PTA", city: "Fresno", location: "Fresno", state: "CA", zipcode: "93701", country: "United States", shift_time: "Day 5x8", employment_type: "travel", bill_rate: 58, guaranteed_hours: 40, job_posted: "2026-09-25", hot_job: false, holiday_rate: null, overtime_rate: null, callback_rate: null, oncall_rate: null, status: "open", added_by: "Sarim (VMS manager)" },
  ];
  for (const r of rows) {
    const created = mockApi.jobs.create(r);
    console.log(`created: id=${created.id.slice(0, 8)}… internal_job_id=${created.internal_job_id} client_id=${created.client_id} hot=${created.hot_job} posted=${created.job_posted} added_by=${created.added_by} GSA=${created.gsa_lodging_daily}/${created.gsa_meals_daily} weekly=${created.weekly_pay}`);
  }

  // 3) list now sorts by job_posted DESC, shows unified ID
  const after = mockApi.jobs.list({ page: 1, page_size: 20 });
  console.log(`jobs after import: ${after.total}`);
  for (const j of after.items as any[]) {
    console.log(`  ${j.client_id} | ${j.title} | posted=${j.job_posted} | hot=${j.hot_job} | weekly=${j.weekly_pay} | OTcol=${j.overtime_rate} Hol=${j.holiday_rate} CB=${j.callback_rate}`);
  }

  // 4) deal sheet: imported rates surface + prefill
  const firstJob = after.items[0] as any;
  const ds = mockApi.jobs.dealSheet(firstJob.id);
  console.log(`deal sheet: initial_ot_rate=${ds.initial_ot_rate} (sheet=126) imported_ot=${ds.imported_ot_rate} holiday=${ds.imported_holiday_rate} callback=${ds.imported_callback_rate} gsa_area="${ds.gsa_area}" client_job_id=${ds.client_job_id}`);

  // 5) deal sheet calculate still works
  const calc = mockApi.jobs.dealSheetCalculate(firstJob.id, { w2_hourly: 40, ot_rate: 60, ot_hours: 0, lodging_day: 128, meals_day: 80, on_call: 100, call_back: 90, additional_bonus: 0 });
  console.log(`calc: gross=${calc.weekly_gross_pay} gp=${calc.gross_profit} gm=${calc.actual_gm}`);

  // 6) deal sheet fallback for a CLEARED fixture job (pipeline tile still opens)
  try {
    const snap = mockApi.jobs.dealSheet("job-9");
    console.log(`fallback dealSheet(job-9): title="${snap.title}" bill=${snap.bill_rate} w2=${snap.initial_w2} — OK`);
  } catch (e: any) {
    console.log(`fallback dealSheet(job-9) FAILED: ${e?.detail || e}`);
  }

  // 7) duplicate client_id allowed? (import same sheet twice — user may re-import)
  const dupe = mockApi.jobs.create(rows[0]);
  console.log(`re-import same Job ID → new record client_id=${dupe.client_id} (records differ: ${dupe.id !== (after.items[0] as any).id})`);

  console.log("\nALL E2E CHECKS DONE");
}
main().catch((e) => { console.error("E2E FAILED:", e); process.exit(1); });
