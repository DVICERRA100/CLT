// Floor-by-floor outlines, in desktop Chrome against the live app: balconies over rooms on any upper floor, on part of
// an end and on drawn outlines. Uses only the controls a homeowner sees; screenshots go to ./floors/.
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173';
const output=new URL('./floors/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const results=[];let failed=0;
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(200));
async function starter(page,id){
 if(!await page.locator('#startScreen').isVisible()){await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();}
 await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
 if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const step=(page,name)=>page.locator('#stepRail [data-category="'+name+'"]').click();
const set=async(page,spec)=>{await page.locator('[data-set="'+spec+'"]').first().click();await settle(page);};
const refused=page=>page.evaluate(()=>document.getElementById('errorBanner').hidden?null:document.getElementById('errorText').textContent);
const asking=page=>page.evaluate(()=>document.getElementById('summaryCard').classList.contains('asking'));
const stored=page=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell&&o?.architecture?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc);});
const shot=(page,name)=>page.screenshot({path:new URL(name+'.png',output).pathname});
async function plans(page,name,levels){
 await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
 for(const l of levels){await page.locator('#floorStack [data-level="'+l+'"]').click();await page.waitForTimeout(500);await shot(page,name+'-plan-'+l);}
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(700);await shot(page,name+'-3d');
}
async function journey(name,fn){
 if(process.env.STERLING_QA_ONLY&&!name.includes(process.env.STERLING_QA_ONLY))return;
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});
 try{await fn(page);assert.deepEqual(errors,[],'page errors');results.push({name,status:'pass'});console.log('PASS '+name);}
 catch(e){failed++;results.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await shot(page,'failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()).catch(()=>{});}
 finally{await context.close();}
}

await journey('a three-floor house steps back on floor 3: floors 1 and 2 keep the end',async page=>{
 // The blank starter: the family home grows too tall for stock gable panels at three floors, porch or not.
 await starter(page,'blank');await step(page,'floors');await set(page,'stories:3');
 await step(page,'porch');await set(page,'porch-front:full');await set(page,'below-front:enclosed');
 assert.ok(await page.locator('[data-set="stepback-front:3"]').isVisible(),'the floor choice shows on a three-floor house');
 await set(page,'stepback-front:3');assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);
 assert.equal(p.shell.recess.front.startFloor,3);assert.equal(p.shell.recess.front.balconyFloor,3);
 assert.match(await page.locator('#houseBody').innerText(),/Floors 1–2 keep this end; floor 3 steps back/);
 await plans(page,'floor3-balcony',[1,2,3]);
});
await journey('a part-width porch becomes rooms with a balcony above',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'porch-front:part');await set(page,'below-front:enclosed');
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.recess.front.segment&&p.shell.recess.front.startFloor===2);
 await plans(page,'part-balcony',[1,2]);
});
await journey('an L-shaped house can have a balcony over rooms',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'below-front:enclosed');
 await step(page,'size');await page.locator('[data-shape="l"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.footprint,'L-shaped');assert.equal(p.shell.recess.front.startFloor,2,'the balcony stays');
 await step(page,'porch');assert.equal(await page.locator('[data-set="below-front:enclosed"]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('[data-set="below-front:enclosed"]').isDisabled(),false,'not refused on a drawn outline');
 await plans(page,'l-balcony',[1,2]);
});
fs.writeFileSync(new URL('results.json',output),JSON.stringify({created:new Date().toISOString(),url,results},null,1));
await browser.close();
console.log(failed?failed+' failed':'all '+results.length+' passed');process.exit(failed?1:0);
