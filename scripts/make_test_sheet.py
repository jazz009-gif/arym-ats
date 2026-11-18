"""Generate a deliberately tricky job sheet to prove the v94 import:
- banner row above the header
- NO "Job Title" column (Position/Unit instead — titles must be composed)
- "5x8" guaranteed hours (must become 40)
- full state name "Minnesota" (must become MN)
- Hot column with Yes/1 values
- Recruiter column (assigned recruiter display)
"""
from openpyxl import Workbook

wb = Workbook()
ws = wb.active
ws.title = "Open Jobs"

ws["A1"] = "ACME STAFFING — OPEN JOBS OCT 2026 (internal use only)"

headers = ["Position", "Unit", "Facility Name", "Client", "Client ID", "City",
           "State", "Zip", "Shift", "GH", "Pay Rate", "Duration",
           "Start Date", "Openings", "Hot", "Recruiter", "Notes"]
rows = [
    # no Position -> title composed from Unit/Shift/Facility
    ["", "ICU", "Riverside General Hospital", "OSM", "1411640", "Fulda",
     "Minnesota", "56131", "Night 7p-7a", "5x8", "$92.50", "13 weeks", "2026-10-12", 2, "Yes", "Riya Sharma", "Vent experience required"],
    # Position present, hot = 1
    ["RN ER", "ER", "St Mary Care Center", "Aya", "1329953", "Austin",
     "TX", "78701", "Day 7a-7p", "36", "85.5", "13 weeks", "10/20/2026", 1, 1, "Aman Verma", "TX license must be active"],
    ["LPN MedSurg", "MedSurg", "Cedar Point Clinic", "HWL", "1208842", "Omaha",
     "NE", "68102", "Rotating", "40", "48", "8 weeks", "11/02/2026", 3, "No", "", ""],
]

ws.append(headers)
for r in rows:
    ws.append(r)

wb.save("/home/z/my-project/upload/test_jobs_v94.xlsx")
print("saved /home/z/my-project/upload/test_jobs_v94.xlsx")
