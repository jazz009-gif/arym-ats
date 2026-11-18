#!/usr/bin/env python3
"""Fetch GSA FY2026 per-diem rates for ATS fixture cities from gsa.gov.

Output: JSON dict { "city, st": {lodging: max-annual, meals, lodging_by_month?, county} }
Lodging stored = HIGHEST monthly lodging rate of FY2026 (travel-staffing convention:
stipend cap uses peak-season lodging). Meals = county M&IE tier.
"""
import json, re, subprocess, time, urllib.parse

CITIES = [
    ("Albuquerque", "NM"), ("Anchorage", "AK"), ("Birmingham", "AL"), ("Carlsbad", "NM"),
    ("Casper", "WY"), ("Cheyenne", "WY"), ("Citrus Heights", "CA"), ("Dallas", "TX"),
    ("Eugene", "OR"), ("Fulda", "MN"), ("Gig Harbor", "WA"), ("Grants", "NM"),
    ("Hertford", "NC"), ("Hollister", "CA"), ("Idaho Falls", "ID"), ("Jamaica Plain", "MA"),
    ("Kennewick", "WA"), ("Kilgore", "TX"), ("La Jara", "CO"), ("Laconia", "NH"),
    ("Las Vegas", "NV"), ("Lincoln", "NE"), ("Lompoc", "CA"), ("Longmont", "CO"),
    ("Madison", "WI"), ("Marquette", "MI"), ("New Bedford", "MA"), ("New Ulm", "MN"),
    ("Ogallala", "NE"), ("Oklahoma City", "OK"), ("Payson", "AZ"), ("Pueblo", "CO"),
    ("Puyallup", "WA"), ("Red Bluff", "CA"), ("Roswell", "NM"), ("Sacramento", "CA"),
    ("Santa Fe", "NM"), ("Santa Rosa", "CA"), ("Shreveport", "LA"), ("Sierra Vista", "AZ"),
    ("Skowhegan", "ME"), ("Sulphur", "LA"), ("Tahoka", "TX"), ("Tulare", "CA"),
    ("Turlock", "CA"), ("Utqiagvik", "AK"), ("Waco", "TX"), ("West Palm Beach", "FL"),
    ("Windom", "MN"), ("Winnfield", "LA"), ("Wolfeboro", "NH"), ("Ypsilanti", "MI"),
    ("Big Sandy", "MT"), ("Cresco", "IA"), ("Courtland", "VA"), ("Sheridan", "WY"),
    # metros already referenced in gsa-rates.ts
    ("Houston", "TX"), ("Denver", "CO"), ("Phoenix", "AZ"), ("Los Angeles", "CA"),
    ("Philadelphia", "PA"),
]

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"

def fetch(city, st):
    url = ("https://www.gsa.gov/travel/plan-book/per-diem-rates/per-diem-rates-results"
           f"?action=perdiems_report&city={urllib.parse.quote(city)}&fiscal_year=2026&state={st}&zip=")
    try:
        out = subprocess.run(["curl", "-s", "--max-time", "30", "-A", UA, url],
                             capture_output=True, text=True, timeout=40)
        return out.stdout
    except Exception:
        return ""

def parse(html):
    m = re.search(r"<table id='perdiem'.*?</table>", html, re.S)
    if not m:
        return None
    t = m.group(0)
    rows = re.findall(r"<tr>(.*?)</tr>", t, re.S)
    data_rows = []
    for r in rows:
        cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, re.S)
        clean = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip() for c in cells]
        if clean:
            data_rows.append(clean)
    if len(data_rows) < 2:
        return None
    # Row 0 = header; row 1 = first destination
    dest = data_rows[1]
    county = dest[1] if len(dest) > 1 else ""
    monthly = []
    for c in dest[2:]:
        mm = re.search(r"\$?([0-9]{2,3})", c.replace(",", ""))
        monthly.append(int(mm.group(1)) if mm else None)
    monthly = [v for v in monthly if v]
    lodging_max = max(monthly) if monthly else None
    return {"county": county, "lodging_max": lodging_max, "monthly": monthly}

def main():
    results = {}
    for city, st in CITIES:
        html = fetch(city, st)
        # M&IE lives in the second perdiem table (breakdown table has tier total)
        m = re.search(r"M&amp;IE[^<]*</caption>(.*?)</table>", html, re.S)
        meals = None
        if m:
            totals = re.findall(r"\$(\d{2})", m.group(1))
            if totals:
                meals = int(totals[0])
        info = parse(html)
        if info:
            info["meals"] = meals
            results[f"{city}, {st}"] = info
            print(f"OK   {city}, {st}: lodging_max={info['lodging_max']} meals={meals} county={info['county']}")
        else:
            results[f"{city}, {st}"] = None
            print(f"MISS {city}, {st}")
        time.sleep(0.5)
    with open("/home/z/my-project/scripts/gsa_fy2026.json", "w") as f:
        json.dump(results, f, indent=1)
    print("saved -> gsa_fy2026.json")

if __name__ == "__main__":
    main()
