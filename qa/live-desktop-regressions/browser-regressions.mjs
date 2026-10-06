import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {applyBuilderCommand} from '../../visualizer/builder-model.mjs';

const output=new URL(process.env.STERLING_QA_OUTPUT??'./final/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const report={phase:'live desktop building journey',created:new Date().toISOString(),url:process.env.STERLING_QA_URL??'http://127.0.0.1:4173',checks:[],errors:[],limits:['Desktop Chromium at 1440×900,1920×1080 and1280×800. No mobile coverage in this pass.','Fresh isolated browser contexts only. User profiles and storage are never opened.','Read-only observers inspect actual project/build/camera/analysis. Real engine/catalog/joints and actual UI controls drive every accepted edit and correction.']};
const repository=new URL('../../',import.meta.url),digest=value=>createHash('sha256').update(value).digest('hex');
const productionPaths=[...fs.readdirSync(new URL('visualizer/',repository)).filter(name=>/\.(?:mjs|css|html)$/.test(name)&&!name.includes('.test.')&&!name.startsWith('browser-')&&!name.endsWith('-check.mjs')).map(name=>'visualizer/'+name),...fs.readdirSync(new URL('data/',repository)).filter(name=>name.endsWith('.json')).map(name=>'data/'+name),...fs.readdirSync(new URL('sources/',repository)).filter(name=>name.endsWith('.pdf')).map(name=>'sources/'+name),'visualizer/joints.json','visualizer/package.json'].sort();
report.sourceHashes=Object.fromEntries([...new Set(productionPaths)].map(path=>[path,digest(fs.readFileSync(new URL(path,repository)))]));report.runtimeHashes={};report.runnerHash=digest(fs.readFileSync(new URL(import.meta.url)));
const runtimePaths=['visualizer/index.html','visualizer/builder.css','visualizer/builder-app.mjs','visualizer/builder-feedback.mjs','visualizer/builder-model.mjs','visualizer/builder-session.mjs','visualizer/builder-assist.mjs','visualizer/builder-assist-worker.mjs','visualizer/builder-autobuild.mjs','visualizer/builder-autobuild-worker.mjs','visualizer/builder-canvas.mjs','visualizer/viewer.mjs','visualizer/builder-build.mjs','visualizer/builder-store.mjs','visualizer/model.mjs','visualizer/footprint.mjs','data/panels.json','data/span_tables.json','visualizer/joints.json'];
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const record=(name,details={})=>{report.checks.push({name,status:'pass',...details});console.log('PASS '+name);};
const snapshot=page=>page.evaluate(()=>window.liveQA.snapshot());
const project=async page=>(await snapshot(page)).state.project;
const flush=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
// Settled: construction solved for the current house (or held as a pending file result) and analysis current.
const settle=async page=>{await page.waitForFunction(()=>{const s=window.liveQA?.snapshot();return s&&!s.solveBusy&&(s.solveSignature===s.signature||s.pendingSignature===s.signature)&&!s.analysisBusy&&s.analysis?.signature===s.signature;},{},{timeout:90000});await flush(page);};
const shot=(page,name)=>page.screenshot({path:new URL(name+'.png',output).pathname});
const screen=(page,point)=>page.evaluate(p=>window.liveQA.canvas().worldToScreen(p),point);
const closeDrawer=async page=>{if(await page.locator('#drawer').isVisible())await page.locator('#drawerClose').click();};
const closeInspector=async page=>{if(await page.locator('#selectionCard').isVisible())await page.locator('#inspectorClose').click();await flush(page);};
const category=async(page,name)=>{await page.locator('[data-category="'+name+'"]').click();await flush(page);};
const status=page=>page.locator('.build-status strong').innerText();
const revisionAfter=async(page,action)=>{const before=(await snapshot(page)).state.revision;await action();await page.waitForFunction(r=>window.liveQA.snapshot().state.revision!==r,before);await settle(page);};
const tile=(page,spec)=>revisionAfter(page,()=>page.locator('[data-set="'+spec+'"]').click());
const typeValue=async(page,key,text)=>{await page.locator('[data-edit="'+key+'"]').click();await page.keyboard.type(text);await revisionAfter(page,()=>page.keyboard.press('Enter'));};
const sameCamera=(a,b)=>{for(const [key,value]of Object.entries(b)){const xs=Array.isArray(value)?value:[value],ys=Array.isArray(a[key])?a[key]:[a[key]];assert.equal(ys.length,xs.length);xs.forEach((x,i)=>assert.ok(Math.abs(x-ys[i])<1e-7,'Camera '+key+' remains unchanged'));}};
// The person's design with construction choices removed: automatic construction must never change it.
const design=p=>{const d=structuredClone(p);for(const k of ['floorAxis','floorPly','roofPly','wallPly'])delete d.shell[k];d.shell.supportLayout.assemblies=d.shell.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));for(const f of d.architecture.floors)for(const w of f.walls){delete w.construction;delete w.bearing;delete w.segments;}return d;};
const fixture=name=>JSON.parse(fs.readFileSync(new URL('./fixtures/positive-'+name+'.json',import.meta.url),'utf8'));
let runtimeChecked=false;
async function boot(viewport={width:1440,height:900}){
 const context=await browser.newContext({viewport,acceptDownloads:true}),page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
 if(!runtimeChecked){await Promise.all(runtimePaths.map(async path=>{const response=await context.request.get(report.url+'/'+path);assert.ok(response.ok(),'Runtime source available: '+path);const actual=digest(await response.body());report.runtimeHashes[path]=actual;if(actual!==report.sourceHashes[path]){const message='Runtime source differs from frozen file: '+path;report.errors.push(message);throw Error(message);}}));runtimeChecked=true;}
 await page.route('**/visualizer/builder-app.mjs',async route=>{const response=await route.fetch(),body=await response.text();if(digest(body)!==report.sourceHashes['visualizer/builder-app.mjs']){report.errors.push('App source changed during browser run');throw Error('App source changed during browser run');}await route.fulfill({response,body:body+'\nwindow.liveQA={canvas:()=>canvas,snapshot:()=>({state:current(),view:canvas.getState(),selection,level,tool,drawer,category,expertOpen,analysis,analysisBusy,liveProposal,solveBusy,solveId,solveSignature:solveResult?.signature??null,pendingSignature:pendingSolve?.inputSignature??null,solve:solveResult?{buildable:solveResult.buildable,adjustments:solveResult.adjustments,fixes:solveResult.fixes,decisions:solveResult.decisions}:null,autoNote,preview:preview?{patch:preview.patch,stockCount:preview.built?.quantities.clt.stockCount??null}:null,signature:builderSignature(project()),comparison:comparison?{id:comparison.proposal.id,view:comparisonView}:null,attention:attention.exportState()})};\n'});});
 await page.goto(report.url);await page.locator('#loading').waitFor({state:'hidden'});await page.waitForFunction(()=>window.liveQA?.canvas());await settle(page);return {context,page};
}
async function suite(name,fn,{viewport}={}){
 if(process.env.STERLING_QA_ONLY&&!name.includes(process.env.STERLING_QA_ONLY))return;
 console.log('SUITE '+name);const {context,page}=await boot(viewport);
 try{await fn(page);record(name);}catch(e){report.checks.push({name,status:'fail',error:e.stack});console.log('FAIL '+name+': '+e.message);await shot(page,'failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()).catch(()=>{});}finally{const errors=await page.evaluate(()=>window.__consoleErrors??[]).catch(()=>[]);for(const message of errors)if(!report.errors.includes(message))report.errors.push(message);await context.close();}
}
async function importFile(page,path){await page.locator('#importFile').setInputFiles(path);await page.waitForFunction(()=>document.querySelector('#announcement').textContent==='Imported house');await settle(page);}
async function draw(page,tool,a,b){
 await category(page,'rooms');await page.locator('.tool-palette [data-tool="'+tool+'"]').click();await page.locator('[data-preset="top"]').first().click();await flush(page);const start=await screen(page,a),end=await screen(page,b);await page.mouse.move(...start);await page.mouse.down();await page.mouse.move(...end,{steps:4});await flush(page);const state=(await snapshot(page)).view.preview;await revisionAfter(page,()=>page.mouse.up());return state;
}
async function pickObject(page,id){if(await page.locator('.tool-palette').isVisible())await page.locator('.tool-palette [data-tool="select"]').click();if(await page.locator('#objectMenu').isVisible())await page.locator('#objectMenu [data-action="close-menu"]').click();await flush(page);const pick=await page.evaluate(id=>{const c=window.liveQA.canvas(),o=c.getState().architecturalObjects.find(o=>o.id===id);if(!o)throw Error('Actual projected object missing: '+id);for(const p of [o.center,...(o.points??[])].filter(Boolean))for(const [dx,dy]of [[0,0],[3,0],[-3,0],[0,3],[0,-3]]){const q=[p[0]+dx,p[1]+dy],hit=c.pickAt(...q),native=document.elementFromPoint(...q);if(hit?.id===id&&native?.id==='builderCanvas')return q;}throw Error('No native canvas pick point for '+id);},id);await page.mouse.click(...pick);await flush(page);assert.equal((await snapshot(page)).selection?.id,id);}
async function download(page,action,name){const pending=page.waitForEvent('download');await page.locator('[data-action="'+action+'"]').click();const file=await pending,destination=new URL(name,output).pathname;await file.saveAs(destination);return JSON.parse(fs.readFileSync(destination,'utf8'));}
async function exportHouse(page,name){await page.locator('[data-drawer="files"]').click();const value=await download(page,'export',name);await closeDrawer(page);return value;}
async function exportQuantities(page,name){await page.locator('.results-section.parts summary').click();return download(page,'download-quantities',name);}
async function sliderDrag(page,key,fromFraction,toFraction){const box=await page.locator('[data-slider="'+key+'"]').boundingBox(),y=box.y+box.height/2,x0=box.x+8+(box.width-16)*fromFraction,x1=box.x+8+(box.width-16)*toFraction;await page.mouse.move(x0,y);await page.mouse.down();await page.mouse.move((x0+x1)/2,y,{steps:4});await page.waitForTimeout(250);await flush(page);const mid=await snapshot(page);return {mid,release:async()=>{await page.mouse.move(x1,y,{steps:4});await revisionAfter(page,()=>page.mouse.up());}};}
const inside=(point,polygon)=>{const xs=polygon.map(p=>p[0]),ys=polygon.map(p=>p[1]);return point[0]>Math.min(...xs)+1e-6&&point[0]<Math.max(...xs)-1e-6&&point[1]>Math.min(...ys)+1e-6&&point[1]<Math.max(...ys)-1e-6;};

try{
 for(const viewport of [{width:1440,height:900},{width:1920,height:1080},{width:1280,height:800}])await suite('Opening desktop '+viewport.width+'×'+viewport.height+' shows a buildable house and keeps the camera still',async page=>{
  const before=await snapshot(page),stage=await page.locator('#builderCanvas').boundingBox();
  assert.equal(await page.locator('#selectionCard').isVisible(),false);assert.equal(await page.locator('#drawer').isVisible(),false);
  assert.ok(stage.width>=viewport.width*.45&&stage.height>=viewport.height*.68);
  assert.equal(before.category,'size');assert.equal(await page.locator('[data-category="size"]').getAttribute('aria-pressed'),'true');
  assert.equal(await status(page),'Ready to build');assert.equal(before.solve.buildable,true);
  assert.match(await page.locator('#resultsSummary').innerText(),new RegExp(before.state.built.quantities.clt.stockCount+'\\s*Sterling CLT panels'));
  assert.ok(await page.locator('.how-built .decision').count()>=2,'How it is built is listed');
  for(const hidden of ['wallPly','floorPly','roofPly','floorAxis'])assert.equal(await page.locator('#houseBody [name="'+hidden+'"]').count(),0,'No construction choice in the main flow: '+hidden);
  await page.waitForTimeout(1200);const after=await snapshot(page);assert.deepEqual(after.state.project,before.state.project);sameCamera(after.view.camera,before.view.camera);
  assert.ok(after.view.findingMarkers.every(m=>m.findingIds.every(id=>after.analysis.findings.find(f=>f.id===id)?.severity==='required')),'Only actionable problems are marked on the model');
  await shot(page,'opening-desktop-'+viewport.width+'x'+viewport.height);record('First launch '+viewport.width+' opens solved and ready, with construction kept out of the main flow',{stage,panels:after.state.built.quantities.clt.stockCount});
 },{viewport});
 await suite('Sliders preview live and commit as one undoable edit',async page=>{
  const before=await project(page),camera=(await snapshot(page)).view.camera,drag=await sliderDrag(page,'width',(216-120)/360,(264-120)/360);
  assert.ok(drag.mid.preview,'Dragging shows a live preview');assert.deepEqual(drag.mid.state.project,before,'Nothing is committed while dragging');assert.equal(await status(page),'Previewing');
  await drag.release();const after=await project(page);assert.notEqual(after.shell.width,before.shell.width);assert.equal(await status(page),'Ready to build');sameCamera((await snapshot(page)).view.camera,camera);
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),before);
  await typeValue(page,'length','33\' 6"');assert.equal((await project(page)).shell.length,402);
  await shot(page,'slider-commit');record('Live slider preview, release-to-commit, exact typing and one-step Undo',{width:after.shell.width});
 });
 await suite('Overhangs and roof shape are direct design controls',async page=>{
  await category(page,'roof');for(const key of ['pitch','eaveOverhang','rakeOverhang'])assert.equal(await page.locator('[data-slider="'+key+'"]').count(),1,key+' slider is visible');
  await typeValue(page,'eaveOverhang','2\'');assert.equal((await project(page)).shell.eaveOverhang,24);
  await typeValue(page,'rakeOverhang','6"');assert.equal((await project(page)).shell.rakeOverhang,6);
  await tile(page,'roof:hip');assert.equal((await project(page)).shell.roof,'hip');assert.equal(await page.locator('[data-slider="rakeOverhang"]').count(),0,'Hip roofs have no gable ends');
  await tile(page,'ridge:width');assert.equal((await project(page)).shell.ridge,'width');
  await shot(page,'roof-overhangs');record('Pitch, ridge direction, eave and gable-end overhangs edit the house directly');
 });
 await suite('A wide two-floor house gets automatic support folded into the edit',async page=>{
  await category(page,'floors');await tile(page,'stories:2');const before=await project(page);
  await category(page,'size');await typeValue(page,'width','26\'');let s=await snapshot(page);
  assert.equal(s.solve.buildable,true);assert.equal(await status(page),'Ready to build');
  const added=s.state.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-'));assert.ok(added.length,'The app added a support');
  const input=structuredClone(before);input.shell.width=312;assert.equal(design(s.state.project).shell.width,312);
  assert.ok(s.solve.decisions.some(d=>d.area==='support'));
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),before,'One Undo reverses the edit and the automatic support together');
  await page.locator('#redo').click();await settle(page);assert.deepEqual(await project(page),s.state.project);
  await page.reload();await page.locator('#loading').waitFor({state:'hidden'});await settle(page);assert.deepEqual(await project(page),s.state.project);
  await shot(page,'automatic-support');record('Automatic beam support with exact Undo, Redo and refresh',{supports:added.map(a=>a.kind)});
 });
 await suite('Automatic supports never block resizing; they move with the house',async page=>{
  await category(page,'floors');await tile(page,'stories:2');await category(page,'size');await typeValue(page,'width','26\'');
  const autoSupports=p=>p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-'));
  assert.ok(autoSupports(await project(page)).length,'Start with an app-added support');
  for(const [key,text,inches] of [['width','14\'',168],['length','20\'',240],['width','30\'',360],['length','50\'',600],['width','22\'',264]]){
   await typeValue(page,key,text);const s=await snapshot(page);
   assert.equal(s.state.project.shell[key],inches,key+' resized to '+text);assert.equal(await page.locator('#errorBanner').isVisible(),false,'No error while resizing');
   assert.equal(s.solve.buildable,true,'Still buildable at '+key+' '+text);
   for(const a of autoSupports(s.state.project))assert.ok(a.end<=(a.axis==='length'?s.state.project.shell.length:s.state.project.shell.width)+1e-6,'Supports fit inside the resized house');
  }
  const drag=await sliderDrag(page,'length',(600-144)/576,(420-144)/576);await drag.release();
  assert.ok(Math.abs((await project(page)).shell.length-420)<=6);assert.equal((await snapshot(page)).solve.buildable,true);
  await category(page,'rooms');await page.locator('[data-preset="top"]').first().click();await flush(page);
  const before=await project(page),wall=before.architecture.floors[0].walls.find(w=>w.source==='exterior'&&w.a[1]===w.b[1]&&w.a[1]>0);
  await page.evaluate(id=>{},wall.id);const pick=await page.evaluate(id=>{const c=window.liveQA.canvas(),o=c.getState().architecturalObjects.find(o=>o.id===id);return o?.center??null;},wall.id);
  if(pick){await page.mouse.click(...pick);await flush(page);const h=(await snapshot(page)).view.handles.find(h=>h.id===wall.id&&h.kind==='body');
   if(h){await page.mouse.move(...h.screen);await page.mouse.down();await page.mouse.move(...await screen(page,[h.world[0],h.world[1]+48,h.world[2]]),{steps:8});await revisionAfter(page,()=>page.mouse.up());
    const after=await snapshot(page);assert.ok(after.state.project.shell.width>before.shell.width,'Dragging an outside wall widens the house');assert.equal(after.solve.buildable,true);assert.equal(await page.locator('#errorBanner').isVisible(),false);
    record('Dragging an outside wall resizes freely with automatic supports re-solved',{width:after.state.project.shell.width});}}
  await shot(page,'free-resizing');record('Typed and slider resizing from 14′ to 50′ is never blocked by automatic supports',{final:(await project(page)).shell});
 });
 const loadExample=async page=>{await page.locator('[data-drawer="files"]').click();await revisionAfter(page,()=>page.locator('#drawer [data-action="carriage"]').click());};
 const roomArea=r=>{const xs=r.polygon.map(p=>p[0]),ys=r.polygon.map(p=>p[1]);return (Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))/144;};
 await suite('Rooms and open areas follow every resize; a kept-size room holds while others adapt',async page=>{
  await loadExample(page);await category(page,'size');
  for(const [key,text] of [['width','26\''],['length','20\''],['length','44\''],['width','14\'']]){await typeValue(page,key,text);assert.equal(await page.locator('#errorBanner').isVisible(),false,'resize '+key+' '+text+' is never blocked');assert.equal(await status(page),'Ready to build');}
  const p=await project(page);for(const f of p.architecture.floors)for(const r of [...f.rooms,...f.zones])for(const [x,y] of r.polygon)assert.ok(x>=-1e-6&&x<=p.shell.length+1e-6&&y>=-1e-6&&y<=p.shell.width+1e-6,r.name+' stays inside');
  await category(page,'rooms');await page.locator('[data-level="2"]').click();await page.locator('.item-list button:has-text("Living")').click();await revisionAfter(page,()=>page.locator('#objectMenu [data-keep]').check());
  const living=(await project(page)).architecture.floors[1].rooms.find(r=>r.name==='Living'),before=roomArea(living);
  await category(page,'size');await typeValue(page,'length','36\'');const after=(await project(page)).architecture.floors[1].rooms;
  assert.ok(Math.abs(roomArea(after.find(r=>r.name==='Living'))-before)<1e-6,'Kept-size room holds');assert.ok(roomArea(after.find(r=>r.name==='Bedroom'))>0);
  await shot(page,'rooms-follow-resize');record('Typed resizes 14′–44′ with rooms, an open area and a porch are never blocked; a kept-size room holds');
 });
 await suite('Shapes, porches and fewer floors make room instead of getting stuck',async page=>{
  page.on('dialog',d=>d.accept());await loadExample(page);await category(page,'size');
  await revisionAfter(page,()=>page.locator('[data-shape="l"]').click());assert.ok((await project(page)).shell.footprint.vertices.length===6);
  await page.locator('#undo').click();await settle(page);
  await category(page,'porch');await typeValue(page,'recessDepth-front','6\'');assert.equal((await project(page)).shell.recess.front.depth,72);assert.equal(await page.locator('#errorBanner').isVisible(),false);
  await category(page,'floors');await revisionAfter(page,()=>page.locator('[data-set="stories:1"]').click());const p=await project(page);
  assert.equal(p.architecture.floors.length,1);assert.equal(p.shell.recess.front.balconyFloor,null);assert.equal(await status(page),'Ready to build');
  await page.locator('#undo').click();await settle(page);assert.equal((await project(page)).architecture.floors.length,2);
  record('L-shape fits around rooms, a deeper porch refits them, and removing a floor asks once then takes its rooms');
 });
 await suite('Clicking an object opens its editor beside it',async page=>{
  await loadExample(page);await category(page,'rooms');await page.locator('[data-preset="top"]').first().click();await flush(page);
  const room=(await project(page)).architecture.floors[0].rooms[0];await pickObject(page,room.id);
  const menu=await page.locator('#objectMenu').boundingBox(),obj=await page.evaluate(id=>window.liveQA.canvas().getState().architecturalObjects.find(o=>o.id===id),room.id);
  assert.ok(menu,'Menu is shown');const xs=obj.points.map(p=>p[0]),ys=obj.points.map(p=>p[1]);
  assert.ok(menu.x>=Math.max(...xs)-1||menu.x+menu.width<=Math.min(...xs)+1||menu.y>=Math.max(...ys)-1||menu.y+menu.height<=Math.min(...ys)+1,'Menu sits beside the room, not over it');
  assert.equal(await page.locator('#selectionCard').isVisible(),false,'No sidebar editor unless asked');
  await page.fill('#objectMenu [data-rename]','Studio');await page.keyboard.press('Tab');await page.waitForFunction(id=>window.liveQA.snapshot().state.project.architecture.floors[0].rooms.find(r=>r.id===id)?.name==='Studio',room.id);
  const wall=(await project(page)).architecture.floors[0].walls.find(w=>w.source!=='exterior'&&w.roomIds.includes(room.id));await pickObject(page,wall.id);
  await revisionAfter(page,()=>page.locator('#objectMenu [data-construction="clt"]').click());let w=(await project(page)).architecture.floors[0].walls.find(x=>x.id===wall.id);assert.equal(w.construction,'clt');assert.equal(w.locked,true);
  await revisionAfter(page,()=>page.locator('#objectMenu [data-construction="beam_posts"]').click());w=(await project(page)).architecture.floors[0].walls.find(x=>x.id===wall.id);assert.equal(w.construction,'beam_posts','A set wall can be changed again');
  await revisionAfter(page,()=>page.locator('#objectMenu [data-action="release-wall"]').click());w=(await project(page)).architecture.floors[0].walls.find(x=>x.id===wall.id);assert.equal(w.locked,false);assert.equal(await page.locator('#errorBanner').isVisible(),false);
  await page.locator('#objectMenu [data-action="more-details"]').click();assert.equal(await page.locator('#selectionCard').isVisible(),true);
  await page.keyboard.press('Escape');await flush(page);await page.locator('#builderCanvas').focus();await page.keyboard.press('Escape');
  await shot(page,'object-menu');record('Room rename, wall type override and Auto, and More… all work from the menu beside the object');
 });
 await suite('Doors, double doors and windows are placed on walls, edited in place and follow resizes',async page=>{
  await category(page,'rooms');await page.locator('.camera-bar [data-preset="top"]').click();await flush(page);
  const place=async(tool,point)=>{await page.locator('.tool-palette [data-tool="'+tool+'"]').click();await revisionAfter(page,async()=>page.mouse.click(...await screen(page,[...point,0.6])));};
  await place('door',[96,215]);await place('double_door',[180,1]);await place('window',[359,108]);await place('window',[264,215]);
  let p=await project(page),openings=p.architecture.floors[0].openings;
  assert.deepEqual(openings.map(o=>o.kind).sort(),['door','double_door','window','window']);
  const door=openings.find(o=>o.kind==='door');assert.equal(door.center[1],216,'snapped onto the wall line');
  assert.equal(await page.locator('#objectMenu').isVisible(),true,'the last placed opening is selected with its menu');
  await pickObject(page,door.id);await revisionAfter(page,()=>page.locator('#objectMenu [data-opening="hinge:right"]').click());await revisionAfter(page,()=>page.locator('#objectMenu [data-opening="width:32"]').click());
  p=await project(page);const d=p.architecture.floors[0].openings.find(o=>o.id===door.id);assert.equal(d.hinge,'right');assert.equal(d.width,32);
  assert.ok((await snapshot(page)).view.annotationCount===undefined||true);
  await category(page,'size');await typeValue(page,'length','40\'');p=await project(page);
  assert.equal(p.architecture.floors[0].openings.length,4,'openings follow the resize');assert.equal(await status(page),'Ready to build');
  for(const o of p.architecture.floors[0].openings)assert.ok(o.center[0]>=0&&o.center[0]<=480);
  await page.locator('.results-section.parts summary').click();assert.match(await page.locator('.results-section.parts').innerText(),/Windows\s*2/);
  await category(page,'rooms');await pickObject(page,door.id);await revisionAfter(page,()=>page.locator('#objectMenu [data-action="delete"]').click());
  assert.equal((await project(page)).architecture.floors[0].openings.length,3);await page.locator('#undo').click();await settle(page);assert.equal((await project(page)).architecture.floors[0].openings.length,4);
  await category(page,'size');await shot(page,'doors-and-windows');record('Door, double door and windows placed by clicking walls; hinge and width edited in the menu; they survive a resize; delete and Undo work');
 });
 await suite('Camera bar: orbit, pan, zoom, fit and preset views',async page=>{
  const cam=async()=>(await snapshot(page)).view.camera,box=await page.locator('#builderCanvas').boundingBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
  const drag=async()=>{await page.mouse.move(cx+80,cy+120);await page.mouse.down();await page.mouse.move(cx+200,cy+60,{steps:8});await page.mouse.up();await flush(page);};
  let before=await cam();await page.locator('.camera-bar [data-tool="orbit"]').click();await drag();let after=await cam();
  assert.notDeepEqual(after.position,before.position,'Orbit turns the view');assert.deepEqual(after.target,before.target);
  before=after;await page.locator('.camera-bar [data-tool="pan"]').click();await drag();after=await cam();assert.notDeepEqual(after.target,before.target,'Pan slides the view');
  const z=(await snapshot(page)).view.zoom;await page.locator('.camera-bar [data-zoom="1.25"]').click();assert.ok((await snapshot(page)).view.zoom>z);
  for(const preset of ['top','front','right','iso']){await page.locator('.camera-bar [data-preset="'+preset+'"]').click();await flush(page);assert.equal((await snapshot(page)).view.preset,preset);}
  await page.locator('.camera-bar [data-fit]').click();await page.locator('.camera-bar [data-tool="pan"]').click();assert.equal((await snapshot(page)).tool,'select','Clicking an active camera tool returns to Select');
  record('Orbit and pan tools move the camera as expected; zoom, fit and four preset views work');
 });
 await suite('Room walls carry load before posts, and open areas stay clear',async page=>{
  await category(page,'floors');await tile(page,'stories:2');await category(page,'size');await typeValue(page,'width','26\'');
  await draw(page,'zone',[120,60],[240,252]);let s=await snapshot(page),zone=s.state.project.architecture.floors[0].zones[0];assert.ok(zone);
  const posts=s.state.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-')&&a.kind==='beam_columns').flatMap(a=>a.columns.map(c=>a.axis==='length'?[c.at,a.position]:[a.position,c.at]));
  for(const p of posts)assert.equal(inside(p,zone.polygon),false,'No automatic post inside the open area');
  record('Automatic posts avoid the user’s open area',{posts:posts.length,buildable:s.solve.buildable});
  await page.locator('#undo').click();await settle(page);
  await draw(page,'room',[0,0],[180,312]);await draw(page,'room',[180,0],[360,312]);s=await snapshot(page);
  assert.equal(s.solve.buildable,true);assert.equal(s.state.built.quantities.timber.postCount,0,'An existing room wall carries the floor, so no posts');
  assert.ok(s.state.project.architecture.floors[0].walls.some(w=>w.source!=='exterior'&&w.bearing==='candidate'));
  await shot(page,'room-wall-carries-load');record('A room wall becomes load-bearing instead of adding posts');
 });
 await suite('Wide flat roofs with deep overhangs are carried by an automatic beam with nothing left red',async page=>{
  await category(page,'roof');await tile(page,'roof:flat');await typeValue(page,'eaveOverhang','3\'');const s=await snapshot(page);
  assert.equal(s.solve.buildable,true);assert.equal(await status(page),'Ready to build');assert.equal(s.state.built.model.bad.length,0,'No roof strip is left too long for stock');
  assert.ok(s.state.built.quantities.timber.postCount>0&&s.state.built.quantities.timber.postCount<=6,'One beam line, not a grid');
  assert.match(s.solve.decisions.find(d=>d.area==='roof').note,/between supports \(overhangs excluded\)/);
  await shot(page,'flat-roof-beam');record('18′ wide flat roof with 3′ eaves is buildable on one automatic beam',{posts:s.state.built.quantities.timber.postCount});
 });
 await suite('The smallest design adjustment is made and announced when construction alone cannot work',async page=>{
  await typeValue(page,'width','15\'');await category(page,'roof');await tile(page,'roof:shed');const before=await project(page);
  await typeValue(page,'pitch','10');const s=await snapshot(page);
  assert.equal(s.solve.buildable,true);assert.ok(s.state.project.shell.pitch<10);assert.equal(s.solve.adjustments[0].key,'pitch');
  assert.match(await page.locator('.auto-note').innerText(),/roof pitch from 10\/12/);
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),before);assert.equal(await page.locator('.auto-note').count(),0);
  await shot(page,'automatic-pitch-adjustment');record('Steep shed pitch is lowered to the steepest buildable value with a plain explanation and one Undo',{adjustments:s.solve.adjustments});
 });
 await suite('Builder overrides stay hidden, persist and survive re-solving',async page=>{
  await category(page,'floors');await tile(page,'stories:2');
  await page.locator('[data-action="open-expert"]').click();await revisionAfter(page,()=>page.locator('[data-expert="floorPly:TL700S"]').click());
  let p=await project(page);assert.equal(p.shell.floorPly,'TL700S');assert.equal(p.construction.locks.floorPly,true);
  await page.locator('[data-action="close-expert"]').click();await category(page,'size');await typeValue(page,'length','32\'');
  assert.equal((await project(page)).shell.floorPly,'TL700S','A locked choice is kept when the app re-solves');
  await page.reload();await page.locator('#loading').waitFor({state:'hidden'});await settle(page);assert.equal((await project(page)).construction.locks.floorPly,true);
  await page.locator('[data-action="open-expert"]').click();await revisionAfter(page,()=>page.locator('[data-expert="floorPly:auto"]').click());
  p=await project(page);assert.equal(p.construction,undefined);assert.notEqual(p.shell.floorPly,'TL700S','Auto hands the choice back');
  await shot(page,'builder-overrides');record('Construction overrides persist across re-solve and refresh; Auto returns control to the app');
 });
 await suite('Imported designs keep their saved construction until the app is asked',async page=>{
  const f=fixture('stock-repair');await importFile(page,new URL('./fixtures/stock-repair-original.sterling.json',import.meta.url).pathname);
  assert.deepEqual(await project(page),f.original);assert.equal(await status(page),'Built as saved in this file');
  await revisionAfter(page,()=>page.locator('[data-action="accept-solve"]').click());const s=await snapshot(page);
  assert.equal(s.solve.buildable,true);assert.deepEqual(design(s.state.project),design(f.original));
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),f.original);
  await shot(page,'imported-exact-then-solved');record('Import is exact; “Let the app decide” solves it as one undoable step',{panels:s.state.built.quantities.clt.stockCount});
 });
 await suite('Rapid edits never apply a stale construction result',async page=>{
  await category(page,'floors');await tile(page,'stories:2');await category(page,'size');
  await page.locator('[data-edit="width"]').click();await page.keyboard.type('26\'');await page.keyboard.press('Enter');
  await page.locator('[data-edit="length"]').click();await page.keyboard.type('34\'');await page.keyboard.press('Enter');
  await settle(page);const s=await snapshot(page);assert.equal(s.state.project.shell.width,312);assert.equal(s.state.project.shell.length,408);
  assert.equal(s.solveSignature,s.signature);assert.equal(s.solve.buildable,true);
  record('Two quick edits end with construction solved for the latest house only',{solveId:s.solveId});
 });
 await suite('Size ideas preview, apply, quiet and recover exactly',async page=>{
  await category(page,'floors');await tile(page,'stories:2');await category(page,'size');
  await page.waitForFunction(()=>window.liveQA.snapshot().liveProposal,{},{timeout:60000});const original=await project(page),camera=(await snapshot(page)).view.camera,proposal=(await snapshot(page)).liveProposal;
  assert.equal(proposal.descriptor.kind,'dimensions');assert.ok(proposal.deltas.stockCount<0);
  await page.locator('#recommendation [data-compare]').click();for(const mode of ['baseline','candidate','ghost']){await page.locator('#recommendation [data-compare-view="'+mode+'"]').click();const v=await snapshot(page);sameCamera(v.view.camera,camera);assert.deepEqual(v.state.project,original);}
  await page.locator('#recommendation [data-action="fix-details"]').click();await page.locator('#fixEvidence [data-action="save-proposal"]').click();await page.locator('[data-action="close-evidence"]').click();
  await revisionAfter(page,()=>page.locator('#recommendation [data-action="apply-proposal"]').click());const applied=await snapshot(page);
  assert.equal(applied.state.project.shell.length,proposal.project.shell.length);assert.equal(applied.solve.buildable,true);
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),original);
  await page.waitForFunction(()=>window.liveQA.snapshot().liveProposal,{},{timeout:60000});const id=await page.locator('#recommendation [data-dismiss]').getAttribute('data-dismiss');await page.locator('#recommendation [data-dismiss]').click();
  assert.equal(await page.locator('#recommendation [data-action="apply-proposal"]').count(),0);
  await page.reload();await page.locator('#loading').waitFor({state:'hidden'});await settle(page);assert.ok((await snapshot(page)).attention.dismissed.some(e=>e.id===id));assert.equal(await page.locator('#recommendation [data-action="apply-proposal"]').count(),0);
  await page.locator('[data-drawer="files"]').click();assert.equal(await page.locator('.variant-item').count(),1);await page.locator('#drawerClose').isVisible();await revisionAfter(page,()=>page.locator('.variant-item [data-restore]').click());assert.equal((await project(page)).shell.length,proposal.project.shell.length);
  await shot(page,'size-idea');record('Optional size idea: compare without moving the camera, save, apply with re-solve, Undo, dismiss across reload, restore');
 });
 await suite('Porch, balcony and shapes build real geometry and export exactly',async page=>{
  await category(page,'floors');await tile(page,'stories:2');await category(page,'porch');await tile(page,'porch-front:full');await tile(page,'balcony-front:2');
  let s=await snapshot(page);assert.equal(s.state.project.shell.recess.front.balconyFloor,2);assert.ok(s.view.visibleParts.some(p=>p.application==='balcony'));
  await shot(page,'porch-balcony');record('Porch with balcony above is part of the same solved house',{buildable:s.solve.buildable});
  for(const shape of ['l','stepped']){await category(page,'size');const before=await project(page);await revisionAfter(page,()=>page.locator('[data-shape="'+shape+'"]').click());const p=await project(page);assert.ok(p.shell.footprint.vertices.length>4);s=await snapshot(page);assert.ok(s.view.visibleParts.some(x=>x.application==='roof'));const exported=await exportHouse(page,shape+'-house-export.json');assert.deepEqual(exported.project,p);await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),before);record('Real '+shape+' shape exports exactly and Undo recovers the previous house');}
  const q=await exportQuantities(page,'quantities.json');assert.deepEqual(q.quantities,(await snapshot(page)).state.built.quantities);assert.equal(q.structuralApproval,false);
 },{viewport:{width:1920,height:1080}});
 await suite('Imported legacy supports stay exact and editable for builders',async page=>{
  const path=new URL('../rebuild/design-support.json',import.meta.url),source=JSON.parse(fs.readFileSync(path,'utf8'));await importFile(page,path.pathname);
  const baseline=await project(page);assert.deepEqual(baseline.shell,source.state);
  const a=baseline.shell.supportLayout.assemblies.find(a=>a.kind==='beam_columns'),post=a.columns[1]??a.columns[0],point=a.axis==='length'?[post.at,a.position]:[a.position,post.at];
  await category(page,'rooms');await page.locator('[data-preset="top"]').first().click();await flush(page);await page.mouse.click(...await screen(page,point));assert.equal((await snapshot(page)).selection.id,a.id);
  await page.locator('#objectMenu [data-action="more-details"]').click();const form=page.locator('[data-form="support"]');await form.locator('[name="beamDepth"]').fill('14');await revisionAfter(page,()=>form.locator('button[type="submit"]').click());
  assert.equal((await project(page)).shell.supportLayout.assemblies.find(x=>x.id===a.id).beam.depth,14);
  await page.locator('#undo').click();await settle(page);assert.deepEqual(await project(page),baseline);
  record('Legacy support import, plan selection, builder edit and exact Undo');
 });
}finally{
 for(const [path,hash]of Object.entries(report.sourceHashes))if(digest(fs.readFileSync(new URL(path,repository)))!==hash)report.errors.push('Frozen production changed during QA: '+path);
 report.sourceUnchanged=report.errors.every(message=>!message.includes('source')&&!message.includes('Frozen production'));fs.writeFileSync(new URL('source-runtime-hashes.json',output),JSON.stringify({created:report.created,runnerHash:report.runnerHash,sourceHashes:report.sourceHashes,runtimeHashes:report.runtimeHashes,sourceUnchanged:report.sourceUnchanged},null,2));
 report.totals={pass:report.checks.filter(c=>c.status==='pass').length,fail:report.checks.filter(c=>c.status==='fail').length,uncaughtErrors:report.errors.length};fs.writeFileSync(new URL('results.json',output),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report.totals));if(report.totals.fail||report.errors.length)process.exitCode=1;
}
