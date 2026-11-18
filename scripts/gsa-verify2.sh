#!/bin/bash
OUT=/home/z/my-project/tool-results
declare -a QUERIES=(
  "New York City Manhattan per diem FY2026 lodging New York County"
  "Chicago Illinois GSA per diem FY2026 lodging M&IE"
  "Austin Texas GSA per diem FY2026 lodging Travis"
  "San Antonio Texas GSA per diem FY2026 lodging Bexar"
  "San Francisco California GSA per diem FY2026 lodging M&IE"
  "Boston Massachusetts GSA per diem FY2026 lodging Suffolk"
  "Nashville Tennessee GSA per diem FY2026 lodging"
  "Washington DC per diem FY2026 lodging"
  "Philadelphia Pennsylvania per diem FY2026 lodging"
  "Tampa Florida per diem FY2026 lodging Hillsborough"
  "Minneapolis Minnesota per diem FY2026 lodging Hennepin"
  "Las Vegas Nevada per diem FY2026 lodging Clark"
)
i=20
for q in "${QUERIES[@]}"; do
  i=$((i+1))
  z-ai function -n web_search -a "{\"query\": \"$q\", \"num\": 4}" -o "$OUT/gsa-q$i.json" >/dev/null 2>&1
  echo "=== Q$i: $q"
  node -e "try{const r=require('$OUT/gsa-q$i.json'); r.slice(0,4).forEach(x=>console.log(' •',x.name,'—',(x.snippet||'').slice(0,170)))}catch(e){console.log(' (no results)')}"
done
