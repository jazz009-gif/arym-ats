/* v98 E2E verification — full Add-Jobs freeze→import flow + Jobs list + GSA. */
const { chromium } = require("playwright");

const SHOT = (n) => `/home/z/my-project/tool-results/v98-${n}.png`;
const ok = (cond, label) => console.log(`${cond ? "✅" : "❌"} ${label}`);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 200)));

  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1000);

  /* ---------- 1) chooser ---------- */
  await page.getByRole("button", { name: "Add Job", exact: true }).click();
  await page.waitForTimeout(500);
  ok(await page.getByRole("button", { name: /Upload Excel/ }).isVisible(), "chooser shows Upload Excel");
  ok(await page.getByRole("button", { name: /Create manually/ }).isVisible(), "chooser shows Create manually");
  await page.screenshot({ path: SHOT("chooser") });

  /* ---------- 2) upload the xlsx ---------- */
  await page.getByRole("button", { name: /Upload Excel/ }).click();
  await page.waitForTimeout(500);
  const dlg = page.locator("[role=dialog]").last();
  const box = await dlg.boundingBox();
  ok(box && Math.abs(box.width / 1600 - 0.8) < 0.02, `dialog width = 80% of screen (${box && Math.round((box.width / 1600) * 100)}%)`);
  ok(box && Math.abs(box.height / 900 - 0.8) < 0.02, `dialog height = 80% of screen (${box && Math.round((box.height / 900) * 100)}%)`);
  await page.evaluate(() => document.querySelector('input[type=file]').classList.remove('hidden'));
  await page.locator('input[type=file]').setInputFiles('/home/z/my-project/upload/test-jobs-v98.xlsx');
  await dlg.getByText(/rows parsed/).waitFor({ timeout: 20000 });
  const fileBar = await dlg.getByText(/rows parsed/).innerText();
  ok(fileBar.includes("5 rows parsed"), `file bar: ${fileBar.replace(/\n/g, " ")}`);
  ok((await dlg.getByText("Reading your file…").count()) === 0, "green parsing loader cleared");

  /* ---------- 3) mapping auto-suggestion ---------- */
  const mapVal = async (col) => {
    const row = dlg.locator("tr", { hasText: col }).first();
    return (await row.locator("td").nth(2).innerText()).trim();
  };
  for (const [col, want] of [
    ["Job ID", "Job ID (client's)"],
    ["Profession", "Profession ★"],
    ["Specialty", "Specialty"],
    ["Job Title", "Job Title / Position (auto-split)"],
    ["Hot Job", "Hot Job"],
    ["Overtime Rate", "Overtime Rate $/hr"],
    ["Holiday Rate", "Holiday Rate $/hr"],
    ["Call Back Rate", "Call Back Rate $/hr"],
    ["Job Posted", "Job Posted"],
  ]) {
    const got = await mapVal(col);
    ok(got.startsWith(want.replace(" ★", "")), `auto-map "${col}" → ${got || "(— ignore —)"}`);
  }
  // client name prefilled from the (absent) client column → empty; type it
  const clientBox = dlg.locator("input").nth(0);
  ok((await clientBox.inputValue()) === "", "Client name box empty (no client column in file)");
  await clientBox.fill("Aya Travel");
  await dlg.screenshot({ path: SHOT("mapping") });

  /* ---------- 4) freeze & preview (5 rows, jobs-list style) ---------- */
  ok(!(await dlg.getByRole("button", { name: /Import 5 jobs/ }).isEnabled()), "Import disabled before freeze");
  await dlg.getByRole("button", { name: /Freeze & preview/ }).click();
  await page.waitForTimeout(400);
  ok(await dlg.getByText(/Frozen/).first().isVisible(), "mapping shows Frozen lock chip");
  ok(await dlg.getByText(/Preview — first 5 of 5/).isVisible(), "preview header: first 5 of 5");
  ok((await dlg.getByText("+ 0 more will import the same way").count()) === 0, "no extra-rows note at exactly 5");
  const hotBadges = await dlg.locator("[role=dialog] >> text=HOT").count();
  ok(hotBadges === 2, `preview shows 2 HOT badges (got ${hotBadges})`);
  ok(await dlg.getByText("HMW-7701").first().isVisible(), "preview shows excel Job ID HMW-7701");
  ok(await dlg.getByText("RN ICU").first().isVisible(), "preview name = Profession + Specialty (RN ICU)");
  ok((await dlg.getByText("RN MedSurg").count()) > 0, "preview shows RN MedSurg");
  await dlg.screenshot({ path: SHOT("frozen-preview") });

  /* ---------- 5) import → auto-close + green loader ---------- */
  await dlg.getByRole("button", { name: /Import 5 jobs/ }).click();
  try { await dlg.getByText(/Importing 5 jobs…/).waitFor({ timeout: 2500 }); ok(true, "green Importing… loader shown"); }
  catch { ok(false, "green Importing… loader shown"); }
  await page.waitForTimeout(4000);
  ok((await page.locator("[role=dialog]").count()) === 0, "dialog auto-closed after import");
  ok(await page.getByText(/5 jobs imported/).isVisible(), "toast: 5 jobs imported");

  /* ---------- 6) jobs list: hot rows, IDs, sort, posted ---------- */
  await page.waitForTimeout(1200);
  await page.screenshot({ path: SHOT("list") });
  const firstRow = page.locator("tbody tr").first();
  ok((await firstRow.innerText()).includes("NYM-5510"), "newest Job Posted (09-27) on top — desc default");
  const hotRows = await page.locator("tbody tr", { hasText: "HMW-7701" }).first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(hotRows === "rgba(254, 242, 242, 0.7)", `hot job row is light red (${hotRows})`);
  const coldRows = await page.locator("tbody tr", { hasText: "TMH-2210" }).first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  ok(coldRows !== hotRows, `non-hot row NOT red (${coldRows})`);

  /* ---------- 7) Job ID column + Posted with time + GSA in deal sheet ---------- */
  // enable columns: Posted, Hot, Holiday, OT, Call Back
  await page.getByRole("button", { name: "Columns" }).click();
  await page.waitForTimeout(400);
  const cm = page.locator("[role=dialog]").last();
  for (const label of ["Posted", "Hot", "Holiday $/hr", "OT $/hr", "Call Back $/hr", "Job ID (Client)"]) {
    const row = cm.locator("label", { hasText: label }).first();
    if (!(await row.locator("button[role=checkbox]").getAttribute("data-state") === "checked" || (await row.locator("input").isChecked().catch(() => false)))) {
      await row.click().catch(() => {});
      await page.waitForTimeout(120);
    }
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await page.screenshot({ path: SHOT("list-columns") });
  const bodyText = await page.locator("tbody").innerText();
  ok(bodyText.includes("HMW-7701") && bodyText.includes("NYM-5510"), "Job ID column shows the excel IDs");
  ok(bodyText.includes("AM"), "Posted column shows time (AM/PM)");
  ok(bodyText.includes("$126/hr"), "OT $/hr column shows values");
  ok(bodyText.includes("$168/hr"), "Holiday $/hr column shows values");
  ok(bodyText.includes("$90/hr"), "Call Back $/hr column shows values");

  // expand Houston job → deal sheet GSA line
  await page.locator("tbody tr", { hasText: "HMW-7701" }).first().click();
  await page.waitForTimeout(900);
  const deal = await page.locator("tbody").innerText();
  ok(deal.includes("GSA max $128") || deal.includes("$128"), "deal sheet shows Houston lodging $128 (FY2026)");
  ok(deal.includes("$80"), "deal sheet shows Houston M&IE $80");
  ok(deal.includes("Houston, TX (Harris County)"), "GSA area = Houston, TX (Harris County)");
  ok(deal.includes("1,456") || deal.includes("1456"), "weekly stipend (128+80)×7 = $1,456");
  await page.screenshot({ path: SHOT("deal-gsa") });

  await browser.close();
  console.log("\nDONE");
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
