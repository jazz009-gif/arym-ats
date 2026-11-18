/**
 * GSA PER-DIEM OFFLINE CACHE — FY2026 (Oct 1, 2025 – Sep 30, 2026)
 * ================================================================
 * GSA ki official API PAID hai, isliye ye ZERO-COST offline cache hai.
 *
 * KAISE KAAM KARTA HAI (progressive / jese-jese naye location aate hain):
 *  1. Page pe jo bhi ZIP / city aaya, uska rate is file me save hai.
 *  2. Naya ZIP aaye jo is file me NA ho → lookup "city, st" pe girta hai,
 *     aur wo bhi na mile to GSA Standard CONUS rate use hota hai.
 *  3. Naye location ka rate add karna ho to Google pe search karo
 *     "gsa.gov per diem FY2026 <city> <state>" (ya AI se poocho) aur neeche
 *     CITY_RATES me ek line add kar do — bas, kaam ho gaya.
 *
 * DATA SOURCE: gsa.gov per-diem look-up (FY2026), manually verified.
 *   - lodging = FY2026 ki SABSE OONCHA monthly lodging rate (peak season) —
 *     travel-staffing me stipend cap ke liye peak value hi use hoti hai.
 *   - meals  = county ka M&IE tier.
 *   - "standard" = GSA Standard CONUS FY2026 ($110 lodging / $68 M&IE) —
 *     chhote gaon/kasbo ke liye GSA khud yahi deta hai.
 */

export interface GsaCachedRate {
  /** Peak (highest) FY2026 monthly lodging rate, USD/night */
  lodging: number;
  /** M&IE tier, USD/day */
  meals: number;
  /** Human-readable locality / county name */
  area: string;
  /** Fiscal year this rate belongs to */
  fy: number;
}

/** GSA Standard CONUS — FY2026: $110 lodging + $68 M&IE = $178/day */
export const GSA_STANDARD_CONUS: GsaCachedRate = {
  lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026,
};

/** State-standard rates for states where the whole state sits at standard
 *  (checked FY2026). Used before CONUS fallback when only a state is known. */
export const GSA_STATE_STANDARD: Record<string, GsaCachedRate> = {
  WY: { lodging: 110, meals: 68, area: "Wyoming (state standard)", fy: 2026 },
};

/**
 * CITY_RATES — "city, st" (lowercase) → FY2026 rate.
 * ZIP lookups resolve to a city key via GSA_ZIPS below, so adding a city here
 * automatically covers every ZIP already mapped to it.
 */
export const CITY_RATES: Record<string, GsaCachedRate> = {
  // --- Texas ---
  "houston, tx":        { lodging: 128, meals: 80, area: "Houston — Harris / Fort Bend / Montgomery, TX", fy: 2026 },
  "dallas, tx":         { lodging: 191, meals: 80, area: "Dallas County, TX", fy: 2026 },
  "waco, tx":           { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "kilgore, tx":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "tahoka, tx":         { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Colorado ---
  "denver, co":         { lodging: 215, meals: 80, area: "Denver / Aurora — Denver / Adams / Arapahoe / Jefferson, CO", fy: 2026 },
  "longmont, co":       { lodging: 173, meals: 80, area: "Boulder / Broomfield, CO", fy: 2026 },
  "pueblo, co":         { lodging: 168, meals: 86, area: "El Paso County, CO", fy: 2026 },
  "la jara, co":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Arizona ---
  "phoenix, az":        { lodging: 229, meals: 86, area: "Maricopa County, AZ", fy: 2026 },
  "payson, az":         { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "sierra vista, az":   { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- California ---
  "los angeles, ca":    { lodging: 191, meals: 86, area: "Los Angeles / Orange / Ventura, CA", fy: 2026 },
  "sacramento, ca":     { lodging: 150, meals: 86, area: "Sacramento County, CA", fy: 2026 },
  "citrus heights, ca": { lodging: 150, meals: 86, area: "Sacramento County, CA", fy: 2026 },
  "santa rosa, ca":     { lodging: 157, meals: 86, area: "Sonoma County, CA", fy: 2026 },
  "lompoc, ca":         { lodging: 262, meals: 92, area: "Santa Barbara County, CA", fy: 2026 },
  "tulare, ca":         { lodging: 131, meals: 80, area: "Tulare County, CA", fy: 2026 },
  "hollister, ca":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "red bluff, ca":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "turlock, ca":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- New Mexico ---
  "albuquerque, nm":    { lodging: 144, meals: 80, area: "Bernalillo County, NM", fy: 2026 },
  "carlsbad, nm":       { lodging: 155, meals: 74, area: "Eddy County, NM", fy: 2026 },
  "santa fe, nm":       { lodging: 167, meals: 80, area: "Santa Fe County, NM", fy: 2026 },
  "grants, nm":         { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "roswell, nm":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Nevada ---
  "las vegas, nv":      { lodging: 159, meals: 86, area: "Clark County, NV", fy: 2026 },
  // --- Massachusetts ---
  "jamaica plain, ma":  { lodging: 349, meals: 92, area: "Boston — Suffolk, city of Cambridge, MA", fy: 2026 },
  "new bedford, ma":    { lodging: 126, meals: 80, area: "Plymouth / Bristol, MA", fy: 2026 },
  // --- Wisconsin ---
  "madison, wi":        { lodging: 138, meals: 80, area: "Dane County, WI", fy: 2026 },
  // --- Michigan ---
  "ypsilanti, mi":      { lodging: 146, meals: 80, area: "Washtenaw County, MI", fy: 2026 },
  "marquette, mi":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Minnesota ---
  "fulda, mn":          { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "windom, mn":         { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "new ulm, mn":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Washington ---
  "kennewick, wa":      { lodging: 130, meals: 86, area: "Benton / Franklin, WA", fy: 2026 },
  "puyallup, wa":       { lodging: 136, meals: 86, area: "Pierce County, WA", fy: 2026 },
  "gig harbor, wa":     { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Oregon ---
  "eugene, or":         { lodging: 192, meals: 80, area: "Lane County, OR", fy: 2026 },
  // --- Alabama ---
  "birmingham, al":     { lodging: 126, meals: 80, area: "Jefferson County, AL", fy: 2026 },
  // --- Nebraska ---
  "lincoln, ne":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "ogallala, ne":       { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Oklahoma ---
  "oklahoma city, ok":  { lodging: 116, meals: 80, area: "Oklahoma County, OK", fy: 2026 },
  // --- Louisiana ---
  "shreveport, la":     { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "sulphur, la":        { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "winnfield, la":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- North Carolina / Virginia ---
  "hertford, nc":       { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "courtland, va":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Idaho / Montana / Iowa ---
  "idaho falls, id":    { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "big sandy, mt":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "cresco, ia":         { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- New Hampshire / Maine ---
  "laconia, nh":        { lodging: 182, meals: 74, area: "Belknap County, NH", fy: 2026 },
  "wolfeboro, nh":      { lodging: 161, meals: 80, area: "Carroll County, NH", fy: 2026 },
  "skowhegan, me":      { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  // --- Florida ---
  "west palm beach, fl":{ lodging: 244, meals: 86, area: "Palm Beach / Hendry, FL", fy: 2026 },
  // --- Pennsylvania ---
  "philadelphia, pa":   { lodging: 218, meals: 92, area: "Philadelphia County, PA", fy: 2026 },

  // --- v99 progressive expansion: 60 US metros (gsa.gov FY2026, fetched live) ---
  "albany, ny": { lodging: 117, meals: 86, area: "Albany — Albany, NY", fy: 2026 },
  "amarillo, tx": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "atlanta, ga": { lodging: 197, meals: 86, area: "Fulton / Dekalb — Atlanta, GA", fy: 2026 },
  "austin, tx": { lodging: 187, meals: 80, area: "Travis — Austin, TX", fy: 2026 },
  "bakersfield, ca": { lodging: 132, meals: 74, area: "Kern — Bakersfield, CA", fy: 2026 },
  "baltimore, md": { lodging: 161, meals: 80, area: "Anne Arundel — Baltimore, MD", fy: 2026 },
  "baton rouge, la": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "boise, id": { lodging: 191, meals: 86, area: "Ada — Boise, ID", fy: 2026 },
  "boston, ma": { lodging: 349, meals: 92, area: "Suffolk, city of Cambridge — Boston, MA", fy: 2026 },
  "brooklyn, ny": { lodging: 342, meals: 92, area: "Bronx / Kings / New York / Queens / Richmond — Brooklyn, NY", fy: 2026 },
  "brownsville, tx": { lodging: 140, meals: 74, area: "Cameron — Brownsville, TX", fy: 2026 },
  "buffalo, ny": { lodging: 139, meals: 80, area: "Erie — Buffalo, NY", fy: 2026 },
  "burlington, vt": { lodging: 202, meals: 86, area: "Chittenden — Burlington, VT", fy: 2026 },
  "charleston, sc": { lodging: 288, meals: 92, area: "Charleston / Berkeley / Dorchester — Charleston, SC", fy: 2026 },
  "charlotte, nc": { lodging: 131, meals: 80, area: "Mecklenburg — Charlotte, NC", fy: 2026 },
  "chicago, il": { lodging: 234, meals: 92, area: "Cook / Lake — Chicago, IL", fy: 2026 },
  "colorado springs, co": { lodging: 168, meals: 86, area: "El Paso — Colorado Springs, CO", fy: 2026 },
  "columbus, oh": { lodging: 131, meals: 80, area: "Franklin — Columbus, OH", fy: 2026 },
  "corpus christi, tx": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "detroit, mi": { lodging: 152, meals: 74, area: "Wayne — Detroit, MI", fy: 2026 },
  "el paso, tx": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "erie, pa": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "fargo, nd": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "hartford, ct": { lodging: 138, meals: 80, area: "Hartford — Hartford, CT", fy: 2026 },
  "indianapolis, in": { lodging: 133, meals: 80, area: "Marion / Hamilton — Indianapolis, IN", fy: 2026 },
  "jackson, ms": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "kansas city, mo": { lodging: 135, meals: 80, area: "Jackson / Clay / Cass / Platte — Kansas City, MO", fy: 2026 },
  "little rock, ar": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "lubbock, tx": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "manchester, nh": { lodging: 130, meals: 74, area: "Hillsborough — Manchester, NH", fy: 2026 },
  "milwaukee, wi": { lodging: 140, meals: 80, area: "Milwaukee — Milwaukee, WI", fy: 2026 },
  "minneapolis, mn": { lodging: 148, meals: 92, area: "Hennepin / Ramsey — Minneapolis, MN", fy: 2026 },
  "modesto, ca": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "nashville, tn": { lodging: 248, meals: 86, area: "Davidson — Nashville, TN", fy: 2026 },
  "new orleans, la": { lodging: 179, meals: 80, area: "Orleans / Jefferson Parishes — New Orleans, LA", fy: 2026 },
  "new york, ny": { lodging: 342, meals: 92, area: "Bronx / Kings / New York / Queens / Richmond — New York, NY", fy: 2026 },
  "omaha, ne": { lodging: 122, meals: 80, area: "Douglas — Omaha, NE", fy: 2026 },
  "orlando, fl": { lodging: 169, meals: 80, area: "Orange — Orlando, FL", fy: 2026 },
  "portland, or": { lodging: 155, meals: 86, area: "Multnomah — Portland, OR", fy: 2026 },
  "providence, ri": { lodging: 154, meals: 80, area: "Providence / Bristol — Providence, RI", fy: 2026 },
  "raleigh, nc": { lodging: 131, meals: 74, area: "Wake — Raleigh, NC", fy: 2026 },
  "rochester, ny": { lodging: 132, meals: 80, area: "Monroe — Rochester, NY", fy: 2026 },
  "saint paul, mn": { lodging: 148, meals: 92, area: "Hennepin / Ramsey — Saint Paul, MN", fy: 2026 },
  "salt lake city, ut": { lodging: 142, meals: 80, area: "Salt Lake / Tooele — Salt Lake City, UT", fy: 2026 },
  "san antonio, tx": { lodging: 161, meals: 74, area: "Bexar — San Antonio, TX", fy: 2026 },
  "san francisco, ca": { lodging: 272, meals: 92, area: "San Francisco — San Francisco, CA", fy: 2026 },
  "savannah, ga": { lodging: 176, meals: 80, area: "Chatham — Savannah, GA", fy: 2026 },
  "seattle, wa": { lodging: 248, meals: 92, area: "King — Seattle, WA", fy: 2026 },
  "sioux falls, sd": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "spokane, wa": { lodging: 126, meals: 86, area: "Spokane — Spokane, WA", fy: 2026 },
  "stockton, ca": { lodging: 132, meals: 74, area: "San Joaquin — Stockton, CA", fy: 2026 },
  "syracuse, ny": { lodging: 122, meals: 80, area: "Onondaga / Oswego — Syracuse, NY", fy: 2026 },
  "tampa, fl": { lodging: 200, meals: 80, area: "Pinellas / Hillsborough — Tampa, FL", fy: 2026 },
  "tucson, az": { lodging: 171, meals: 80, area: "Pima — Tucson, AZ", fy: 2026 },
  "tulsa, ok": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },
  "washington, dc": { lodging: 276, meals: 92, area: "Washington DC (also the cities of Alexandria, Falls Church and Fairfax, and the counties of Arlington and Fair", fy: 2026 },
  "wichita, ks": { lodging: 110, meals: 68, area: "GSA Standard CONUS", fy: 2026 },

  // --- Alaska (non-CONUS) ---
  "anchorage, ak":      { lodging: 229, meals: 125, area: "Anchorage, AK", fy: 2026 },
};

/**
 * GSA_ZIPS — ZIP → "city, st" key (CITY_RATES ki key).
 * Ye map mock-db ke CITY_ZIPS se 1:1 matched hai — naya job/location aaye to
 * dono jagah same ZIP add karte raho.
 */
export const GSA_ZIPS: Record<string, string> = {
  "87102": "albuquerque, nm", "99501": "anchorage, ak", "35203": "birmingham, al",
  "88220": "carlsbad, nm",    "82601": "casper, wy",     "82001": "cheyenne, wy",
  "95610": "citrus heights, ca", "75201": "dallas, tx",  "97401": "eugene, or",
  "56131": "fulda, mn",       "98332": "gig harbor, wa", "87020": "grants, nm",
  "27944": "hertford, nc",    "95023": "hollister, ca",  "83402": "idaho falls, id",
  "02130": "jamaica plain, ma", "99336": "kennewick, wa", "75662": "kilgore, tx",
  "81110": "la jara, co",     "03246": "laconia, nh",    "89101": "las vegas, nv",
  "68508": "lincoln, ne",     "93436": "lompoc, ca",     "80501": "longmont, co",
  "53703": "madison, wi",     "49855": "marquette, mi",  "02740": "new bedford, ma",
  "56073": "new ulm, mn",     "69153": "ogallala, ne",   "73102": "oklahoma city, ok",
  "85541": "payson, az",      "81003": "pueblo, co",     "98371": "puyallup, wa",
  "96080": "red bluff, ca",   "88201": "roswell, nm",    "95814": "sacramento, ca",
  "87501": "santa fe, nm",    "95404": "santa rosa, ca", "71101": "shreveport, la",
  "85635": "sierra vista, az", "04976": "skowhegan, me", "70663": "sulphur, la",
  "79373": "tahoka, tx",      "93274": "tulare, ca",     "95380": "turlock, ca",
  "99723": "utqiagvik, ak",   "76701": "waco, tx",       "33401": "west palm beach, fl",
  "56101": "windom, mn",      "71483": "winnfield, la",  "03894": "wolfeboro, nh",
  "48197": "ypsilanti, mi",   "59520": "big sandy, mt",  "52136": "cresco, ia",
  "23837": "courtland, va",   "82801": "sheridan, wy",
  // metros
  "77002": "houston, tx",     "80202": "denver, co",     "85001": "phoenix, az",
  "90012": "los angeles, ca", "19107": "philadelphia, pa",
  // v99 progressive expansion — metros
  "10001": "new york, ny",    "11201": "brooklyn, ny",   "60601": "chicago, il",
  "55401": "minneapolis, mn", "55102": "saint paul, mn", "30301": "atlanta, ga",
  "02108": "boston, ma",      "98101": "seattle, wa",    "94102": "san francisco, ca",
  "20001": "washington, dc",  "37201": "nashville, tn",  "28202": "charlotte, nc",
  "93701": "fresno, ca",      "33602": "tampa, fl",      "32801": "orlando, fl",
  "78701": "austin, tx",      "78205": "san antonio, tx","97201": "portland, or",
  "48226": "detroit, mi",     "43215": "columbus, oh",   "46204": "indianapolis, in",
  "21201": "baltimore, md",   "53202": "milwaukee, wi",  "85701": "tucson, az",
  "64106": "kansas city, mo", "80903": "colorado springs, co", "68102": "omaha, ne",
  "27601": "raleigh, nc",     "29401": "charleston, sc", "31401": "savannah, ga",
  "70802": "baton rouge, la", "70112": "new orleans, la","72201": "little rock, ar",
  "99201": "spokane, wa",     "83702": "boise, id",      "84101": "salt lake city, ut",
  "58102": "fargo, nd",       "57104": "sioux falls, sd","67202": "wichita, ks",
  "74101": "tulsa, ok",       "79101": "amarillo, tx",   "79401": "lubbock, tx",
  "79901": "el paso, tx",     "78401": "corpus christi, tx", "78520": "brownsville, tx",
  "93301": "bakersfield, ca", "95202": "stockton, ca",   "16501": "erie, pa",
  "12207": "albany, ny",      "14202": "buffalo, ny",    "14604": "rochester, ny",
  "13202": "syracuse, ny",    "06103": "hartford, ct",   "02903": "providence, ri",
  "05401": "burlington, vt",  "03101": "manchester, nh",
};
