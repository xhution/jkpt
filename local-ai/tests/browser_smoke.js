const path = require("path");
const fs = require("fs");
const { chromium } = require("E:/ollama/projects/xhu-server-control-center/node_modules/playwright");

let browser;
(async () => {
  browser = await chromium.launch({
    executablePath: "C:/Users/xhugaming/AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe",
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const consoleErrors = [], pageErrors = [], failedRequests = [];
  page.on("console", m => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", e => pageErrors.push(String(e)));
  page.on("requestfailed", r => failedRequests.push({ url: r.url(), error: r.failure()?.errorText }));

  await page.route("**/api/coach", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      mode: "program_draft",
      reply: "Jag har skapat ett säkert utkast.",
      draft: {
        status: "Väntar på Joachims godkännande",
        title: "Fotbollsstyrka",
        summary: "Två pass runt lagträningen.",
        sessions: [{ name: "Pass A", focus: "Helkropp", warmup: "10 min lugnt", exercises: [
          { name: "Knäböj", sets: "3", reps: "6", load: "RIR 2", rest: "2 min", comment: "Kontrollerad teknik" }
        ], cooldown: "Lugn nedvarvning" }],
        progression: "Öka först när alla set klaras med RIR 2.",
        nutrition: { dailyCalories: "2200 kcal", protein: "130 g", mealStructure: "Fyra måltider",
          meals: [{ name: "Frukost", suggestion: "Gröt och kvarg", purpose: "Energi till träning" }],
          hydration: "Vatten regelbundet", adjustments: "Följ vikt och ork i två veckor" },
        safetyNote: "Avbryt vid smärta.",
        joachimReview: "Belastning och placering runt match.",
        questions: [],
      },
    }),
  }));

  const response = await page.goto("http://127.0.0.1:4178/", { waitUntil: "networkidle" });
  await page.evaluate(() => { const auth = document.querySelector("#auth"); if (auth) auth.hidden = true; document.body.classList.remove("locked"); });
  await page.waitForTimeout(500);
  if (await page.locator('[data-act="aiopen"]').count() === 0) {
    throw new Error(JSON.stringify({ reason: "AI-kortet saknas", pageErrors, consoleErrors, title: await page.title(), main: await page.locator("#main").innerText().catch(() => "#main saknas") }));
  }
  await page.locator('[data-act="aiopen"]').first().evaluate(el => el.click());
  await page.waitForTimeout(500);
  if (await page.locator("#aiq").count() === 0) {
    throw new Error(JSON.stringify({ reason: "AI-vyn öppnades inte", pageErrors, consoleErrors, state: await page.evaluate(() => ({ main: document.querySelector('#main')?.innerHTML, authHidden: document.querySelector('#auth')?.hidden, bodyClass: document.body.className, tab: localStorage.getItem('lyft.tab') })) }));
  }
  await page.locator("#aiq").fill("Skapa två styrkepass som passar runt fotbollsträning och match.");
  await page.locator('[data-act="aisend"][data-mode="program_draft"]').click();
  await page.locator("#aidraft").waitFor({ state: "visible" });
  const status = await page.locator("#aidraft .tagc").innerText();
  const title = await page.locator("#aidraft h2").innerText();
  const rows = await page.locator("#aidraft tbody tr").count();
  const nutrition = await page.locator("#aidraft").getByText("Personligt kostupplägg").count();
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const results = path.resolve(__dirname, "..", "..", "test-results");
  fs.mkdirSync(results, { recursive: true });
  await page.screenshot({ path: path.join(results, "jkpt-ai-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  await page.evaluate(() => { const auth = document.querySelector("#auth"); if (auth) auth.hidden = true; document.body.classList.remove("locked"); });
  await page.locator('[data-act="aiopen"]').first().evaluate(el => el.click());
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.screenshot({ path: path.join(results, "jkpt-ai-mobile.png"), fullPage: true });
  if (response.status() !== 200 || status !== "Väntar på Joachims godkännande" || title !== "Fotbollsstyrka" || rows !== 1 || nutrition !== 1 || desktopOverflow > 1 || mobileOverflow > 1 || consoleErrors.length || pageErrors.length) {
    throw new Error(JSON.stringify({ http: response.status(), status, title, rows, nutrition, desktopOverflow, mobileOverflow, consoleErrors, pageErrors, failedRequests }));
  }
  console.log(JSON.stringify({ http: response.status(), status, title, rows, nutrition, desktopOverflow, mobileOverflow, consoleErrors, pageErrors }));
  await browser.close(); browser = null;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
