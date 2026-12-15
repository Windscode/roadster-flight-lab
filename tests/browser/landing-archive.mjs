// Real IndexedDB, real module Worker and downloaded bytes in an isolated profile.
// Generate this build's three seeds × two axes × two controllers locally.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {executeLandingTask,parseLandingArchive} from '../../dist/landing-challenge.js';
import {executeWindMatrix} from '../../dist/wind-matrix-study.js';
import {MODEL_BUILD_ID} from '../../dist/model-build.js';

const base=(process.env.HOST_URL||'http://127.0.0.1:8210/').replace(/\/$/,'');
const out=process.env.ARCHIVE_OUTPUT||'.runtime/landing-archive';
await mkdir(out,{recursive:true});
const {MODEL_VERSION}=await import('../../dist/vehicle-models.js');
const source=await executeLandingTask({yieldEvery:0});
const result=await executeWindMatrix({source,wind:{profile:'strong',seed:31701,candidateMode:'responsive'},yieldEvery:0});
const {baselineAlgorithm,candidateAlgorithm}=result.matrix.plan.frozen;
const archive={schema:'roadster.landing-library',version:1,records:result.records,
 algorithms:[baselineAlgorithm,candidateAlgorithm],windMatrices:[result.matrix]};
const raw=JSON.stringify(archive);
assert.equal(JSON.stringify(parseLandingArchive(raw)),raw);
assert.equal(archive.records.length,12);
const legacy=JSON.stringify({schema:'roadster.landing-library',version:1,records:[archive.records[0]],algorithms:[archive.records[0].algorithm.algorithm]});
await writeFile(join(out,'matrix.json'),raw);
const sha=value=>createHash('sha256').update(value).digest('hex');
const report={name:'landing-archive',driver:'landing-archive.mjs',driverSha256:sha(await readFile(new URL(import.meta.url))),
 supportSha256:sha(await readFile(new URL('./session.mjs',import.meta.url))),channel:process.env.BROWSER_CHANNEL||'msedge',
 width:1440,height:1100,webgl:false,evidence:['height-error-fixture.png','matrix-fixture.png'],schema:'roadster-landing-archive-native-2.0',startedAt:new Date().toISOString(),scope:'Native Chromium, actual research-panel module, real IndexedDB and module export Worker. An isolated page loads no vehicle or city renderer. Imported matrix contains solver records generated at runtime.',modelBuildId:MODEL_BUILD_ID,modelVersion:MODEL_VERSION,input:{archive:'strong-bench',bytes:Buffer.byteLength(raw),sha256:sha(raw),recordModel:archive.records[0].identity},checks:[],errors:[]};
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
report.browserVersion=browser.version();
const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
const harness='<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./research-console.css"><link rel="stylesheet" href="./export-download.css"><style>body{overflow:auto;background:#07121a;margin:0;padding:32px}.fixture{max-width:1320px;margin:auto;padding:24px;border:1px solid #385260;background:#101f2a;color:#d9e7eb}h1{font:20px system-ui}.fixture p{line-height:1.5}</style></head><body><article class="fixture"><h1>Landing research UI · native storage and display fixture</h1><main></main></article><script type="module">import{createLandingResearchPanel}from"./landing-research-ui.js";window.panel=createLandingResearchPanel({mount:document.querySelector("main"),getSim:()=>null,getLiveAvailable:()=>false,storage:localStorage});window.fixtureReady=true;</script></body></html>';
await context.route('**/__archive-test.html',route=>route.fulfill({contentType:'text/html',body:harness}));
const open=async()=>{const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));await page.goto(base+'/__archive-test.html',{waitUntil:'load',timeout:20000});await page.waitForFunction(()=>window.fixtureReady&&window.panel.getState().archiveReady,null,{timeout:10000});return page;};
const stored=page=>page.evaluate(()=>new Promise((resolve,reject)=>{const request=indexedDB.open('roadster-landing-results',1);request.onerror=()=>reject(request.error.message);request.onsuccess=()=>{const db=request.result,tx=db.transaction('archives','readonly'),get=tx.objectStore('archives').get('roadster-landing-research-v1');get.onsuccess=()=>{resolve(get.result??null);db.close();};get.onerror=()=>reject(get.error.message);};}));
const waitSaved=page=>page.waitForFunction(()=>!window.panel.getState().persistence.sessionOnly,null,{timeout:10000});
const bounded=(operation,ms)=>{let timer;return Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Native operation exceeded '+ms+' ms')),ms);})]).finally(()=>clearTimeout(timer));};
try{
 let page=await open();
 assert.equal(await page.evaluate(async()=>(await import('./model-build.js')).MODEL_BUILD_ID),MODEL_BUILD_ID);
 await page.evaluate(legacy=>localStorage.setItem('roadster-landing-research-v1',legacy),legacy);await page.reload({waitUntil:'load',timeout:20000});await page.waitForFunction(()=>window.panel?.getState().archiveReady,null,{timeout:10000});
 assert.equal((await page.evaluate(()=>window.panel.getState())).recordCount,1);
 const importStart=performance.now();await page.locator('[data-lr="import"]').setInputFiles(join(out,'matrix.json'));
 await page.waitForFunction(()=>window.panel.getState().recordCount===12&&!window.panel.getState().persistence.sessionOnly,null,{timeout:10000});
 const first=await stored(page);assert(first.raw.length>4*1024*1024);assert.equal(first.revision,1);
 const parsed=JSON.parse(first.raw);assert.deepEqual(parsed.records,archive.records);assert.deepEqual(parsed.windMatrices,archive.windMatrices);
 assert.equal(await page.evaluate(()=>localStorage.getItem('roadster-landing-research-v1')),legacy);
 await page.close();page=await open();assert.equal((await page.evaluate(()=>window.panel.getState())).recordCount,12);
 assert.deepEqual(await page.evaluate(()=>window.panel.getRecords()),archive.records);
 report.checks.push({name:'A complete 12-record matrix exceeding 4 MiB persists and reloads through real IndexedDB; every record and matrix matches and legacy bytes remain untouched',status:'passed',bytes:Buffer.byteLength(first.raw),revision:first.revision,wallMs:performance.now()-importStart,legacySHA256:sha(legacy),storedSHA256:sha(first.raw)});
 const sourceBefore=await page.locator('[data-lr="wind-source"]').inputValue();
 await page.locator('[data-lr-present="analysis"]').click();
 await page.locator('[data-lr="records"]').selectOption(archive.records.find(r=>r.windComparison.role==='B').id);
 await page.locator('[data-lr-present="setup"]').click();await page.locator('[data-lr="wind-profile"]').selectOption('calm');assert.equal(await page.locator('[data-lr="wind-source"]').inputValue(),sourceBefore);
 await page.locator('[data-lr="wind-profile"]').selectOption('strong');await page.locator('[data-lr="wind-direction"]').selectOption('longitudinal');assert.equal(await page.locator('[data-lr="wind-source"]').inputValue(),sourceBefore);
 await page.locator('[data-lr-present="analysis"]').click();
 const text=await page.locator('[data-lr="wind-results"]').innerText(),matrixText=await page.locator('[data-lr="wind-matrix-results"]').innerText();assert.match(text,/2\.000–6\.000 s · 480\/480/);assert.match(text,/同窗气量/);assert.match(text,/全任务气量/);assert.match(matrixText,/3\/3/);
 const savedGraph=await page.locator('[data-lr="algorithm"]').inputValue();await page.evaluate(async()=>{const {setLanguage}=await import('./i18n.js');setLanguage('en',{persist:false});});assert.equal(await page.locator('[data-lr="algorithm"]').inputValue(),savedGraph);assert.match(await page.locator('[data-lr-label="matrixTitle"]').innerText(),/distribution and failures/);await page.evaluate(async()=>{const {setLanguage}=await import('./i18n.js');setLanguage('zh',{persist:false});});
 await page.locator('.lr-wind-results').screenshot({path:out+'/height-error-fixture.png',timeout:20000});await page.locator('.lr-wind-matrix-results').screenshot({path:out+'/matrix-fixture.png',timeout:20000});
 report.checks.push({name:'Inspecting B and changing wind strength/direction retains the explicit A source; complete-window gas and full-task gas remain separate, labels switch language without modifying the controller',status:'passed',sourceId:sourceBefore,selectedId:await page.locator('[data-lr="records"]').inputValue(),matrixText});
 const pending=page.waitForEvent('download',{timeout:30000}),downloadStart=performance.now();await page.locator('[data-lr-action="export"]').dispatchEvent('click');const download=await pending;await bounded(download.saveAs(join(out,'exported.json')),20000);const exportedRaw=await readFile(join(out,'exported.json'),'utf8'),exported=JSON.parse(exportedRaw);assert.deepEqual(exported.records,archive.records);assert.deepEqual(exported.windMatrices,archive.windMatrices);
 const receipt=await page.evaluate(async()=>{const {getExportState}=await import('./export-download.js');return getExportState(document);});assert.equal(receipt.status,'handed-off');assert.equal(receipt.browserCompletion,'unobservable');
 report.checks.push({name:'The task-library UI exports the full archive through its real Worker, browser download event and bounded disk save; original solver records match',status:'passed',filename:download.suggestedFilename(),downloadAndSaveMs:performance.now()-downloadStart,bytes:Buffer.byteLength(exportedRaw),sha256:sha(exportedRaw),applicationReceipt:receipt,browserDownloadObserved:true,testDiskSaveObserved:true});
 const stale=await open();await page.locator('[data-lr-action="save"]').dispatchEvent('click');await waitSaved(page);const newest=await stored(page);assert.equal(newest.revision,2);
 await stale.locator('[data-lr-action="save"]').dispatchEvent('click');await stale.waitForFunction(()=>/Another page updated/.test(window.panel.getState().persistence.message),null,{timeout:10000});const rejected=await stale.evaluate(()=>window.panel.getState());assert(rejected.persistence.sessionOnly);assert.equal((await stored(page)).raw,newest.raw);assert.equal(await stale.evaluate(()=>localStorage.getItem('roadster-landing-research-v1')),legacy);
 report.checks.push({name:'A stale second page cannot overwrite a newer committed archive; its current work is explicitly unsaved and legacy data stays intact',status:'passed',committedRevision:newest.revision,message:rejected.persistence.message});await stale.close();
 const protections=await page.evaluate(async()=>{
  const {createLandingArchiveStore}=await import('./landing-archive-store.js');
  const blocked=createLandingArchiveStore({indexedDB:{open:()=>({})},parse:JSON.parse,deadlineMs:40});let blockedMessage;try{await blocked.read();}catch(error){blockedMessage=error.message;}
  const corrupt='{"unreadable-original":"keep this exact string"';
  await new Promise((resolve,reject)=>{const req=indexedDB.open('roadster-landing-results',1);req.onsuccess=()=>{const db=req.result,tx=db.transaction('archives','readwrite');tx.objectStore('archives').put({key:'protected-fixture',revision:1,raw:corrupt});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
  const adapter=createLandingArchiveStore({indexedDB,parse:JSON.parse,key:'protected-fixture'});let readMessage,writeMessage;try{await adapter.read();}catch(error){readMessage=error.message;}try{await adapter.write({replacement:true});}catch(error){writeMessage=error.message;}const protectedRaw=adapter.getProtectedRaw();adapter.close();return{blockedMessage,readMessage,writeMessage,protectedRaw,corrupt};
 });assert.match(protections.blockedMessage,/exceeded 40 ms/);assert.match(protections.writeMessage,/protected/);assert.equal(protections.protectedRaw,protections.corrupt);
 report.checks.push({name:'Unavailable asynchronous storage expires at its bounded deadline, and an invalid existing archive is retained verbatim and cannot be overwritten',status:'passed',...protections});
 assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure={message:error.message,stack:error.stack};process.exitCode=1;}finally{report.finishedAt=new Date().toISOString();await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n');await browser.close();}
console.log(JSON.stringify({status:report.status,checks:report.checks.length,errors:report.errors,failure:report.failure?.message}));
