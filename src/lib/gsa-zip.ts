/**
 * v98 — GSA per-diem LOOKUP BY ZIP, FY2026 verified ("zip ke according krenge").
 *
 * WHY A LOCAL TABLE (user decision, 100% free):
 *   The GSA Per Diem API (api.gsa.gov) IS free BUT it requires an api.data.gov
 *   API key — without one every call returns HTTP 403 {"code":"API_KEY_MISSING"}.
 *   So the plan is: jaise-jaise naye ZIP / location aate rahenge, unke rates
 *   Google se verify karke IS file me add karte rahenge. Koi API key nahi,
 *   koi kharcha nahi.
 *
 * HOW TO ADD A NEW ZIP OR FIX A RATE (one line, 10 seconds):
 *   1. Exact ZIP known?  → add it to EXACT_ZIP_OVERRIDES below (highest priority).
 *      e.g.  "77002": { area: "Houston, TX (Harris County)", lodging: 128, meals: 80 },
 *   2. Whole metro area? → update the ZIP3_GSA entry (first 3 digits).
 *   3. Search recipe (free): google "Harris TX per diem FY2026" or
 *      "gsa per diem <city> <fy>" — lodging + M&IE per day is all we need.
 *      Sources that mirror GSA exactly: militarytoolkit.com, federalpay.org,
 *      perdiem101.com, gsa.gov/travel/per-diem (official).
 *
 * RESOLUTION ORDER (first match wins):
 *   1. EXACT_ZIP_OVERRIDES[zip5]          — ZIP-specific rate you added
 *   2. ZIP3_GSA[zip3]                     — metro table below
 *   3. STATE_GSA[state]                   — state fallback
 *   4. GSA_STANDARD_CONUS ($110 / $68)    — FY2026 standard (verified unchanged)
 *
 * FY2026 STATUS (verified via web research, Sep 2026):
 *   VERIFIED  — Houston $128/$80, Dallas $170/$80, Phoenix/Scottsdale $160/$86,
 *               Los Angeles $191/$86, Seattle $188/$92, Miami $145/$92,
 *               Tampa/St Pete $148/$80, Atlanta $182/$86, Washington DC $92 M&IE
 *               (lodging $183–$276 seasonal → $245 avg), San Francisco $265/$92
 *               ($259–$272 seasonal), Boston M&IE $92, Standard CONUS $110/$68.
 *   ESTIMATE  — Manhattan $288/$94 (re-verify at gsa.gov). Entries NOT listed
 *               above are FY2024/25 carryovers — fix on first sight, same
 *               one-line workflow.
 *
 * GSA sets rates per COUNTY; the ZIP3 → metro table is the standard compact
 * approximation (a county table needs 3,000+ entries + a 41k-row ZIP
 * crosswalk). EXACT_ZIP_OVERRIDES exists precisely for the cases where the
 * metro average isn't good enough.
 */

export interface GsaLookup {
  lodging: number;
  meals: number;
  /** Human-readable area name — shown on the deal sheet ("GSA area"). */
  area: string;
  /** Which tier answered the lookup. */
  source: "zip" | "metro" | "state" | "standard";
  /** The ZIP3 prefix actually used (null → no ZIP given). */
  zip3: string | null;
}

export const GSA_STANDARD_CONUS = { lodging: 110, meals: 68 };

/**
 * v98 — EXACT ZIP overrides (highest priority). Yahi wo list hai jisme naye
 * naye ZIP add karte rahenge (Google se rate verify karke — see HOW TO ADD).
 * Keys are full 5-digit ZIPs. Started with the ZIPs actually seen on job files
 * + the big hospital ZIPs around them.
 */
const EXACT_ZIP_OVERRIDES: Record<string, { area: string; lodging: number; meals: number }> = {
  // ---- Houston metro (Harris / Fort Bend / Montgomery — FY2026 VERIFIED $128/$80) ----
  "77002": { area: "Houston, TX (Harris County)", lodging: 128, meals: 80 },
  "77021": { area: "Houston, TX (Harris County)", lodging: 128, meals: 80 },
  "77030": { area: "Houston, TX (Texas Medical Center)", lodging: 128, meals: 80 },
  "77054": { area: "Houston, TX (Texas Medical Center)", lodging: 128, meals: 80 },
  "77098": { area: "Houston, TX (Harris County)", lodging: 128, meals: 80 },
  "77079": { area: "Houston, TX (Energy Corridor)", lodging: 128, meals: 80 },
  "77089": { area: "Houston, TX (Harris County)", lodging: 128, meals: 80 },
  "77401": { area: "Houston, TX (Bellaire — Harris)", lodging: 128, meals: 80 },
  "77479": { area: "Sugar Land, TX (Fort Bend)", lodging: 128, meals: 80 },
  "77379": { area: "Spring, TX (Montgomery)", lodging: 128, meals: 80 },
  "77573": { area: "League City, TX (Galveston)", lodging: 113, meals: 80 },
  // ---- Atlanta (Fulton / DeKalb — FY2026 VERIFIED $182/$86) ----
  "30303": { area: "Atlanta, GA (Downtown — Fulton)", lodging: 182, meals: 86 },
  "30308": { area: "Atlanta, GA (Fulton)", lodging: 182, meals: 86 },
  "30309": { area: "Atlanta, GA (Fulton)", lodging: 182, meals: 86 },
  "30322": { area: "Atlanta, GA (Emory — DeKalb)", lodging: 182, meals: 86 },
  "30342": { area: "Atlanta, GA (Northside — Fulton)", lodging: 182, meals: 86 },
  // ---- Manhattan (NY County — ESTIMATE $288/$94, re-verify) ----
  "10001": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "10002": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "10016": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "10019": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "10021": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "10029": { area: "Manhattan, New York, NY (Mt Sinai)", lodging: 288, meals: 94 },
  "10032": { area: "Manhattan, New York, NY (Columbia)", lodging: 288, meals: 94 },
  "10065": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
};

/** ZIP3 → metro rate. Keys are the first 3 digits as a string. */
const ZIP3_GSA: Record<string, { area: string; lodging: number; meals: number }> = {
  // ---- New York ----
  "100": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "101": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "102": { area: "Manhattan, New York, NY", lodging: 288, meals: 94 },
  "103": { area: "Staten Island, NY", lodging: 145, meals: 84 },
  "104": { area: "Bronx, NY", lodging: 165, meals: 88 },
  "110": { area: "Queens, NY", lodging: 175, meals: 88 },
  "111": { area: "Long Island City / Queens, NY", lodging: 175, meals: 88 },
  "112": { area: "Brooklyn, NY", lodging: 175, meals: 88 },
  "113": { area: "Queens, NY", lodging: 175, meals: 88 },
  "114": { area: "Queens, NY", lodging: 175, meals: 88 },
  "115": { area: "Nassau County, Long Island, NY", lodging: 195, meals: 90 },
  "117": { area: "Suffolk County, Long Island, NY", lodging: 195, meals: 90 },
  "118": { area: "Suffolk County, Long Island, NY", lodging: 195, meals: 90 },
  "119": { area: "The Hamptons, Suffolk County, NY", lodging: 210, meals: 90 },
  "120": { area: "Albany, NY", lodging: 122, meals: 79 },
  "121": { area: "Albany, NY", lodging: 122, meals: 79 },
  "122": { area: "Albany, NY", lodging: 122, meals: 79 },
  "128": { area: "Saratoga Springs, NY", lodging: 135, meals: 80 },
  "132": { area: "Syracuse, NY", lodging: 112, meals: 74 },
  "139": { area: "Binghamton, NY", lodging: 98, meals: 68 },
  "141": { area: "Buffalo, NY", lodging: 108, meals: 74 },
  "142": { area: "Buffalo, NY", lodging: 108, meals: 74 },
  "146": { area: "Rochester, NY", lodging: 112, meals: 74 },
  // ---- New Jersey ----
  "070": { area: "Newark, NJ", lodging: 145, meals: 85 },
  "071": { area: "Newark, NJ", lodging: 145, meals: 85 },
  "072": { area: "Elizabeth, NJ", lodging: 140, meals: 84 },
  "073": { area: "Jersey City, NJ", lodging: 155, meals: 85 },
  "074": { area: "Bergen County, NJ", lodging: 150, meals: 84 },
  "075": { area: "Paterson, NJ", lodging: 140, meals: 84 },
  "076": { area: "Bergen County, NJ", lodging: 150, meals: 84 },
  "077": { area: "Monmouth County, NJ", lodging: 135, meals: 80 },
  "078": { area: "Morris County, NJ", lodging: 135, meals: 80 },
  "079": { area: "Morris County, NJ", lodging: 135, meals: 80 },
  "080": { area: "Camden, NJ", lodging: 120, meals: 80 },
  "081": { area: "Camden, NJ", lodging: 120, meals: 80 },
  "085": { area: "Princeton, NJ", lodging: 140, meals: 84 },
  "086": { area: "Trenton, NJ", lodging: 125, meals: 80 },
  "088": { area: "New Brunswick, NJ", lodging: 135, meals: 80 },
  "089": { area: "New Brunswick, NJ", lodging: 135, meals: 80 },
  // ---- Pennsylvania ----
  "150": { area: "Pittsburgh, PA", lodging: 110, meals: 74 },
  "151": { area: "Pittsburgh, PA", lodging: 110, meals: 74 },
  "152": { area: "Pittsburgh, PA", lodging: 110, meals: 74 },
  "160": { area: "Butler, PA", lodging: 96, meals: 68 },
  "165": { area: "Erie, PA", lodging: 96, meals: 68 },
  "170": { area: "Harrisburg, PA", lodging: 112, meals: 74 },
  "171": { area: "Harrisburg, PA", lodging: 112, meals: 74 },
  "172": { area: "Harrisburg, PA", lodging: 112, meals: 74 },
  "176": { area: "Lancaster, PA", lodging: 108, meals: 74 },
  "180": { area: "Allentown / Bethlehem, PA", lodging: 105, meals: 72 },
  "181": { area: "Allentown / Bethlehem, PA", lodging: 105, meals: 72 },
  "185": { area: "Scranton / Wilkes-Barre, PA", lodging: 96, meals: 68 },
  "189": { area: "Doylestown, PA", lodging: 120, meals: 78 },
  "190": { area: "Philadelphia suburbs, PA", lodging: 135, meals: 80 },
  "191": { area: "Philadelphia, PA", lodging: 145, meals: 84 },
  "192": { area: "Philadelphia, PA", lodging: 145, meals: 84 },
  "193": { area: "West Chester, PA", lodging: 130, meals: 80 },
  "194": { area: "King of Prussia, PA", lodging: 135, meals: 80 },
  "195": { area: "Reading, PA", lodging: 100, meals: 70 },
  "196": { area: "Reading, PA", lodging: 100, meals: 70 },
  // ---- Delaware / Maryland / Virginia / DC ----
  "197": { area: "Wilmington, DE", lodging: 112, meals: 74 },
  "198": { area: "Wilmington, DE", lodging: 112, meals: 74 },
  "199": { area: "Dover, DE", lodging: 100, meals: 70 },
  "200": { area: "Washington, DC", lodging: 245, meals: 92 },
  "201": { area: "Washington, DC suburbs, VA", lodging: 165, meals: 88 },
  "202": { area: "Washington, DC", lodging: 245, meals: 92 },
  "203": { area: "Washington, DC", lodging: 245, meals: 92 },
  "204": { area: "Washington, DC", lodging: 245, meals: 92 },
  "205": { area: "Washington, DC", lodging: 245, meals: 92 },
  "206": { area: "Southern Maryland, MD", lodging: 110, meals: 74 },
  "207": { area: "Prince George's County, MD", lodging: 140, meals: 84 },
  "208": { area: "Montgomery County, MD", lodging: 155, meals: 85 },
  "209": { area: "Montgomery County, MD", lodging: 155, meals: 85 },
  "210": { area: "Baltimore, MD", lodging: 150, meals: 85 },
  "211": { area: "Baltimore, MD", lodging: 150, meals: 85 },
  "212": { area: "Baltimore, MD", lodging: 150, meals: 85 },
  "214": { area: "Annapolis, MD", lodging: 145, meals: 84 },
  "217": { area: "Frederick / Hagerstown, MD", lodging: 108, meals: 74 },
  "218": { area: "Ocean City / Salisbury, MD", lodging: 120, meals: 78 },
  "220": { area: "Arlington / Fairfax, VA", lodging: 165, meals: 88 },
  "221": { area: "Fairfax County, VA", lodging: 165, meals: 88 },
  "222": { area: "Arlington, VA", lodging: 165, meals: 88 },
  "223": { area: "Alexandria, VA", lodging: 165, meals: 88 },
  "224": { area: "Fredericksburg, VA", lodging: 108, meals: 74 },
  "226": { area: "Winchester, VA", lodging: 100, meals: 70 },
  "228": { area: "Harrisonburg, VA", lodging: 96, meals: 68 },
  "229": { area: "Charlottesville, VA", lodging: 112, meals: 74 },
  "230": { area: "Richmond suburbs, VA", lodging: 105, meals: 72 },
  "231": { area: "Richmond suburbs, VA", lodging: 105, meals: 72 },
  "232": { area: "Richmond, VA", lodging: 108, meals: 74 },
  "233": { area: "Chesapeake, VA", lodging: 110, meals: 74 },
  "234": { area: "Virginia Beach, VA", lodging: 112, meals: 74 },
  "235": { area: "Norfolk, VA", lodging: 110, meals: 74 },
  "236": { area: "Newport News, VA", lodging: 108, meals: 74 },
  "237": { area: "Hampton, VA", lodging: 108, meals: 74 },
  "240": { area: "Roanoke, VA", lodging: 96, meals: 68 },
  "241": { area: "Roanoke, VA", lodging: 96, meals: 68 },
  // ---- North Carolina / South Carolina / Georgia / Florida ----
  "270": { area: "Winston-Salem, NC", lodging: 98, meals: 68 },
  "271": { area: "Winston-Salem, NC", lodging: 98, meals: 68 },
  "272": { area: "Greensboro, NC", lodging: 98, meals: 68 },
  "274": { area: "Greensboro, NC", lodging: 98, meals: 68 },
  "275": { area: "Raleigh, NC", lodging: 112, meals: 74 },
  "276": { area: "Raleigh, NC", lodging: 112, meals: 74 },
  "277": { area: "Durham, NC", lodging: 115, meals: 76 },
  "281": { area: "Charlotte suburbs, NC", lodging: 108, meals: 72 },
  "282": { area: "Charlotte, NC", lodging: 112, meals: 74 },
  "283": { area: "Fayetteville, NC", lodging: 96, meals: 68 },
  "285": { area: "Jacksonville, NC", lodging: 96, meals: 68 },
  "286": { area: "Hickory / Boone, NC", lodging: 94, meals: 66 },
  "288": { area: "Asheville, NC", lodging: 118, meals: 76 },
  "289": { area: "Murphy, NC", lodging: 94, meals: 66 },
  "290": { area: "Columbia, SC", lodging: 100, meals: 70 },
  "292": { area: "Columbia, SC", lodging: 100, meals: 70 },
  "293": { area: "Spartanburg, SC", lodging: 96, meals: 68 },
  "294": { area: "Charleston, SC", lodging: 125, meals: 78 },
  "295": { area: "Myrtle Beach, SC", lodging: 110, meals: 72 },
  "296": { area: "Greenville, SC", lodging: 104, meals: 70 },
  "299": { area: "Hilton Head, SC", lodging: 130, meals: 80 },
  "300": { area: "Atlanta suburbs, GA", lodging: 115, meals: 74 },
  "301": { area: "Atlanta suburbs, GA", lodging: 115, meals: 74 },
  "302": { area: "Atlanta suburbs, GA", lodging: 115, meals: 74 },
  "303": { area: "Atlanta, GA", lodging: 182, meals: 86 },
  "304": { area: "Savannah, GA", lodging: 110, meals: 72 },
  "305": { area: "Gainesville, GA", lodging: 100, meals: 68 },
  "306": { area: "Athens, GA", lodging: 100, meals: 68 },
  "308": { area: "Augusta, GA", lodging: 100, meals: 68 },
  "309": { area: "Augusta, GA", lodging: 100, meals: 68 },
  "310": { area: "Macon, GA", lodging: 96, meals: 68 },
  "312": { area: "Macon, GA", lodging: 96, meals: 68 },
  "314": { area: "Savannah, GA", lodging: 110, meals: 72 },
  "316": { area: "Valdosta, GA", lodging: 94, meals: 66 },
  "318": { area: "Columbus, GA", lodging: 98, meals: 68 },
  "319": { area: "Columbus, GA", lodging: 98, meals: 68 },
  "320": { area: "Jacksonville, FL", lodging: 108, meals: 72 },
  "321": { area: "Daytona Beach, FL", lodging: 110, meals: 74 },
  "322": { area: "Jacksonville, FL", lodging: 108, meals: 72 },
  "323": { area: "Tallahassee, FL", lodging: 104, meals: 70 },
  "324": { area: "Panama City, FL", lodging: 104, meals: 70 },
  "325": { area: "Pensacola, FL", lodging: 108, meals: 72 },
  "326": { area: "Gainesville, FL", lodging: 100, meals: 70 },
  "327": { area: "Orlando suburbs, FL", lodging: 118, meals: 76 },
  "328": { area: "Orlando, FL", lodging: 120, meals: 76 },
  "329": { area: "Melbourne / Cocoa Beach, FL", lodging: 115, meals: 74 },
  "330": { area: "Fort Lauderdale, FL", lodging: 150, meals: 85 },
  "331": { area: "Miami, FL", lodging: 145, meals: 92 },
  "332": { area: "Miami, FL", lodging: 145, meals: 92 },
  "333": { area: "Fort Lauderdale, FL", lodging: 150, meals: 85 },
  "334": { area: "West Palm Beach, FL", lodging: 140, meals: 84 },
  "335": { area: "Tampa suburbs, FL", lodging: 112, meals: 74 },
  "336": { area: "Tampa, FL", lodging: 148, meals: 80 },
  "337": { area: "St. Petersburg, FL", lodging: 148, meals: 80 },
  "338": { area: "Lakeland, FL", lodging: 100, meals: 70 },
  "339": { area: "Fort Myers / Naples, FL", lodging: 120, meals: 78 },
  "341": { area: "Naples, FL", lodging: 130, meals: 80 },
  "342": { area: "Sarasota, FL", lodging: 120, meals: 78 },
  "344": { area: "Ocala, FL", lodging: 98, meals: 68 },
  "346": { area: "Tampa suburbs, FL", lodging: 112, meals: 74 },
  "347": { area: "Kissimmee, FL", lodging: 118, meals: 76 },
  "349": { area: "Port St. Lucie, FL", lodging: 110, meals: 72 },
  // ---- Alabama / Mississippi / Louisiana / Arkansas / Oklahoma ----
  "350": { area: "Birmingham, AL", lodging: 104, meals: 70 },
  "352": { area: "Birmingham, AL", lodging: 104, meals: 70 },
  "354": { area: "Tuscaloosa, AL", lodging: 98, meals: 68 },
  "356": { area: "Huntsville, AL", lodging: 104, meals: 70 },
  "358": { area: "Huntsville, AL", lodging: 104, meals: 70 },
  "361": { area: "Montgomery, AL", lodging: 98, meals: 68 },
  "366": { area: "Mobile, AL", lodging: 100, meals: 70 },
  "367": { area: "Selma, AL", lodging: 94, meals: 64 },
  "386": { area: "Oxford, MS", lodging: 96, meals: 66 },
  "387": { area: "Greenville, MS", lodging: 94, meals: 64 },
  "388": { area: "Tupelo, MS", lodging: 94, meals: 64 },
  "389": { area: "Greenwood, MS", lodging: 94, meals: 64 },
  "390": { area: "Jackson, MS", lodging: 96, meals: 66 },
  "391": { area: "Jackson, MS", lodging: 96, meals: 66 },
  "392": { area: "Jackson, MS", lodging: 96, meals: 66 },
  "394": { area: "Hattiesburg, MS", lodging: 94, meals: 64 },
  "395": { area: "Gulfport / Biloxi, MS", lodging: 104, meals: 70 },
  "396": { area: "McComb, MS", lodging: 94, meals: 64 },
  "397": { area: "Columbus, MS", lodging: 94, meals: 64 },
  "700": { area: "New Orleans suburbs, LA", lodging: 115, meals: 74 },
  "701": { area: "New Orleans, LA", lodging: 125, meals: 80 },
  "703": { area: "New Orleans suburbs, LA", lodging: 115, meals: 74 },
  "704": { area: "Hammond, LA", lodging: 98, meals: 68 },
  "705": { area: "Lafayette, LA", lodging: 104, meals: 70 },
  "706": { area: "Lake Charles, LA", lodging: 104, meals: 70 },
  "707": { area: "Baton Rouge suburbs, LA", lodging: 108, meals: 72 },
  "708": { area: "Baton Rouge, LA", lodging: 108, meals: 72 },
  "710": { area: "Shreveport, LA", lodging: 96, meals: 68 },
  "711": { area: "Shreveport, LA", lodging: 96, meals: 68 },
  "713": { area: "Houston, TX", lodging: 128, meals: 80 },
  "716": { area: "Jonesboro, AR", lodging: 94, meals: 64 },
  "717": { area: "El Dorado, AR", lodging: 94, meals: 64 },
  "718": { area: "Texarkana, AR", lodging: 94, meals: 64 },
  "719": { area: "Hot Springs, AR", lodging: 94, meals: 64 },
  "720": { area: "Little Rock, AR", lodging: 98, meals: 68 },
  "721": { area: "Little Rock, AR", lodging: 98, meals: 68 },
  "722": { area: "Little Rock, AR", lodging: 98, meals: 68 },
  "723": { area: "Jonesboro, AR", lodging: 94, meals: 64 },
  "724": { area: "Jonesboro, AR", lodging: 94, meals: 64 },
  "727": { area: "Fayetteville, AR", lodging: 100, meals: 68 },
  "728": { area: "Russellville, AR", lodging: 94, meals: 64 },
  "729": { area: "Fort Smith, AR", lodging: 94, meals: 64 },
  "730": { area: "Oklahoma City, OK", lodging: 100, meals: 68 },
  "731": { area: "Oklahoma City, OK", lodging: 100, meals: 68 },
  "733": { area: "Oklahoma City, OK", lodging: 100, meals: 68 },
  "734": { area: "Ardmore, OK", lodging: 94, meals: 64 },
  "735": { area: "Lawton, OK", lodging: 94, meals: 64 },
  "736": { area: "Clinton, OK", lodging: 92, meals: 64 },
  "737": { area: "Enid, OK", lodging: 92, meals: 64 },
  "738": { area: "Woodward, OK", lodging: 92, meals: 64 },
  "739": { area: "Amarillo, TX", lodging: 92, meals: 64 },
  "740": { area: "Stillwater, OK", lodging: 92, meals: 64 },
  "741": { area: "Tulsa, OK", lodging: 98, meals: 68 },
  "743": { area: "Muskogee, OK", lodging: 92, meals: 64 },
  "744": { area: "Muskogee, OK", lodging: 92, meals: 64 },
  "745": { area: "McAlester, OK", lodging: 92, meals: 64 },
  "747": { area: " Durant, OK", lodging: 92, meals: 64 },
  "748": { area: "Shawnee, OK", lodging: 92, meals: 64 },
  "749": { area: "Fort Smith, AR", lodging: 94, meals: 64 },
  // ---- Texas ----
  "750": { area: "Dallas suburbs, TX", lodging: 140, meals: 80 },
  "751": { area: "Dallas suburbs, TX", lodging: 140, meals: 80 },
  "752": { area: "Dallas, TX", lodging: 170, meals: 80 },
  "753": { area: "Dallas, TX", lodging: 170, meals: 80 },
  "754": { area: "Paris, TX", lodging: 92, meals: 64 },
  "755": { area: "Texarkana, TX", lodging: 92, meals: 64 },
  "756": { area: "Longview, TX", lodging: 94, meals: 66 },
  "757": { area: "Tyler, TX", lodging: 94, meals: 66 },
  "758": { area: "Palestine, TX", lodging: 92, meals: 64 },
  "759": { area: "Lufkin, TX", lodging: 92, meals: 64 },
  "760": { area: "Fort Worth, TX", lodging: 112, meals: 76 },
  "761": { area: "Fort Worth, TX", lodging: 112, meals: 76 },
  "762": { area: "Denton, TX", lodging: 105, meals: 72 },
  "763": { area: "Wichita Falls, TX", lodging: 92, meals: 64 },
  "764": { area: "Stephenville, TX", lodging: 92, meals: 64 },
  "765": { area: "Killeen, TX", lodging: 96, meals: 68 },
  "766": { area: "Waco suburbs, TX", lodging: 92, meals: 64 },
  "767": { area: "Waco, TX", lodging: 94, meals: 66 },
  "768": { area: "Brownwood, TX", lodging: 92, meals: 64 },
  "769": { area: "San Angelo, TX", lodging: 92, meals: 64 },
  "770": { area: "Houston, TX", lodging: 128, meals: 80 },
  "771": { area: "Houston, TX", lodging: 128, meals: 80 },
  "772": { area: "Houston, TX", lodging: 128, meals: 80 },
  "773": { area: "Houston, TX (N. Harris/Montgomery)", lodging: 128, meals: 80 },
  "774": { area: "Houston, TX (Fort Bend)", lodging: 128, meals: 80 },
  "775": { area: "Galveston / Baytown, TX", lodging: 108, meals: 74 },
  "776": { area: "Beaumont, TX", lodging: 96, meals: 68 },
  "777": { area: "Beaumont, TX", lodging: 96, meals: 68 },
  "778": { area: "Bryan / College Station, TX", lodging: 96, meals: 68 },
  "779": { area: "Victoria, TX", lodging: 94, meals: 66 },
  "780": { area: "San Antonio suburbs, TX", lodging: 105, meals: 72 },
  "781": { area: "San Antonio suburbs, TX", lodging: 105, meals: 72 },
  "782": { area: "San Antonio, TX", lodging: 110, meals: 74 },
  "783": { area: "Corpus Christi, TX", lodging: 96, meals: 68 },
  "784": { area: "Corpus Christi, TX", lodging: 96, meals: 68 },
  "785": { area: "McAllen / Brownsville, TX", lodging: 96, meals: 68 },
  "786": { area: "Austin suburbs, TX", lodging: 115, meals: 76 },
  "787": { area: "Austin, TX", lodging: 125, meals: 82 },
  "788": { area: "Del Rio, TX", lodging: 92, meals: 64 },
  "789": { area: "La Grange, TX", lodging: 92, meals: 64 },
  "791": { area: "Amarillo, TX", lodging: 92, meals: 64 },
  "793": { area: "Levelland, TX", lodging: 92, meals: 64 },
  "794": { area: "Lubbock, TX", lodging: 94, meals: 66 },
  "795": { area: "Abilene, TX", lodging: 92, meals: 64 },
  "796": { area: "Abilene, TX", lodging: 92, meals: 64 },
  "797": { area: "Midland / Odessa, TX", lodging: 98, meals: 68 },
  "798": { area: "El Paso, TX", lodging: 96, meals: 68 },
  "799": { area: "El Paso, TX", lodging: 96, meals: 68 },
  "885": { area: "El Paso, TX", lodging: 96, meals: 68 },
  // ---- Colorado / Utah / Arizona / New Mexico / Nevada ----
  "800": { area: "Denver suburbs, CO", lodging: 112, meals: 72 },
  "801": { area: "Denver suburbs, CO", lodging: 112, meals: 72 },
  "802": { area: "Denver, CO", lodging: 110, meals: 68 },
  "803": { area: "Boulder, CO", lodging: 120, meals: 76 },
  "804": { area: "Golden, CO", lodging: 110, meals: 68 },
  "805": { area: "Fort Collins / Loveland, CO", lodging: 108, meals: 72 },
  "806": { area: "Denver suburbs, CO", lodging: 112, meals: 72 },
  "807": { area: "Sterling, CO", lodging: 96, meals: 66 },
  "808": { area: "Colorado Springs, CO", lodging: 104, meals: 70 },
  "809": { area: "Colorado Springs, CO", lodging: 104, meals: 70 },
  "810": { area: "Pueblo, CO", lodging: 96, meals: 66 },
  "811": { area: "Alamosa, CO", lodging: 94, meals: 64 },
  "812": { area: "Salida, CO", lodging: 96, meals: 66 },
  "813": { area: "Durango, CO", lodging: 104, meals: 70 },
  "814": { area: "Montrose, CO", lodging: 96, meals: 66 },
  "815": { area: "Grand Junction, CO", lodging: 100, meals: 68 },
  "816": { area: "Aspen, CO", lodging: 220, meals: 94 },
  "820": { area: "Laramie, WY", lodging: 96, meals: 66 },
  "821": { area: "Riverton, WY", lodging: 96, meals: 66 },
  "822": { area: "Rawlins, WY", lodging: 96, meals: 66 },
  "823": { area: "Rock Springs, WY", lodging: 96, meals: 66 },
  "824": { area: "Cody, WY", lodging: 104, meals: 70 },
  "825": { area: "Riverton, WY", lodging: 96, meals: 66 },
  "826": { area: "Casper, WY", lodging: 96, meals: 66 },
  "827": { area: "Gillette, WY", lodging: 96, meals: 66 },
  "828": { area: "Sheridan, WY", lodging: 96, meals: 66 },
  "829": { area: "Rock Springs, WY", lodging: 96, meals: 66 },
  "830": { area: "Jackson, WY", lodging: 190, meals: 90 },
  "831": { area: "Evanston, WY", lodging: 96, meals: 66 },
  "835": { area: "Lewiston, ID", lodging: 96, meals: 66 },
  "836": { area: "Boise suburbs, ID", lodging: 100, meals: 68 },
  "837": { area: "Boise, ID", lodging: 102, meals: 68 },
  "838": { area: "Coeur d'Alene, ID", lodging: 100, meals: 68 },
  "840": { area: "Salt Lake City suburbs, UT", lodging: 105, meals: 68 },
  "841": { area: "Salt Lake City, UT", lodging: 107, meals: 68 },
  "842": { area: "Ogden, UT", lodging: 100, meals: 68 },
  "843": { area: "Logan, UT", lodging: 98, meals: 66 },
  "844": { area: "Ogden, UT", lodging: 100, meals: 68 },
  "845": { area: "Price, UT", lodging: 96, meals: 66 },
  "846": { area: "Provo, UT", lodging: 100, meals: 68 },
  "847": { area: "St. George, UT", lodging: 104, meals: 70 },
  "848": { area: "Vernal, UT", lodging: 96, meals: 66 },
  "850": { area: "Phoenix, AZ", lodging: 160, meals: 86 },
  "851": { area: "Phoenix, AZ", lodging: 160, meals: 86 },
  "852": { area: "Mesa / Scottsdale, AZ", lodging: 160, meals: 86 },
  "853": { area: "Phoenix suburbs, AZ", lodging: 160, meals: 86 },
  "855": { area: "Flagstaff, AZ", lodging: 110, meals: 72 },
  "856": { area: "Tucson suburbs, AZ", lodging: 100, meals: 70 },
  "857": { area: "Tucson, AZ", lodging: 102, meals: 70 },
  "859": { area: "Flagstaff, AZ", lodging: 110, meals: 72 },
  "860": { area: "Flagstaff, AZ", lodging: 110, meals: 72 },
  "863": { area: "Prescott, AZ", lodging: 104, meals: 70 },
  "864": { area: "Lake Havasu, AZ", lodging: 104, meals: 70 },
  "865": { area: "Gallup, NM", lodging: 96, meals: 66 },
  "866": { area: "Yuma, AZ", lodging: 100, meals: 70 },
  "870": { area: "Albuquerque suburbs, NM", lodging: 96, meals: 68 },
  "871": { area: "Albuquerque, NM", lodging: 98, meals: 68 },
  "873": { area: "Gallup, NM", lodging: 96, meals: 66 },
  "874": { area: "Farmington, NM", lodging: 96, meals: 66 },
  "875": { area: "Santa Fe, NM", lodging: 125, meals: 80 },
  "877": { area: "Las Vegas, NM", lodging: 94, meals: 66 },
  "879": { area: "Las Cruces, NM", lodging: 94, meals: 66 },
  "880": { area: "Las Cruces, NM", lodging: 94, meals: 66 },
  "881": { area: "Roswell, NM", lodging: 94, meals: 66 },
  "882": { area: "Roswell, NM", lodging: 94, meals: 66 },
  "883": { area: "Alamogordo, NM", lodging: 94, meals: 66 },
  "889": { area: "Carson City, NV", lodging: 104, meals: 70 },
  "890": { area: "Las Vegas suburbs, NV", lodging: 118, meals: 76 },
  "891": { area: "Las Vegas, NV", lodging: 120, meals: 79 },
  "893": { area: "Elko, NV", lodging: 100, meals: 68 },
  "894": { area: "Reno, NV", lodging: 112, meals: 74 },
  "895": { area: "Reno, NV", lodging: 112, meals: 74 },
  "897": { area: "Carson City, NV", lodging: 104, meals: 70 },
  "898": { area: "Winnemucca, NV", lodging: 100, meals: 68 },
  // ---- California ----
  "900": { area: "Los Angeles, CA", lodging: 191, meals: 86 },
  "901": { area: "Los Angeles, CA", lodging: 191, meals: 86 },
  "902": { area: "Los Angeles (Westside), CA", lodging: 175, meals: 88 },
  "903": { area: "Inglewood, CA", lodging: 191, meals: 86 },
  "904": { area: "Santa Monica, CA", lodging: 191, meals: 86 },
  "905": { area: "Torrance, CA", lodging: 155, meals: 85 },
  "906": { area: "Whittier, CA", lodging: 150, meals: 84 },
  "907": { area: "Long Beach, CA", lodging: 150, meals: 84 },
  "908": { area: "Long Beach, CA", lodging: 150, meals: 84 },
  "910": { area: "Pasadena, CA", lodging: 155, meals: 85 },
  "911": { area: "Pasadena, CA", lodging: 155, meals: 85 },
  "912": { area: "Glendale, CA", lodging: 155, meals: 85 },
  "913": { area: "San Fernando Valley, CA", lodging: 150, meals: 84 },
  "914": { area: "San Fernando Valley, CA", lodging: 150, meals: 84 },
  "915": { area: "Burbank, CA", lodging: 155, meals: 85 },
  "916": { area: "Sacramento, CA", lodging: 120, meals: 80 },
  "917": { area: "San Bernardino County, CA", lodging: 130, meals: 80 },
  "918": { area: "San Gabriel Valley, CA", lodging: 150, meals: 84 },
  "919": { area: "San Diego suburbs, CA", lodging: 145, meals: 85 },
  "920": { area: "San Diego suburbs, CA", lodging: 145, meals: 85 },
  "921": { area: "San Diego, CA", lodging: 152, meals: 88 },
  "922": { area: "Palm Springs, CA", lodging: 140, meals: 80 },
  "923": { area: "San Bernardino, CA", lodging: 120, meals: 76 },
  "924": { area: "San Bernardino, CA", lodging: 120, meals: 76 },
  "925": { area: "Riverside, CA", lodging: 135, meals: 82 },
  "926": { area: "Orange County, CA", lodging: 155, meals: 85 },
  "927": { area: "Santa Ana, CA", lodging: 155, meals: 85 },
  "928": { area: "Anaheim, CA", lodging: 150, meals: 84 },
  "930": { area: "Ventura, CA", lodging: 130, meals: 80 },
  "931": { area: "Santa Barbara, CA", lodging: 160, meals: 85 },
  "932": { area: "Bakersfield, CA", lodging: 105, meals: 72 },
  "933": { area: "Bakersfield, CA", lodging: 105, meals: 72 },
  "934": { area: "San Luis Obispo, CA", lodging: 135, meals: 80 },
  "935": { area: "Lancaster / Palmdale, CA", lodging: 115, meals: 74 },
  "936": { area: "Fresno suburbs, CA", lodging: 105, meals: 72 },
  "937": { area: "Fresno, CA", lodging: 108, meals: 72 },
  "939": { area: "Monterey, CA", lodging: 155, meals: 85 },
  "940": { area: "San Mateo County, CA", lodging: 190, meals: 92 },
  "941": { area: "San Francisco, CA", lodging: 265, meals: 92 },
  "942": { area: "Sacramento, CA", lodging: 120, meals: 80 },
  "943": { area: "Palo Alto, CA", lodging: 195, meals: 92 },
  "944": { area: "San Mateo, CA", lodging: 190, meals: 92 },
  "945": { area: "Oakland / Berkeley, CA", lodging: 175, meals: 90 },
  "946": { area: "Oakland, CA", lodging: 175, meals: 90 },
  "947": { area: "Berkeley, CA", lodging: 175, meals: 90 },
  "948": { area: "Richmond, CA", lodging: 165, meals: 88 },
  "949": { area: "Marin County, CA", lodging: 185, meals: 92 },
  "950": { area: "Santa Cruz, CA", lodging: 155, meals: 85 },
  "951": { area: "San Jose, CA", lodging: 185, meals: 92 },
  "952": { area: "Stockton, CA", lodging: 110, meals: 74 },
  "953": { area: "Modesto, CA", lodging: 105, meals: 72 },
  "954": { area: "Santa Rosa, CA", lodging: 140, meals: 82 },
  "955": { area: "Eureka, CA", lodging: 110, meals: 72 },
  "956": { area: "Sacramento suburbs, CA", lodging: 118, meals: 78 },
  "957": { area: "Sacramento suburbs, CA", lodging: 118, meals: 78 },
  "958": { area: "Sacramento, CA", lodging: 120, meals: 80 },
  "959": { area: "Yuba City, CA", lodging: 105, meals: 72 },
  // ---- Oregon / Washington / Alaska / Hawaii ----
  "970": { area: "Portland suburbs, OR", lodging: 120, meals: 78 },
  "971": { area: "Portland suburbs, OR", lodging: 120, meals: 78 },
  "972": { area: "Portland, OR", lodging: 125, meals: 82 },
  "973": { area: "Salem, OR", lodging: 108, meals: 72 },
  "974": { area: "Eugene, OR", lodging: 110, meals: 74 },
  "975": { area: "Medford, OR", lodging: 104, meals: 70 },
  "976": { area: "Klamath Falls, OR", lodging: 100, meals: 68 },
  "977": { area: "Bend, OR", lodging: 118, meals: 76 },
  "978": { area: "Pendleton, OR", lodging: 98, meals: 68 },
  "979": { area: "Ontario, OR", lodging: 98, meals: 68 },
  "980": { area: "Seattle suburbs, WA (King Co.)", lodging: 188, meals: 92 },
  "981": { area: "Seattle, WA", lodging: 188, meals: 92 },
  "982": { area: "Everett, WA", lodging: 120, meals: 80 },
  "983": { area: "Tacoma, WA", lodging: 122, meals: 80 },
  "984": { area: "Tacoma, WA", lodging: 122, meals: 80 },
  "985": { area: "Olympia, WA", lodging: 110, meals: 76 },
  "986": { area: "Vancouver, WA", lodging: 120, meals: 78 },
  "988": { area: "Wenatchee, WA", lodging: 104, meals: 72 },
  "989": { area: "Yakima, WA", lodging: 104, meals: 72 },
  "990": { area: "Spokane suburbs, WA", lodging: 100, meals: 70 },
  "991": { area: "Colville, WA", lodging: 100, meals: 70 },
  "992": { area: "Spokane, WA", lodging: 102, meals: 70 },
  "993": { area: "Tri-Cities (Kennewick), WA", lodging: 104, meals: 72 },
  "994": { area: "Wall Walla, WA", lodging: 100, meals: 70 },
  "995": { area: "Anchorage, AK", lodging: 165, meals: 87 },
  "996": { area: "Fairbanks, AK", lodging: 150, meals: 84 },
  "997": { area: "Fairbanks, AK", lodging: 150, meals: 84 },
  "998": { area: "Juneau, AK", lodging: 155, meals: 85 },
  "999": { area: "Ketchikan, AK", lodging: 150, meals: 84 },
  "967": { area: "Honolulu / Hawaii, HI", lodging: 195, meals: 105 },
  "968": { area: "Honolulu, HI", lodging: 195, meals: 105 },
  // ---- New England ----
  "010": { area: "Springfield, MA", lodging: 110, meals: 74 },
  "011": { area: "Springfield, MA", lodging: 110, meals: 74 },
  "013": { area: "Worcester suburbs, MA", lodging: 108, meals: 74 },
  "014": { area: "Lowell, MA", lodging: 125, meals: 80 },
  "015": { area: "Worcester, MA", lodging: 112, meals: 76 },
  "016": { area: "Worcester, MA", lodging: 112, meals: 76 },
  "017": { area: "Metro West Boston, MA", lodging: 165, meals: 88 },
  "018": { area: "Boston suburbs (North), MA", lodging: 165, meals: 88 },
  "019": { area: "Salem / Lawrence, MA", lodging: 150, meals: 84 },
  "020": { area: "Boston suburbs (South), MA", lodging: 150, meals: 84 },
  "021": { area: "Boston, MA", lodging: 215, meals: 92 },
  "022": { area: "Boston, MA", lodging: 215, meals: 92 },
  "023": { area: "Brockton, MA", lodging: 125, meals: 80 },
  "024": { area: "Newton / Waltham, MA", lodging: 185, meals: 90 },
  "025": { area: "Cape Cod, MA", lodging: 165, meals: 88 },
  "026": { area: "Cape Cod, MA", lodging: 165, meals: 88 },
  "027": { area: "New Bedford, MA", lodging: 115, meals: 76 },
  "028": { area: "Providence, RI", lodging: 125, meals: 80 },
  "029": { area: "Providence, RI", lodging: 125, meals: 80 },
  "030": { area: "Manchester, NH", lodging: 115, meals: 76 },
  "031": { area: "Manchester, NH", lodging: 115, meals: 76 },
  "032": { area: "Concord, NH", lodging: 110, meals: 74 },
  "033": { area: "Concord, NH", lodging: 110, meals: 74 },
  "034": { area: "Keene, NH", lodging: 108, meals: 72 },
  "035": { area: "Berlin, NH", lodging: 104, meals: 70 },
  "036": { area: "Hanover, NH", lodging: 130, meals: 80 },
  "037": { area: "Hanover, NH", lodging: 130, meals: 80 },
  "038": { area: "Portsmouth / Dover, NH", lodging: 125, meals: 78 },
  "039": { area: "Portland, ME", lodging: 118, meals: 76 },
  "040": { area: "Portland, ME", lodging: 118, meals: 76 },
  "041": { area: "Portland, ME", lodging: 118, meals: 76 },
  "042": { area: "Lewiston, ME", lodging: 104, meals: 70 },
  "043": { area: "Augusta, ME", lodging: 104, meals: 70 },
  "044": { area: "Bangor, ME", lodging: 104, meals: 70 },
  "045": { area: "Rockland, ME", lodging: 110, meals: 72 },
  "046": { area: "Bar Harbor, ME", lodging: 130, meals: 80 },
  "047": { area: "Presque Isle, ME", lodging: 100, meals: 68 },
  "048": { area: "Millinocket, ME", lodging: 100, meals: 68 },
  "050": { area: "White River Junction, VT", lodging: 118, meals: 76 },
  "051": { area: "Montpelier, VT", lodging: 112, meals: 74 },
  "052": { area: "Bennington, VT", lodging: 108, meals: 72 },
  "053": { area: "Rutland, VT", lodging: 108, meals: 72 },
  "054": { area: "Burlington, VT", lodging: 130, meals: 80 },
  "055": { area: "Burlington, VT", lodging: 130, meals: 80 },
  "056": { area: "Montpelier, VT", lodging: 112, meals: 74 },
  "057": { area: "Rutland, VT", lodging: 108, meals: 72 },
  "058": { area: "St. Johnsbury, VT", lodging: 108, meals: 72 },
  "059": { area: "Newport, VT", lodging: 108, meals: 72 },
  "060": { area: "Hartford, CT", lodging: 118, meals: 78 },
  "061": { area: "Hartford, CT", lodging: 118, meals: 78 },
  "062": { area: "Storrs, CT", lodging: 108, meals: 74 },
  "063": { area: "New London, CT", lodging: 120, meals: 78 },
  "064": { area: "New Haven suburbs, CT", lodging: 115, meals: 76 },
  "065": { area: "New Haven, CT", lodging: 120, meals: 78 },
  "066": { area: "Stamford, CT", lodging: 145, meals: 84 },
  "067": { area: "Waterbury, CT", lodging: 108, meals: 74 },
  "068": { area: "Stamford / Greenwich, CT", lodging: 155, meals: 85 },
  "069": { area: "Stamford, CT", lodging: 145, meals: 84 },
  // ---- Midwest ----
  "430": { area: "Columbus, OH", lodging: 110, meals: 70 },
  "431": { area: "Columbus, OH", lodging: 110, meals: 70 },
  "432": { area: "Columbus, OH", lodging: 110, meals: 70 },
  "433": { area: "Columbus, OH", lodging: 110, meals: 70 },
  "434": { area: "Toledo suburbs, OH", lodging: 100, meals: 68 },
  "435": { area: "Toledo, OH", lodging: 102, meals: 68 },
  "436": { area: "Toledo, OH", lodging: 102, meals: 68 },
  "437": { area: "Zanesville, OH", lodging: 96, meals: 66 },
  "438": { area: "Newark, OH", lodging: 96, meals: 66 },
  "440": { area: "Cleveland suburbs, OH", lodging: 110, meals: 70 },
  "441": { area: "Cleveland, OH", lodging: 112, meals: 72 },
  "442": { area: "Akron, OH", lodging: 104, meals: 70 },
  "443": { area: "Cleveland, OH", lodging: 112, meals: 72 },
  "444": { area: "Youngstown, OH", lodging: 96, meals: 66 },
  "445": { area: "Youngstown, OH", lodging: 96, meals: 66 },
  "446": { area: "Canton, OH", lodging: 98, meals: 68 },
  "447": { area: "Canton, OH", lodging: 98, meals: 68 },
  "448": { area: "Mansfield, OH", lodging: 96, meals: 66 },
  "449": { area: "Mansfield, OH", lodging: 96, meals: 66 },
  "450": { area: "Cincinnati, OH", lodging: 110, meals: 70 },
  "451": { area: "Cincinnati suburbs, OH", lodging: 108, meals: 70 },
  "452": { area: "Cincinnati, OH", lodging: 110, meals: 70 },
  "453": { area: "Dayton suburbs, OH", lodging: 100, meals: 68 },
  "454": { area: "Dayton, OH", lodging: 102, meals: 68 },
  "455": { area: "Springfield, OH", lodging: 96, meals: 66 },
  "456": { area: "Portsmouth, OH", lodging: 94, meals: 66 },
  "457": { area: "Athens, OH", lodging: 94, meals: 66 },
  "458": { area: "Findlay, OH", lodging: 96, meals: 66 },
  "459": { area: "Lima, OH", lodging: 96, meals: 66 },
  "460": { area: "Indianapolis suburbs, IN", lodging: 108, meals: 72 },
  "461": { area: "Indianapolis suburbs, IN", lodging: 108, meals: 72 },
  "462": { area: "Indianapolis, IN", lodging: 110, meals: 70 },
  "463": { area: "Gary / Hammond, IN", lodging: 105, meals: 70 },
  "464": { area: "Gary / Hammond, IN", lodging: 105, meals: 70 },
  "465": { area: "South Bend suburbs, IN", lodging: 98, meals: 68 },
  "466": { area: "South Bend, IN", lodging: 100, meals: 68 },
  "467": { area: "Fort Wayne suburbs, IN", lodging: 96, meals: 66 },
  "468": { area: "Fort Wayne, IN", lodging: 98, meals: 66 },
  "469": { area: "Marion, IN", lodging: 94, meals: 66 },
  "470": { area: "Cincinnati suburbs, IN", lodging: 105, meals: 70 },
  "471": { area: "New Albany, IN", lodging: 98, meals: 66 },
  "472": { area: "Columbus, IN", lodging: 96, meals: 66 },
  "473": { area: "Muncie, IN", lodging: 94, meals: 66 },
  "474": { area: "Bloomington, IN", lodging: 98, meals: 66 },
  "475": { area: "Vincennes, IN", lodging: 94, meals: 66 },
  "476": { area: "Evansville suburbs, IN", lodging: 94, meals: 66 },
  "477": { area: "Evansville, IN", lodging: 96, meals: 66 },
  "478": { area: "Terre Haute, IN", lodging: 94, meals: 66 },
  "479": { area: "Lafayette, IN", lodging: 96, meals: 66 },
  "480": { area: "Detroit suburbs, MI", lodging: 115, meals: 74 },
  "481": { area: "Ann Arbor / Detroit suburbs, MI", lodging: 118, meals: 74 },
  "482": { area: "Detroit, MI", lodging: 112, meals: 72 },
  "483": { area: "Detroit suburbs, MI", lodging: 115, meals: 74 },
  "484": { area: "Pontiac, MI", lodging: 108, meals: 72 },
  "485": { area: "Flint, MI", lodging: 98, meals: 68 },
  "486": { area: "Saginaw, MI", lodging: 96, meals: 66 },
  "487": { area: "Lansing, MI", lodging: 100, meals: 68 },
  "488": { area: "Lansing, MI", lodging: 100, meals: 68 },
  "489": { area: "Lansing, MI", lodging: 100, meals: 68 },
  "490": { area: "Kalamazoo, MI", lodging: 98, meals: 68 },
  "491": { area: "Kalamazoo, MI", lodging: 98, meals: 68 },
  "492": { area: "Jackson, MI", lodging: 96, meals: 66 },
  "493": { area: "Grand Rapids suburbs, MI", lodging: 100, meals: 68 },
  "494": { area: "Grand Rapids suburbs, MI", lodging: 100, meals: 68 },
  "495": { area: "Grand Rapids, MI", lodging: 102, meals: 68 },
  "496": { area: "Traverse City, MI", lodging: 104, meals: 70 },
  "497": { area: "Petoskey, MI", lodging: 104, meals: 70 },
  "498": { area: "Marquette, MI", lodging: 100, meals: 68 },
  "499": { area: "Sault Ste. Marie, MI", lodging: 96, meals: 66 },
  "500": { area: "Des Moines, IA", lodging: 100, meals: 68 },
  "501": { area: "Des Moines, IA", lodging: 100, meals: 68 },
  "502": { area: "Des Moines suburbs, IA", lodging: 100, meals: 68 },
  "503": { area: "Des Moines, IA", lodging: 100, meals: 68 },
  "504": { area: "Fort Dodge, IA", lodging: 94, meals: 64 },
  "505": { area: "Fort Dodge, IA", lodging: 94, meals: 64 },
  "506": { area: "Waterloo / Cedar Falls, IA", lodging: 94, meals: 64 },
  "507": { area: "Mason City, IA", lodging: 94, meals: 64 },
  "508": { area: "Marshalltown, IA", lodging: 94, meals: 64 },
  "510": { area: "Sioux City, IA", lodging: 94, meals: 64 },
  "511": { area: "Sioux City, IA", lodging: 94, meals: 64 },
  "512": { area: "Sioux City, IA", lodging: 94, meals: 64 },
  "513": { area: " Council Bluffs, IA", lodging: 98, meals: 66 },
  "514": { area: "Council Bluffs, IA", lodging: 98, meals: 66 },
  "515": { area: "Omaha suburbs, IA", lodging: 100, meals: 68 },
  "516": { area: "Omaha suburbs, IA", lodging: 100, meals: 68 },
  "520": { area: "Dubuque, IA", lodging: 94, meals: 64 },
  "521": { area: "Dubuque, IA", lodging: 94, meals: 64 },
  "522": { area: "Iowa City, IA", lodging: 96, meals: 66 },
  "523": { area: "Iowa City, IA", lodging: 96, meals: 66 },
  "524": { area: "Cedar Rapids, IA", lodging: 96, meals: 66 },
  "525": { area: "Ottumwa, IA", lodging: 94, meals: 64 },
  "526": { area: "Keokuk, IA", lodging: 94, meals: 64 },
  "527": { area: "Davenport, IA", lodging: 96, meals: 66 },
  "528": { area: "Davenport, IA", lodging: 96, meals: 66 },
  "530": { area: "Milwaukee suburbs, WI", lodging: 108, meals: 72 },
  "531": { area: "Milwaukee suburbs, WI", lodging: 108, meals: 72 },
  "532": { area: "Milwaukee, WI", lodging: 110, meals: 72 },
  "533": { area: "Madison suburbs, WI", lodging: 104, meals: 70 },
  "534": { area: "Madison, WI", lodging: 106, meals: 70 },
  "535": { area: "Madison, WI", lodging: 106, meals: 70 },
  "537": { area: "Madison, WI", lodging: 106, meals: 70 },
  "538": { area: "Platteville, WI", lodging: 94, meals: 64 },
  "539": { area: "Fond du Lac, WI", lodging: 96, meals: 66 },
  "540": { area: "Eau Claire, WI", lodging: 96, meals: 66 },
  "541": { area: "Green Bay suburbs, WI", lodging: 96, meals: 66 },
  "542": { area: "Sheboygan, WI", lodging: 96, meals: 66 },
  "543": { area: "Green Bay, WI", lodging: 98, meals: 66 },
  "544": { area: "Wausau, WI", lodging: 96, meals: 66 },
  "545": { area: "Rhineland, WI", lodging: 94, meals: 64 },
  "546": { area: "La Crosse, WI", lodging: 96, meals: 66 },
  "547": { area: "Eau Claire, WI", lodging: 96, meals: 66 },
  "548": { area: "Superior, WI", lodging: 94, meals: 64 },
  "549": { area: "Appleton / Oshkosh, WI", lodging: 96, meals: 66 },
  "550": { area: "Minneapolis suburbs, MN", lodging: 125, meals: 78 },
  "551": { area: "St. Paul, MN", lodging: 128, meals: 78 },
  "553": { area: "Minneapolis suburbs, MN", lodging: 125, meals: 78 },
  "554": { area: "Minneapolis, MN", lodging: 130, meals: 79 },
  "555": { area: "Minneapolis, MN", lodging: 130, meals: 79 },
  "556": { area: "Duluth suburbs, MN", lodging: 98, meals: 66 },
  "557": { area: "Duluth, MN", lodging: 100, meals: 66 },
  "558": { area: "Duluth, MN", lodging: 100, meals: 66 },
  "559": { area: "Rochester, MN", lodging: 105, meals: 70 },
  "560": { area: "Mankato, MN", lodging: 98, meals: 66 },
  "561": { area: "Fulda / Worthington, MN", lodging: 94, meals: 64 },
  "562": { area: "Willmar, MN", lodging: 94, meals: 64 },
  "563": { area: "St. Cloud, MN", lodging: 98, meals: 66 },
  "564": { area: "Brainerd, MN", lodging: 96, meals: 66 },
  "565": { area: "Detroit Lakes, MN", lodging: 94, meals: 64 },
  "566": { area: "Bemidji, MN", lodging: 94, meals: 64 },
  "567": { area: "Moorhead, MN", lodging: 96, meals: 66 },
  "570": { area: "Sioux Falls, SD", lodging: 96, meals: 66 },
  "571": { area: "Sioux Falls, SD", lodging: 96, meals: 66 },
  "572": { area: "Watertown, SD", lodging: 92, meals: 64 },
  "573": { area: "Aberdeen, SD", lodging: 92, meals: 64 },
  "574": { area: "Huron, SD", lodging: 92, meals: 64 },
  "575": { area: "Pierre, SD", lodging: 92, meals: 64 },
  "576": { area: "Mobridge, SD", lodging: 92, meals: 64 },
  "577": { area: "Rapid City, SD", lodging: 94, meals: 66 },
  "580": { area: "Fargo, ND", lodging: 96, meals: 66 },
  "581": { area: "Fargo, ND", lodging: 96, meals: 66 },
  "582": { area: "Grand Forks, ND", lodging: 94, meals: 64 },
  "583": { area: "Devils Lake, ND", lodging: 92, meals: 64 },
  "584": { area: "Minot, ND", lodging: 94, meals: 64 },
  "585": { area: "Bismarck, ND", lodging: 94, meals: 64 },
  "586": { area: "Williston, ND", lodging: 96, meals: 66 },
  "587": { area: "Minot, ND", lodging: 94, meals: 64 },
  "588": { area: "Dickinson, ND", lodging: 94, meals: 64 },
  "590": { area: "Billings suburbs, MT", lodging: 96, meals: 66 },
  "591": { area: "Billings, MT", lodging: 98, meals: 66 },
  "592": { area: "Glasgow, MT", lodging: 94, meals: 64 },
  "594": { area: "Great Falls, MT", lodging: 94, meals: 64 },
  "595": { area: "Havre, MT", lodging: 94, meals: 64 },
  "596": { area: "Helena, MT", lodging: 94, meals: 64 },
  "597": { area: "Bozeman, MT", lodging: 115, meals: 74 },
  "598": { area: "Missoula, MT", lodging: 104, meals: 70 },
  "599": { area: "Kalispell, MT", lodging: 110, meals: 72 },
  "600": { area: "Chicago suburbs (North), IL", lodging: 130, meals: 82 },
  "601": { area: "Chicago suburbs (West), IL", lodging: 125, meals: 80 },
  "602": { area: "Evanston, IL", lodging: 135, meals: 82 },
  "603": { area: "Chicago (North Side), IL", lodging: 145, meals: 85 },
  "604": { area: "Chicago suburbs (South), IL", lodging: 120, meals: 78 },
  "605": { area: "Chicago suburbs (West), IL", lodging: 125, meals: 80 },
  "606": { area: "Chicago, IL", lodging: 155, meals: 87 },
  "607": { area: "Chicago (South Side), IL", lodging: 135, meals: 82 },
  "608": { area: "Chicago (Southwest Side), IL", lodging: 135, meals: 82 },
  "609": { area: "Aurora, IL", lodging: 120, meals: 78 },
  "610": { area: "Rockford, IL", lodging: 100, meals: 70 },
  "611": { area: "Rockford, IL", lodging: 100, meals: 70 },
  "612": { area: "Sterling, IL", lodging: 96, meals: 66 },
  "613": { area: "Ottawa, IL", lodging: 96, meals: 66 },
  "614": { area: "Galesburg, IL", lodging: 94, meals: 64 },
  "615": { area: "Peoria suburbs, IL", lodging: 98, meals: 68 },
  "616": { area: "Peoria, IL", lodging: 100, meals: 68 },
  "617": { area: "Bloomington-Normal, IL", lodging: 98, meals: 68 },
  "618": { area: "Champaign-Urbana, IL", lodging: 98, meals: 68 },
  "619": { area: "Decatur, IL", lodging: 94, meals: 66 },
  "620": { area: "Springfield suburbs, IL", lodging: 94, meals: 66 },
  "622": { area: "Belleville, IL", lodging: 98, meals: 68 },
  "623": { area: "Quincy, IL", lodging: 94, meals: 64 },
  "624": { area: "Effingham, IL", lodging: 94, meals: 64 },
  "625": { area: "Decatur, IL", lodging: 94, meals: 66 },
  "626": { area: "Springfield, IL", lodging: 96, meals: 68 },
  "627": { area: "Springfield, IL", lodging: 96, meals: 68 },
  "628": { area: "Mount Vernon, IL", lodging: 94, meals: 64 },
  "629": { area: "Carbondale, IL", lodging: 94, meals: 64 },
  "630": { area: "St. Louis suburbs, MO", lodging: 108, meals: 72 },
  "631": { area: "St. Louis, MO", lodging: 110, meals: 72 },
  "633": { area: "St. Charles, MO", lodging: 105, meals: 70 },
  "634": { area: "Hannibal, MO", lodging: 94, meals: 64 },
  "635": { area: "Kirksville, MO", lodging: 94, meals: 64 },
  "636": { area: "St. Louis suburbs, MO", lodging: 108, meals: 72 },
  "637": { area: "Cape Girardeau, MO", lodging: 94, meals: 64 },
  "638": { area: "Sikeston, MO", lodging: 94, meals: 64 },
  "639": { area: "Poplar Bluff, MO", lodging: 94, meals: 64 },
  "640": { area: "Kansas City suburbs, MO", lodging: 108, meals: 72 },
  "641": { area: "Kansas City, MO", lodging: 110, meals: 74 },
  "644": { area: "St. Joseph, MO", lodging: 94, meals: 64 },
  "645": { area: "St. Joseph, MO", lodging: 94, meals: 64 },
  "646": { area: "Chillicothe, MO", lodging: 94, meals: 64 },
  "647": { area: "Kansas City suburbs, MO", lodging: 105, meals: 70 },
  "648": { area: "Joplin, MO", lodging: 96, meals: 66 },
  "649": { area: "Kansas City, MO", lodging: 110, meals: 74 },
  "650": { area: "Jefferson City, MO", lodging: 94, meals: 64 },
  "651": { area: "Jefferson City, MO", lodging: 94, meals: 64 },
  "652": { area: "Columbia, MO", lodging: 96, meals: 66 },
  "653": { area: "Sedalia, MO", lodging: 94, meals: 64 },
  "655": { area: "Rolla, MO", lodging: 94, meals: 64 },
  "656": { area: "Springfield suburbs, MO", lodging: 94, meals: 64 },
  "657": { area: "Springfield, MO", lodging: 96, meals: 66 },
  "658": { area: "Springfield, MO", lodging: 96, meals: 66 },
  "660": { area: "Topeka suburbs, KS", lodging: 96, meals: 66 },
  "661": { area: "Kansas City, KS", lodging: 108, meals: 72 },
  "662": { area: "Kansas City suburbs, KS", lodging: 105, meals: 70 },
  "664": { area: "Topeka, KS", lodging: 96, meals: 66 },
  "666": { area: "Topeka, KS", lodging: 96, meals: 66 },
  "667": { area: "Pittsburg, KS", lodging: 92, meals: 64 },
  "668": { area: "Emporia, KS", lodging: 92, meals: 64 },
  "669": { area: "Salina, KS", lodging: 92, meals: 64 },
  "670": { area: "Wichita suburbs, KS", lodging: 92, meals: 64 },
  "671": { area: "Wichita, KS", lodging: 94, meals: 66 },
  "672": { area: "Wichita, KS", lodging: 94, meals: 66 },
  "673": { area: "Wichita suburbs, KS", lodging: 92, meals: 64 },
  "674": { area: "Salina, KS", lodging: 92, meals: 64 },
  "675": { area: "Garden City, KS", lodging: 92, meals: 64 },
  "676": { area: "Dodge City, KS", lodging: 92, meals: 64 },
  "677": { area: "Colby, KS", lodging: 92, meals: 64 },
  "678": { area: "Garden City, KS", lodging: 92, meals: 64 },
  "679": { area: "Liberal, KS", lodging: 92, meals: 64 },
  "680": { area: "Omaha suburbs, NE", lodging: 100, meals: 68 },
  "681": { area: "Omaha, NE", lodging: 105, meals: 70 },
  "683": { area: "Lincoln suburbs, NE", lodging: 96, meals: 66 },
  "684": { area: "Red Cloud, NE", lodging: 92, meals: 64 },
  "685": { area: "Lincoln, NE", lodging: 98, meals: 66 },
  "686": { area: "Grand Island, NE", lodging: 92, meals: 64 },
  "687": { area: "Norfolk, NE", lodging: 92, meals: 64 },
  "688": { area: "Kearney, NE", lodging: 92, meals: 64 },
  "689": { area: "Hastings, NE", lodging: 92, meals: 64 },
  "690": { area: "McCook, NE", lodging: 92, meals: 64 },
  "691": { area: "North Platte, NE", lodging: 92, meals: 64 },
  "692": { area: "O'Neill, NE", lodging: 92, meals: 64 },
  "693": { area: "Scottsbluff, NE", lodging: 92, meals: 64 },
};

/** State fallback — typical non-metro county rate per state (FY2026-ish). */
const STATE_GSA: Record<string, { lodging: number; meals: number }> = {
  AL: { lodging: 96, meals: 68 }, AK: { lodging: 130, meals: 78 }, AZ: { lodging: 105, meals: 72 },
  AR: { lodging: 94, meals: 64 }, CA: { lodging: 130, meals: 85 }, CO: { lodging: 110, meals: 70 },
  CT: { lodging: 118, meals: 76 }, DE: { lodging: 105, meals: 72 }, DC: { lodging: 195, meals: 85 },
  FL: { lodging: 122, meals: 76 }, GA: { lodging: 108, meals: 72 }, HI: { lodging: 180, meals: 95 },
  ID: { lodging: 100, meals: 68 }, IL: { lodging: 120, meals: 78 }, IN: { lodging: 104, meals: 69 },
  IA: { lodging: 98, meals: 66 }, KS: { lodging: 100, meals: 66 }, KY: { lodging: 100, meals: 68 },
  LA: { lodging: 105, meals: 72 }, ME: { lodging: 105, meals: 70 }, MD: { lodging: 130, meals: 80 },
  MA: { lodging: 150, meals: 84 }, MI: { lodging: 105, meals: 70 }, MN: { lodging: 110, meals: 72 },
  MS: { lodging: 96, meals: 64 }, MO: { lodging: 100, meals: 68 }, MT: { lodging: 100, meals: 68 },
  NE: { lodging: 100, meals: 66 }, NV: { lodging: 110, meals: 74 }, NH: { lodging: 115, meals: 72 },
  NJ: { lodging: 130, meals: 80 }, NM: { lodging: 100, meals: 68 }, NY: { lodging: 140, meals: 80 },
  NC: { lodging: 104, meals: 70 }, ND: { lodging: 102, meals: 66 }, OH: { lodging: 105, meals: 70 },
  OK: { lodging: 98, meals: 66 }, OR: { lodging: 115, meals: 75 }, PA: { lodging: 110, meals: 72 },
  RI: { lodging: 125, meals: 78 }, SC: { lodging: 105, meals: 70 }, SD: { lodging: 100, meals: 66 },
  TN: { lodging: 105, meals: 70 }, TX: { lodging: 108, meals: 72 }, UT: { lodging: 105, meals: 68 },
  VT: { lodging: 110, meals: 72 }, VA: { lodging: 115, meals: 74 }, WA: { lodging: 125, meals: 79 },
  WV: { lodging: 96, meals: 64 }, WI: { lodging: 102, meals: 68 }, WY: { lodging: 96, meals: 64 },
};

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "Washington DC", FL: "Florida", GA: "Georgia", HI: "Hawaii",
  ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

function digits(v?: string | null): string {
  return (v || "").replace(/\D/g, "");
}

/* ==================== v151 — THE GSA RATE DATABASE ====================
 * "gsa se lodging, housing dono sahi krna … jo jo milte rahe wo add krdo
 * database me": every verified ZIP rate lives in a PERSISTED database (the
 * same localStorage pattern as the other org stores), seeded with the rates
 * already found in EXACT_ZIP_OVERRIDES. New rates the admin finds land here
 * through addGsaZipOverride() — lookups check this database FIRST, so the
 * database always wins over the shipped static tiers. */

export interface GsaZipDbEntry {
  zip: string; // 5 digits
  area: string;
  lodging: number; // $/day
  meals: number; // $/day (M&IE)
}

const GSA_DB_LS = "ats_gsa_zip_db";

function loadGsaZipDb(): Record<string, GsaZipDbEntry> {
  const db: Record<string, GsaZipDbEntry> = {};
  // seed with everything already verified in the static overrides list
  for (const [zip, r] of Object.entries(EXACT_ZIP_OVERRIDES)) {
    db[zip] = { zip, area: r.area, lodging: r.lodging, meals: r.meals };
  }
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(GSA_DB_LS);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, GsaZipDbEntry>;
        for (const [zip, r] of Object.entries(parsed || {})) {
          if (/^\d{5}$/.test(zip) && r && Number.isFinite(Number(r.lodging)) && Number.isFinite(Number(r.meals))) {
            db[zip] = { zip, area: String(r.area || `ZIP ${zip}`), lodging: Number(r.lodging), meals: Number(r.meals) };
          }
        }
      }
    } catch { /* corrupted save — the seeded entries still stand */ }
  }
  return db;
}

let _gsaZipDb: Record<string, GsaZipDbEntry> | null = null;

function gsaZipDb(): Record<string, GsaZipDbEntry> {
  if (!_gsaZipDb) _gsaZipDb = loadGsaZipDb();
  return _gsaZipDb;
}

function saveGsaZipDb(db: Record<string, GsaZipDbEntry>) {
  _gsaZipDb = db;
  if (typeof window !== "undefined") window.localStorage.setItem(GSA_DB_LS, JSON.stringify(db));
}

export function listGsaZipDb(): GsaZipDbEntry[] {
  return Object.values(gsaZipDb()).sort((a, b) => a.zip.localeCompare(b.zip));
}

/** Add (or update) a found GSA rate — "jo naya mile, database me add karte raho". */
export function addGsaZipOverride(zip: string, lodging: number, meals: number, area?: string): GsaZipDbEntry {
  const z = digits(zip);
  if (z.length !== 5) throw new Error("GSA rate needs a 5-digit ZIP");
  const lod = Math.max(0, Number(lodging) || 0);
  const mea = Math.max(0, Number(meals) || 0);
  const db = { ...gsaZipDb() };
  const entry: GsaZipDbEntry = { zip: z, area: (area || "").trim() || `ZIP ${z}`, lodging: lod, meals: mea };
  db[z] = entry;
  saveGsaZipDb(db);
  return entry;
}

export function removeGsaZipOverride(zip: string): boolean {
  const z = digits(zip);
  const db = { ...gsaZipDb() };
  if (!db[z]) return false;
  delete db[z];
  saveGsaZipDb(db);
  return true;
}

/**
 * Resolve the GSA rate for a job location.
 * @param zip   5-digit ZIP (only the first 3 digits drive the metro match)
 * @param state 2-letter state code — used for the fallback tier & area label
 */
export function lookupGsaByZip(zip?: string | null, state?: string | null): GsaLookup {
  const z = digits(zip);
  // Tier 0 — the PERSISTED GSA database first (the admin's found-and-saved
  // rates always win), then the shipped exact-ZIP list.
  const dbHit = z.length === 5 ? gsaZipDb()[z] : undefined;
  if (dbHit) {
    return { ...dbHit, source: "zip", zip3: z.slice(0, 3) };
  }
  if (z.length === 5 && EXACT_ZIP_OVERRIDES[z]) {
    return { ...EXACT_ZIP_OVERRIDES[z], source: "zip", zip3: z.slice(0, 3) };
  }
  if (z.length >= 3) {
    const zip3 = z.slice(0, 3);
    const metro = ZIP3_GSA[zip3];
    if (metro) return { ...metro, source: "metro", zip3 };
  }
  const st = (state || "").trim().toUpperCase().slice(0, 2);
  if (z.length === 5) {
    // ZIP exists but no metro entry — use the state tier with the ZIP noted.
    const s = STATE_GSA[st];
    if (s) {
      return {
        lodging: s.lodging, meals: s.meals,
        area: `State rate — ${STATE_NAMES[st] || st} (ZIP ${z.slice(0, 3)}xx)`,
        source: "state", zip3: z.slice(0, 3),
      };
    }
  }
  if (st && STATE_GSA[st]) {
    return {
      lodging: STATE_GSA[st].lodging, meals: STATE_GSA[st].meals,
      area: `State rate — ${STATE_NAMES[st] || st}`,
      source: "state", zip3: null,
    };
  }
  return {
    lodging: GSA_STANDARD_CONUS.lodging, meals: GSA_STANDARD_CONUS.meals,
    area: "GSA Standard CONUS", source: "standard", zip3: null,
  };
}

/** Weekly stipend housing + M&IE — GSA always pays 7 days, never worked days. */
export function weeklyGsaStipend(rate: GsaLookup): number {
  return Math.round((rate.lodging + rate.meals) * 7);
}
