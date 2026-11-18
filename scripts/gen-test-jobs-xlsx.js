/* Generates a demo job sheet with blank rows + blank columns to exercise
 * the Add-Jobs import dialog cleanup (v96). */
const XLSX = require("xlsx");

const rows = [
  { "Req #": "CVH-88412", "Position": "RN ICU", "Facility Name": "Riverside Medical Center", "Specialty": "ICU", "Bill Rate": "$72/hr", "Guaranteed Hours": 36, "Shift": "Nights", "Date Posted": "2026-09-20", "City": "Atlanta", "State": "GA", "__blank1": "" },
  { "Req #": "CVH-88413", "Position": "RN ER", "Facility Name": "Grady Memorial", "Specialty": "ER", "Bill Rate": "$78", "Guaranteed Hours": 36, "Shift": "Days", "Date Posted": "2026-09-24", "City": "Atlanta", "State": "GA", "__blank1": "" },
  { "Req #": "", "Position": "", "Facility Name": "", "Specialty": "", "Bill Rate": "", "Guaranteed Hours": "", "Shift": "", "Date Posted": "", "City": "", "State": "", "__blank1": "" },
  { "Req #": "CVH-88414", "Position": "PTA", "Facility Name": "Fulda Clinic", "Specialty": "Skilled Nursing", "Bill Rate": "52", "Guaranteed Hours": 40, "Shift": "Day", "Date Posted": "2026-09-26", "City": "Fulda", "State": "MN", "__blank1": "" },
  { "Req #": "CVH-88415", "Position": "Physical Therapist", "Facility Name": "Houston Methodist", "Specialty": "", "Bill Rate": "65", "Guaranteed Hours": "", "Shift": "Rotating", "Date Posted": "", "City": "Houston", "State": "TX", "__blank1": "" },
  { "Req #": "", "Position": "", "Facility Name": "", "Specialty": "", "Bill Rate": "", "Guaranteed Hours": "", "Shift": "", "Date Posted": "", "City": "", "State": "", "__blank1": "" },
];

const ws = XLSX.utils.json_to_sheet(rows, { skipHeader: false });
// drop the helper key from the output
XLSX.utils.sheet_add_aoa(ws, [], { origin: -1 });
const wb = XLSX.utils.book_new();
const clean = rows.map((r) => {
  const { __blank1, ...rest } = r;
  void __blank1;
  return rest;
});
// keep the blank COLUMN: inject an empty column by adding a blank header pair
const withBlankCol = clean.map((r) => ({ ...r, " ": "" }));
const ws2 = XLSX.utils.json_to_sheet(withBlankCol);
XLSX.utils.book_append_sheet(wb, ws2, "Openings");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-job-orders.xlsx");
console.log("written /home/z/my-project/upload/test-job-orders.xlsx");
