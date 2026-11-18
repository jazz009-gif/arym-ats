/* v98 E2E verification PASS 2 — corrected assertions.
 * Cleans the ingested-jobs store first, pre-enables the new columns, then runs
 * the full freeze→import flow and checks the list + deal sheet. */
const { chromium } = require("playwright");

const SHOT = (n) => `/home/z/my-project/tool-results/v98-${n}.png`;
const ok = (cond, label) => console.log(`${cond ? "✅" : "❌"} ${label}`);

const ALL_COLS = [
  ["select", true], ["job_id_posted", true], ["status", true], ["openings", false],
  ["profession", true], ["hospital", true], ["state", false], ["shift", true],
  ["weekly_gross", true], ["type", false], ["start_date", false], ["duration", false],
  ["bill_rate", true], ["end_date", false], ["client", false], ["client_id", true],
  ["posted", true], ["specialty", false], ["city", false], ["zipcode", false],
  ["recruiters", false], ["hot", true], ["holiday_rate", true], ["overtime_rate", true],
  ["call_back_rate", true], ["expand", true],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 200)));

  // clean slate for the ingested jobs + pre-enable columns
  await page.goto("http://localhost:3000", { waitUntil: "domcontentloaded" });
  await page.evaluate((cols) => {
    localStorage.removeItem("ats_admin_ingested_jobs_v2");
    localStorage.setItem("ats_jobs_columns_v2", JSON.stringify(cols.map(([id, visible]) => ({ id, visible }))));
  }, ALL_COLS);
  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1000);

  /* ---------- import flow ---------- */
  await page.getByRole("button", { name: "Add Job", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Upload Excel/ }).click();
  await page.waitForTimeout(500);
  const dlg = page.locator("[role=dialog]").last();
  await page.evaluate(() => document.querySelector('input[type=file]').classList.remove('hidden'));
  await page.locator('input[type=file]').setInputFiles('/home/z/my-project/upload/test-jobs-v98.xlsx');
  await dlg.getByText(/rows parsed/).waitFor({ timeout: 20000 });

  // client name — the admin types it
  await dlg.locator("input").nth(0).fill("Aya Travel");

  // freeze
  await dlg.getByRole("button", { name: /Freeze & preview/ }).click();
  await page.waitForTimeout(500);
  ok(await dlg.getByText("Frozen").first().isVisible(), "Frozen lock chip on mapping");
  ok(await dlg.getByText(/Preview — first 5 of 5/).isVisible(), "preview = only 5 rows (not the full table)");
  ok(await dlg.getByText("HOT", { exact: true }).count() === 2, "2 HOT badges in preview");
  const hotRowBg = await dlg.locator("div", { hasText: "HMW-7701" }).last()
    .evaluate((el) => el.className).catch(() => "");
  ok(await dlg.getByText("Posted now (import time)").count() === 0, "Job Posted comes from the file (no 'now' fallback)");
  ok(await dlg.getByText("Posted Sep 27, 2026 12:00 AM").isVisible().catch(() => false), "preview shows the excel posted date+time");
  await dlg.screenshot({ path: SHOT("frozen-preview") });

  // import
  await dlg.getByRole("button", { name: /Import 5 jobs/ }).click();
  const sawLoader = await dlg.getByText(/Importing 5 jobs/).waitFor({ timeout: 1500 }).then(() => true).catch(() => false);
  ok(sawLoader, "green Importing… loader shown");
  await page.waitForTimeout(2500);
  ok((await page.locator("[role=dialog]").count()) === 0, "dialog auto-closed after import");
  const toastHit = await page.getByText(/5 jobs imported/).first().isVisible().catch(() => false);
  ok(toastHit, "toast: 5 jobs imported");

  /* ---------- jobs list ---------- */
  await page.waitForTimeout(800);
  await page.screenshot({ path: SHOT("list") });
  const firstRow = page.locator("tbody tr").first();
  ok((await firstRow.innerText()).includes("NYM-5510"), "default sort = Job Posted desc (NYM-5510, 09-27, on top)");
  const lastRow = page.locator("tbody tr").last();
  ok((await lastRow.innerText()).includes("TMH-2210"), "oldest (TMH-2210, 09-20) at the bottom");
  const hotCls = await page.locator("tbody tr", { hasText: "HMW-7701" }).first()
    .evaluate((el) => el.className);
  ok(hotCls.includes("bg-red-50/70"), "hot job row tinted light red (bg-red-50/70)");
  const coldCls = await page.locator("tbody tr", { hasText: "TMH-2210" }).first()
    .evaluate((el) => el.className);
  ok(!coldCls.includes("bg-red-50"), "non-hot row not red");
  const hotChip = await page.locator("tbody tr", { hasText: "NYM-5510" }).first().innerText();
  ok(hotChip.includes("Hot"), "Hot chip visible on the hot row");

  /* ---------- deal sheet GSA (Houston FY2026) ---------- */
  await page.locator("tbody tr", { hasText: "HMW-7701" }).first().click();
  await page.waitForTimeout(1100);
  const expanded = await page.locator("tbody").innerText();
  ok(expanded.includes("$128"), "deal sheet lodging = $128 (Houston FY2026 — was wrongly 116)");
  ok(expanded.includes("$80"), "deal sheet M&IE = $80");
  ok(expanded.includes("Houston, TX (Harris County)"), "GSA area label correct");
  ok(expanded.includes("1,456"), "weekly stipend = (128+80)×7 = $1,456");
  await page.screenshot({ path: SHOT("deal-gsa") });

  await browser.close();
  console.log("\nDONE PASS 2");
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
