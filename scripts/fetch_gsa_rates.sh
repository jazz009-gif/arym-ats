#!/bin/bash
# Fetch GSA FY2026 per-diem rates (lodging + M&IE) for the cities used in the
# ATS fixture ZIP map — from federalpay.org (mirrors gsa.gov FY2026 data).
# Output: TSV lines  city<TAB>state<TAB>lodging<TAB>meals  appended to gsa_cities.tsv
CITIES=(
"albuquerque,nm" "anchorage,ak" "birmingham,al" "carlsbad,nm" "casper,wy"
"cheyenne,wy" "citrus-heights,ca" "dallas,tx" "eugene,or" "fulda,mn"
"gig-harbor,wa" "grants,nm" "hertford,nc" "hollister,ca" "idaho-falls,id"
"jamaica-plain,ma" "kennewick,wa" "kilgore,tx" "la-jara,co" "laconia,nh"
"las-vegas,nv" "lincoln,ne" "lompoc,ca" "longmont,co" "madison,wi"
"marquette,mi" "new-bedford,ma" "new-ulm,mn" "ogallala,ne" "oklahoma-city,ok"
"payson,az" "pueblo,co" "puyallup,wa" "red-bluff,ca" "roswell,nm"
"sacramento,ca" "santa-fe,nm" "santa-rosa,ca" "shreveport,la" "sierra-vista,az"
"skowhegan,me" "sulphur,la" "tahoka,tx" "tulare,ca" "turlock,ca"
"utqiagvik,ak" "waco,tx" "west-palm-beach,fl" "windom,mn" "winnfield,la"
"wolfeboro,nh" "ypsilanti,mi" "big-sandy,mt" "cresco,ia" "courtland,va"
"sheridan,wy"
)
OUT=/home/z/my-project/scripts/gsa_cities.tsv
declare -A STATE_NAME=( [al]="alabama" [ak]="alaska" [az]="arizona" [ca]="california" [co]="colorado" [fl]="florida" [ia]="iowa" [id]="idaho" [la]="louisiana" [ma]="massachusetts" [me]="maine" [mi]="michigan" [mn]="minnesota" [mt]="montana" [nc]="north-carolina" [ne]="nebraska" [nh]="new-hampshire" [nm]="new-mexico" [nv]="nevada" [ok]="oklahoma" [or]="oregon" [pa]="pennsylvania" [tx]="texas" [va]="virginia" [wa]="washington" [wi]="wisconsin" [wy]="wyoming" )
echo -e "city\tstate\tlodging\tmeals" > "$OUT"
for entry in "${CITIES[@]}"; do
  city="${entry%,*}"; st="${entry#*,}"
  full="${STATE_NAME[$st]}"
  html=$(curl -s --max-time 20 -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" "https://www.federalpay.org/perdiem/2026/${full}/${city}")
  # First two $ amounts on the page = lodging + M&IE (headline pair)
  lodging=$(echo "$html" | rg -o '\$[0-9]+' | head -1 | tr -d '$')
  meals=$(echo "$html" | rg -o '\$[0-9]+' | head -2 | tail -1 | tr -d '$')
  if [ -z "$lodging" ] || [ -z "$meals" ]; then lodging=""; meals=""; fi
  echo -e "${city}\t${st}\t${lodging}\t${meals}" | tee -a "$OUT"
  sleep 0.4
done
echo "DONE -> $OUT"
