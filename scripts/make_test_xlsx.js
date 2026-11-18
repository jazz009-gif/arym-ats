const XLSX = require("/home/z/my-project/node_modules/xlsx");
const rows = [
  ["Job Type", "Job Title", "Facility", "Client", "Client ID", "Profession", "Specialty", "City", "State", "Zipcode", "Shift Time", "Guaranteed Hours", "BR", "Duration", "Start Date", "Status"],
  ["Travel", "ER Nurse — Night", "Sunrise Medical Center", "Aya", "774521", "RN", "ER", "Phoenix", "AZ", "85001", "7 PM - 7 AM", 36, 82.5, "13 weeks", "2026-10-01", "Open"],
  ["Permanent", "MedSurg RN", "Lakeside Community Hospital", "HWL", "331209", "RN", "MedSurg", "Madison", "WI", "53703", "7 AM - 3 PM", 40, 58, "Permanent", "2026-10-15", "Open"],
];
const ws = XLSX.utils.aoa_to_sheet(rows);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Jobs");
XLSX.writeFile(wb, "/home/z/my-project/upload/test-jobs-import.xlsx");
console.log("written");
