import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const output=process.env.STERLING_QA_OUTPUT??path.join(os.tmpdir(),'sterling-builder-review');
fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.STERLING_QA_CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const report={checks:[],errors:[]};
const read=page=>page.evaluate(()=>{const r=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));return r?.draft?JSON.parse(r.draft.document).project:null;});
const cases=[
 ['Split exterior geometry controls state and use the entire edge length',async page=>{
  await page.locator('[data-select="wall-1"]').click();await page.locator('[data-form="split"] button[type="submit"]').click();
  const field=page.locator('[data-form="exterior"] [name="length"]');
  assert.equal(await field.inputValue(),'30\' 0"');assert.match(await page.locator('[data-form="exterior"]').innerText(),/full exterior edge/i);
  await field.fill('32 ft');await page.locator('[data-form="exterior"] button[type="submit"]').click();assert.equal((await read(page)).shell.length,384);
  const p=await read(page),wall=p.architecture.floors[0].walls.find(w=>w.id==='wall-1');assert.equal(Math.hypot(wall.b[0]-wall.a[0],wall.b[1]-wall.a[1]),192);
 }],
 ['Combined area, dimensions and new locks apply as one valid building',async page=>{
  await page.locator('[data-drawer="settings"]').click();const f=page.locator('[data-form="settings"]');
  await f.locator('[name="length"]').fill('40 ft');await f.locator('[name="minArea"]').fill('700');await f.locator('[name="lockLength"]').check();await f.locator('button[type="submit"]').click();
  const p=await read(page);assert.equal(p?.shell.length,480);assert.equal(p.requirements.minAreaFt2,700);assert.equal(p.requirements.lockLength,true);
  await page.locator('#undo').click();assert.equal((await read(page)).shell.length,360);
 }],
 ['Comparison exposes candidate cut, room and source evidence',async page=>{
  await page.locator('[data-drawer="review"]').click();await page.locator('#drawerBody [data-compare]').first().click({timeout:60000});
  assert.match(await page.locator('.delta-table').innerText(),/Stock cuts/);assert.match(await page.locator('.delta-table').innerText(),/Room area/);
  await page.locator('[data-proposal-evidence] summary').click();assert.match(await page.locator('[data-proposal-evidence]').innerText(),/catalog|spec/i);
 }],
 ['Escape from the focused canvas closes comparison and panel',async page=>{
  await page.locator('[data-drawer="review"]').click();await page.locator('#drawerBody [data-compare]').first().click({timeout:60000});
  await page.locator('#builderCanvas').focus();await page.keyboard.press('Escape');
  assert.equal(await page.locator('#drawer').isVisible(),false);assert.equal(await page.locator('#comparisonBadge').isVisible(),false);
 }]
];
for(const [name,run] of cases){
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(10000);
 page.on('pageerror',e=>report.errors.push(e.message));
 try{await page.goto('http://127.0.0.1:4173');await page.locator('#loading').waitFor({state:'hidden'});await run(page);report.checks.push({name,passed:true});console.log('PASS '+name);}
 catch(e){report.checks.push({name,passed:false,error:e.message});console.error('FAIL '+name+'\n'+e.message);process.exitCode=1;}
 finally{await context.close();}
}
await browser.close();report.passed=report.checks.every(c=>c.passed)&&!report.errors.length;
fs.writeFileSync(path.join(output,'review-regressions.json'),JSON.stringify(report,null,2));
