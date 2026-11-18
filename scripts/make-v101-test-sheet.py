"""v101 — test sheet with EXACTLY the user's job-list variables (22 columns)."""
import openpyxl

wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Job Orders"

cols = ["Client ID", "Status", "Openings", "Profession - Speciality", "Speciality",
        "Facility Name", "Location", "State", "City", "Zip Code", "Shift",
        "Guaranteed Hours", "BR", "OT Rate", "Holidays", "On Call", "Call Back",
        "Start Date", "End Date", "Duration", "Client", "Client Notes"]
ws.append(cols)

rows = [
    [84012, "Open", 2, "RN - ICU", "ICU", "Medefis Central Hospital", "Houston", "Texas", "Houston", "77002",
     "Night 3x12", 36, 84, 126, "Every other holiday", "None", "$2/hr",
     "2026-11-03", "2027-02-03", "13 weeks", "Medefis",
     "Telemetry experience required. Must have TX license in hand. BLS + ACLS. Every 3rd weekend."],
    [84013, "Open", 1, "RN - ER", "Emergency", "St. Luke's Medical Center", "Dallas", "TX", "Dallas", "75201",
     "Day 3x12", 36, 78, 117, "Rotating holidays", "1 in 4 call", "$3/hr",
     "2026-11-10", "2027-02-10", "13 weeks", "Medefis",
     "Level 1 trauma center. 2 years ER experience minimum. EPIC charting. No block scheduling."],
    [84014, "On Hold", 3, "LPN/LVN - LTC", "LTC", "Medefis Senior Care", "Austin", "TX", "Austin", "78701",
     "Day 5x8", 40, 42, 63, "None", "None", "None",
     "2026-11-17", "2027-02-17", "13 weeks", "Medefis",
     "Long term care unit. Medication pass certification required. Weekend rotation every other."],
    [84015, "Open", 1, "Allied - Rad Tech", "Rad Tech", "Medefis Imaging Annex", "San Antonio", "TX", "San Antonio", "78205",
     "Day 4x10", 40, 55, 82.5, "Every 3rd holiday", "Backup call", "$2.5/hr",
     "2026-12-01", "2027-03-01", "13 weeks", "Medefis",
     "CT + X-ray certs. Canon system experience preferred. ARRRT registration required."],
    [84016, "Open", 2, "RN - L&D", "Labor & Delivery", "Medefis Women's Pavilion", "Fort Worth", "TX", "Fort Worth", "76102",
     "Night 3x12", 36, 82, 123, "Every other weekend", "No call", "$2/hr",
     "2026-11-24", "2027-02-24", "13 weeks", "Medefis",
     "NRP required upon submission. Fetal monitoring cert preferred. Float to post-partum."],
]
for r in rows:
    ws.append(r)

wb.save("/home/z/my-project/scripts/test-jobs-v101.xlsx")
print("saved test-jobs-v101.xlsx")
