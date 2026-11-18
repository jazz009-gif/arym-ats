/* Debug 3 — full flow in ONE context: import → reload → expand row → deal sheet. */
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 600)));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE-ERR:", m.text().slice(0, 300)); });

  await page.goto("http://localhost:3000", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.removeItem("ats_admin_ingested_jobs_v2"));
  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1000);

  // import
  await page.getByRole("button", { name: "Add Job", exact: true }).click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /Upload Excel/ }).click();
  await page.waitForTimeout(400);
  const dlg = page.locator("[role=dialog]").last();
  await page.evaluate(() => document.querySelector('input[type=file]').classList.remove('hidden'));
  await page.locator('input[type=file]').setInputFiles('/home/z/my-project/upload/test-jobs-v98.xlsx');
  await dlg.getByText(/rows parsed/).waitFor({ timeout: 20000 });
  await dlg.locator("input").nth(0).fill("Aya Travel");
  await dlg.getByRole("button", { name: /Freeze & preview/ }).click();
  await page.waitForTimeout(400);
  await dlg.getByRole("button", { name: /Import \d+ jobs?/ }).click();
  await page.waitForTimeout(4000);
  console.log("after import, dialog open:", (await page.locator("[role=dialog]").count()) > 0);
  console.log("rows after import:", await page.locator("tbody tr").count());

  // RELOAD — do jobs survive?
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const adminBtn = page.getByRole("button", { name: "Admin", exact: true });
  if (await adminBtn.isVisible().catch(() => false)) {
    await adminBtn.click();
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForTimeout(1500);
  }
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1200);
  const rowsAfter = await page.locator("tbody tr").count();
  console.log("rows after reload:", rowsAfter);
  if (!rowsAfter) { await page.screenshot({ path: "/home/z/my-project/tool-results/debug-empty.png" }); await browser.close(); return; }
  console.log("ROW1:", (await page.locator("tbody tr").first().innerText()).replace(/\n/g, " | ").slice(0, 250));

  // expand row
  const firstRow = page.locator("tbody tr").first();
  await firstRow.locator("button").last().click().catch(async () => { await firstRow.click(); });
  await page.waitForTimeout(1500);
  const expandedVisible = await page.getByText(/Lodging|Weekly Stipend/i).first().isVisible().catch(() => false);
  console.log("deal sheet expanded visible:", expandedVisible);
  await page.screenshot({ path: "/home/z/my-project/tool-results/debug-expand.png" });
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
