/* v98 PASS 3 — focused: green import loader (with throttled API) + GSA strings. */
const { chromium } = require("playwright");
const ok = (c, l) => console.log(`${c ? "✅" : "❌"} ${l}`);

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

  // throttle job creation so the green loader is visibly catchable
  await page.route("**/api/v1/jobs", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });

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

  await page.getByRole("button", { name: "Add Job", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Upload Excel/ }).click();
  await page.waitForTimeout(500);
  const dlg = page.locator("[role=dialog]").last();
  await page.evaluate(() => document.querySelector('input[type=file]').classList.remove('hidden'));
  await page.locator('input[type=file]').setInputFiles('/home/z/my-project/upload/test-jobs-v98.xlsx');
  await dlg.getByText(/rows parsed/).waitFor({ timeout: 20000 });
  await dlg.locator("input").nth(0).fill("Aya Travel");
  await dlg.getByRole("button", { name: /Freeze & preview/ }).click();
  await page.waitForTimeout(400);

  const importBtn = dlg.getByRole("button", { name: /Import 5 jobs/ });
  await importBtn.click();
  let loader = false, spinner = 0, btnTxt = "";
  for (let i = 0; i < 10 && !loader; i++) {
    btnTxt = await dlg.locator("button").last().innerText().catch(() => "");
    spinner = await dlg.locator("button .animate-spin").count();
    if (/Importing/i.test(btnTxt) || spinner > 0) loader = true;
    else await page.waitForTimeout(150);
  }
  ok(loader, `green Importing… loader visible (btn="${btnTxt.replace(/\n/g, " ").slice(0, 40)}")`);
  ok(spinner > 0, "spinner icon animating inside the import button");
  await page.waitForTimeout(6000);
  ok((await page.locator("[role=dialog]").count()) === 0, "dialog auto-closed after import");

  // deal sheet GSA
  await page.waitForTimeout(800);
  await page.locator("tbody tr", { hasText: "HMW-7701" }).first().click();
  await page.waitForTimeout(1100);
  const raw = await page.locator("tbody").innerText();
  const flat = raw.replace(/\s+/g, " ");
  ok(flat.includes("$128"), "lodging $128 shown");
  ok(flat.includes("Houston, TX (Harris County)"), "area label shown");
  const gsaLines = raw.split("\n").filter((l) => /GSA|Harris|lodging/i.test(l)).slice(0, 6);
  console.log("--- GSA-related lines in deal sheet ---");
  gsaLines.forEach((l) => console.log("   ", l.trim().slice(0, 110)));
  await page.screenshot({ path: "/home/z/my-project/tool-results/v98-deal-gsa.png" });

  await browser.close();
  console.log("\nDONE PASS 3");
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
