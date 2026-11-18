#!/bin/bash
OUT=/home/z/my-project/tool-results
echo "=== 1) GSA Per Diem API without key (expect 401/403 -> needs free api.data.gov key)"
curl -s -m 15 -o /dev/null -w "HTTP %{http_code}\n" "https://api.gsa.gov/travel/perdiem/v2/rates/2026/10/01/TX" 2>&1
curl -s -m 15 "https://api.gsa.gov/travel/perdiem/v2/rates/2026/10/01/TX" 2>&1 | head -c 300; echo

echo "=== 2) targeted searches for remaining metros"
declare -a QUERIES=(
  "New York City per diem rates 2026 Manhattan lodging 377 OR 295 OR 288 site:federalpay.org OR \"FY 2026\""
  "Chicago Illinois per diem rates FY2026 lodging \"Cook\" 219 OR 203 OR 207"
  "Austin Texas per diem rates FY2026 lodging federalpay"
  "San Antonio Texas per diem rates FY2026 lodging federalpay"
  "Boston Massachusetts per diem rates FY2026 lodging federalpay 282 OR 264"
  "San Francisco per diem FY2026 M&IE 92 lodging 259"
  "Nashville Davidson per diem FY2026 lodging federalpay OR militarytoolkit"
  "Tampa Hillsborough per diem FY2026 lodging"
)
i=40
for q in "${QUERIES[@]}"; do
  i=$((i+1))
  z-ai function -n web_search -a "{\"query\": \"$q\", \"num\": 4}" -o "$OUT/gsa-q$i.json" >/dev/null 2>&1
  echo "--- Q$i: $q"
  node -e "try{const r=require('$OUT/gsa-q$i.json'); r.slice(0,4).forEach(x=>console.log(' •',x.name,'—',(x.snippet||'').slice(0,180)))}catch(e){console.log(' (no results)')}"
done
