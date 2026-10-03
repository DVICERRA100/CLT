import { chromium } from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir=path.dirname(new URL(import.meta.url).pathname);
const root=path.resolve(dir,'../..');
const result={startedAt:new Date().toISOString(),completed:false,passed:false,viewports:[[1440,900],[1920,1080]],observations:[],jsErrors:[],screenshots:[]};
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const record=(name,evidence)=>{result.observations.push({name,evidence,at:new Date().toISOString()});console.log(JSON.stringify({name,evidence}));};
async function pageAt(width,height){const context=await browser.newContext({viewport:{width,height},acceptDownloads:true});const page=await context.newPage();page.on('pageerror',e=>result.jsErrors.push(String(e)));page.on('console',m=>{if(m.type()==='error')result.jsErrors.push(m.text());});await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle'});return page;}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function shot(p,name){const file=path.join(dir,'screenshots',name);await p.screenshot({path:file});result.screenshots.push({file,at:new Date().toISOString()});}
async function settle(p,ms=1600){await p.waitForTimeout(ms);}
async function exportHouse(p,name){await button(p,'Save & files').click();const pending=p.waitForEvent('download');await button(p,'Download house JSON').click();const download=await pending;const file=path.join(dir,'downloads',name);await download.saveAs(file);const data=JSON.parse(await fs.readFile(file,'utf8'));await button(p,'Close panel').click();return data;}
async function importHouse(p,file){await button(p,'Save & files').click();const chooser=p.waitForEvent('filechooser');await button(p,'Import house JSON').click();await(await chooser).setFiles(file);await settle(p);await button(p,'Close panel').click();}
async function drag(p,a,b){await p.mouse.move(a.x,a.y);await p.mouse.down();await p.mouse.move(b.x,b.y,{steps:30});await p.mouse.up();await settle(p);}
async function nativeColumn(p,x,y){const r=await button(p,'Column').boundingBox();await drag(p,{x:r.x+r.width/2,y:r.y+r.height/2},{x,y});}
async function room(p,a,b,name){await button(p,'Room').click();await button(p,'Exact…').click();await p.locator("input[name='ax']").fill(a[0]);await p.locator("input[name='ay']").fill(a[1]);await p.locator("input[name='bx']").fill(b[0]);await p.locator("input[name='by']").fill(b[1]);await p.locator("input[name='name']:visible").fill(name);await p.keyboard.press('Enter');await settle(p);}

try {
  const wide=await pageAt(1920,1080);
  const originalFile=path.join(dir,'downloads','final-studios-original.json');
  const original=JSON.parse(await fs.readFile(originalFile,'utf8'));
  await importHouse(wide,originalFile);
  await button(wide,'Top').click();
  await wide.mouse.click(1010,654);
  await button(wide,'Use CLT wall').waitFor({state:'visible'});
  await button(wide,'A/B').click();await button(wide,'Proposed').click();
  await nativeColumn(wide,600,300);
  await shot(wide,'87-final-snapped-native-column.png');
  const native=await exportHouse(wide,'final-snapped-native-column.json');
  assert.deepEqual(native.project.architecture.floors[0].columns[0].point,[108,184]);
  assert.deepEqual(native.project.architecture.floors[0].walls,original.project.architecture.floors[0].walls);
  assert.deepEqual(native.project.shell,original.project.shell);
  record('Native Column exits A/B and snaps unmatched X while retaining real Y panel guide',[108,184]);
  await button(wide,'Undo').click();await settle(wide);assert.deepEqual(await exportHouse(wide,'final-snapped-native-undo.json'),original);
  await button(wide,'Redo').click();await settle(wide);assert.deepEqual(await exportHouse(wide,'final-snapped-native-redo.json'),native);
  await button(wide,'Undo').click();await settle(wide);
  await button(wide,'Column').click();await wide.mouse.move(600,300);await settle(wide,250);await shot(wide,'88-final-snapped-click-guide.png');await wide.mouse.click(600,300);await settle(wide);
  const clicked=await exportHouse(wide,'final-snapped-click-column.json');assert.deepEqual(clicked,native);
  record('Click and native placement agree exactly; Undo and Redo restore exact projects',true);
  await button(wide,'Undo').click();await settle(wide);
  await wide.getByLabel('Snap',{exact:true}).uncheck();await button(wide,'Column').click();await wide.mouse.click(600,300);await settle(wide);
  const free=await exportHouse(wide,'final-snap-disabled-column.json');const freePoint=free.project.architecture.floors[0].columns[0].point;assert.notDeepEqual(freePoint,[108,184]);
  await button(wide,'Undo').click();await settle(wide);await wide.getByLabel('Snap',{exact:true}).check();await button(wide,'Column').click();await wide.keyboard.down('Alt');await wide.mouse.move(600,300);await wide.mouse.click(600,300);await wide.keyboard.up('Alt');await settle(wide);
  const alt=await exportHouse(wide,'final-snap-alt-column.json');assert.deepEqual(alt.project.architecture.floors[0].columns[0].point,freePoint);
  record('Disabled Snap and held Alt both preserve free pointer placement',freePoint);
  await button(wide,'Undo').click();await settle(wide);await button(wide,'Select').click();await wide.mouse.click(850,654);await button(wide,'Use CLT wall').waitFor({state:'visible'});
  await button(wide,'A/B').click();await button(wide,'Overlay').click();
  if(await button(wide,'Close inspector').isVisible())await button(wide,'Close inspector').click();
  await settle(wide);await shot(wide,'91-final-clt-overlay-1920.png');
  const tradeoff=await wide.locator('body').innerText();assert.match(tradeoff,/11′ 7 7\/8″/);assert.match(tradeoff,/\+6 stock panels · \+10 cuts/);
  await button(wide,'Original').click();await shot(wide,'92-final-clt-original-1920.png');await button(wide,'Proposed').click();await shot(wide,'93-final-clt-proposed-1920.png');await button(wide,'Overlay').click();await button(wide,'Save').click();await button(wide,'Use CLT wall').click();await settle(wide);
  const applied=await exportHouse(wide,'final-last-clt-applied.json');const changed=applied.project.architecture.floors[0].walls.filter((w,i)=>JSON.stringify(w)!==JSON.stringify(original.project.architecture.floors[0].walls[i]));assert.equal(changed.length,1);assert.equal(changed[0].construction,'clt');assert.deepEqual(applied.project.architecture.floors[0].rooms,original.project.architecture.floors[0].rooms);
  await button(wide,'Undo').click();await settle(wide);assert.deepEqual(await exportHouse(wide,'final-last-clt-undo.json'),original);
  record('Final uncluttered A/B shows measured stock/cut tradeoff; Save and direct Use change only selected boundary; Undo exact',changed[0].id);

  const desktop=await pageAt(1440,900);
  await button(desktop,'Save & files').click();await button(desktop,'Load carriage-house example').click();await settle(desktop);await desktop.getByLabel('Alternative name').fill('Final carriage original');await button(desktop,'Save current house').click();await button(desktop,'Close panel').click();
  const carriage=await exportHouse(desktop,'final-last-carriage-original.json');await button(desktop,'Whole house').click();await settle(desktop);await shot(desktop,'89-final-carriage-whole-house-1440.png');
  assert.equal(carriage.project.shell.roof,'gable');assert.equal(carriage.project.shell.recess.front.balconyFloor,2);
  record('Final same-model whole carriage house exposes gabled roof and covered second-floor balcony',true);
  await button(desktop,'Floor cutaway').click();await button(desktop,'Top').click();await button(desktop,'Column').click();await desktop.mouse.move(1000,485);await desktop.mouse.click(1000,485);await settle(desktop,400);await shot(desktop,'90-final-garage-column-rejection.png');
  assert.deepEqual(await exportHouse(desktop,'final-last-invalid-garage.json'),carriage);
  await nativeColumn(desktop,1000,485);assert.deepEqual(await exportHouse(desktop,'final-last-invalid-native-garage.json'),carriage);
  record('Column click and native drop inside Open garage remain rejected with model exact',true);
  await desktop.locator('#floorSelect').selectOption('2');await room(desktop,['4','10'],['10','16'],'Bathroom');assert(!await button(desktop,'Use CLT wall').isVisible());record('Short partial room stays quiet when no measured boundary benefit exists',true);
  await desktop.locator('#floorSelect').selectOption('1');assert(!((await desktop.locator('body').innerText()).includes('Bathroom ·')));await desktop.locator('#floorSelect').selectOption('2');assert((await desktop.locator('body').innerText()).includes('Bathroom · 36 ft²'));
  const edited=await exportHouse(desktop,'final-last-carriage-edited.json');await desktop.reload({waitUntil:'networkidle'});await settle(desktop);assert.deepEqual(await exportHouse(desktop,'final-last-carriage-reloaded.json'),edited);
  await button(desktop,'Save & files').click();await button(desktop,'Restore').first().click();await settle(desktop);await button(desktop,'Close panel').click();assert.deepEqual(await exportHouse(desktop,'final-last-carriage-restored.json'),carriage);
  record('Exact per-floor room is independent; reload retains edited model and named Restore returns exact original',true);
  await button(desktop,'Save & files').click();await button(desktop,'New house').click();await button(desktop,'Close panel').click();const blank=await exportHouse(desktop,'final-blank-before-step.json');await button(desktop,'Building').click();await button(desktop,'Stepped').click();await settle(desktop);await button(desktop,'Close panel').click();const stepped=await exportHouse(desktop,'final-stepped-house.json');assert(stepped.project.shell.footprint);await button(desktop,'Whole house').click();await shot(desktop,'94-final-stepped-roofed-house.png');await button(desktop,'Undo').click();await settle(desktop);assert.deepEqual(await exportHouse(desktop,'final-step-undo.json'),blank);record('Valid stepped footprint changes same roofed model and Undo restores exact blank house',true);

  const stock=await pageAt(1440,900);await stock.locator('#layoutMode').selectOption('fixed');await button(stock,'Building').click();await stock.locator("select[name='stories']").selectOption('2');await stock.locator("select[name='floorAxis']").selectOption('length');await button(stock,'Apply building settings').click();await button(stock,'Close panel').click();await settle(stock);await shot(stock,'96-final-live-stock-fit-required.png');const fixed=await exportHouse(stock,'final-fixed-stock-original.json');assert.equal(fixed.project.shell.floorAxis,'length');const manualButtons=await stock.locator('button:visible').allTextContents();const turn=manualButtons.map(t=>t.trim()).find(t=>/^(Turn panels|Use.*direction|Use.*panel)/i.test(t));assert(turn,'Visible live stock-fit row must expose a direct panel direction action');record('Fixed direction keeps exact house while Live offers a visible stock-fit action',{action:turn,text:(await stock.locator('body').innerText()).slice(-1200)});await button(stock,turn).click();await settle(stock);const turned=await exportHouse(stock,'final-fixed-stock-turned.json');assert.equal(turned.project.shell.floorAxis,'width');assert.deepEqual(turned.project.architecture,fixed.project.architecture);await button(stock,'Undo').click();await settle(stock);assert.deepEqual(await exportHouse(stock,'final-fixed-stock-undo.json'),fixed);record('Direct live Turn panels changes only direction; one Undo restores exact fixed original',true);

  const source=await pageAt(1920,1080);await importHouse(source,path.join(root,'qa/rebuild/design-support.json'));const imported=await exportHouse(source,'final-last-source-original.json');await button(source,'Top').click();await button(source,'Inspector').click();await source.getByText('Objects on Floor 1',{exact:true}).click();await button(source,'Retained beam + posts').first().click();await settle(source);await drag(source,{x:850,y:646},{x:850,y:610});await shot(source,'95-final-retained-support-drag.png');const moved=await exportHouse(source,'final-last-source-drag.json');const before=imported.project.shell.supportLayout.assemblies;const after=moved.project.shell.supportLayout.assemblies;assert.notEqual(after[0].position,before[0].position);assert.equal(after[0].id,before[0].id);assert.deepEqual(after[0].columns,before[0].columns);assert.deepEqual(after.slice(1),before.slice(1));await button(source,'Undo').click();await settle(source);assert.deepEqual(await exportHouse(source,'final-last-source-drag-undo.json'),imported);record('Imported assembly drags directly; stable exact member identities and other assemblies remain; Undo exact',[before[0].position,after[0].position]);
  assert.deepEqual(result.jsErrors,[]);result.completed=true;result.passed=true;
} catch(error) {result.failure=String(error);console.error(result.failure);for(const context of browser.contexts()){const p=context.pages()[0];if(p)await shot(p,`final-recheck-failure-${browser.contexts().indexOf(context)}.png`).catch(()=>{});}}
finally {result.finishedAt=new Date().toISOString();await browser.close();result.ownedContextsClosed=true;await fs.writeFile(path.join(dir,'final-controls-results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({completed:result.completed,passed:result.passed,jsErrors:result.jsErrors,finishedAt:result.finishedAt}));}
if(!result.passed)process.exitCode=1;
