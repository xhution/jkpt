const path = require("path");
const fs = require("fs");
const { chromium } = require("E:/ollama/projects/xhu-server-control-center/node_modules/playwright");

const appPath = "E:/ollama/projects/jkpt/app/index.html";
let html = fs.readFileSync(appPath, "utf8");
const marker = /render\(\);setSync\('wait'\);\r?\nboot\(\);/;
const harness = `
ME={id:'client-1',email:'client@test.local'};
PROF={id:'client-1',name:'Testklient',role:'client'};
S.myprof={age:'42',sex:'m',h:'182',w:'84',goal:'kondition',lvl:'van',eq:'gym',inj:'Inga kända'};S.bw=[{d:'2026-11-28',kg:84}];S.plan=[['run'],[],['bench'],[],[],[],[]];
PT={progs:[
  {id:'training-1',kind:'training',title:'Mitt träningsprogram',coach_name:'Joachim',data:{days:[{n:'Helkropp',wd:'0',items:[{ex:'squat',s:3,r:'8-10',kg:'40'}]}]}},
  {id:'diet-1',kind:'diet',title:'Mitt kostschema',coach_name:'Joachim',data:{kcal:'2100',prot:'130',kolh:'250',fett:'65',week:Array.from({length:7},()=>[{n:'Frukost',dish:'Gröt och kvarg',prep:'Koka gröten och servera med kvarg och bär.',t:'Ät i lugn takt',items:[{f:'havre',g:60},{f:'kvarg',g:200},{f:'blabar',g:100}]}]),meals:[{n:'Frukost',dish:'Gröt och kvarg',prep:'Koka gröten och servera med kvarg och bär.',t:'Ät i lugn takt',items:[{f:'havre',g:60},{f:'kvarg',g:200},{f:'blabar',g:100}]}]}}
],cmts:[]};
const auth=document.querySelector('#auth');if(auth)auth.hidden=true;document.body.classList.remove('locked');
  window.CLIENT_TEST={goAi:()=>{tab='ai';render();return tab},goCost:()=>{tab='kost';render()},openDietPlan:()=>openSheet('Kostschema',dietHtml(PT.progs.find(p=>p.kind==='diet'))),goSchema:()=>{tab='schema';render()},pdfStructure:()=>{const plan=PT.progs.find(p=>p.kind==='diet'),first=plan.data.week[0][0],doc=pdfDiet(plan,'Testklient'),raw=doc.pages.flat().join(' '),legacy=pdfDiet({id:'legacy-diet',kind:'diet',title:'Äldre AI-kostplan',data:{kcal:'1.6',prot:'',meals:[{n:'Frukost',t:'Gröt och kvarg',items:[]},{n:'Lunch',t:'Proteinrik lunch',items:[]},{n:'Middag',t:'Balanserad middag',items:[]},{n:'Mellanmål',t:'Frukt och protein',items:[]}] }},'Testklient'),legacyRaw=legacy.pages.flat().join(' ');window.__legacyDoc=legacy;return {pages:doc.pages.length,dayTotals:(raw.match(/totalt/g)||[]).length,weekdays:['Tisdag','Onsdag','Torsdag','Fredag'].every(day=>raw.includes(day)),macros:['Protein','Kolh.','Fett'].every(label=>raw.includes(label)),preparation:mealPreparation(first)==='Koka gröten och servera med kvarg och bär.',legacyDayTotals:(legacyRaw.match(/totalt/g)||[]).length,legacyCompleted:legacyRaw.includes('kompletterats till en ber')&&!legacyRaw.includes('saknas'),legacyRecovered:legacyRaw.includes('Energi- och proteinm')&&!legacyRaw.includes('(1.6)'),legacyHasFoods:legacyRaw.includes('Livsmedel')}}};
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
  const homeTrainingPdf = await page.getByRole('button', { name: 'Träningsprogram', exact: true }).count();
  const homeDietPdf = await page.getByRole('button', { name: 'Kostschema', exact: true }).count();
  await page.evaluate(() => window.CLIENT_TEST.goCost());
  const costTabPdf = await page.getByRole('button', { name: 'Ladda ner kostschema som PDF', exact: true }).count();
  await page.getByRole('button', { name: 'Ladda ner kostschema som PDF', exact: true }).click();
  await page.waitForFunction(() => window.__lastPdf && window.__lastPdf.length > 100);
  const costPdfGenerated = await page.evaluate(() => String.fromCharCode(...window.__lastPdf.slice(0, 4)) === '%PDF');
  if (process.env.JKPT_PDF_QA) {
    const bytes = await page.evaluate(() => Array.from(window.__lastPdf));
    fs.mkdirSync(path.dirname(process.env.JKPT_PDF_QA), { recursive: true });
    fs.writeFileSync(process.env.JKPT_PDF_QA, Buffer.from(bytes));
  }
  const costPdfStructure = await page.evaluate(() => window.CLIENT_TEST.pdfStructure());
  await page.evaluate(() => window.CLIENT_TEST.openDietPlan());
  const preparationDetails = await page.locator('details', { hasText: 'Tillagning' }).count();
  await page.evaluate(() => closeSheet());
  if (process.env.JKPT_LEGACY_PDF_QA) {
    const bytes = await page.evaluate(() => { const s=window.__legacyDoc.build(),out=[];for(let i=0;i<s.length;i++)out.push(s.charCodeAt(i)&255);return out });
    fs.mkdirSync(path.dirname(process.env.JKPT_LEGACY_PDF_QA), { recursive: true });
    fs.writeFileSync(process.env.JKPT_LEGACY_PDF_QA, Buffer.from(bytes));
  }
  await page.evaluate(() => window.CLIENT_TEST.goSchema());
  const schemaThumbs = await page.locator('.pl .thb').count();
  const renderedSchemaThumbs = await page.locator('.pl canvas.hth[data-d="1"]').count();
  await page.locator('.pl .thb').first().click();
  const exerciseSheet = await page.locator('#shT', { hasText: 'Löpning' }).count();
  await page.getByRole('button', { name: 'Stäng' }).click();
  const directRoute = await page.evaluate(() => window.CLIENT_TEST.goAi());
  const ptAssistantText = await page.getByText("AI-assistent för PT", { exact: true }).count();
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const results = path.resolve(__dirname, "..", "..", "test-results");
  fs.mkdirSync(results, { recursive: true });
  await page.screenshot({ path: path.join(results, "jkpt-client-no-ai-desktop.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  const mobileAiCards = await page.locator('[data-act="aiopen"]').count();
  await page.evaluate(() => window.CLIENT_TEST.goSchema());
  const mobileSchemaThumbs = await page.locator('.pl .thb').count();
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.screenshot({ path: path.join(results, "jkpt-client-schema-thumbnails-mobile.png"), fullPage: true });

  if (response.status() !== 200 || aiCards !== 0 || mobileAiCards !== 0 || directRoute === "ai" || ptAssistantText !== 0 || homeTrainingPdf !== 1 || homeDietPdf !== 1 || costTabPdf !== 1 || !costPdfGenerated || costPdfStructure.pages < 2 || costPdfStructure.dayTotals !== 7 || !costPdfStructure.weekdays || !costPdfStructure.macros || !costPdfStructure.preparation || preparationDetails < 1 || costPdfStructure.legacyDayTotals !== 7 || !costPdfStructure.legacyCompleted || !costPdfStructure.legacyRecovered || !costPdfStructure.legacyHasFoods || schemaThumbs !== 2 || renderedSchemaThumbs < 1 || exerciseSheet !== 1 || mobileSchemaThumbs !== 2 || desktopOverflow > 1 || mobileOverflow > 1 || consoleErrors.length || pageErrors.length) {
    throw new Error(JSON.stringify({ http: response.status(), aiCards, mobileAiCards, directRoute, ptAssistantText, homeTrainingPdf, homeDietPdf, costTabPdf, costPdfGenerated, costPdfStructure, preparationDetails, schemaThumbs, renderedSchemaThumbs, exerciseSheet, mobileSchemaThumbs, desktopOverflow, mobileOverflow, consoleErrors, pageErrors, failedRequests }));
  }
  console.log(JSON.stringify({ http: response.status(), clientAiHidden: true, directRouteBlocked: true, homeTrainingPdf, homeDietPdf, costTabPdf, costPdfGenerated, costPdfStructure, schemaThumbs, renderedSchemaThumbs, exerciseSheet, mobileSchemaThumbs, desktopOverflow, mobileOverflow, consoleErrors, pageErrors }));
  await browser.close(); browser = null;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
