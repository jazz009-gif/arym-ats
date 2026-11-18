/* v103 test sheet: shift written as "5x8" / "3x12" (NO GH column) → GH must auto-calc;
   one Permanent row (duration Permanent, no end date); Job Posted date present. */
const XLSX = require("/home/z/my-project/node_modules/xlsx");

const rows = [
  {
    "Job ID": "J-8001", Profession: "RN", Specialty: "ICU", Facility: "Houston General",
    State: "TX", City: "Houston", Zipcode: "77002", Shift: "5x8", "Bill Rate": 72,
    "Job Type": "Travel", Duration: "13 weeks", "Start Date": "2026-10-12", "Job Posted": "2026-09-25",
    Hot: "Yes", Status: "Open", Openings: 1,
    Description: "ICU 5x8 schedule, 40 guaranteed hours weekly.",
  },
  {
    "Job ID": "J-8002", Profession: "RN", Specialty: "ER", Facility: "Dallas Med Center",
    State: "TX", City: "Dallas", Zipcode: "75201", Shift: "3x12", "Bill Rate": 84,
    "Job Type": "Travel", Duration: "26 weeks", "Start Date": "2026-11-02",
    Hot: "No", Status: "Open", Openings: 2,
    Description: "ER nights 3x12, 36 GH.",
  },
  {
    "Job ID": "J-8003", Profession: "Allied", Specialty: "Physical Therapist", Facility: "Austin Rehab",
    State: "TX", City: "Austin", Zipcode: "78701", Shift: "5x8", "Bill Rate": 61,
    "Job Type": "Permanent", Duration: "", "Start Date": "2026-10-20",
    Hot: "No", Status: "Open", Openings: 1,
    Description: "Permanent PT role, Monday to Friday days.",
  },
];

const ws = XLSX.utils.json_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Jobs");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-jobs-v103.xlsx");
console.log("written: /home/z/my-project/upload/test-jobs-v103.xlsx (3 rows: 5x8, 3x12, permanent)");
