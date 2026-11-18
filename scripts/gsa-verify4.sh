#!/bin/bash
OUT=/home/z/my-project/tool-results
declare -a QUERIES=(
  "militarytoolkit \"New York, NY\" OR \"New York County\" per diem FY2026 lodging meal"
  "militarytoolkit \"Cook\" OR \"Chicago\" Illinois per diem FY2026"
  "militarytoolkit \"Suffolk\" OR \"Boston\" Massachusetts per diem FY2026"
  "militarytoolkit \"Travis\" OR \"Austin\" Texas per diem FY2026"
  "militarytoolkit \"Bexar\" OR \"San Antonio\" Texas per diem FY2026"
  "federalpay \"Manhattan\" per diem 2026 lodging rate"
)
i=60
for q in "${QUERIES[@]}"; do
  i=$((i+1))
  z-ai function -n web_search -a "{\"query\": \"$q\", \"num\": 4}" -o "$OUT/gsa-q$i.json" >/dev/null 2>&1
  echo "--- Q$i: $q"
  node -e "try{const r=require('$OUT/gsa-q$i.json'); r.slice(0,4).forEach(x=>console.log(' •',x.name,'—',(x.snippet||'').slice(0,190)))}catch(e){console.log(' (no results)')}"
done
