/* Debug the hang: upload the CSV in the Add-Jobs import dialog, then when the
 * main thread locks up, Debugger.pause() and print the stack. */
const { chromium } = require("playwright");
const fs = require("fs");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE-ERR:", m.text().slice(0, 300)); });

  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });
  // Admin login
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForTimeout(1500);
  // Jobs
  await page.getByRole("button", { name: "Jobs", exact: true }).first().click();
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Add Job", exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Upload Excel/ }).click();
  await page.waitForTimeout(500);

  // reveal the hidden input and set the file
  await page.evaluate(() => document.querySelector('input[type=file]').classList.remove('hidden'));
  const input = page.locator('input[type=file]');
  await input.setInputFiles('/home/z/my-project/upload/test-jobs-v98.csv');
  console.log("file set — watching for hang…");

  // probe aliveness for up to 8s
  let hung = false;
  for (let i = 0; i < 16; i++) {
    const alive = await Promise.race([
      page.evaluate(() => 1).then(() => true).catch(() => false),
      new Promise((r) => setTimeout(() => r(false), 700)),
    ]);
    if (!alive) { hung = true; console.log(`HUNG at ~${(i * 0.5).toFixed(1)}s after file set`); break; }
    await page.waitForTimeout(500);
    if (i === 2) console.log("still alive @1.5s");
  }

  if (hung) {
    const cdp = await page.context().newCDPSession(page);
    const stacks = [];
    cdp.on("Debugger.paused", async (ev) => {
      const frames = ev.callFrames.slice(0, 12).map((f) => {
        const u = (f.url || "").replace(/^.*\//, "");
        return `  ${f.functionName || "(anon)"}  ${u}:${f.location.lineNumber}:${f.location.columnNumber}`;
      });
      stacks.push(frames.join("\n"));
      await cdp.send("Debugger.resume").catch(() => {});
    });
    await cdp.send("Debugger.enable");
    await new Promise((r) => setTimeout(r, 300));
    await cdp.send("Debugger.pause").catch((e) => console.log("pause failed:", e.message));
    await new Promise((r) => setTimeout(r, 1500));
    console.log("=== TOP STACK ===\n" + (stacks[0] || "(no stack captured)"));
  } else {
    console.log("NO HANG — page stayed responsive");
    const txt = await page.evaluate(() => document.body.innerText.slice(0, 600));
    console.log("PAGE TEXT:\n" + txt);
  }
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
