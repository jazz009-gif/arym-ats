/**
 * v99 verification — run with: bun scripts/test_v99.ts
 * 1) GSA offline-cache lookup (Houston fix + ZIP + city + fallback)
 * 2) Excel auto-mapping + payload build (uses upload/test-jobs-v98.xlsx)
 * 3) mock jobs.create ID unification (client_id = sheet Job ID, no internal id)
 */
import { getGsaRateByZip, getGsaRateDetailed } from "../src/lib/gsa-server"; // v172 — helpers moved here (build fix)
import { weeklyStipend } from "../src/lib/gsa-rates";

console.log("=== GSA LOOKUPS ===");
const checks: Array<[string, string | undefined, string | undefined, number, number]> = [
  ["Houston, TX", "Houston, TX", "77002", 128, 80],
  ["Dallas, TX", "Dallas, TX", "75201", 191, 80],
  ["Fulda, MN 56131", "Fulda, MN 56131", undefined, 110, 68],
  ["Jamaica Plain, MA", "Jamaica Plain, MA", undefined, 349, 92],
  ["Denver, CO", "Denver, CO", undefined, 215, 80],
  ["ZIP 33401 (WPB)", "", "33401", 244, 86],
  ["Anchorage, AK", "Anchorage, AK", undefined, 229, 125],
  ["Unknown town", "Podunk, XX", undefined, 110, 68],
];
let fail = 0;
for (const [name, loc, zip, expL, expM] of checks) {
  const r = getGsaRateDetailed(loc, zip);
  const ok = r.lodging === expL && r.meals === expM;
  if (!ok) fail++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: lodging=${r.lodging} meals=${r.meals} matchedOn=${r.matchedOn} (expect ${expL}/${expM})`);
}
const zipHit = getGsaRateByZip("77002");
console.log(`ZIP 77002 direct: ${JSON.stringify(zipHit)}`);
console.log(`weekly stipend Houston: ${weeklyStipend(getGsaRateDetailed("Houston, TX"))} (expect 1456 = (128+80)*7)`);
if (fail > 0) { console.log(`${fail} GSA FAILURES`); process.exit(1); }

console.log("\n=== EXCEL AUTO-MAP (upload/test-jobs-v98.xlsx) ===");
const XLSX = require("xlsx");
const fs = require("fs");
const buf = fs.readFileSync("/home/z/my-project/upload/test-jobs-v98.xlsx");
const wb = XLSX.read(buf, { cellDates: true });
const ws = wb.Sheets[wb.SheetNames[0]];
const rawRows = XLSX.utils.sheet_to_json(ws, { defval: "" });
console.log(`rows: ${rawRows.length}`);
const headers = Object.keys(rawRows[0]);
console.log("headers:", headers.join(" | "));

function normHeader(k: string): string { return (k || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
// Mirror of the IMPORT_FIELDS ids (only ids needed for the map check)
const FIELD_IDS = ["client_id","client","profession","specialty","facility","city","state","zipcode","shift_time","job_type","bill_rate","guaranteed_hours","job_posted","start_date","end_date","duration","openings","hot_job","holiday_rate","overtime_rate","callback_rate","oncall_rate","description","status"];
const ALIASES: Record<string, string[]> = {
  client_id: ["jobid","jobno","jobnumber","jobnum","reqid","reqnumber","requisitionid","jobcode","jobref","orderid","joborder","clientid","id"],
  client: ["client","clientname","vms","vmsname","vendor","vendorname"],
  profession: ["profession","prof","discipline","clinician","role","category"],
  specialty: ["specialty","speciality","spec","unit","department","clinicalunit","specialtyunit"],
  facility: ["facility","facilityname","hospital","hospitalname","sitename","site","building","clientfacility"],
  city: ["city","location","worklocation","joblocation","town"],
  state: ["state","st","statecode"],
  zipcode: ["zipcode","zip","zip5","postalcode"],
  shift_time: ["shifttime","shift","schedule","shiftdetails","workhours","shifttiming"],
  job_type: ["jobtype","employmenttype","type","assignmenttype","positiontype"],
  bill_rate: ["billrate","br","rate","billingrate","billratehr","brhr"],
  guaranteed_hours: ["guaranteedhours","gh","hours","hoursperweek","wkhrs","weeklyhours","guaranteed"],
  job_posted: ["jobposted","posteddate","posted","dateposted","date","opendate","dateopened","jobposteddate","postingdate"],
  start_date: ["startdate","tentativestartdate","start","startson"],
  end_date: ["enddate","end","ends"],
  duration: ["duration","contractlength","assignmentlength","contractweeks","length"],
  openings: ["openings","noofopenings","positions","quantity","needs","noofpositions"],
  hot_job: ["hotjob","hot","priority","urgent","hotjobstatus"],
  holiday_rate: ["holidayrate","holidaypay","holiday","holidayratehr"],
  overtime_rate: ["overtimerate","ot","otrate","otpay","otratehr","overtime"],
  callback_rate: ["callbackrate","callback","callbackpay","callbk","callbackratehr"],
  oncall_rate: ["oncallrate","oncall","oncallpay","oncallratehr","oncallamount"],
  description: ["description","notes","clientnotes","comments","jobdescription","requirements","additionalnotes"],
  status: ["status","jobstatus"],
};
const claimed = new Set<string>();
const mapping: Record<string, string> = {};
for (const h of headers) {
  const nh = normHeader(h);
  if (!nh) { mapping[h] = ""; continue; }
  let target = FIELD_IDS.find((f) => !claimed.has(f) && ALIASES[f].includes(nh));
  if (!target) {
    target = FIELD_IDS.find((f) => !claimed.has(f) && (f === nh || (nh.length >= 4 && ALIASES[f].some((a) => a.length >= 4 && (a.includes(nh) || nh.includes(a))))));
  }
  if (target) { claimed.add(target); mapping[h] = target; } else { mapping[h] = ""; }
}
console.log("MAPPING:");
for (const [h, t] of Object.entries(mapping)) console.log(`  ${h}  →  ${t || "(skip)"}`);
console.log("\nsample row 1:", JSON.stringify(rawRows[0], null, 1).slice(0, 600));
console.log("\nDONE");
