#!/bin/bash
# Fetch GSA FY2026 STATE-STANDARD per-diem rates (lodging + M&IE) — used for
# cities that don't have their own county rate (they fall back to the state standard).
STATES="al ak az ca co fl ia id la ma me mi mn mt nc ne nh nm nv ok or pa tx va wa wi wy"
OUT=/home/z/my-project/scripts/gsa_states.tsv
declare -A STATE_NAME=( [al]="alabama" [ak]="alaska" [az]="arizona" [ca]="california" [co]="colorado" [fl]="florida" [ia]="iowa" [id]="idaho" [la]="louisiana" [ma]="massachusetts" [me]="maine" [mi]="michigan" [mn]="minnesota" [mt]="montana" [nc]="north-carolina" [ne]="nebraska" [nh]="new-hampshire" [nm]="new-mexico" [nv]="nevada" [ok]="oklahoma" [or]="oregon" [pa]="pennsylvania" [tx]="texas" [va]="virginia" [wa]="washington" [wi]="wisconsin" [wy]="wyoming" )
echo -e "state\tlodging\tmeals" > "$OUT"
for st in $STATES; do
  full="${STATE_NAME[$st]}"
  html=$(curl -s --max-time 20 -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" "https://www.federalpay.org/perdiem/2026/${full}")
  lodging=$(echo "$html" | rg -o '\$[0-9]+' | head -1 | tr -d '$')
  meals=$(echo "$html" | rg -o '\$[0-9]+' | head -2 | tail -1 | tr -d '$')
  echo -e "${st}\t${lodging}\t${meals}" | tee -a "$OUT"
  sleep 0.4
done
echo "DONE -> $OUT"
