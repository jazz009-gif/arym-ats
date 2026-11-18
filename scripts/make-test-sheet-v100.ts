/**
 * v100 test sheet — client-style job-order columns:
 * "Client ID" (becomes the JOB ID), combined "Profession - Speciality",
 * "Facility Name", etc. Verifies the mapping dropdown only offers the
 * job-list variables and the import maps them correctly.
 */
import * as XLSX from "xlsx";

const rows = [
  {
    "Client ID": 84012,
    "Profession - Speciality": "RN - ER",
    "Facility Name": "Medefis Central Hospital",
    City: "Dallas",
    State: "TX",
    Zip: "75201",
    Shift: "Night 3x12",
    "Guaranteed Hours": 36,
    "Bill Rate": 78.5,
    Openings: 2,
    "Start Date": "2026-11-02",
    Hot: "Yes",
  },
  {
    "Client ID": 84013,
    "Profession - Speciality": "LPN/LVN - LTC",
    "Facility Name": "Medefis West Wing",
    City: "Austin",
    State: "TX",
    Zip: "73301",
    Shift: "Day 3x12",
    "Guaranteed Hours": 40,
    "Bill Rate": 44,
    Openings: 1,
    "Start Date": "2026-11-09",
    Hot: "No",
  },
];

const ws = XLSX.utils.json_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Job Orders");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-jobs-v100.xlsx");
console.log("written /home/z/my-project/upload/test-jobs-v100.xlsx");
