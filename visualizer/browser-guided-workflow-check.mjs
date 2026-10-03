// Run sequentially after the UI is ready:
// node browser-guided-workflow-check.mjs <authorized-CDP-url> [origin]
// Each fixture owns an isolated context. This never uses an existing user's tab.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {build,loadState,saveState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {defaultIntent} from './project-state.mjs';
import {parseArchitectural} from './units.mjs';
import {enterAdvancedControls,assertDesignPhysicalEqual} from './browser-workflow-helpers.mjs';

const endpoint=process.argv[2];
if(!endpoint)throw Error('Supply the authorized CDP endpoint; this suite does not launch a browser.');
const origin=process.argv[3]||'http://127.0.0.1:4173';
const qa=new URL('../qa/rebuild/',import.meta.url);fs.mkdirSync(qa,{recursive:true});
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const storageKey='sterling-shell-project-v1',backupKey=storageKey+':last-valid';
const browser=await chromium.connectOverCDP(endpoint);
const evidence={completed:false,origin,fixtures:[],screenshots:[],errors:[]};
let recoveredRecipe=null,recoveredStorage=null;
const supportApps=new Set(['beam','column','bearing_wall']);
const clone=value=>structuredClone(value);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=Math.max(1e-5,Math.abs(expected)*1e-8),`${actual} differs from ${expected}`);
const nonAssemblies=state=>{const copy=clone(state);copy.supportLayout.assemblies=[];return copy;};
const nonDimensionsOrAssemblies=state=>{const copy=nonAssemblies(state);delete copy.length;delete copy.width;return copy;};

function evaluate(state){const model=build(state,catalog,joints),solids=buildSolids(model);return {model,solids,quantities:materialQuantities(model,solids)};}
async function read(page,{allowBlocked=false}={}){return page.evaluate(allowBlocked=>{const s=window.shellStudy,exportErrors={},view=s.view,result=s.combinedResult;let save,csv;
  const slim=c=>{if(!c)return c;const {model,solids,...rest}=c;return rest;};
  try{save=s.save();}catch(error){if(!allowBlocked)throw error;exportErrors.save=error.message;}
  try{csv=s.csv();}catch(error){if(!allowBlocked)throw error;exportErrors.csv=error.message;}
  return {
  state:s.state,intent:s.intent,design:s.design,workflow:s.workflow,project:s.project,
  draftStatus:s.draftStatus,preview:s.preview,combinedResult:result?{...result,candidates:result.candidates.map(slim),baseline:slim(result.baseline),existingAlternative:slim(result.existingAlternative),exactDimensions:slim(result.exactDimensions),blockedCandidates:(result.blockedCandidates??[]).map(slim)}:null,combinedStatus:s.combinedStatus,
  save,csv,exportErrors,totals:s.model.totals,materials:s.model.materials,solidTotals:s.solids.totals,
  structuralApproval:s.model.structuralApproval,view:{options:view.options,camera:view.camera,visibleParts:view.visibleParts.map(p=>({id:p.id,pieceId:p.pieceId,application:p.application,material:p.material})),floorMode:view.floorMode,floorLevel:view.floorLevel},
  supportParts:s.solids.parts.filter(p=>['beam','column','bearing_wall'].includes(p.application))
};},allowBlocked);}
function unchanged(before,after){
  for(const key of ['state','save','csv','totals','materials','solidTotals','structuralApproval','supportParts'])
    assert.deepEqual(after[key],before[key],`${key} remains committed during display-only actions`);
}
function physicalUnchanged(before,after){for(const key of ['state','totals','materials','solidTotals','structuralApproval','supportParts'])assert.deepEqual(after[key],before[key],`${key} remains at its last valid value`);}
async function shot(page,name){await page.screenshot({path:new URL(name,qa).pathname,fullPage:true});evidence.screenshots.push(name);}
async function visibleControls(page){
  const open=page.locator('#inspectorOpen');
  if(await open.isVisible()&&await open.getAttribute('aria-expanded')==='false')await open.click();
}
async function field(page,id,value){
  const input=page.locator('#'+id);await input.fill(String(value));await input.press('Enter');
  assert.notEqual(await input.getAttribute('aria-invalid'),'true',`${id}: valid input is accepted`);
}
async function step(page,value){
  await page.locator(`[data-workflow-step="${value}"]`).click();await visibleControls(page);
  await page.waitForFunction(n=>window.shellStudy.workflow.step===n,value);
}
async function importText(page,text,name='guided-import.json'){
  await page.locator('#file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(text)});
  await page.waitForFunction(()=>document.querySelector('#file').files.length===0);
}
async function ready(page){
  await page.goto(origin);await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.view?.engine==='three'&&window.shellStudy?.workflow,{timeout:30000});
}
async function openMaterialProposals(page){
  const details=page.locator('#layoutMaterialProposals');
  if(await details.isVisible()&&await details.getAttribute('open')===null)await details.locator(':scope > summary').click();
}
async function keepExactHouse(page){
  await openMaterialProposals(page);
  await page.locator('#keepExactDimensions').click();
}
async function combined(page){
  await openMaterialProposals(page);
  await page.waitForFunction(()=>{const s=window.shellStudy,r=s.combinedResult;return r&&JSON.stringify(r.snapshot.state)===JSON.stringify(s.state)&&JSON.stringify(r.snapshot.intent)===JSON.stringify(s.intent);},null,{timeout:120000});
  const result=(await read(page)).combinedResult;assert.ok(result.candidates.length>0,`Applicable support choices exist for this fixture: ${result.reason}`);
  return result;
}
function quantityCheck(candidate,baseline){
  const actual=evaluate(candidate.state),before=evaluate(baseline),q=candidate.quantities;
  assert.ok(q?.evaluated!==false,'Candidate quantities are evaluated after its actual supports');
  assert.equal(candidate.structural?.status,'NOT_EVALUATED');
  assert.equal(actual.model.structuralApproval,false);
  if(actual.model.bad.length===0)assert.equal(q.stockCount,actual.model.stocks.length);
  for(const key of ['purchasedCltVolumeIn3','demandedCltVolumeIn3','glulamVolumeIn3','genericTimberVolumeIn3','bearingWallCltVolumeIn3'])
    if(q[key]!==null&&q[key]!==undefined)near(q[key],actual.quantities[key]);
  if(candidate.purchaseSavingsVolumeIn3!==null&&candidate.purchaseSavingsVolumeIn3!==undefined)
    near(candidate.purchaseSavingsVolumeIn3,before.quantities.purchasedCltVolumeIn3-actual.quantities.purchasedCltVolumeIn3);
  if(candidate.stockCountDelta!==null&&candidate.stockCountDelta!==undefined)
    assert.equal(candidate.stockCountDelta,actual.model.stocks.length-before.model.stocks.length);
  for(const [delta,key]of [['addedGlulamVolumeIn3','glulamVolumeIn3'],['addedGenericTimberVolumeIn3','genericTimberVolumeIn3'],['addedBearingWallCltVolumeIn3','bearingWallCltVolumeIn3'],['addedSupportMemberVolumeIn3','supportMemberVolumeIn3']])
    if(candidate[delta]!==null&&candidate[delta]!==undefined)near(candidate[delta],actual.quantities[key]-before.quantities[key]);
  return actual;
}
async function verifyCandidatePlans(page,host,result){
  const svgs=page.locator(`${host} svg.comparison-plan`);assert.ok(await svgs.count()>=result.candidates.length,'Actual support plans accompany combined choices');
  const supportCandidates=result.candidates.filter(c=>c.state.supportLayout.assemblies.length);
  assert.ok(supportCandidates.length,'Automatic combined proposals include interior support concepts');
  assert.ok(await page.locator(`${host} polygon[data-member-id][data-assembly-id]`).count()>0,'Plans show actual wall/beam/post footprints');
  const polygons=await page.locator(`${host} polygon[data-member-id]`).evaluateAll(nodes=>nodes.map(n=>({id:n.dataset.memberId,points:n.getAttribute('points')})));
  assert.ok(polygons.every(p=>p.id&&p.points.split(' ').length>=3&&p.points.split(/[ ,]/).every(v=>Number.isFinite(Number(v)))));
  assert.ok(await page.locator(`${host} polygon[data-domain-id]`).count()>0,'Plans show actual occupied domains');
  return polygons.length;
}
async function pickActualPlanSupport(page){
  const before=await read(page),footprints=await page.evaluate(()=>window.shellStudy.planSupportFootprints),hit=footprints.filter(p=>p.kind==='assembly').at(-1);
  assert.ok(hit&&hit.points.length>=3,'An actual displayed support footprint is available to pick');
  const rect=await page.locator('#plan').boundingBox(),center=hit.points.reduce((p,v)=>[p[0]+v[0]/hit.points.length,p[1]+v[1]/hit.points.length],[0,0]);
  await page.mouse.click(rect.x+center[0],rect.y+center[1]);const selected=await page.evaluate(()=>window.shellStudy.supportSelection);
  assert.equal(selected.kind,'assembly');assert.equal(selected.selectedId,hit.id);assert.equal(selected.assemblyId,hit.id);unchanged(before,await read(page));
  return hit.id;
}
async function showActualSupportPlan(page,target=2){
  // Returning to a named house preserves the current display preferences.
  // The manual Layout route selects ground-floor walls, so explicitly choose
  // the support target again through the visible review controls before picking.
  const before=await read(page);await step(page,4);
  await page.locator('#supportFloor').selectOption(String(target));
  await page.locator('#guidedShowSupports').click();
  const shown=await page.evaluate(()=>({target:window.shellStudy.supportFloor,footprints:window.shellStudy.planSupportFootprints}));
  assert.equal(shown.target,target);assert.ok(shown.footprints.some(p=>p.kind==='assembly'));
  assert.ok(shown.footprints.every(p=>p.supportedFloor===target));
  await step(page,5);unchanged(before,await read(page));
}
async function fixture(name,options,run){
  const record={name,completed:false,checks:[],errors:[]};evidence.fixtures.push(record);
  const context=await browser.newContext({acceptDownloads:true,viewport:options.viewport??{width:1440,height:1000}});
  const page=await context.newPage();page.on('pageerror',e=>record.errors.push(e.message));
  const check=(description,data={})=>{record.checks.push({description,status:'passed',...data});fs.writeFileSync(new URL('browser-guided-workflow-footprint-validation.pending.json',qa),JSON.stringify(evidence,null,2));};
  try{
    await context.addInitScript(()=>{window.__qaClicks=[];document.addEventListener('click',e=>window.__qaClicks.push({id:e.target.closest('button')?.id??'',text:e.target.closest('button')?.textContent??''}),true);});
    if(options.init)await context.addInitScript(options.init,options.initArg);
    await ready(page);await run(page,check,context);
    assert.deepEqual(record.errors,[],'No browser runtime errors');
    assert.deepEqual(await page.evaluate(()=>window.__consoleErrors??[]),[],'No application console errors');
    record.completed=true;
  }catch(error){record.failure=error.stack;record.diagnostic=await page.evaluate(()=>{const s=window.shellStudy;return {step:s?.workflow?.step,workflow:s?.workflow,combinedStatus:s?.combinedStatus,resultStatus:s?.combinedResult?.status,resultReason:s?.combinedResult?.reason,candidateCount:s?.combinedResult?.candidates?.length,layout:document.querySelector('#guidedLayoutStatus')?.textContent,support:document.querySelector('#guidedSupportStatus')?.textContent,error:document.querySelector('#error')?.textContent,workflowError:document.querySelector('#workflowError')?.textContent};}).catch(()=>null);evidence.errors.push(`${name}: ${error.message}`);await shot(page,`guided-${name}-failure.png`).catch(()=>{});console.error(`${name}: ${error.stack}`);}
  finally{await context.close();fs.writeFileSync(new URL('browser-guided-workflow-footprint-validation.pending.json',qa),JSON.stringify(evidence,null,2));}
}

// The primary route uses actual user controls. Engine hooks only read evidence.
async function primaryRoute(page,check,{mobile=false}={}){
  let initial=await read(page);assert.equal(initial.workflow.step,1);assert.equal(initial.workflow.briefConfirmed,false);
  assert.equal(await page.locator('#advancedToggle').getAttribute('aria-pressed'),'false');
  assert.match(initial.design.name,/starter/i);assert.equal(initial.structuralApproval,false);await visibleControls(page);
  assert.match(await page.locator('#starterDefaults').innerText(),/starting|starter/i);
  assert.match(await page.locator('#starterDefaults').innerText(),/accept|use this brief/i);
  await field(page,'houseName',mobile?'Phone house QA':'Courtyard house QA');
  await page.locator('#briefFloors').selectOption('2');
  await field(page,'desiredArea','540');await field(page,'minimumArea','450');
  await page.locator('#fixedWidth').check();await field(page,'dimensionFlex',mobile?'0':'24');
  await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
  let shaped=await read(page);assert.equal(shaped.workflow.briefConfirmed,true);assert.equal(shaped.state.storyHeights.length,2);
  assert.equal(shaped.intent.fixedWidth,true);assert.equal(shaped.intent.minFootprintAreaIn2,450*144);
  assert.equal(shaped.intent.desiredFootprintAreaIn2,540*144);assert.equal(shaped.intent.maxDimensionChangeIn,mobile?0:24);
  check('Named brief explicitly accepts starter assumptions and preserves architectural intent');
  assert.equal(await page.locator('#roof').inputValue(),'gable');
  assert.ok(await page.locator('.comparison-roof-shape').count()>=4,'Architectural roof options have illustrations');
  if(mobile){await page.locator('#inspectorClose').click();assert.match(await page.locator('#workflowPrimary').innerText(),/Design the layout/i);await page.locator('#workflowPrimary').click();}
  else await page.locator('#workflowNext').click();
  await page.waitForFunction(()=>window.shellStudy.workflow.step===3);
  const baseline=await read(page),result=await combined(page);unchanged(baseline,await read(page));
  assert.ok(result.candidates.length>=2,'The starter comparison provides useful supported alternatives');
  assert.equal(await page.evaluate(()=>window.__qaClicks.some(e=>e.id==='supportCompare')),false,'Primary action automatically includes supports');
  assert.match(await page.locator('#guidedEfficiencyChoices').innerText(),/best found|recommended/i);
  const plans=await verifyCandidatePlans(page,'#guidedEfficiencyChoices',result);
  assert.ok(result.existingAlternative,'Existing/no-new-support alternative is evaluated');
  assert.deepEqual(result.existingAlternative.state.supportLayout.assemblies,baseline.state.supportLayout.assemblies);
  assert.deepEqual(result.exactDimensions.state,baseline.state,'Exact-house option preserves the full original recipe');
  assert.equal(await page.locator('#keepExactDimensions').isVisible(),true,'Exact-house alternative is an explicit user action');
  for(const candidate of result.candidates){
    assert.deepEqual(nonDimensionsOrAssemblies(candidate.state),nonDimensionsOrAssemblies(baseline.state));
    assert.equal(candidate.state.width,baseline.state.width,'Fixed width is exact');
    assert.ok(Math.abs(candidate.state.length-baseline.state.length)<=baseline.intent.maxDimensionChangeIn+1e-8);
    assert.ok(candidate.state.length*candidate.state.width>=baseline.intent.minFootprintAreaIn2-1e-8);
    quantityCheck(candidate,baseline.state);
  }
  let index=result.candidates.findIndex(c=>c.applicable!==false&&c.state.supportLayout.assemblies.length>0&&c.state.supportLayout.assemblies.some(a=>a.kind==='beam_columns'));
  if(index<0)index=result.candidates.findIndex(c=>c.applicable!==false&&c.state.supportLayout.assemblies.length>0);
  assert.ok(index>=0,'An applicable combined support concept is available');const chosen=result.candidates[index];
  await page.locator(`#guidedEfficiencyChoices [data-layout-preview="${index}"]`).click();
  await page.waitForFunction(()=>window.shellStudy.preview?.active&&!window.shellStudy.preview.pending);
  const previewed=await read(page);unchanged(baseline,previewed);
  assert.ok(previewed.view.visibleParts.some(p=>supportApps.has(p.application)),'Preview displays actual support solids in 3D');
  const expected=evaluate(chosen.state).solids.parts.filter(p=>supportApps.has(p.application)).map(p=>p.pieceId??p.id);
  assert.ok(previewed.view.visibleParts.filter(p=>supportApps.has(p.application)).every(p=>expected.includes(p.pieceId??p.id)));
  await shot(page,mobile?'guided-mobile-proposal.png':'guided-desktop-proposal.png');
  await page.locator('[data-comparison-return]').filter({visible:true}).first().click();
  await page.waitForFunction(()=>!window.shellStudy.preview?.active);const returned=await read(page);unchanged(baseline,returned);
  assert.deepEqual(returned.view.options,baseline.view.options,'Return restores original display preferences');
  check('Automatic combined proposals show actual occupied plans, final material quantities and reversible actual 3D previews',{candidates:result.candidates.length,planMemberPolygons:plans});
  await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();
  await page.waitForFunction(state=>JSON.stringify(window.shellStudy.state)===JSON.stringify(state),chosen.state);
  const applied=await read(page);assert.deepEqual(applied.state,chosen.state);assert.equal(applied.structuralApproval,false);
  assert.ok(applied.state.supportLayout.assemblies.some(a=>a.supportedFloor==='roof'));
  assert.ok(applied.state.supportLayout.assemblies.some(a=>a.supportedFloor===2));
  quantityCheck(chosen,baseline.state);assert.equal(applied.materials.purchasedCltVolumeIn3,evaluate(chosen.state).quantities.purchasedCltVolumeIn3);
  assert.ok(applied.view.visibleParts.some(p=>supportApps.has(p.application)),'Apply exposes actual interior supports');
  await page.locator('#undo').click();assert.deepEqual((await read(page)).state,baseline.state,'One Undo restores dimensions and all assemblies');
  await page.locator('#redo').click();assert.deepEqual((await read(page)).state,chosen.state,'One Redo restores the atomic combined recipe');
  check('One explicit Apply adopts dimensions plus the full floor/roof support chain with one history entry');
  const beforeUnits=await read(page);
  await page.locator('#units').selectOption('metric');unchanged(beforeUnits,await read(page));
  await page.locator('#units').selectOption('feet');unchanged(beforeUnits,await read(page));
  await page.locator('#planView').click();assert.match(await page.locator('#planHelp').innerText(),/draw|resize|select|rotate|move/i);
  unchanged(beforeUnits,await read(page));await page.locator('[data-preset="iso"]').click();unchanged(beforeUnits,await read(page));
  check('Metric/architectural display units and Plan/3D navigation preserve exact canonical inputs and quantities');
  if(mobile){await page.locator('#inspectorClose').click();assert.match(await page.locator('#workflowPrimary').innerText(),/Review supports/i);await page.locator('#workflowPrimary').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===4);await visibleControls(page);}
  else await step(page,4);
  assert.match(await page.locator('#workflowPanel').innerText(),/support|open space|room/i);
  const beforeTarget=await read(page);await page.locator('#supportFloor').selectOption('2');await page.locator('#guidedShowSupports').click();
  const floorPlan=await page.evaluate(()=>({floor:window.shellStudy.supportFloor,view:document.querySelector('#floorView').value,footprints:window.shellStudy.planSupportFootprints}));
  assert.equal(floorPlan.floor,2);assert.equal(floorPlan.view,'through:0');assert.ok(floorPlan.footprints.some(p=>p.kind==='assembly'));
  assert.ok(floorPlan.footprints.every(p=>p.supportedFloor===2),'Floor 2 support plan uses actual Floor 2 footprint metadata');unchanged(beforeTarget,await read(page));
  await page.locator('#supportFloor').selectOption('roof');await page.locator('#guidedShowSupports').click();
  const roofPlan=await page.evaluate(()=>({floor:window.shellStudy.supportFloor,view:document.querySelector('#floorView').value,footprints:window.shellStudy.planSupportFootprints}));
  assert.equal(roofPlan.floor,'roof');assert.equal(roofPlan.view,'');assert.ok(roofPlan.footprints.some(p=>p.kind==='assembly'));
  assert.ok(roofPlan.footprints.every(p=>p.supportedFloor==='roof'),'Roof support plan uses actual roof footprint metadata');unchanged(beforeTarget,await read(page));
  check('Show support plan honors Floor 2 and Roof target choices with actual corresponding footprints while canonical quantities remain unchanged');
  const beforeNavigation=await read(page);await step(page,2);await step(page,4);unchanged(beforeNavigation,await read(page));
  if(mobile){await page.locator('#inspectorClose').click();assert.match(await page.locator('#workflowPrimary').innerText(),/Review house package/i);await page.locator('#workflowPrimary').click();}
  else await page.locator('#workflowNext').click();
  await page.waitForFunction(()=>window.shellStudy.workflow.step===5);
  const reviewed=await read(page);assert.equal(reviewed.structuralApproval,false);
  const reviewText=await page.locator('#guidedReview').innerText();assert.match(reviewText,/Engineering review needed/i);
  for(const phrase of [/CLT/i,/stock|purchase/i,/reus|leftover/i,/timber|glulam/i,/plywood/i,/foundation/i,/bearing|connection/i])assert.match(reviewText,phrase);
  const primaryText=await page.locator('#guidedReview').evaluate(root=>{const copy=root.cloneNode(true);copy.querySelectorAll('details').forEach(n=>n.remove());return copy.textContent;});
  assert.doesNotMatch(primaryText,/NOT_EVALUATED|recommend-beam|support-column-/);
  check('Review closes the conceptual package with purchases, reusable stock, separate timber/plywood and grouped engineering actions');
  const canonical=reviewed.save,downloadPromise=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')}),reviewPromise=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
  if(mobile){await page.locator('#inspectorClose').click();assert.match(await page.locator('#workflowPrimary').innerText(),/Save and download/i);await page.locator('#workflowPrimary').click();await visibleControls(page);}
  else await page.locator('#saveHouseDesign').click();
  const [download,reviewDownload]=await Promise.all([downloadPromise,reviewPromise]);assert.match(download.suggestedFilename(),/courtyard|phone|house/i);
  const filename=mobile?'guided-phone-house.json':'guided-courtyard-house.json';await download.saveAs(new URL(filename,qa).pathname);
  const text=fs.readFileSync(new URL(filename,qa),'utf8'),document=JSON.parse(text);assertDesignPhysicalEqual(text,canonical);
  assert.equal(document.format,'sterling-shell-v2');assert.deepEqual(document.intent,reviewed.intent);assert.equal(document.design.name,mobile?'Phone house QA':'Courtyard house QA');
  assert.equal(document.design.parentId,null);assert.equal(document.workflow,undefined);assert.equal(document.savedAt,undefined);
  const reviewFilename=mobile?'guided-phone-material-review.json':'guided-courtyard-material-review.json';await reviewDownload.saveAs(new URL(reviewFilename,qa).pathname);
  const exportedReview=JSON.parse(fs.readFileSync(new URL(reviewFilename,qa),'utf8'));
  assert.equal(exportedReview.structuralApproval,false);assert.equal(exportedReview.engineeringReviewNeeded,true);
  assert.deepEqual(exportedReview.takeoff.materials,reviewed.materials);assert.deepEqual(exportedReview.intent,reviewed.intent);
  let named=await read(page);assert.match(await page.locator('#draftStatus').innerText(),/saved/i);
  const originalDesign=clone(named.design),originalState=clone(named.state);
  await page.locator('#createVariant').click();const variant=await read(page);
  assert.notEqual(variant.design.id,originalDesign.id);assert.equal(variant.design.parentId,originalDesign.id);assert.notEqual(variant.design.name,originalDesign.name);
  assert.deepEqual(variant.state,originalState,'Creating a variant preserves exact physical inputs');
  assert.match(await page.locator('#savedDesignList').innerText(),new RegExp(originalDesign.name));
  // Reuse the actual saved snapshot through its visible list after confirming
  // this variant's unchanged shape; the original remains independently named.
  await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===3);
  await keepExactHouse(page);await page.locator('#workflowNext').click();
  await page.waitForFunction(()=>window.shellStudy.workflow.step===4);await page.locator('#workflowNext').click();
  await page.waitForFunction(()=>window.shellStudy.workflow.step===5);
  const savedDetails=page.locator('.saved-designs');if(await savedDetails.getAttribute('open')===null)await savedDetails.locator('summary').click();
  await page.locator(`[data-restore-design="${originalDesign.id}"]`).click();
  const reused=await read(page);assert.deepEqual(reused.state,originalState);assert.deepEqual(reused.design,originalDesign);
  assert.deepEqual(reused.intent,reviewed.intent);
  await shot(page,mobile?'guided-mobile-review.png':'guided-desktop-review.png');
  check('Named design/material downloads, variant identity and visible saved-design reuse preserve the original recipe and intent');
  if(mobile)check('With the inspector closed, the visible mobile primary action directly calculates layouts, reviews supports and the package, and downloads both named files');
  if(!mobile){recoveredRecipe=await read(page);recoveredStorage=await page.evaluate(key=>localStorage.getItem(key),storageKey);assert.ok(recoveredStorage);}
  if(mobile)await showActualSupportPlan(page,2);
  const activeCanvas=await page.locator('#plan').isVisible()?page.locator('#plan'):page.locator('#three');
  const bounds=await activeCanvas.boundingBox();assert.ok(bounds&&bounds.height>=200,'The active Plan or 3D model remains useful with controls open');
  if(mobile&&await page.locator('#plan').isVisible()){
    const plan=await page.evaluate(()=>({frame:window.shellStudy.planFrame,state:window.shellStudy.state}));
    assert.ok(plan.state.length*plan.frame.scale>=100,'The mobile house plan occupies at least 100 visible pixels along its length');
    assert.ok(plan.state.width*plan.frame.scale>=80,'The mobile house plan occupies at least 80 visible pixels across its width');
    assert.ok(plan.frame.ox>=0&&plan.frame.oy>=0&&plan.frame.ox+plan.state.length*plan.frame.scale<=bounds.width+1&&plan.frame.oy+plan.state.width*plan.frame.scale<=bounds.height+1,'Fit keeps the complete mobile house footprint inside the actual canvas');
    const selectedAssemblyId=await pickActualPlanSupport(page);
    check('Mobile Fit keeps the actual house footprint readable and pickable inside the open-inspector canvas without changing exports or quantities',{modelWidthPx:plan.state.length*plan.frame.scale,modelHeightPx:plan.state.width*plan.frame.scale,canvasHeightPx:bounds.height,selectedAssemblyId});
    await shot(page,'guided-mobile-readable-plan.png');
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'No horizontal overflow');
}

async function portableDespiteStorage(page,check,label){
  await enterAdvancedControls(page);const before=await read(page);
  const promised=page.waitForEvent('download');await page.locator('#save').click();const download=await promised;
  const filename=`guided-storage-${label}.json`;await download.saveAs(new URL(filename,qa).pathname);
  assertDesignPhysicalEqual(fs.readFileSync(new URL(filename,qa),'utf8'),before.save);
  assert.deepEqual(loadState(fs.readFileSync(new URL(filename,qa),'utf8')),before.state);
  check('Portable valid download remains available when local storage cannot save');
}

function seedStorage(values){for(const [key,value]of Object.entries(values))localStorage.setItem(key,value);}
async function recoveryFixtures(){
  await fixture('refresh-recovery',{init:seedStorage,initArg:{[storageKey]:recoveredStorage}},async(page,check)=>{
    assert.ok(recoveredRecipe&&recoveredStorage,'Desktop route supplied a valid saved recipe');
    let current=await read(page);
    for(const key of ['state','intent','design','workflow'])assert.deepEqual(current[key],recoveredRecipe[key],`Refresh recovers ${key}`);
    assert.match(await page.locator('#draftStatus').innerText(),/recover|saved/i);
    check('Valid automatic draft restores the exact physical recipe, name, intent and workflow position');
    await step(page,2);const valid=await read(page),stored=await page.evaluate(key=>localStorage.getItem(key),storageKey);
    await page.locator('#length').fill('not a dimension');assert.equal(await page.locator('#length').getAttribute('aria-invalid'),'true');
    const invalid=await read(page,{allowBlocked:true});physicalUnchanged(valid,invalid);assert.match(invalid.exportErrors.save,/correct|input|draft/i);
    assert.equal(await page.locator('#save').isDisabled(),true);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),stored,'Invalid draft never overwrites last valid recipe');
    await page.reload();await page.waitForFunction(()=>window.shellStudy?.workflow&&window.shellStudy?.model);
    current=await read(page);assert.deepEqual(current.state,valid.state);assert.deepEqual(current.intent,valid.intent);assert.deepEqual(current.design,valid.design);
    await visibleControls(page);assert.notEqual(await page.locator('#length').getAttribute('aria-invalid'),'true');
    check('Invalid numeric draft keeps the last valid model and autosave, including after refresh');
  });
  await fixture('malformed-storage',{init:seedStorage,initArg:{[storageKey]:'{malformed'}},async(page,check)=>{
    assert.match(await page.locator('#draftStatus').innerText(),/corrupt|could not|invalid|damaged/i);
    assert.doesNotMatch(await page.locator('#draftStatus').innerText(),/^saved locally/i);
    check('Malformed local draft is disclosed instead of silently presented as a saved reset');
    await portableDespiteStorage(page,check,'malformed');
  });
  await fixture('backup-recovery',{init:seedStorage,initArg:{[storageKey]:'{malformed',[backupKey]:recoveredStorage}},async(page,check)=>{
    assert.ok(recoveredRecipe&&recoveredStorage);
    const current=await read(page);for(const key of ['state','intent','design','workflow'])assert.deepEqual(current[key],recoveredRecipe[key]);
    assert.match(await page.locator('#draftStatus').innerText(),/backup|recover|corrupt/i);
    check('Corrupt primary draft recovers a fully validated backup and tells the user');
  });
  await fixture('denied-storage',{init:()=>Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Storage denied for QA','SecurityError');}})},async(page,check)=>{
    assert.match(await page.locator('#draftStatus').innerText(),/unavailable|could not|unable|cannot|denied/i);
    assert.doesNotMatch(await page.locator('#draftStatus').innerText(),/^saved locally/i);
    check('Denied storage is disclosed without a runtime failure');await portableDespiteStorage(page,check,'denied');
  });
  await fixture('quota-storage',{init:()=>{Storage.prototype.setItem=function(){throw new DOMException('Quota exceeded for QA','QuotaExceededError');};}},async(page,check)=>{
    await visibleControls(page);await field(page,'houseName','Quota house QA');
    assert.equal((await read(page)).draftStatus.status,'unavailable');
    assert.match(await page.locator('#draftStatus').innerText(),/unavailable|quota|could not|unable|cannot|failed/i);
    check('Storage write/quota failure keeps a valid in-memory recipe and an honest saved state');await portableDespiteStorage(page,check,'quota');
  });
}

async function importFixtures(){
  await fixture('legacy-and-metadata-imports',{},async(page,check)=>{
    await enterAdvancedControls(page);
    const files=[new URL('../qa/browser-design.json',import.meta.url),new URL('../qa/rebuild/design-integrated-handover.json',import.meta.url)];
    for(const file of files){
      const document=JSON.parse(fs.readFileSync(file,'utf8'));delete document.intent;delete document.design;
      const text=JSON.stringify(document),expected=loadState(text),before=await read(page);
      await importText(page,text,file.pathname.split('/').at(-1));const imported=await read(page);
      assert.deepEqual(imported.state,expected);assert.deepEqual(imported.intent,defaultIntent);
      assert.equal(imported.structuralApproval,false);assert.match(await page.locator('#fileStatus').innerText(),/import|legacy|default|migrat/i);
      if(file.pathname.includes('integrated')){
        assert.ok(imported.state.recess.front||imported.state.recess.back);
        assert.ok(imported.state.supportLayout.assemblies.some(a=>a.supportedFloor==='roof'));
        assert.ok(imported.state.supportLayout.assemblies.some(a=>a.supportedFloor!== 'roof'));
      }
      await page.locator('#undo').click();assert.deepEqual((await read(page)).state,before.state);assert.deepEqual((await read(page)).intent,before.intent);
      await page.locator('#redo').click();assert.deepEqual((await read(page)).state,expected);assert.deepEqual((await read(page)).intent,defaultIntent);
    }
    check('Existing v1 and integrated v2 roof/recess/support designs migrate through real file import as one history operation');
    const valid=await read(page),physical=JSON.parse(valid.save);
    const v2=clone(physical);delete v2.state.recess;delete v2.state.supportLayout;
    await importText(page,JSON.stringify(v2),'legacy-v2-before-recess-and-supports.json');
    const migrated=await read(page);assert.deepEqual(migrated.state,loadState(JSON.stringify(v2)));assert.deepEqual(migrated.intent,defaultIntent);
    assert.match(await page.locator('#fileStatus').innerText(),/legacy|default|migrat/i);
    check('Older v2 missing recess/support fields receives explicit physical and intent defaults');
    const beforeBad=await read(page),base=JSON.parse(beforeBad.save);
    const badMetadata=[{intent:null},{intent:{...defaultIntent,unknown:true}},{intent:{...defaultIntent,maxDimensionChangeIn:-1}},
      {design:null},{design:{name:'Bad',id:'same',parentId:'same'}},{design:{name:'Bad',id:'x',parentId:null,unknown:1}}];
    for(const metadata of badMetadata){
      await importText(page,JSON.stringify({...base,...metadata}),'malformed-recipe-metadata.json');
      await page.waitForFunction(()=>document.querySelector('#fileStatus').textContent.startsWith('Import failed:'));
      const current=await read(page);unchanged(beforeBad,current);assert.deepEqual(current.intent,beforeBad.intent);assert.deepEqual(current.design,beforeBad.design);
    }
    check('Explicit null, unknown, out-of-range and inconsistent metadata reject atomically and preserve the current recipe');
    const portable={...base,intent:{...defaultIntent,desiredFootprintAreaIn2:600*144,fixedWidth:true},design:{name:'Imported exact QA',id:'qa-import-exact',parentId:null}};
    await importText(page,JSON.stringify(portable),'named-intent-v2.json');const imported=await read(page);
    assert.deepEqual(imported.state,loadState(JSON.stringify(portable)));assert.deepEqual(imported.intent,portable.intent);assert.deepEqual(imported.design,portable.design);
    await page.locator('#undo').click();assert.deepEqual((await read(page)).intent,beforeBad.intent);
    await page.locator('#redo').click();assert.deepEqual((await read(page)).intent,portable.intent);assert.deepEqual((await read(page)).design,portable.design);
    await page.reload();await page.waitForFunction(()=>window.shellStudy?.project&&window.shellStudy?.model);
    assert.deepEqual((await read(page)).intent,portable.intent);assert.deepEqual((await read(page)).design,portable.design);
    check('Named metadata imports, Undo/Redo and automatic refresh preserve exact physical inputs plus relevant user intent');
  });
}

async function staleAndRepeatFixtures(){
  await fixture('integrated-stale-repeat',{},async(page,check)=>{
    await enterAdvancedControls(page);
    const text=fs.readFileSync(new URL('../qa/rebuild/design-integrated-handover.json',import.meta.url),'utf8');
    await importText(page,text,'existing-integrated-house.json');await page.locator('#advancedToggle').click();await visibleControls(page);
    await field(page,'houseName','Roof refinement QA');await field(page,'dimensionFlex','0');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===3);
    let before=await read(page),result=await combined(page);unchanged(before,await read(page));
    assert.equal(before.state.roof,'hip');assert.ok(before.state.recess.front&&before.state.recess.back);
    for(const candidate of result.candidates){
      assert.deepEqual(nonAssemblies(candidate.state),nonAssemblies(before.state),'Exact-dimension combined choices preserve every roof/recess/grain/joint/zone/load input');
      assert.deepEqual([...candidate.replacementScope.replacedAssemblyIds].sort(),before.state.supportLayout.assemblies.map(a=>a.id).sort());
      assert.equal(candidate.replacementScope.targetKind,'roof');quantityCheck(candidate,before.state);
    }
    const scopeText=await page.locator('#guidedEfficiencyChoices .comparison-scope').allInnerTexts();
    assert.ok(scopeText.every(t=>/roof/i.test(t)&&/all|lower|chain|stor/i.test(t)),'Every combined Apply explains replacing the roof and lower support chain');
    check('An existing hip/recess/support house receives automatic final-quantity proposals with exact non-assembly inputs and explicit whole-chain replacement warning');
    let index=result.candidates.findIndex(c=>c.applicable!==false);assert.ok(index>=0);
    const staleButton=await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).elementHandle();
    await page.locator(`#guidedEfficiencyChoices [data-layout-preview="${index}"]`).click();await page.waitForFunction(()=>window.shellStudy.preview.active);
    await step(page,2);assert.equal((await read(page)).preview.active,false);unchanged(before,await read(page));
    const exactLength=before.state.length;await field(page,'length',String((exactLength+12)/12));
    let edited=await read(page);assert.equal(edited.state.length,exactLength+12);assert.equal(edited.combinedResult,null);
    assert.equal(await staleButton.evaluate(b=>b.isConnected&&!b.disabled),false,'An old proposal cannot be applied after a physical edit');
    const editedPhysical=edited.save;await step(page,3);result=await combined(page);assert.equal((await read(page)).save,editedPhysical);
    assert.deepEqual(result.snapshot.state,edited.state);assert.deepEqual(result.snapshot.intent,edited.intent);
    check('Navigation restores the preview; physical edits invalidate old Apply controls and recompute against the actual new house without automatic adoption');
    const oldIntentButton=await page.locator('#guidedEfficiencyChoices [data-layout-apply]').first().elementHandle();
    await page.locator('#guidedEfficiencyChoices [data-layout-preview]').first().click();await page.waitForFunction(()=>window.shellStudy.preview.active);
    await step(page,1);await field(page,'minimumArea','500');edited=await read(page);
    assert.equal(edited.preview.active,false);assert.equal(edited.combinedResult,null);assert.equal(edited.save,editedPhysical);
    assert.equal(edited.intent.minFootprintAreaIn2,500*144);assert.equal(edited.workflow.briefConfirmed,false);
    assert.equal(await oldIntentButton.evaluate(b=>b.isConnected&&!b.disabled),false,'Old intent proposals cannot Apply');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===3);result=await combined(page);
    assert.deepEqual(result.snapshot.intent,(await read(page)).intent);assert.equal((await read(page)).save,editedPhysical);
    check('Intent changes cancel the preview and stale proposals, require explicit confirmation and preserve physical geometry until Apply');
    index=result.candidates.findIndex(c=>c.applicable!==false);const selected=result.candidates[index],prior=await read(page);
    await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();
    assert.deepEqual((await read(page)).state,selected.state);await page.locator('#undo').click();assert.deepEqual((await read(page)).state,prior.state);assert.deepEqual((await read(page)).intent,prior.intent);
    await page.locator('#redo').click();assert.deepEqual((await read(page)).state,selected.state);
    await step(page,4);await page.locator('#supportFloor').selectOption('roof');
    const zones=page.locator('#supportZoneControls details');if(await zones.getAttribute('open')===null)await zones.locator(':scope > summary').click();
    await page.locator('#supportAddZone').click();
    await field(page,'supportZoneX',`6'`);await field(page,'supportZoneY',`7' 6"`);await field(page,'supportZoneWidth',`1'`);await field(page,'supportZoneDepth',`1'`);
    const zoned=await read(page);
    assert.ok(zoned.state.supportLayout.keepOpenZones.length);assert.equal(zoned.state.supportLayout.keepOpenZones.at(-1).story,zoned.state.storyHeights.length);
    const reserved=clone(zoned.state.supportLayout.keepOpenZones);result=await combined(page);
    for(const candidate of result.candidates){assert.deepEqual(candidate.state.supportLayout.keepOpenZones,reserved);assert.deepEqual(nonAssemblies(candidate.state),nonAssemblies(zoned.state));quantityCheck(candidate,zoned.state);}
    assert.ok(await page.locator('#guidedSupportChoices polygon[data-zone-id]').count()>0,'Actual reservation appears in the roof-owner plan');
    assert.equal(await page.evaluate(()=>window.__qaClicks.some(e=>e.id==='supportCompare')),false,'Refinements automatically recompute combined proposals');
    check('Step 4 keep-open changes automatically recompute final supported quantities and preserve every reservation and unrelated input');
    for(let iteration=0;iteration<2;iteration++){
      result=await combined(page);index=result.candidates.findIndex(c=>c.applicable!==false);assert.ok(index>=0);
      const baseline=await read(page),candidate=result.candidates[index];
      await page.locator(`#guidedSupportChoices [data-support-preview="${index}"]`).click();await page.waitForFunction(()=>window.shellStudy.preview.active);
      unchanged(baseline,await read(page));await page.keyboard.press('Escape');assert.equal((await read(page)).preview.active,false);unchanged(baseline,await read(page));
      await page.locator(`#guidedSupportChoices [data-support-apply="${index}"]`).click();assert.deepEqual((await read(page)).state,candidate.state);
      if(JSON.stringify(candidate.state)!==JSON.stringify(baseline.state)){
        await page.locator('#undo').click();assert.deepEqual((await read(page)).state,baseline.state);await page.locator('#redo').click();assert.deepEqual((await read(page)).state,candidate.state);
      }
      assert.equal((await read(page)).structuralApproval,false);assert.deepEqual((await read(page)).state.supportLayout.keepOpenZones,reserved);
      await step(page,3);await step(page,4);
    }
    check('Repeated automatic comparison, Escape/preview restoration, explicit refinement Apply and Undo/Redo remain coherent');
    await page.locator('[data-preset="iso"]').click();const beforeView=await read(page);await page.locator('#roofVisible').uncheck();await page.locator('#splines').uncheck();
    await page.locator('#floorView').selectOption('through:0');await page.locator('#section').check();await page.locator('#exploded').check();
    unchanged(beforeView,await read(page));await step(page,5);unchanged(beforeView,await read(page));
    assert.match(await page.locator('#guidedReview').innerText(),/Engineering review needed/i);
    check('Visibility, section/explosion and guided review navigation preserve all material quantities and canonical export');
    await shot(page,'guided-integrated-refinement.png');
  });
}

async function cancellationFixture(){
  await fixture('async-cancel-progress',{},async(page,check)=>{
    await visibleControls(page);await field(page,'houseName','Cancel comparison QA');await page.locator('#briefFloors').selectOption('2');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    const before=await read(page);await page.locator('#workflowNext').click();await openMaterialProposals(page);
    await page.waitForFunction(()=>window.shellStudy.combinedStatus?.running===true&&window.shellStudy.combinedStatus.progress?.completed>=1,null,{timeout:30000});
    assert.match(await page.locator('#guidedLayoutStatus').innerText(),/compar|evaluat|layout|panel/i);
    const whileRunning=await read(page);unchanged(before,whileRunning);assert.equal(whileRunning.combinedResult,null);
    await page.locator('#cancelHouseComparison').click();await page.waitForFunction(()=>!window.shellStudy.combinedStatus.running);
    await page.waitForTimeout(350);const canceled=await read(page);unchanged(before,canceled);assert.equal(canceled.combinedResult,null);
    assert.match(await page.locator('#guidedLayoutStatus').innerText(),/cancel|stopp|paus/i);
    assert.equal(await page.locator('#guidedEfficiencyChoices [data-layout-apply]:enabled').count(),0);
    check('Asynchronous bounded study exposes progress and actual Cancel aborts without partial adoption or late Apply controls');
    await page.locator('#restartHouseComparison').click();await page.waitForFunction(()=>window.shellStudy.combinedStatus.running);
    await step(page,1);await page.waitForFunction(()=>!window.shellStudy.combinedStatus.running);
    await field(page,'dimensionFlex','0');const changed=await read(page);assert.equal(changed.combinedResult,null);assert.equal(changed.state.length,before.state.length);assert.equal(changed.state.width,before.state.width);
    await page.waitForTimeout(350);assert.equal((await read(page)).combinedResult,null,'A canceled generation cannot repopulate stale cards after navigation or intent changes');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);await page.locator('#workflowNext').click();
    const result=await combined(page);assert.equal(result.snapshot.intent.maxDimensionChangeIn,0);
    for(const c of result.candidates){assert.equal(c.state.length,before.state.length);assert.equal(c.state.width,before.state.width);}
    unchanged(before,await read(page));
    check('Restart, navigation cancellation and intent edits discard old generations; recomputation obeys the newly accepted exact-dimension brief');
  });
}

async function reviewerRegressions(){
  await fixture('ordinary-brief-shape-preview',{},async(page,check)=>{
    await visibleControls(page);await field(page,'houseName','Space balance QA');await field(page,'desiredArea','600');await field(page,'minimumArea','550');
    const accepted=await read(page),stored=await page.evaluate(key=>localStorage.getItem(key),storageKey);
    await page.locator('#desiredArea').fill('abc');assert.equal(await page.locator('#workflowNext').isDisabled(),true,'Invalid architectural intent disables the primary action before blur');
    const invalid=await read(page,{allowBlocked:true});physicalUnchanged(accepted,invalid);assert.deepEqual(invalid.intent,accepted.intent);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),stored,'Invalid brief input cannot overwrite the accepted local recipe');
    await page.locator('#desiredArea').press('Escape');assert.equal(await page.locator('#desiredArea').inputValue(),'600');assert.equal(await page.locator('#workflowNext').isEnabled(),true);
    assert.equal(await page.locator('#workflowError').isVisible(),false);assert.deepEqual((await read(page)).intent,accepted.intent);
    check('Brief abc/Escape before blur restores the accepted value, clears validation and preserves the last valid recipe');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    assert.equal((await read(page)).state.storyHeights.length,1);await page.locator('#stories').selectOption('2');
    const shaped=await read(page);assert.equal(shaped.state.storyHeights.length,2);assert.equal(shaped.intent.desiredFootprintAreaIn2,600*144);assert.equal(shaped.intent.minFootprintAreaIn2,550*144);
    await page.locator('#workflowNext').click();const result=await combined(page),before=await read(page);
    assert.equal(result.snapshot.state.storyHeights.length,2);assert.equal(result.snapshot.intent.minFootprintAreaIn2,550*144);
    for(const candidate of result.candidates){assert.ok(candidate.state.length*candidate.state.width>=550*144-1e-8);quantityCheck(candidate,shaped.state);}
    assert.equal(await page.evaluate(()=>window.__qaClicks.some(e=>e.id==='supportCompare')),false);
    check('Normal desired600/min550 brief followed by Shape one-to-two floors produces automatic complete supported choices within the accepted limits');
    const index=result.candidates.findIndex(c=>c.applicable!==false),candidate=result.candidates[index];assert.ok(index>=0);
    await page.locator(`#guidedEfficiencyChoices [data-layout-preview="${index}"]`).click();await page.waitForFunction(()=>window.shellStudy.preview.active);
    unchanged(before,await read(page));const label=await page.locator('#sizeLabel').innerText();assert.match(label,/proposal/i);
    const sizes=label.replace(/^Proposal:\s*/i,'').split(' · ')[0].split(' × ').map(part=>parseArchitectural(part));
    assert.equal(sizes.length,2);assert.ok(Math.abs(sizes[0]-candidate.state.length)<=.063);assert.ok(Math.abs(sizes[1]-candidate.state.width)<=.063);
    const fit=await page.locator('#fitStatus').innerText();assert.match(fit,/proposal/i);
    if(candidate.quantities.completeStockFit)assert.match(fit,new RegExp(`\\b${candidate.quantities.stockCount}\\b`));
    await page.locator('[data-comparison-return]').filter({visible:true}).first().click();unchanged(before,await read(page));
    assert.doesNotMatch(await page.locator('#sizeLabel').innerText(),/^proposal/i);
    check('Proposal dimension/stock labels describe the displayed candidate while saved data and takeoff remain the committed house, then restore on Return');
    await shot(page,'guided-normal-brief-preview.png');
  });
  await fixture('equal-arrangement-undo',{},async(page,check)=>{
    await visibleControls(page);await field(page,'houseName','Existing arrangement QA');await field(page,'dimensionFlex','0');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    const beforeEdit=await read(page);await field(page,'length',`31'`);const edited=await read(page);assert.equal(edited.state.length,372);
    await page.locator('#workflowNext').click();const result=await combined(page);assert.deepEqual(result.existingAlternative.state,edited.state);
    const details=page.locator('.existing-option');if(await details.getAttribute('open')===null)await details.locator(':scope > summary').click();
    await page.locator('#guidedExistingChoices [data-existing-apply]').click();assert.deepEqual((await read(page)).state,edited.state);
    await page.locator('#undo').click();const undone=await read(page);assert.deepEqual(undone.state,beforeEdit.state);assert.deepEqual(undone.intent,beforeEdit.intent);assert.deepEqual(undone.design,beforeEdit.design);assert.deepEqual(undone.workflow,beforeEdit.workflow);
    await page.locator('#redo').click();assert.deepEqual((await read(page)).state,edited.state);
    check('Using an already-current support arrangement preserves the previous physical edit and its metadata as the next Undo/Redo operation');
  });
  await fixture('keep-open-unavailable',{},async(page,check)=>{
    await visibleControls(page);await field(page,'houseName','Reserved interior QA');await page.locator('#briefFloors').selectOption('2');await field(page,'dimensionFlex','0');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);
    const space=page.locator('.guided-space-details');if(await space.getAttribute('open')===null)await space.locator(':scope > summary').click();
    await page.locator('#supportFloor').selectOption('roof');const zones=page.locator('#supportZoneControls details');if(await zones.getAttribute('open')===null)await zones.locator(':scope > summary').click();
    await page.locator('#supportAddZone').click();await field(page,'supportZoneX',`0' 4 1/8"`);await field(page,'supportZoneY',`0' 4 1/8"`);await field(page,'supportZoneWidth',`29' 3 3/4"`);await field(page,'supportZoneDepth',`17' 3 3/4"`);
    const before=await read(page);await page.locator('#workflowNext').click();await openMaterialProposals(page);
    await page.waitForFunction(()=>window.shellStudy.combinedResult&&!window.shellStudy.combinedStatus.running,null,{timeout:120000});
    const current=await read(page),result=current.combinedResult;unchanged(before,current);assert.equal(result.candidates.length,0);assert.equal(result.status,'no_applicable_support_concept');
    assert.ok(result.blockedCandidates.some(c=>c.conflicts?.length));assert.deepEqual(result.exactDimensions.state,before.state);
    assert.match(await page.locator('#guidedLayoutStatus').innerText(),/no.*support|keep.open|conflict/i);assert.equal(await page.locator('#guidedEfficiencyChoices [data-layout-apply]:enabled').count(),0);
    assert.equal(await page.locator('#keepExactDimensions').isVisible(),true);assert.equal(current.structuralApproval,false);
    check('Keep-open conditions can block every bounded support pattern; the UI explains it, preserves the reservation and offers the exact existing house without approval');
  });
  await fixture('renamed-variant-save-reuse',{init:seedStorage,initArg:{[storageKey]:recoveredStorage}},async(page,check)=>{
    assert.ok(recoveredRecipe&&recoveredStorage);const original=await read(page);assert.equal(original.workflow.step,5);
    await visibleControls(page);await page.locator('#createVariant').click();const variant=await read(page);
    const id=variant.design.id;assert.notEqual(id,original.design.id);assert.equal(variant.design.parentId,original.design.id);
    await step(page,1);await field(page,'houseName','Renamed variant QA');await page.locator('#workflowNext').click();
    await page.waitForFunction(()=>window.shellStudy.workflow.step===2);await page.locator('#workflowNext').click();
    const result=await combined(page);let index=result.candidates.findIndex(c=>c.applicable!==false&&JSON.stringify(c.state)!==JSON.stringify(variant.state));
    if(index<0)index=result.candidates.findIndex(c=>c.applicable!==false);assert.ok(index>=0);const candidate=result.candidates[index];
    await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();assert.deepEqual((await read(page)).state,candidate.state);
    await step(page,4);await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===5);
    const beforeSave=await read(page),downloadPromise=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')}),reviewPromise=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
    await page.locator('#saveHouseDesign').click();const [download,materialReview]=await Promise.all([downloadPromise,reviewPromise]);
    assert.equal(download.suggestedFilename(),'Renamed-variant-QA.json');await download.saveAs(new URL('guided-renamed-variant.json',qa).pathname);
    await materialReview.saveAs(new URL('guided-renamed-variant-material-review.json',qa).pathname);
    const document=JSON.parse(fs.readFileSync(new URL('guided-renamed-variant.json',qa),'utf8'));assertDesignPhysicalEqual(document,beforeSave.save);
    assert.equal(document.design.id,id);assert.equal(document.design.parentId,original.design.id);assert.equal(document.design.name,'Renamed variant QA');
    const saved=page.locator('.saved-designs');if(await saved.getAttribute('open')===null)await saved.locator(':scope > summary').click();
    const entry=page.locator(`#savedDesignList [data-restore-design="${id}"]`);assert.equal(await entry.count(),1);assert.equal(await entry.innerText(),'Renamed variant QA');
    const originalEntry=page.locator(`#savedDesignList [data-restore-design="${original.design.id}"]`);assert.equal(await originalEntry.innerText(),original.design.name);
    await originalEntry.click();const restoredOriginal=await read(page);assert.deepEqual(restoredOriginal.state,original.state);assert.deepEqual(restoredOriginal.intent,original.intent);assert.deepEqual(restoredOriginal.design,original.design);
    const reopened=page.locator('.saved-designs');if(await reopened.getAttribute('open')===null)await reopened.locator(':scope > summary').click();
    await page.locator(`#savedDesignList [data-restore-design="${id}"]`).click();const restored=await read(page);
    assert.deepEqual(restored.state,candidate.state);assert.deepEqual(restored.intent,beforeSave.intent);assert.deepEqual(restored.design,document.design);
    check('Renaming a variant, applying a proposal and saving immediately updates the named list for the same ID; both original and variant restore exact recipes');
    await shot(page,'guided-renamed-variant-reuse.png');
  });
  await fixture('mobile-variant-shrink',{viewport:{width:390,height:844}},async(page,check)=>{
    assert.ok(recoveredRecipe);const source=clone(recoveredRecipe.state);source.length=360;source.width=288;
    source.supportLayout.assemblies=[2,'roof'].map(supportedFloor=>({id:`mobile-inherited-wall-${supportedFloor}`,supportedFloor,kind:'bearing_wall',axis:'width',position:180,start:4.125,end:283.875,layup:source.wallPly}));
    source.supportLayout.keepOpenZones=[{id:'mobile-reserved-zone',story:1,x:12,y:12,width:12,depth:12,minHeadroomIn:null}];
    source.supportLayout.loads={livePsf:40,superimposedDeadPsf:15,snowPsf:25};evaluate(source);
    const document={...JSON.parse(saveState(source)),intent:{...defaultIntent,maxDimensionChangeIn:0},design:{id:'mobile-width-original-qa',parentId:null,name:'Twenty-four foot original QA'}};
    await importText(page,JSON.stringify(document));await visibleControls(page);assert.deepEqual((await read(page)).state,source);
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===3);
    await keepExactHouse(page);await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===4);await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===5);
    const originalDownload=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')}),originalReview=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
    await page.locator('#saveHouseDesign').click();const [savedOriginal,savedOriginalReview]=await Promise.all([originalDownload,originalReview]);
    await savedOriginal.saveAs(new URL('guided-mobile-width-original.json',qa).pathname);await savedOriginalReview.saveAs(new URL('guided-mobile-width-original-material-review.json',qa).pathname);
    const original=await read(page);await page.locator('#createVariant').click();await step(page,1);await field(page,'houseName','Twenty-foot mobile variant QA');
    await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===2);const before=await read(page),stored=await page.evaluate(key=>localStorage.getItem(key),storageKey);
    await page.locator('#width').fill(`20'`);await page.locator('#width').press('Enter');assert.equal(await page.locator('#width').getAttribute('aria-invalid'),'true');
    const blocked=await read(page,{allowBlocked:true});physicalUnchanged(before,blocked);assert.equal(blocked.state.width,288);assert.equal(await page.locator('#workflowNext').isDisabled(),true);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),stored,'A width blocked by inherited support footprints cannot overwrite the valid variant');
    assert.equal(await page.locator('#guidedRemoveSupports').isVisible(),true);assert.match(await page.locator('#shapeSupportRecovery').innerText(),/floor|roof/i);
    assert.doesNotMatch(await page.locator('#widthError').innerText(),/mobile-inherited-wall-/);
    await page.locator('#guidedRemoveSupports').click();const resized=await read(page);assert.equal(resized.state.width,240);assert.deepEqual(resized.state.supportLayout.assemblies,[]);
    assert.deepEqual(resized.state.supportLayout.keepOpenZones,before.state.supportLayout.keepOpenZones);assert.deepEqual(resized.state.supportLayout.loads,before.state.supportLayout.loads);
    assert.deepEqual(nonDimensionsOrAssemblies(resized.state),nonDimensionsOrAssemblies(before.state));assert.equal(await page.locator('#width').getAttribute('aria-invalid'),'false');
    await page.locator('#undo').click();assert.deepEqual((await read(page)).state,before.state);await page.locator('#redo').click();assert.deepEqual((await read(page)).state,resized.state);
    check('Mobile inherited supports block a 24-to-20-foot resize; explicit removal adopts the typed width, keeps zones and loads, and restores both dimensions and supports with one Undo/Redo');
    await page.locator('#workflowNext').click();const result=await combined(page);assert.equal(result.snapshot.state.width,240);
    for(const candidate of result.candidates){assert.equal(candidate.state.width,240);assert.equal(candidate.state.length,resized.state.length);assert.deepEqual(nonDimensionsOrAssemblies(candidate.state),nonDimensionsOrAssemblies(resized.state));quantityCheck(candidate,resized.state);}
    const index=result.candidates.findIndex(c=>c.applicable!==false);assert.ok(index>=0);await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();const applied=await read(page);assert.deepEqual(applied.state,result.candidates[index].state);
    await step(page,4);await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===5);
    const variantDownload=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')}),variantReview=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
    await page.locator('#saveHouseDesign').click();const [download,review]=await Promise.all([variantDownload,variantReview]);await download.saveAs(new URL('guided-mobile-width-variant.json',qa).pathname);await review.saveAs(new URL('guided-mobile-width-variant-material-review.json',qa).pathname);
    const exported=JSON.parse(fs.readFileSync(new URL('guided-mobile-width-variant.json',qa),'utf8'));assertDesignPhysicalEqual(exported,applied.save);assert.equal(exported.design.parentId,original.design.id);assert.equal(exported.design.name,'Twenty-foot mobile variant QA');
    const named=page.locator('.saved-designs');if(await named.getAttribute('open')===null)await named.locator(':scope > summary').click();await page.locator(`#savedDesignList [data-restore-design="${original.design.id}"]`).click();
    const restored=await read(page);assert.deepEqual(restored.state,original.state);assert.deepEqual(restored.intent,original.intent);assert.deepEqual(restored.design,original.design);
    await showActualSupportPlan(page,2);
    const plan=await page.evaluate(()=>({frame:window.shellStudy.planFrame,state:window.shellStudy.state}));
    assert.ok(plan.state.length*plan.frame.scale>=100,'Restored mobile original retains a readable house-plan length');assert.ok(plan.state.width*plan.frame.scale>=80,'Restored mobile original retains a readable house-plan width');
    const canvas=await page.locator('#plan').boundingBox();assert.ok(canvas&&plan.frame.ox>=0&&plan.frame.oy>=0&&plan.frame.ox+plan.state.length*plan.frame.scale<=canvas.width+1&&plan.frame.oy+plan.state.width*plan.frame.scale<=canvas.height+1,'The restored mobile footprint stays fully visible');
    await pickActualPlanSupport(page);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    check('The resized mobile variant automatically receives complete supported alternatives and a named portable download while its 24-foot original remains readable, pickable and exactly reusable',{modelWidthPx:plan.state.length*plan.frame.scale,modelHeightPx:plan.state.width*plan.frame.scale,canvasHeightPx:canvas.height});
    await shot(page,'guided-mobile-width-reuse.png');
  });
}

try{
  await fixture('desktop-primary',{},(page,check)=>primaryRoute(page,check));
  await fixture('mobile-primary',{viewport:{width:390,height:844}},(page,check)=>primaryRoute(page,check,{mobile:true}));
  await recoveryFixtures();await importFixtures();await staleAndRepeatFixtures();await cancellationFixture();await reviewerRegressions();
  evidence.completed=evidence.fixtures.every(f=>f.completed);
}finally{
  fs.writeFileSync(new URL('browser-guided-workflow-footprint-validation.pending.json',qa),JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence,null,2));await browser.close();if(!evidence.completed)process.exitCode=1;else fs.writeFileSync(new URL('browser-guided-workflow-footprint-validation.json',qa),JSON.stringify(evidence,null,2));
}
