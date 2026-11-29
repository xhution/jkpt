const fs = require("fs");
const path = require("path");
const { chromium } = require("E:/ollama/projects/xhu-server-control-center/node_modules/playwright");

const appPath = "E:/ollama/projects/jkpt/app/index.html";
let html = fs.readFileSync(appPath, "utf8");
const marker = /render\(\);setSync\('wait'\);\r?\nboot\(\);/;
const harness = `
ME={id:'coach-1',email:'joachim@test.local'};
PROF={id:'coach-1',name:'Joachim',role:'admin'};
const TEST_CLIENTS=[
  {id:'anna-1',name:'Anna',email:'anna@test.local',role:'client',n30:3,last_workout:'2026-11-28T10:00:00Z',progs:2},
  {id:'bo-2',name:'Bo',email:'bo@test.local',role:'client',n30:1,last_workout:'2026-11-20T10:00:00Z',progs:0}
];
const TEST_STATE={
  'anna-1':{myprof:{age:'34',sex:'k',h:'170',goal:'muskler',lvl:'van',eq:'gym',inj:'Inga kända',w:'68'},bw:[{d:'2026-11-01',kg:67.2},{d:'2026-11-28',kg:68}],mat:[{d:'2026-11-28',waist:74}],food:{'2026-11-28':[]},plan:[['squat'],[],['bench'],[],[],[],[]],names:['Ben','','Överkropp','','','','']},
  'bo-2':{myprof:{age:'45',sex:'m',h:'182',goal:'halsa',lvl:'nyb',eq:'hemma',inj:'Inga kända',w:'82'},bw:[{d:'2026-11-20',kg:82}],mat:[],food:{},plan:[[],[],[],[],[],[],[]],names:['','','','','','','']}
};
const TEST_WORKOUTS={
  'anna-1':[{data:{id:'w1',date:'2026-11-28T10:00:00Z',name:'Ben',dur:52,items:[{ex:'squat',sets:[{a:60,b:6,done:true}]}]}}],
  'bo-2':[]
};
const TEST_PROGRAMS={
  'anna-1':[{id:'p1',kind:'training',title:'Styrkeblock',active:true,data:{days:[{n:'Ben',items:[{ex:'squat',s:3,r:'6-8'}]}]}},{id:'p2',kind:'diet',title:'Matplan',active:true,data:{kcal:2200,prot:130}}],
  'bo-2':[]
};
function testQuery(table){
  const q={filters:{},select(){return q},eq(k,v){q.filters[k]=v;return q},order(){return q},limit(){return q},gte(){return q},is(){return q},
    result(){const id=q.filters.user_id||q.filters.client_id;if(table==='user_state')return {data:{data:TEST_STATE[id]||{}},error:null};if(table==='workouts')return {data:TEST_WORKOUTS[id]||[],error:null};if(table==='programs')return {data:TEST_PROGRAMS[id]||[],error:null};return {data:[],error:null}},
    maybeSingle(){return Promise.resolve(q.result())},then(ok,bad){return Promise.resolve(q.result()).then(ok,bad)}};
  return q;
}
sb={auth:{getSession:async()=>({data:{session:{access_token:'test-access-token'}}})},rpc:async name=>({data:name==='pt_clients'?TEST_CLIENTS:[],error:null}),from:testQuery};
const auth=document.querySelector('#auth');if(auth)auth.hidden=true;document.body.classList.remove('locked');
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
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const consoleErrors = [], pageErrors = [];
  let posted;
  page.on("console", message => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", error => pageErrors.push(String(error)));
  await page.route("http://127.0.0.1:4178/admin-test", route => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  await page.route("**/api/health", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ok", version: "1.1.0" }) }));
  const completed = {
      mode: "program_draft", reply: "Personligt utkast skapat för Anna.",
      draft: { status: "Väntar på Joachims godkännande", title: "Annas personliga plan", summary: "Bygger på Annas mål och loggar.",
        sessions: [{ name: "Pass A", focus: "Styrka", exercises: [{ name: "Knäböj", sets: "3", reps: "6-8", load: "RIR 2", rest: "2 min", comment: "Utifrån senaste passet" }] }],
        nutrition: { dailyCalories: "2200 kcal", protein: "130 g", mealStructure: "Fyra måltider", meals: [{ name: "Frukost", suggestion: "Gröt och kvarg", purpose: "Träningsenergi" }] },
        questions: [], joachimReview: "Kontrollera belastning och energimål." }
  };
  await page.route("**/api/coach/jobs", async route => {
    posted = JSON.parse(route.request().postData());
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ status: "running", jobId: "a".repeat(32) }) });
  });
  await page.route("**/api/coach/jobs/*", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ status: "done", result: completed })
  }));

  await page.goto("http://127.0.0.1:4178/admin-test", { waitUntil: "domcontentloaded" });
  await page.locator('[data-act="aiopen"]').click();
  await page.locator("#aiclient").waitFor();
  await page.locator("#aiclient").selectOption("anna-1");
  await page.getByText("2 viktvärden").waitFor();
  await page.locator("#aiq").fill("Skapa en så välanpassad kost- och träningsplan som möjligt utifrån klientens data.");
  await page.locator('[data-act="aisend"][data-mode="program_draft"]').click();
  await page.locator(".aiwork").waitFor();
  const workVisible = await page.getByText("Arbetsstatus – ungefärligt steg").count();
  await page.locator("#aidraft").waitFor();
  const annaReply = await page.getByText("Personligt utkast skapat för Anna.").count();
  const nutrition = await page.getByText("Personligt kostupplägg").count();
  const annaProfile = posted && posted.profile;
  const results = path.resolve(__dirname, "..", "..", "test-results");
  fs.mkdirSync(results, { recursive: true });
  await page.screenshot({ path: path.join(results, "jkpt-ai-admin-client-desktop.png"), fullPage: true });

  await page.locator("#aiclient").selectOption("bo-2");
  await page.getByText("0 pass").waitFor();
  const leakedReply = await page.getByText("Personligt utkast skapat för Anna.").count();
  const currentLabel = await page.locator(".aiclient h3").innerText();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(results, "jkpt-ai-admin-client-mobile.png"), fullPage: true });
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const result = {
    clientName: annaProfile && annaProfile.clientName,
    clientId: annaProfile && annaProfile.clientId,
    goal: annaProfile && annaProfile.goal,
    sex: annaProfile && annaProfile.sex,
    height: annaProfile && annaProfile.height,
    weightHistory: annaProfile && annaProfile.bodyWeightHistory,
    requestedByCoach: annaProfile && annaProfile.requestedByCoach,
    workVisible, annaReply, nutrition, leakedReply, currentLabel, overflow, mobileOverflow, consoleErrors, pageErrors,
  };
  if (result.clientName !== "Anna" || result.clientId !== "anna-1" || result.goal !== "muskler" || result.sex !== "kvinna" || result.height !== "170 cm" || !result.weightHistory.includes("68") || result.requestedByCoach !== "Ja, skriv underlaget till Joachim" || workVisible !== 1 || annaReply !== 1 || nutrition !== 1 || leakedReply !== 0 || currentLabel !== "Bo" || overflow > 1 || mobileOverflow > 1 || consoleErrors.length || pageErrors.length) {
    throw new Error(JSON.stringify(result));
  }
  console.log(JSON.stringify(result));
  await browser.close(); browser = null;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
