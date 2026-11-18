/**
 * v98 verification fixture — mimics the user's real job-order sheet:
 * Job ID (their own), technical Job Title (auto-split/ignored for the name),
 * Profession + Specialty columns, Hot Job, Holiday/OT/Call-back rates,
 * Job Posted, plus blank rows + an empty column (must be ignored).
 */
const XLSX = require("xlsx");

const rows = [
  { "Job ID": "HMW-7701", "Job Title": "RN ICU", "Facility": "Houston Methodist", "Profession": "RN", "Specialty": "ICU", "City": "Houston", "State": "TX", "Zip": "77002", "Bill Rate": 84, "Overtime Rate": 126, "Holiday Rate": 168, "Call Back Rate": 90, "Guaranteed Hours": 36, "Shift": "Night 3x12", "Hot Job": "Yes", "Job Posted": "2026-09-26", "": "" },
  { "Job ID": "EMC-3108", "Job Title": "RN MedSurg", "Facility": "Emory Midtown", "Profession": "RN", "Specialty": "MedSurg", "City": "Atlanta", "State": "GA", "Zip": "30308", "Bill Rate": 72, "Overtime Rate": 108, "Holiday Rate": 144, "Call Back Rate": 80, "Guaranteed Hours": 36, "Shift": "Day 3x12", "Hot Job": "No", "Job Posted": "2026-09-25", "": "" },
  { "Job ID": "", "Job Title": "", "Facility": "", "Profession": "", "Specialty": "", "City": "", "State": "", "Zip": "", "Bill Rate": "", "Overtime Rate": "", "Holiday Rate": "", "Call Back Rate": "", "Guaranteed Hours": "", "Shift": "", "Hot Job": "", "Job Posted": "", "": "" },
  { "Job ID": "NYM-5510", "Job Title": "ER RN", "Facility": "Mount Sinai West", "Profession": "RN", "Specialty": "ER", "City": "New York", "State": "NY", "Zip": "10001", "Bill Rate": 95, "Overtime Rate": 142.5, "Holiday Rate": 190, "Call Back Rate": 100, "Guaranteed Hours": 36, "Shift": "Night 3x12", "Hot Job": "Yes", "Job Posted": "2026-09-27", "": "" },
  { "Job ID": "TMH-2210", "Job Title": "PTA Rehab", "Facility": "Tampa General", "Profession": "PTA", "Specialty": "Rehab", "City": "Tampa", "State": "FL", "Zip": "33602", "Bill Rate": 52, "Overtime Rate": 78, "Holiday Rate": 104, "Call Back Rate": 60, "Guaranteed Hours": 40, "Shift": "Day 5x8", "Hot Job": "", "Job Posted": "2026-09-20", "": "" },
  { "Job ID": "DMC-9002", "Job Title": "RN L&D", "Facility": "Dallas Medical Center", "Profession": "RN", "Specialty": "L&D", "City": "Dallas", "State": "TX", "Zip": "75201", "Bill Rate": 78, "Overtime Rate": 117, "Holiday Rate": 156, "Call Back Rate": 85, "Guaranteed Hours": 36, "Shift": "Day 3x12", "Hot Job": "No", "Job Posted": "2026-09-26", "": "" },
  { "Job ID": "", "Job Title": "", "Facility": "", "Profession": "", "Specialty": "", "City": "", "State": "", "Zip": "", "Bill Rate": "", "Overtime Rate": "", "Holiday Rate": "", "Call Back Rate": "", "Guaranteed Hours": "", "Shift": "", "Hot Job": "", "Job Posted": "", "": "" },
];

const ws = XLSX.utils.json_to_sheet(rows, { skipHeader: false });
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Open Orders");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-jobs-v98.xlsx");
console.log("written upload/test-jobs-v98.xlsx — 5 data rows (2 hot), blanks + empty column included");
