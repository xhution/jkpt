const path = require("path");
const fs = require("fs");
const { chromium } = require("E:/ollama/projects/xhu-server-control-center/node_modules/playwright");

const appPath = "E:/ollama/projects/jkpt/app/index.html";
let html = fs.readFileSync(appPath, "utf8");
const marker = /render\(\);setSync\('wait'\);\r?\nboot\(\);/;
const harness = `
ME={id:'client-1',email:'client@test.local'};
PROF={id:'client-1',name:'Testklient',role:'client'};
const auth=document.querySelector('#auth');if(auth)auth.hidden=true;document.body.classList.remove('locked');
window.CLIENT_TEST={goAi:()=>{tab='ai';render();return tab}};
render();setSync('ok');
`;
if (!marker.test(html)) throw new Error("Testmarkören saknas i appen");
html = html.replace(marker, harness);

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

  await page.route("http://127.0.0.1:4178/client-test", route => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  const response = await page.goto("http://127.0.0.1:4178/client-test", { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const aiCards = await page.locator('[data-act="aiopen"]').count();
  const directRoute = await page.evaluate(() => window.CLIENT_TEST.goAi());
  const ptAssistantText = await page.getByText("AI-assistent för PT", { exact: true }).count();
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const results = path.resolve(__dirname, "..", "..", "test-results");
  fs.mkdirSync(results, { recursive: true });
  await page.screenshot({ path: path.join(results, "jkpt-client-no-ai-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  const mobileAiCards = await page.locator('[data-act="aiopen"]').count();
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.screenshot({ path: path.join(results, "jkpt-client-no-ai-mobile.png"), fullPage: true });

  if (response.status() !== 200 || aiCards !== 0 || mobileAiCards !== 0 || directRoute === "ai" || ptAssistantText !== 0 || desktopOverflow > 1 || mobileOverflow > 1 || consoleErrors.length || pageErrors.length) {
    throw new Error(JSON.stringify({ http: response.status(), aiCards, mobileAiCards, directRoute, ptAssistantText, desktopOverflow, mobileOverflow, consoleErrors, pageErrors, failedRequests }));
  }
  console.log(JSON.stringify({ http: response.status(), clientAiHidden: true, directRouteBlocked: true, desktopOverflow, mobileOverflow, consoleErrors, pageErrors }));
  await browser.close(); browser = null;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
