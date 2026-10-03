import {enterAdvancedControls,assertSelectedPiece} from './browser-workflow-helpers.mjs';
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {defaults} from './model.mjs';
const qa=new URL('../qa/rebuild/',import.meta.url);fs.mkdirSync(qa,{recursive:true});
const browser=await chromium.connectOverCDP(process.argv[2]);
const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const evidence={checks:[],errors,screenshots:[]};
const check=(name,data={})=>evidence.checks.push({name,status:'passed',...data});
const fresh=patch=>({...defaults,storyHeights:[...defaults.storyHeights],...patch});
async function set(patch={}){await page.evaluate(s=>window.shellStudy.setState(s),fresh(patch));await page.waitForTimeout(40);assert.equal(await page.locator('#error').isVisible(),false);}
async function shot(name){const path=new URL(name,qa).pathname;await page.screenshot({path,fullPage:true});evidence.screenshots.push(name);}
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>mul(a,1/Math.hypot(...a));
function rayOracle(s,x,y,rect){
 const c=s.view.camera,forward=unit(sub(c.target,c.position)),right=unit(cross(forward,c.up)),up=cross(right,forward);
 const nx=(x-rect.x)/rect.width*2-1,ny=1-(y-rect.y)/rect.height*2;
 const sx=(c.left+(nx+1)/2*(c.right-c.left))/s.view.zoom,sy=(c.bottom+(ny+1)/2*(c.top-c.bottom))/s.view.zoom;
 const origin=add(add(c.position,mul(right,sx)),mul(up,sy));let nearest=Infinity,id=null;
 for(const p of s.solids.parts)for(const [ai,bi,ci] of p.triangles){
  const a=p.vertices[ai],b=p.vertices[bi],d=p.vertices[ci],e1=sub(b,a),e2=sub(d,a),pv=cross(forward,e2),det=dot(e1,pv);
  if(det<1e-8)continue;const inv=1/det,tv=sub(origin,a),u=dot(tv,pv)*inv;if(u<1e-5||u>1-1e-5)continue;
  const qv=cross(tv,e1),v=dot(forward,qv)*inv;if(v<1e-5||u+v>1-1e-5)continue;
  const distance=dot(e2,qv)*inv;if(distance>0&&distance<nearest){nearest=distance;id=p.pieceId||p.id;}
 }return id;
}
try {
 await page.setViewportSize({width:1440,height:900});await page.goto('http://127.0.0.1:4173');
 await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.solids,{timeout:20000});await enterAdvancedControls(page);
 let initial=await page.evaluate(()=>({state:window.shellStudy.state,model:window.shellStudy.model,solids:window.shellStudy.solids,view:window.shellStudy.view}));
 assert.equal(initial.view.engine,'three');assert.equal(initial.model.structuralApproval,false);assert.ok(initial.solids.parts.length>=30);
 assert.ok((await page.locator('#three').boundingBox()).height>=550);check('model-first desktop and actual depth renderer',{parts:initial.solids.parts.length,revision:initial.view.revision});
 await shot('workbench-ready.png');
 for(const ridge of ['length','width']){await set({ridge,eaveOverhang:12,rakeOverhang:0});assert.equal(await page.evaluate(()=>window.shellStudy.state.rakeOverhang),0);assert.equal(await page.evaluate(()=>window.shellStudy.state.eaveOverhang),12);}
 await shot('flush-gable.png');check('independent zero rake overhang retains eaves on both ridge axes');
 await set({joint:'half_lap'});await page.locator('#exploded').check();await page.locator('#resetView').click();
 let before=await page.evaluate(()=>window.shellStudy.solids.totals.cltVolumeIn3);await shot('physical-laps-exploded.png');
 await page.locator('#exploded').uncheck();assert.equal(await page.evaluate(()=>window.shellStudy.solids.totals.cltVolumeIn3),before);
 check('explosion uses physical lap solids without altering quantities');
 await set({splineThickness:.5});assert.ok(await page.evaluate(()=>window.shellStudy.solids.parts.some(p=>p.material==='plywood')));
 await page.locator('#section').check();await page.locator('[data-preset="end"]').click();assert.ok(await page.evaluate(()=>window.shellStudy.view.pickableObjects>window.shellStudy.view.parts));
 await page.locator('#sectionPosition').evaluate(el=>{el.value='0.51';el.dispatchEvent(new Event('input',{bubbles:true}));});await shot('physical-splines-section.png');await page.locator('#section').uncheck();check('separate physical plywood and section caps');
 for(const roof of ['gable','shed','flat','hip']){await set({roof,pitch:roof==='flat'?0:6,storyHeights:[108,96],eaveOverhang:6,rakeOverhang:0});await page.locator('[data-preset="iso"]').click();await page.locator('#resetView').click();assert.ok(await page.evaluate(()=>window.shellStudy.model.pieces.some(p=>p.application==='floor')));if(roof==='hip')await shot('two-story-hip.png');}
 check('actual roof variants and per-story floor assemblies survive UI integration');
 await set({joint:'butt'});let compared=0;
 for(const preset of ['iso','top','front','end']){
  await page.locator(`[data-preset="${preset}"]`).click();
  const scene=await page.evaluate(()=>({solids:window.shellStudy.solids,view:window.shellStudy.view})),rect=await page.locator('#three').boundingBox();
  const samples=[];for(let iy=1;iy<8;iy++)for(let ix=1;ix<8;ix++){const x=rect.x+rect.width*ix/8,y=rect.y+rect.height*iy/8,expected=rayOracle(scene,x,y,rect);if(expected)samples.push({x,y,expected});}
  const actual=await page.evaluate(ps=>ps.map(p=>window.shellStudy.pickAt(p.x,p.y)),samples);
  samples.forEach((s,i)=>assert.equal(actual[i],s.expected,`${preset} nearest hit at ${s.x},${s.y}`));compared+=samples.length;
 }check('nearest-face picking agrees with independent triangle ray oracle',{samples:compared});
 await page.locator('[data-preset="iso"]').click();let r=await page.locator('#three').boundingBox();
 const start=await page.evaluate(()=>window.shellStudy.view);await page.mouse.move(r.x+r.width*.5,r.y+r.height*.65);await page.mouse.down();await page.mouse.move(r.x+r.width*.5+110,r.y+r.height*.65-45,{steps:10});await page.mouse.up();let orbit=await page.evaluate(()=>window.shellStudy.view);assert.ok(Math.abs(orbit.yaw-start.yaw)>.01);
 await page.locator('[data-mode="pan"]').click();r=await page.locator('#three').boundingBox();const panStart=await page.evaluate(()=>window.shellStudy.view.camera.target);await page.mouse.move(r.x+r.width*.5,r.y+r.height*.5);await page.mouse.down();await page.mouse.move(r.x+r.width*.5+40,r.y+r.height*.5+25,{steps:5});await page.mouse.up();assert.notDeepEqual(await page.evaluate(()=>window.shellStudy.view.camera.target),panStart);
 await page.mouse.wheel(0,-170);await page.waitForTimeout(70);assert.notEqual(await page.evaluate(()=>window.shellStudy.view.zoom),orbit.zoom);await page.locator('#resetView').click();
 await page.locator('#three').focus();const keyboardZoom=await page.evaluate(()=>window.shellStudy.view.zoom);await page.keyboard.press('+');assert.ok(await page.evaluate(()=>window.shellStudy.view.zoom)>keyboardZoom);await page.keyboard.press('f');check('mouse and keyboard orbit/pan/zoom/fit');
 await page.locator('[data-preset="iso"]').click();await page.locator('[data-mode="edit"]').click();const handle=(await page.evaluate(()=>window.shellStudy.view.handles)).find(h=>h.key==='length');assert.ok(handle);const oldLength=await page.evaluate(()=>window.shellStudy.state.length);
 await page.mouse.move(...handle.screen);await page.mouse.down();await page.mouse.move(handle.screen[0]+35,handle.screen[1],{steps:8});await page.mouse.up();assert.notEqual(await page.evaluate(()=>window.shellStudy.state.length),oldLength);check('world-axis handle changes canonical length');
 await set();await page.locator('#units').selectOption('inches');await page.locator('#length').fill('');assert.equal(await page.locator('#length').getAttribute('aria-invalid'),'true');assert.equal(await page.locator('#save').isDisabled(),true);assert.equal(await page.evaluate(()=>window.shellStudy.state.length),360);await page.locator('#length').press('Escape');assert.equal(await page.locator('#save').isDisabled(),false);
 await page.locator('#length').fill('372');await page.locator('#length').press('Enter');assert.equal(await page.evaluate(()=>window.shellStudy.state.length),372);await page.locator('#undo').click();assert.equal(await page.evaluate(()=>window.shellStudy.state.length),360);await page.locator('#redo').click();assert.equal(await page.evaluate(()=>window.shellStudy.state.length),372);check('inline drafts, Escape, commit, undo and redo');
 const canonical=await page.evaluate(()=>window.shellStudy.save());await page.locator('#units').selectOption('metric');assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);await page.locator('#units').selectOption('feet');assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);await page.locator('#units').selectOption('inches');check('display units preserve exact canonical saved design');
 const designDownload=page.waitForEvent('download');await page.locator('#save').click();const design=await designDownload;await design.saveAs(new URL('design-v2.json',qa).pathname);const saved=JSON.parse(fs.readFileSync(new URL('design-v2.json',qa)));assert.equal(saved.format,'sterling-shell-v2');
 await page.locator('#file').setInputFiles(new URL('design-v2.json',qa).pathname);await page.waitForFunction(()=>document.querySelector('#file').files.length===0);assert.equal(await page.evaluate(()=>window.shellStudy.state.length),372);
 await page.locator('#file').setInputFiles(new URL('../qa/browser-design.json',import.meta.url).pathname);await page.waitForFunction(()=>document.querySelector('#file').files.length===0);assert.equal((await page.evaluate(()=>window.shellStudy.state.storyHeights)).length,1);check('actual download/import and saved v1 migration');
 await set({width:600,storyHeights:[240]});assert.ok(await page.evaluate(()=>window.shellStudy.model.bad.length)>0);assert.equal(await page.evaluate(()=>window.shellStudy.model.totals.utilization),null);await page.locator('#fitStatus').click();assert.equal(await page.locator('#takeoff').isVisible(),true);assert.ok(await page.locator('#failedPieces').innerText());
 const csvDownload=page.waitForEvent('download');await page.locator('#drawerCsv').click();await (await csvDownload).saveAs(new URL('incomplete-pieces.csv',qa).pathname);assert.ok(fs.readFileSync(new URL('incomplete-pieces.csv',qa),'utf8').includes('UNASSIGNED'));await page.locator('#takeoffClose').click();check('stock failure actionable; incomplete metrics withheld and exports flag pieces');
 await set();await page.setViewportSize({width:390,height:844});await page.waitForTimeout(90);r=await page.locator('#three').boundingBox();assert.ok(r.y<280,`mobile canvas starts at ${r.y}`);assert.ok(r.height>=240);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await shot('workbench-mobile.png');
 const session=await page.context().newCDPSession(page);await session.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
 const z=await page.evaluate(()=>window.shellStudy.view.zoom),cx=r.x+r.width/2,cy=r.y+r.height/2;
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:cx-30,y:cy},{id:2,x:cx+30,y:cy}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:cx-55,y:cy},{id:2,x:cx+55,y:cy}]});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(50);assert.notEqual(await page.evaluate(()=>window.shellStudy.view.zoom),z);check('model-first mobile, no overflow, actual touch pinch',{firstCanvasY:r.y,height:r.height});
 await page.locator('#inspectorOpen').click();await page.waitForTimeout(60);r=await page.locator('#three').boundingBox();const dock=await page.locator('#designInspector').boundingBox();assert.ok(r.height>=200);assert.ok(r.y+r.height<=dock.y+2);await page.locator('#length').fill('384');await page.locator('#length').press('Enter');assert.equal(await page.evaluate(()=>window.shellStudy.state.length),384);await shot('mobile-controls.png');await page.locator('#inspectorClose').click();check('mobile controls keep the edited model visible',{canvasBottom:r.y+r.height,dockTop:dock.y});
 await page.setViewportSize({width:1440,height:900});await set();await page.locator('#roof').selectOption('flat');assert.equal(await page.evaluate(()=>window.shellStudy.state.pitch),0);await page.locator('#roof').selectOption('gable');assert.equal(await page.evaluate(()=>window.shellStudy.state.pitch),6);await page.locator('#stories').selectOption('2');await page.locator('#storyHeight1').fill('96');await page.locator('#storyHeight1').press('Enter');assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.storyHeights),[108,96]);check('roof selector and per-story controls change actual model');
 await set();await page.locator('#planView').click();await page.locator('[data-mode="edit"]').click();await page.locator('#resetView').click();
 const frame=await page.evaluate(()=>window.shellStudy.planFrame),pr=await page.locator('#plan').boundingBox();let hx=pr.x+frame.ox+360*frame.scale,hy=pr.y+frame.oy+108*frame.scale;
 await page.mouse.move(hx,hy);await page.mouse.down();await page.mouse.move(hx+24,hy,{steps:5});await page.locator('#plan').press('Escape');await page.mouse.up();assert.equal(await page.evaluate(()=>window.shellStudy.state.length),360);assert.deepEqual(await page.evaluate(()=>window.shellStudy.planFrame),frame);
 await page.mouse.move(hx,hy);await page.mouse.down();await page.mouse.move(hx+24,hy,{steps:5});await page.mouse.up();assert.ok(await page.evaluate(()=>window.shellStudy.state.length)>360);assert.deepEqual(await page.evaluate(()=>window.shellStudy.planFrame),frame);
 const lengthAfterDrag=await page.evaluate(()=>window.shellStudy.state.length);await page.locator('#plan').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.evaluate(()=>window.shellStudy.state.length),lengthAfterDrag+1);assert.deepEqual(await page.evaluate(()=>window.shellStudy.planFrame),frame);
 await page.locator('#draw').click();await page.mouse.move(pr.x+frame.ox+240*frame.scale,pr.y+frame.oy+120*frame.scale);await page.mouse.down();await page.mouse.move(pr.x+frame.ox+300*frame.scale,pr.y+frame.oy+150*frame.scale,{steps:5});await page.locator('#plan').dispatchEvent('pointercancel');await page.mouse.up();assert.equal(await page.evaluate(()=>window.shellStudy.state.length),lengthAfterDrag+1);check('2D stable transform, drag commit, keyboard edit, Escape and pointer cancellation');
 await page.locator('[data-preset="iso"]').click();await set();await page.locator('#takeoffOpen').click();const assignment=page.locator('#cutMaps button[data-piece]').first();const pieceId=await assignment.getAttribute('data-piece');await assignment.click();await assertSelectedPiece(page,pieceId,'#takeoffSelected');await shot('stock-takeoff.png');await page.locator('#takeoffClose').click();check('stock map assignment selects the matching physical panel');
 const beforeBad=await page.evaluate(()=>window.shellStudy.save());await page.locator('#file').setInputFiles({name:'invalid-design.json',mimeType:'application/json',buffer:Buffer.from('{"format":"sterling-shell-v2","state":{"length":null}}')});await page.waitForFunction(()=>document.querySelector('#fileStatus').textContent.includes('Import failed:'));assert.equal(await page.evaluate(()=>window.shellStudy.save()),beforeBad);check('malformed import preserves the prior valid design');
 assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.__consoleErrors),[]);
 evidence.completed=true;fs.writeFileSync(new URL('browser-validation-v2.json',qa),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
} catch(error) {evidence.completed=false;evidence.failure=error.stack;await shot('browser-failure.png');fs.writeFileSync(new URL('browser-validation-v2.json',qa),JSON.stringify(evidence,null,2));console.error(error);process.exitCode=1;}
finally {await context.close();await browser.close();}
