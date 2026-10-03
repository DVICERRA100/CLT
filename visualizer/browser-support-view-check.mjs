import {enterAdvancedControls} from './browser-workflow-helpers.mjs';
import {nearestTriangleRay,candidateRays,expectedFit} from './browser-support-ray-oracle.mjs';
// Lead-run only: node browser-support-view-check.mjs <authorized-CDP-url> [origin]
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {defaults,cloneState} from './model.mjs';
const endpoint=process.argv[2];if(!endpoint)throw Error('Supply the lead-owned CDP endpoint; this script does not launch a browser.');
const qa=new URL('../qa/rebuild/',import.meta.url);fs.mkdirSync(qa,{recursive:true});
const browser=await chromium.connectOverCDP(endpoint),context=await browser.newContext({acceptDownloads:true}),page=await context.newPage();
const errors=[],evidence={completed:false,errors,checks:[]};page.on('pageerror',error=>errors.push(error.message));
const check=(name,data={})=>evidence.checks.push({name,status:'passed',...data});
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>mul(a,1/Math.hypot(...a));
const supportApps=new Set(['bearing_wall','beam','column']);
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);
async function snapshot(){return page.evaluate(()=>({state:window.shellStudy.state,model:window.shellStudy.model,solids:window.shellStudy.solids,view:window.shellStudy.view,save:window.shellStudy.save(),csv:window.shellStudy.csv()}));}
async function displayControls({exploded,section,preset}={}) {
 if(exploded!==undefined)await page.locator('#exploded').setChecked(exploded);
 if(section!==undefined){
  await page.locator('#section').setChecked(section!==false);
  if(section!==false)await page.locator('#sectionPosition').evaluate((input,value)=>{input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));},section);
 }
 if(preset)await page.evaluate(value=>window.shellStudy.setPreset(value),preset);
}
function unchanged(original,current){assert.equal(current.save,original.save);assert.equal(current.csv,original.csv);assert.deepEqual(current.state,original.state);assert.deepEqual(current.solids,original.solids);assert.deepEqual(current.model.materials,original.model.materials);assert.deepEqual(current.model.totals,original.model.totals);}
function owner(part){return part.storyIndex+(supportApps.has(part.application)||['wall','gable'].includes(part.application)?1:['floor','balcony','guard'].includes(part.application)?2:0);}
async function compareRays(currentSnapshot,applications,{click=false,minPerApplication=1}={}){
 const rect=await page.locator('#three').boundingBox(),candidates=candidateRays(currentSnapshot,rect,applications),samples=[];
 for(const application of applications){const found=candidates.filter(p=>p.application===application);assert.ok(found.length>=minPerApplication,`No independent visible ${application} triangle ray`);samples.push(...found.slice(0,minPerApplication));}
 const actual=await page.evaluate(points=>points.map(p=>window.shellStudy.pickAt(p.x,p.y)),samples);samples.forEach((point,i)=>assert.equal(actual[i],point.id,`${point.application} independent nearest ray ${point.x},${point.y}`));
 if(click)for(const point of samples){await page.mouse.click(point.x,point.y);const current=await snapshot();assert.equal(current.view.selectedId,point.id,`Actual mouse ${point.application} picking`);assert.equal(current.view.selectedSupportAssemblyId,null);}
 return samples.map(({id,application,cap})=>({id,application,cap}));
}
function makeState(floorAxis,kind){const state=cloneState(defaults);Object.assign(state,{storyHeights:[108,96,84],floorAxis,ridge:floorAxis,joint:'butt'});const axis=floorAxis==='length'?'width':'length',span=axis==='length'?state.length:state.width,position=(floorAxis==='length'?state.length:state.width)/2,t=4.125;state.supportLayout={assemblies:[2,3].map(supportedFloor=>({id:`A${supportedFloor}`,supportedFloor,kind,axis,position,start:t,end:span-t,...(kind==='bearing_wall'?{layup:'TL300S'}:{beam:{material:'glulam',width:8,depth:16},columns:[{id:`P${supportedFloor}a`,at:32,material:'generic_timber',width:6,depth:6},{id:`P${supportedFloor}b`,at:span-32,material:'generic_timber',width:6,depth:6}]})})),keepOpenZones:[{id:'zone-lower',story:1,x:12,y:12,width:18,depth:18,minHeadroomIn:84},{id:'zone-upper',story:2,x:12,y:12,width:18,depth:18,minHeadroomIn:null}],manualTargetBayIn:96,loads:{...state.supportLayout.loads,livePsf:null,superimposedDeadPsf:null}};return state;}
try{
 await page.setViewportSize({width:1440,height:900});await page.goto(process.argv[3]||'http://127.0.0.1:4173');await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three'&&window.shellStudy?.solids,{timeout:20000});await enterAdvancedControls(page);
 let rayCount=0,mouseCount=0,caseCount=0;
 for(const floorAxis of ['length','width'])for(const kind of ['bearing_wall','beam_columns']){
  const label=`${floorAxis}/${kind}`;await page.evaluate(state=>window.shellStudy.setState(state),makeState(floorAxis,kind));await page.evaluate(()=>window.shellStudy.setFloorLevel(null));await page.locator('#splines').check();await page.locator('#roofVisible').check();await displayControls({exploded:false,section:false,preset:'iso'});const baseline=await snapshot();assert.equal(baseline.view.options.exploded,false);assert.equal(baseline.view.options.section,false);
  assert.equal(baseline.view.visibleSupportIds.length,baseline.solids.parts.filter(p=>supportApps.has(p.application)).length);assert.equal(baseline.view.displayOnlyOutlines,2);
  assert.ok(baseline.view.visibleOutlines.filter(p=>p.application==='keep_open').every(p=>p.volumeIn3===null&&p.outlineOnly));expectedFit(baseline);
  await page.evaluate(()=>window.shellStudy.setFloorLevel(0,'only'));let current=await snapshot();assert.equal(current.view.visibleSupportIds.length,0);assert.ok(current.view.visibleParts.every(p=>p.application==='floor'||p.application==='balcony'));assert.equal(current.view.displayOnlyOutlines,0);unchanged(baseline,current);expectedFit(current);
  await page.evaluate(()=>window.shellStudy.setFloorLevel(-1,'through'));current=await snapshot();const lower=current.solids.parts.filter(p=>supportApps.has(p.application)&&p.storyIndex===0).map(p=>p.pieceId||p.id).sort();assert.deepEqual([...current.view.visibleSupportIds].sort(),lower);assert.ok(current.view.visibleParts.filter(p=>supportApps.has(p.application)).every(p=>p.ownerFloorNumber===1&&p.supportedFloor===2));assert.equal(current.view.displayOnlyOutlines,1);assert.equal(current.view.visibleOutlines.find(p=>p.application==='keep_open').id,'zone-lower');expectedFit(current);unchanged(baseline,current);
  const applications=kind==='bearing_wall'?['bearing_wall']:['beam','column'],hits=await compareRays(current,applications,{click:true,minPerApplication:2});rayCount+=hits.length;mouseCount+=hits.length;
  await page.evaluate(()=>window.shellStudy.setFloorLevel(0,'only'));current=await snapshot();assert.equal(current.view.selectedId,null);assert.equal(current.view.visibleSupportIds.length,0);unchanged(baseline,current);
  await page.evaluate(()=>{window.shellStudy.setFloorLevel(-1,'through');window.shellStudy.setViewOptions({selectedSupportAssemblyId:'A2',selectedId:null});});current=await snapshot();assert.equal(current.view.selectedSupportAssemblyId,'A2');assert.ok(current.view.visibleParts.filter(p=>supportApps.has(p.application)).every(p=>p.color===0xe5a571));await page.evaluate(()=>window.shellStudy.setFloorLevel(0,'only'));assert.equal((await snapshot()).view.selectedSupportAssemblyId,null);
  await page.evaluate(()=>{window.shellStudy.setFloorLevel(-1,'through');window.shellStudy.setViewOptions({selectedKeepOpenZoneId:'zone-lower',selectedId:null});});assert.equal((await snapshot()).view.selectedKeepOpenZoneId,'zone-lower');await page.evaluate(()=>window.shellStudy.setFloorLevel(0,'only'));assert.equal((await snapshot()).view.selectedKeepOpenZoneId,null);
  await page.evaluate(()=>{window.shellStudy.setFloorLevel(0,'through');window.shellStudy.setViewOptions({selectedId:null,selectedSupportAssemblyId:null,selectedKeepOpenZoneId:null});});current=await snapshot();assert.ok(current.view.visibleSupportIds.some(id=>current.solids.parts.find(p=>(p.pieceId||p.id)===id)?.supportedFloor===3));assert.ok(current.view.visibleParts.filter(p=>supportApps.has(p.application)).every(p=>owner(p)<=2));unchanged(baseline,current);expectedFit(current);
  if(kind==='beam_columns'){const beam=current.view.visibleParts.find(p=>p.application==='beam'),post=current.view.visibleParts.find(p=>p.application==='column');assert.notEqual(beam.color,post.color);assert.equal(beam.material,'glulam');assert.equal(post.material,'generic_timber');}
  await page.evaluate(()=>window.shellStudy.setFloorLevel(-1,'through'));await displayControls({exploded:true,section:false,preset:'iso'});current=await snapshot();assert.equal(current.view.options.exploded,true);assert.equal(current.view.options.section,false);assert.ok(current.view.visibleParts.filter(p=>supportApps.has(p.application)).some(p=>p.displayOffset.some(v=>Math.abs(v)>.01)));const explodedHits=await compareRays(current,applications,{minPerApplication:2});rayCount+=explodedHits.length;unchanged(baseline,current);expectedFit(current);
  // A front-facing x section gives an independent mathematical cap-ray test.
  await displayControls({exploded:false,section:.53,preset:'end'});current=await snapshot();assert.equal(current.view.options.exploded,false);assert.equal(current.view.options.section,.53);assert.ok(current.view.caps.length>0);assert.ok(current.view.caps.every(cap=>current.view.visiblePartIds.includes(cap.id)));unchanged(baseline,current);expectedFit(current);
  const rect=await page.locator('#three').boundingBox(),sectionSamples=[];for(let y=rect.y+rect.height*.15;y<rect.y+rect.height*.9;y+=29)for(let x=rect.x+rect.width*.15;x<rect.x+rect.width*.9;x+=31){const hit=nearestTriangleRay(current,x,y,rect);if(hit)sectionSamples.push({x,y,...hit});}assert.ok(sectionSamples.length>5);const actual=await page.evaluate(points=>points.map(p=>window.shellStudy.pickAt(p.x,p.y)),sectionSamples);sectionSamples.forEach((point,i)=>assert.equal(actual[i],point.id,`${label} clipped/cap nearest ray`));rayCount+=sectionSamples.length;
  await page.evaluate(()=>window.shellStudy.setFloorLevel(0,'only'));current=await snapshot();assert.ok(current.view.caps.every(cap=>cap.application==='floor'||cap.application==='balcony'));assert.equal(current.view.visibleSupportIds.length,0);unchanged(baseline,current);
  await displayControls({exploded:true,section:.53});current=await snapshot();assert.equal(current.view.options.exploded,true);assert.equal(current.view.options.section,.53);unchanged(baseline,current);assert.ok(current.view.caps.every(cap=>current.view.visiblePartIds.includes(cap.id)));
  check('support visibility, materials, actual nearest mouse picking, selection clearing, clipped caps and exploded display preserve all physical data',{case:label,raySamples:hits.length+explodedHits.length+sectionSamples.length,mousePicks:hits.length,sectionCapRays:sectionSamples.filter(p=>p.cap).length});caseCount++;
 }
 assert.deepEqual(errors,[]);const consoleErrors=await page.evaluate(()=>window.__consoleErrors||[]);assert.deepEqual(consoleErrors,[]);check('no browser runtime errors',{caseCount,rayCount,mouseCount});evidence.completed=true;
}catch(error){evidence.failure=error.stack;errors.push(error.message);console.error(error);process.exitCode=1;}
finally{fs.writeFileSync(new URL('browser-support-view-validation.json',qa),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));await context.close();await browser.close();}
