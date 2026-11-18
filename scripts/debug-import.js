/* Debug — reproduce the import break: watch console + pageerror + network. */
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 500)));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("CONSOLE", m.type(), m.text().slice(0, 300)); });
  page.on("response", (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), r.url()); });

  await page.goto("http://localhost:3000", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.removeItem("ats_admin_ingested_jobs_v2");
  });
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
  try {
    await dlg.getByText(/rows parsed/).waitFor({ timeout: 20000 });
    console.log("OK parsed");
  } catch { console.log("FAIL: rows parsed never appeared"); }
  await dlg.locator("input").nth(0).fill("Aya Travel");
  await dlg.getByRole("button", { name: /Freeze & preview/ }).click();
  await page.waitForTimeout(500);
  console.log("frozen, preview visible:", await dlg.getByText(/Preview — first/).isVisible().catch(() => false));

  // import
  await dlg.getByRole("button", { name: /Import \d+ jobs?/ }).click();
  await page.waitForTimeout(5000);
  console.log("dialog still open:", (await page.locator("[role=dialog]").count()) > 0);
  console.log("toast import text:", await page.getByText(/imported|Import failed/i).first().innerText().catch(() => "(none)"));
  await page.screenshot({ path: "/home/z/my-project/tool-results/debug-import.png" });
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
