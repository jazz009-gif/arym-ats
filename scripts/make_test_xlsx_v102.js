const XLSX = require("/home/z/my-project/node_modules/xlsx");
// v102 test sheet — NO Guaranteed Hours column, NO End Date column, one
// "Permanent" travel type. Auto-calc must produce:
//  row2: 12h shift (7 PM - 7 AM) → GH 36, duration stays 13 weeks, end = start+91d
//  row3: permanent type → duration "Permanent", 8h shift → GH 40, no end date
//  row4: 10h shift (7 AM - 5 PM) → GH 40, 26 weeks → end = start+182d
const rows = [
  ["Job ID #", "Job Title", "Profession", "Specialty", "Facility", "City", "State", "Zipcode", "Shift Time", "Job Type", "BR", "Duration", "Start Date", "Client Name", "Hot Job", "Status"],
  ["V102-101", "ER Nurse — Night", "RN", "ER", "Sunrise Medical Center", "Phoenix", "AZ", "85001", "7 PM - 7 AM", "Travel", 82.5, "13 weeks", "2026-10-01", "Aya", "Yes", "Open"],
  ["V102-102", "MedSurg RN", "RN", "MedSurg", "Lakeside Community Hospital", "Madison", "WI", "53703", "7 AM - 3 PM", "Permanent", 58, "", "2026-10-15", "HWL", "", "Open"],
  ["V102-103", "Day Tele RN", "RN", "Telemetry", "Bayside Regional", "Tampa", "FL", "33602", "7 AM - 5 PM", "Travel", 76, "26 weeks", "2026-11-02", "Aya", "", "Open"],
];
const ws = XLSX.utils.aoa_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Jobs");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-jobs-v102.xlsx");
console.log("written test-jobs-v102.xlsx");
