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
  'coach-1':{myprof:{age:'41',sex:'m',h:'180',goal:'muskler',lvl:'van',eq:'gym',inj:'Inga kända',w:'84'},bw:[{d:'2026-11-29',kg:84}],mat:[],food:{},plan:[['bench'],[],['squat'],[],[],[],[]],names:['Överkropp','','Ben','','','','']},
  'anna-1':{myprof:{age:'34',sex:'k',h:'170',goal:'muskler',lvl:'van',eq:'gym',inj:'Inga kända',w:'68'},bw:[{d:'2026-11-01',kg:67.2},{d:'2026-11-28',kg:68}],mat:[{d:'2026-11-28',waist:74}],food:{'2026-11-28':[]},plan:[['squat'],[],['bench'],[],[],[],[]],names:['Ben','','Överkropp','','','','']},
  'bo-2':{myprof:{age:'45',sex:'m',h:'182',goal:'halsa',lvl:'nyb',eq:'hemma',inj:'Inga kända',w:'82'},bw:[{d:'2026-11-20',kg:82}],mat:[],food:{},plan:[[],[],[],[],[],[],[]],names:['','','','','','','']}
};
const TEST_WORKOUTS={
  'coach-1':[{data:{id:'self-w1',date:'2026-11-29T08:00:00Z',name:'Överkropp',dur:61,items:[{ex:'bench',sets:[{a:90,b:6,done:true}]}]}}],
  'anna-1':[{data:{id:'w1',date:'2026-11-28T10:00:00Z',name:'Ben',dur:52,items:[{ex:'squat',sets:[{a:60,b:6,done:true}]}]}}],
  'bo-2':[]
};
const TEST_PROGRAMS={
  'coach-1':[],
  'anna-1':[{id:'p1',client_id:'anna-1',kind:'training',title:'Styrkeblock',active:true,data:{days:[{n:'Ben',items:[{ex:'squat',s:3,r:'6-8'}]}]}},{id:'p2',client_id:'anna-1',kind:'diet',title:'Matplan',active:true,data:{kcal:2200,prot:130}}],
  'bo-2':[]
};
window.TEST_PROGRAMS=TEST_PROGRAMS;
function testQuery(table){
  const q={filters:{},notFilters:{},action:'select',payload:null,select(){return q},insert(v){q.action='insert';q.payload=v;return q},update(v){q.action='update';q.payload=v;return q},eq(k,v){q.filters[k]=v;return q},neq(k,v){q.notFilters[k]=v;return q},order(){return q},limit(){return q},gte(){return q},is(){return q},
    result(){const id=q.filters.user_id||q.filters.client_id||(q.payload&&q.payload.client_id);if(table==='user_state')return {data:{data:TEST_STATE[id]||{}},error:null};if(table==='workouts')return {data:TEST_WORKOUTS[id]||[],error:null};if(table==='programs'){const rows=TEST_PROGRAMS[id]||(TEST_PROGRAMS[id]=[]);if(q.action==='insert'){const row=Object.assign({id:'new-'+(rows.length+1)},q.payload);rows.push(row);return {data:row,error:null}}if(q.action==='update'){rows.filter(p=>Object.entries(q.filters).every(([k,v])=>p[k]===v)&&Object.entries(q.notFilters).every(([k,v])=>p[k]!==v)).forEach(p=>Object.assign(p,q.payload));return {data:null,error:null}}return {data:rows.filter(p=>Object.entries(q.filters).every(([k,v])=>p[k]===v)),error:null}}return {data:[],error:null}},
    single(){return Promise.resolve(q.result())},maybeSingle(){return Promise.resolve(q.result())},then(ok,bad){return Promise.resolve(q.result()).then(ok,bad)}};
  return q;
}
window.TEST_REFRESH_CALLS=0;
sb={auth:{getSession:async()=>({data:{session:{access_token:'revoked-access-token',expires_at:Math.floor(Date.now()/1000)+3600}}}),refreshSession:async()=>{window.TEST_REFRESH_CALLS++;return {data:{session:{access_token:'refreshed-access-token',expires_at:Math.floor(Date.now()/1000)+3600}},error:null}}},rpc:async name=>({data:name==='pt_clients'?TEST_CLIENTS:[],error:null}),from:testQuery};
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
  let posted, postedAuthorization, jobStarts=0;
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
    postedAuthorization = route.request().headers().authorization;
    jobStarts++;
    if (jobStarts === 1) {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Din inloggning har gått ut." }) });
      return;
    }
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
  await page.locator('[data-act="aiapproveall"]').click();
  await page.getByRole('button', { name: 'Godkänn allt', exact: true }).click();
  await page.locator('#aidraft').waitFor({ state: 'detached' });
  const approvedDraftRemoved = await page.locator('#aidraft').count() === 0;
  const annaPrograms = await page.evaluate(() => window.TEST_PROGRAMS['anna-1']);
  const newTraining = annaPrograms.find(p => p.kind === 'training' && p.id.startsWith('new-'));
  const newDiet = annaPrograms.find(p => p.kind === 'diet' && p.id.startsWith('new-'));
  const results = path.resolve(__dirname, "..", "..", "test-results");
  fs.mkdirSync(results, { recursive: true });
  await page.screenshot({ path: path.join(results, "jkpt-ai-admin-client-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(results, "jkpt-ai-approval-mobile.png"), fullPage: true });
  const approvalMobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  await page.locator("#aiclient").selectOption("bo-2");
  await page.getByText("0 pass").waitFor();
  const leakedReply = await page.getByText("Personligt utkast skapat för Anna.").count();
  const currentLabel = await page.locator(".aiclient h3").innerText();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(results, "jkpt-ai-admin-client-mobile.png"), fullPage: true });
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.locator("#aiclient").selectOption("coach-1");
  await page.getByText("1 viktvärden").waitFor();
  const selfLabel = await page.locator(".aiclient h3").innerText();
  const selfOption = await page.locator('#aiclient option[value="coach-1"]').innerText();
  const selfPlanLabel = await page.locator('label[for="aiq"] b').innerText();
  const unexpectedConsoleErrors = consoleErrors.filter(message => !message.includes('401 (Unauthorized)'));
  const result = {
    clientName: annaProfile && annaProfile.clientName,
    clientId: annaProfile && annaProfile.clientId,
    goal: annaProfile && annaProfile.goal,
    sex: annaProfile && annaProfile.sex,
    height: annaProfile && annaProfile.height,
    weightHistory: annaProfile && annaProfile.bodyWeightHistory,
    requestedByCoach: annaProfile && annaProfile.requestedByCoach,
    retriedRejectedSession: jobStarts === 2,
    refreshedSession: await page.evaluate(() => window.TEST_REFRESH_CALLS === 1),
    refreshedAuthorization: postedAuthorization === 'Bearer refreshed-access-token',
    approvedTraining: !!(newTraining && newTraining.active && newTraining.data.days[0].items[0].ex === 'squat'),
    approvedDiet: !!(newDiet && newDiet.active && newDiet.data.kcal === '2200' && newDiet.data.meals[0].t.includes('Träningsenergi')),
    approvedDietWeek: !!(newDiet && newDiet.data.week && newDiet.data.week.length === 7 && newDiet.data.week.every(day => day.length >= 3 && day.every(meal => meal.items && meal.items.length))),
    approvedDietMacros: !!(newDiet && +newDiet.data.prot > 0 && +newDiet.data.kolh > 0 && +newDiet.data.fett > 0),
    approvedDraftRemoved,
    archivedPrevious: annaPrograms.filter(p => ['p1','p2'].includes(p.id)).every(p => p.active === false), approvalMobileOverflow,
    workVisible, annaReply, nutrition, leakedReply, currentLabel, selfLabel, selfOption, selfPlanLabel, overflow, mobileOverflow, consoleErrors, unexpectedConsoleErrors, pageErrors,
  };
  if (result.clientName !== "Anna" || result.clientId !== "anna-1" || result.goal !== "muskler" || result.sex !== "kvinna" || result.height !== "170 cm" || !result.weightHistory.includes("68") || result.requestedByCoach !== "Ja, skriv underlaget till Joachim" || !result.retriedRejectedSession || !result.refreshedSession || !result.refreshedAuthorization || !result.approvedTraining || !result.approvedDiet || !result.approvedDietWeek || !result.approvedDietMacros || !result.approvedDraftRemoved || !result.archivedPrevious || approvalMobileOverflow > 1 || workVisible !== 1 || annaReply !== 1 || nutrition !== 1 || leakedReply !== 0 || currentLabel !== "Bo" || selfLabel !== "Joachim (jag själv)" || selfOption !== "Joachim (jag själv)" || selfPlanLabel !== "Plan för Joachim (jag själv)" || overflow > 1 || mobileOverflow > 1 || unexpectedConsoleErrors.length || pageErrors.length) {
    throw new Error(JSON.stringify(result));
  }
  console.log(JSON.stringify(result));
  await browser.close(); browser = null;
})().catch(async error => { console.error(error); if (browser) await browser.close(); process.exitCode = 1; });
