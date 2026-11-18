"""Generate a PDF job-order sheet (client-style layout) to exercise the
Add-Jobs import dialog PDF parsing path. Fixed column x-positions so the
extracted text has clean multi-space column gaps."""
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

OUT = "/home/z/my-project/upload/test-job-orders.pdf"

# (label, x) — spacing wide enough that pdfjs reports each cell as its own
# text item with a >10pt horizontal gap to the next one.
COLS = [
    ("Req #", 50), ("Position", 115), ("Facility Name", 195),
    ("Bill Rate", 340), ("Guaranteed Hours", 420), ("Shift", 500),
    ("City", 538), ("State", 580),
]
HEADER = [label for label, _ in COLS]
ROWS = [
    ["PDF-2001", "RN ICU", "Piedmont Atlanta", "$74/hr", "36", "Nights", "Atlanta", "GA"],
    ["PDF-2002", "RN L&D", "Northside Hospital", "$71/hr", "36", "Days", "Atlanta", "GA"],
    ["PDF-2003", "PTA", "Savannah Rehab", "$52/hr", "40", "Day", "Savannah", "GA"],
]

c = canvas.Canvas(OUT, pagesize=letter)
w, h = letter
y = h - 90
c.setFont("Helvetica-Bold", 13)
c.drawString(50, y, "Open Job Orders — Sep 27, 2026")
y -= 34
c.setFont("Helvetica-Bold", 8)
for label, x in COLS:
    c.drawString(x, y, label)
y -= 18
for row in ROWS:
    c.setFont("Helvetica", 8)
    for (_, x), cell in zip(COLS, row):
        c.drawString(x, y, str(cell))
    y -= 18
c.save()
print("written", OUT)
