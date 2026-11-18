#!/usr/bin/env python3
"""Fetch GSA FY2026 rates for NEW metros (progressive cache expansion) and
print TS lines ready to paste into src/lib/gsa-rates-data.ts CITY_RATES."""
import json, re, subprocess, time, urllib.parse

CITIES = [
    ("New York", "NY"), ("Brooklyn", "NY"), ("Chicago", "IL"), ("Minneapolis", "MN"),
    ("Atlanta", "GA"), ("Boston", "MA"), ("Seattle", "WA"), ("San Francisco", "CA"),
    ("Washington", "DC"), ("Nashville", "TN"), ("Charlotte", "NC"), ("Fresno", "CA"),
    ("Tampa", "FL"), ("Orlando", "FL"), ("Austin", "TX"), ("San Antonio", "TX"),
    ("Saint Paul", "MN"), ("Portland", "OR"), ("Detroit", "MI"), ("Columbus", "OH"),
    ("Indianapolis", "IN"), ("Baltimore", "MD"), ("Milwaukee", "WI"), ("Tucson", "AZ"),
    ("Fresno", "CA"), ("Sacramento", "CA"), ("Kansas City", "MO"), ("Colorado Springs", "CO"),
    ("Omaha", "NE"), ("Raleigh", "NC"), ("Charleston", "SC"), ("Savannah", "GA"),
    ("Baton Rouge", "LA"), ("New Orleans", "LA"), ("Jackson", "MS"), ("Little Rock", "AR"),
    ("Spokane", "WA"), ("Boise", "ID"), ("Salt Lake City", "UT"), ("Fargo", "ND"),
    ("Sioux Falls", "SD"), ("Wichita", "KS"), ("Tulsa", "OK"), ("Amarillo", "TX"),
    ("Lubbock", "TX"), ("El Paso", "TX"), ("Corpus Christi", "TX"), ("Brownsville", "TX"),
    ("Bakersfield", "CA"), ("Modesto", "CA"), ("Stockton", "CA"), ("Erie", "PA"),
    ("Albany", "NY"), ("Buffalo", "NY"), ("Rochester", "NY"), ("Syracuse", "NY"),
    ("Hartford", "CT"), ("Providence", "RI"), ("Burlington", "VT"), ("Manchester", "NH"),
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
    dest = data_rows[1]
    county = dest[1] if len(dest) > 1 else ""
    monthly = []
    for c in dest[2:]:
        mm = re.search(r"\$?([0-9]{2,3})", c.replace(",", ""))
        monthly.append(int(mm.group(1)) if mm else None)
    monthly = [v for v in monthly if v]
    return {"county": county, "lodging_max": max(monthly) if monthly else None}

def main():
    out = {}
    for city, st in CITIES:
        html = fetch(city, st)
        m = re.search(r"M&amp;IE[^<]*</caption>(.*?)</table>", html, re.S)
        meals = None
        if m:
            totals = re.findall(r"\$(\d{2})", m.group(1))
            if totals:
                meals = int(totals[0])
        info = parse(html)
        if info and info.get("lodging_max"):
            info["meals"] = meals
            out[f"{city}, {st}"] = info
            print(f"{city}, {st}: {info['lodging_max']}/{meals}  ({info['county']})")
        else:
            print(f"MISS {city}, {st}")
        time.sleep(0.4)
    with open("/home/z/my-project/scripts/gsa_fy2026_metros.json", "w") as f:
        json.dump(out, f, indent=1)

if __name__ == "__main__":
    main()
