import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const out=process.env.STERLING_QA_OUTPUT??path.join(os.tmpdir(),'sterling-builder-qa');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.STERLING_QA_CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const report={passed:false,checks:[],errors:[],screenshots:[]};
const check=(name)=>{report.checks.push(name);console.log('PASS '+name);};
const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
const page=await context.newPage();page.setDefaultTimeout(12000);
page.on('pageerror',e=>report.errors.push(e.message));
const read=()=>page.evaluate(()=>{const r=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));return r?.draft?JSON.parse(r.draft.document).project:null;});
const form=name=>page.locator('[data-form="'+name+'"]');
const field=(f,n)=>form(f).locator('[name="'+n+'"]');
const submit=f=>form(f).locator('button[type="submit"]').click();
const closeDrawer=async()=>{if(await page.locator('#drawer').isVisible())await page.locator('#drawerClose').click();};
const closeError=async()=>{if(await page.locator('#errorBanner').isVisible())await page.locator('#errorClose').click();};
const shot=async name=>{await page.screenshot({path:path.join(out,name)});report.screenshots.push(name);};
async function waitProject(predicate){await page.waitForFunction(predicate);}
async function drawForm(kind,a,b,name){
 await closeDrawer();await page.locator('[data-tool="'+kind+'"]').click();
 // Exact coordinates are a keyboard alternative to the same drawing commands.
 const details=page.locator('#inspector details').filter({hasText:'Enter exact coordinates'});await details.locator('summary').click();
 await field('draw','ax').fill(a[0]+' in');await field('draw','ay').fill(a[1]+' in');
 if(b){await field('draw','bx').fill(b[0]+' in');await field('draw','by').fill(b[1]+' in');}
 if(name)await field('draw','name').fill(name);await submit('draw');
}
async function planPoint(x,y){
 // Read the visible exterior line endpoints in Top view to map plan inches to
 // pointer positions. No production test hook or hidden command injection.
 return page.evaluate(({x,y})=>{
  const p=JSON.parse(JSON.parse(localStorage.getItem('sterling-house-builder-v3')).draft.document).project;
  const f=p.architecture.floors[Number(document.querySelector('#floorSelect').value)-1];
  const walls=f.walls,lines=[...document.querySelectorAll('.builder-canvas-overlay > polyline')].filter(n=>n.getAttribute('stroke-dasharray')===null);
  const a=walls[0],b=walls.find(w=>Math.abs((a.b[0]-a.a[0])*(w.b[1]-w.a[1])-(a.b[1]-a.a[1])*(w.b[0]-w.a[0]))>1);
  const points=n=>n.getAttribute('points').split(' ').map(p=>p.split(',').map(Number));
  const [sa,ea]=points(lines[0]),[sb,eb]=points(lines[walls.indexOf(b)]);
  const ax=a.b[0]-a.a[0],ay=a.b[1]-a.a[1],bx=b.b[0]-b.a[0],by=b.b[1]-b.a[1],det=ax*by-ay*bx;
  const u=((x-a.a[0])*by-(y-a.a[1])*bx)/det,v=(ax*(y-a.a[1])-ay*(x-a.a[0]))/det;
  const r=document.querySelector('#builderCanvas').getBoundingClientRect();
  return [r.left+sa[0]+u*(ea[0]-sa[0])+v*(eb[0]-sb[0]),r.top+sa[1]+u*(ea[1]-sa[1])+v*(eb[1]-sb[1])];
 },{x,y});
}
async function drag(a,b){await page.mouse.move(...a);await page.mouse.down();await page.mouse.move(...b,{steps:10});await page.mouse.up();}
try{
 await page.goto('http://127.0.0.1:4173');await page.locator('#loading').waitFor({state:'hidden'});
 assert.match(await page.title(),/House builder/);assert.ok(await page.locator('#builderCanvas').isVisible());
 await page.locator('[data-action="carriage"]').click();let p=await read();assert.equal(p.architecture.floors.length,2);assert.equal(p.architecture.floors[0].zones.length,1);assert.equal(p.shell.recess.front.balconyFloor,2);
 check('Fresh canvas loads; carriage example has two independent floors and covered balcony');
 await page.locator('[data-drawer="files"]').click();await field('variant','name').fill('Original carriage');await submit('variant');await closeDrawer();
 await page.locator('#floorSelect').selectOption('2');await page.locator('[data-preset="top"]').first().click();
 p=await read();const shared=p.architecture.floors[1].walls.find(w=>w.roomIds.length===2),original=structuredClone(p);
 for(const construction of ['clt','beam_posts','beam_clt','mixed','framed']){
  await page.locator('[data-select="'+shared.id+'"]').click();await page.locator('[data-construction="'+construction+'"]').click();
  p=await read();const w=p.architecture.floors[1].walls.find(w=>w.id===shared.id);assert.equal(w.construction,construction);assert.deepEqual(w.a,shared.a);assert.deepEqual(w.b,shared.b);assert.deepEqual(p.architecture.floors[0],original.architecture.floors[0]);assert.equal(await page.locator('#floorSelect').inputValue(),'2');
 }
 check('All five construction switches preserve wall identity, room topology and other floors');
 await field('wall','locked').check();await submit('wall');const locked=await read();
 await page.locator('[data-construction="clt"]').click();assert.deepEqual(await read(),locked);assert.ok(await page.locator('#errorBanner').isVisible());await closeError();
 await field('wall','locked').uncheck();await submit('wall');assert.equal((await read()).architecture.floors[1].walls.find(w=>w.id===shared.id).locked,false,'Unlock checkbox must unlock the wall');
 check('Locked boundaries reject changes with visible feedback');
 await drawForm('wall',[36,156],[168,156]);p=await read();const drawn=p.architecture.floors[1].walls.find(w=>w.source==='drawn');
 assert.ok(drawn);await page.locator('[data-tool="select"]').click();await page.locator('[data-select="'+drawn.id+'"]').click();
 await field('moveWall','dy').fill('1 ft');await submit('moveWall');assert.equal((await read()).architecture.floors[1].walls.find(w=>w.id===drawn.id).a[1],168);
 await field('stretch','position').fill('16 ft');await submit('stretch');assert.equal((await read()).architecture.floors[1].walls.find(w=>w.id===drawn.id).b[0],192);
 const beforeBad=await read();await field('stretch','position').fill('oops');await submit('stretch');assert.deepEqual(await read(),beforeBad);assert.ok(await page.locator('#errorBanner').isVisible());await closeError();
 await page.locator('#undo').click();await page.locator('#redo').click();assert.deepEqual(await read(),beforeBad);
 await submit('split');assert.equal((await read()).architecture.floors[1].walls.filter(w=>w.source==='drawn').length,2);
 check('Exact move/stretch/split, invalid input, undo and redo preserve the last valid model');
 await drawForm('column',[288,156]);assert.equal((await read()).architecture.floors[1].columns.length,1);
 await page.locator('[data-tool="select"]').click();await page.locator('[data-action="clear-selection"]').click();
 await page.locator('[data-preset="top"]').first().click();
 await page.locator('[data-tool="room"]').click();
 const pa=await planPoint(204,24),pb=await planPoint(324,120);
 // Occupied existing rooms should reject overlapping pointer geometry.
 const beforePointer=await read();await drag(pa,pb);assert.deepEqual(await read(),beforePointer);
 assert.ok(await page.locator('#previewStatus').isVisible());await closeError();await page.keyboard.press('Escape');
 check('Actual pointer drawing rejects a room overlap without mutating the house');
 await page.locator('[data-tool="select"]').click();
 await page.locator('[data-drawer="files"]').click();const downloadPromise=page.waitForEvent('download');await page.locator('[data-action="export"]').click();const dl=await downloadPromise;const exported=path.join(out,'house.json');await dl.saveAs(exported);assert.deepEqual(JSON.parse(fs.readFileSync(exported)).project,await read());
 await page.locator('[data-restore]').first().click();assert.deepEqual(await read(),original);await closeDrawer();
 await page.reload();await page.locator('#loading').waitFor({state:'hidden'});assert.deepEqual(await read(),original);
 await page.locator('[data-drawer="files"]').click();await page.locator('#importFile').setInputFiles(exported);await page.waitForFunction(()=>document.getElementById('announcement').textContent==='Imported house');assert.deepEqual(await read(),JSON.parse(fs.readFileSync(exported)).project);await closeDrawer();
 check('Portable export/import and named original survive reload without losing variants');
 await page.locator('[data-drawer="settings"]').click();await field('settings','roof').selectOption('hip');await field('settings','length').fill('32 ft');await submit('settings');assert.equal((await read()).shell.roof,'hip');assert.equal((await read()).shell.length,384);
 await field('settings','units').selectOption('inches');assert.equal(await field('settings','length').inputValue(),'384');await field('settings','units').selectOption('feet');await submit('settings');assert.equal((await read()).shell.length,384);await closeDrawer();
 check('Building dimensions, roof changes and unit switching update canonical geometry correctly');
 await page.locator('[data-drawer="review"]').click();await page.locator('#drawerBody [data-compare]').first().waitFor({timeout:60000});const baseline=await read();
 await page.locator('#drawerBody [data-compare]').first().click();await page.locator('[data-compare-view="candidate"]').click();assert.deepEqual(await read(),baseline);
 await page.locator('[data-compare-view="baseline"]').click();await page.locator('[data-action="save-proposal"]').click();await shot('builder-comparison.png');
 await page.locator('[data-action="apply-proposal"]').click();assert.notDeepEqual(await read(),baseline);await page.locator('#undo').click();assert.deepEqual(await read(),baseline);await closeDrawer();
 check('Comparison is temporary; saving keeps baseline, Apply is atomic and Undo restores original');
 await page.locator('[data-preset="iso"]').click();await page.locator('#fitView').click();await shot('builder-main.png');
 // Independent narrow touch viewport using the same saved work.
 await page.setViewportSize({width:390,height:844});await page.reload();await page.locator('#loading').waitFor({state:'hidden'});
 await page.locator('#inspectorToggle').click();assert.ok(await page.locator('#inspector').isVisible(),'Mobile inspector must open');
 await page.locator('#inspectorClose').click();await page.locator('#floorSelect').selectOption('2');
 await page.locator('[data-preset="top"]').first().click();assert.equal(await page.locator('#floorSelect').inputValue(),'2');
 await page.locator('[data-drawer="files"]').click();assert.ok(await page.locator('[data-action="export"]').isVisible());await closeDrawer();
 await shot('builder-mobile.png');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 check('390px mobile inspector, floor controls and files remain reachable without horizontal overflow');
 await page.locator('[data-drawer="files"]').click();await page.locator('[data-action="new"]').click();await closeDrawer();
 await page.locator('[data-preset="top"]').first().click();await page.locator('#fitView').click();await page.locator('[data-tool="room"]').click();
 const touchA=await planPoint(36,36),touchB=await planPoint(156,144),cdp=await context.newCDPSession(page);
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:touchA[0],y:touchA[1]}]});
 for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:touchA[0]+(touchB[0]-touchA[0])*i/8,y:touchA[1]+(touchB[1]-touchA[1])*i/8}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 assert.equal((await read()).architecture.floors[0].rooms.length,1,'Trusted touch should draw an enclosed room');
 await page.locator('#inspectorToggle').click();const mobileWall=(await read()).architecture.floors[0].walls.find(w=>w.source==='room');
 await page.locator('[data-select="'+mobileWall.id+'"]').click();await page.locator('[data-construction="clt"]').click();assert.equal((await read()).architecture.floors[0].walls.find(w=>w.id===mobileWall.id).construction,'clt');
 await shot('builder-mobile-inspector.png');
 check('Trusted touch draws a room; mobile inspector changes its boundary to CLT');
 assert.deepEqual(report.errors,[]);check('No uncaught browser runtime errors');report.passed=true;
}catch(e){report.failure=e.stack;await shot('failure.png');console.error(e.stack);process.exitCode=1;}
finally{fs.writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));await browser.close();}
