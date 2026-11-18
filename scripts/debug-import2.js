/* Debug 2 — after import: click row → expanded deal sheet; watch for errors. */
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 600)));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE-ERR:", m.text().slice(0, 300)); });
  page.on("response", (r) => { if (r.status() >= 400) console.log("HTTP", r.status(), r.url()); });

  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1200);

  const rows = await page.locator("tbody tr").count();
  console.log("rows in list:", rows);
  if (!rows) { console.log("list empty — nothing to expand"); await browser.close(); return; }

  // first row inner text
  console.log("ROW1:", (await page.locator("tbody tr").first().innerText()).replace(/\n/g, " | ").slice(0, 200));

  // click expand chevron (last cell button)
  const firstRow = page.locator("tbody tr").first();
  await firstRow.locator("button").last().click().catch(async () => { await firstRow.click(); });
  await page.waitForTimeout(1500);
  console.log("expanded text present:", await page.getByText(/Deal Sheet|Lodging|Weekly/i).first().isVisible().catch(() => false));
  await page.screenshot({ path: "/home/z/my-project/tool-results/debug-expand.png", fullPage: false });

  // also try Deal Sheets module on the imported job
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
