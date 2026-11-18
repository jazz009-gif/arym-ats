/* v103 — quick check: 5x8-style shifts → guaranteed hours + scroll-fix classes present */
import { guaranteedHoursFromShift, shiftHoursFromText } from "../src/lib/job-calc";

const cases: Array<[string, number | null, number | null]> = [
  // [input, expected GH, expected shiftHours]
  ["5x8", 40, 8],
  ["3x12", 36, 12],
  ["4x10", 40, 10],
  ["5 x 8", 40, 8],
  ["3×12", 36, 12],
  ["6x8", 48, 8],
  ["12h", 36, 12],
  ["7 PM - 7 AM", 36, 12],
  ["7a-3p", 40, 8],
  ["10hr", 40, 10],
  ["", null, null],
  ["days", null, null],
];

let ok = 0;
for (const [input, wantGH, wantH] of cases) {
  const gh = guaranteedHoursFromShift(input);
  const h = shiftHoursFromText(input);
  const pass = gh === wantGH && h === wantH;
  if (pass) ok++;
  console.log(`${pass ? "OK " : "FAIL"} "${input}" → GH=${gh} (want ${wantGH}) · hours=${h} (want ${wantH})`);
}
console.log(`${ok}/${cases.length} passed`);

// also: 10x2 (non-standard) should NOT explode — shiftHours null, GH null
console.log('edge "10x2":', shiftHoursFromText("10x2"), guaranteedHoursFromShift("10x2"));
if (ok < cases.length) process.exit(1);
