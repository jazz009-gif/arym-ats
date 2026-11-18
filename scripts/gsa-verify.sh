#!/bin/bash
# Batch-verify FY2026 GSA per-diem rates for major metros (free path: web search → local table)
OUT=/home/z/my-project/tool-results
declare -a QUERIES=(
  "Atlanta Georgia per diem rates FY2026 Fulton County lodging M&IE"
  "Manhattan New York per diem rates FY2026 lodging"
  "Dallas Texas per diem rates FY2026 Dallas County lodging"
  "Phoenix Arizona per diem rates FY2026 Maricopa County lodging"
  "Chicago Illinois per diem rates FY2026 Cook County lodging"
  "Los Angeles California per diem rates FY2026 lodging"
  "San Francisco California per diem rates FY2026 lodging"
  "Seattle Washington per diem rates FY2026 King County lodging"
  "Denver Colorado per diem rates FY2026 lodging"
  "Boston Massachusetts per diem rates FY2026 Suffolk County lodging"
  "Miami Florida per diem rates FY2026 lodging"
  "Nashville Tennessee per diem rates FY2026 Davidson County lodging"
  "Austin Texas per diem rates FY2026 Travis County lodging"
  "San Antonio Texas per diem rates FY2026 Bexar County lodging"
  "Standard CONUS per diem FY2026 110 OR 113 lodging 68 meals"
)
i=0
for q in "${QUERIES[@]}"; do
  i=$((i+1))
  z-ai function -n web_search -a "{\"query\": \"$q\", \"num\": 4}" -o "$OUT/gsa-q$i.json" >/dev/null 2>&1
  echo "=== Q$i: $q"
  node -e "try{const r=require('$OUT/gsa-q$i.json'); r.slice(0,4).forEach(x=>console.log(' •',x.name,'—',(x.snippet||'').slice(0,160)))}catch(e){console.log(' (no results)')}"
done
