// Reproduce the user handover in a dedicated persistent, headful Chrome profile.
// Existing lead/guided browsers and their storage are never connected or changed.
// node visualizer/prepare-footprint-preview.mjs [--profile /absolute/path]
import {chromium} from './node_modules/playwright-core/index.mjs';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadState,build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {assertDesignPhysicalEqual} from './browser-workflow-helpers.mjs';

const args=process.argv.slice(2),profileFlag=args.indexOf('--profile');
const profile=profileFlag>=0?args[profileFlag+1]:'/tmp/sterling-clt-footprint-handover-profile';
if(!profile||!path.isAbsolute(profile))throw Error('Use an absolute dedicated Chrome profile path.');
const url='http://127.0.0.1:4173/visualizer/index.html';
const chrome=process.env.FOOTPRINT_PREVIEW_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const qa=new URL('../qa/rebuild/',import.meta.url),marker=path.join(profile,'footprint-preview-owned.json');
const originalName='Existing three-floor study',variantName='Editable L-shaped CLT house';
const originalText=fs.readFileSync(new URL('design-before-guided-refresh.json',qa),'utf8'),originalState=loadState(originalText);
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const report={completed:false,errors:[],pageErrors:[],profile,url,checks:[],screenshots:[]};
const write=()=>fs.writeFileSync(new URL('footprint-preview-validation.json',qa),JSON.stringify(report,null,2)+'\n');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
fs.mkdirSync(profile,{recursive:true});
if(fs.existsSync(marker)){assert.equal(JSON.parse(fs.readFileSync(marker,'utf8')).owner,'prepare-footprint-preview.mjs');}
else{assert.equal(fs.readdirSync(profile).length,0,'Refuse to use a profile owned by another browser');fs.writeFileSync(marker,JSON.stringify({owner:'prepare-footprint-preview.mjs',createdAt:new Date().toISOString()}));}
async function endpointFromProfile(){
 try{const [port,endpoint]=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').trim().split('\n');const response=await fetch(`http://127.0.0.1:${port}/json/version`);if(response.ok){const version=await response.json();assert.equal(version.webSocketDebuggerUrl,`ws://127.0.0.1:${port}${endpoint}`);return version.webSocketDebuggerUrl;}}catch{}
 return null;
}
let endpoint=await endpointFromProfile();
if(!endpoint){
 const child=spawn(chrome,[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check','--new-window',url],{detached:true,stdio:'ignore'});child.unref();
 for(let i=0;i<100&&!endpoint;i++){await delay(150);endpoint=await endpointFromProfile();}
 if(!endpoint)throw Error('Dedicated headful Chrome did not expose its owned DevTools endpoint.');
}
report.endpoint=endpoint;write();
const browser=await chromium.connectOverCDP(endpoint),context=browser.contexts()[0];
const page=context.pages().find(p=>p.url().startsWith('http://127.0.0.1:4173'))||await context.newPage();
await page.setViewportSize({width:1440,height:1000});
page.on('pageerror',error=>report.pageErrors.push(error.message));
page.on('console',message=>{if(message.type()==='error')report.pageErrors.push(message.text());});
const check=(description,details={})=>{report.checks.push({description,...details});write();console.log(description);};
async function read(){return page.evaluate(()=>{const s=window.shellStudy;return {state:s.state,intent:s.intent,design:s.design,workflow:s.workflow,save:s.save(),csv:s.csv(),q:s.model.materials,stockCount:s.model.stocks.length,unassignedPieces:s.model.bad.length,totals:s.model.totals,solidTotals:s.solids.totals,approval:s.model.structuralApproval,view:s.view,walls:s.exteriorWalls,preview:s.preview,draft:s.draftStatus};});}
function physicalEqual(a,b){for(const key of ['state','save','csv','q','totals','solidTotals','approval'])assert.deepEqual(b[key],a[key],`${key} remains canonical`);}
async function field(id,value){const input=page.locator('#'+id);await input.fill(value);await input.press('Enter');assert.notEqual(await input.getAttribute('aria-invalid'),'true');}
async function step(number){await page.locator(`#workflowSteps [data-workflow-step="${number}"]`).click();await page.waitForFunction(n=>window.shellStudy.workflow.step===n,number);}
async function downloadPair(prefix){
 const recipe=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')}),review=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
 await page.locator('#saveHouseDesign').click();
 const [a,b]=await Promise.all([recipe,review]);await a.saveAs(new URL(prefix+'.json',qa).pathname);await b.saveAs(new URL(prefix+'-material-review.json',qa).pathname);
 return {recipe:prefix+'.json',review:prefix+'-material-review.json'};
}
async function screenshot(name){await page.screenshot({path:new URL(name,qa).pathname,fullPage:false,scale:'css'});report.screenshots.push(name);}
async function showNotchedSide(){await page.locator('#three').focus();for(let i=0;i<38;i++)await page.locator('#three').press('ArrowLeft');}
const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>a.map(v=>v/Math.hypot(...a));
async function dragAndCancel(edge){
 await page.locator(`[data-exterior-wall="${edge.id}"]`).click();await page.locator('#editExterior3D').click();await page.locator('#roofVisible').uncheck();await page.locator('#section').uncheck();
 const before=await read(),handle=before.view.handles.find(h=>h.segmentId===edge.id&&h.visible);assert.equal(before.view.mode,'edit');assert.ok(handle,`${edge.id}: actual visible 3D handle`);
 const camera=before.view.camera,forward=unit(sub(camera.target,camera.position)),right=unit(cross(forward,camera.up)),up=unit(cross(right,forward)),delta=handle.axis.map(v=>v*6),dx=dot(delta,right)*before.view.width/(camera.right-camera.left)*before.view.zoom,dy=-dot(delta,up)*before.view.height/(camera.top-camera.bottom)*before.view.zoom;
 await page.mouse.move(...handle.screen);await page.mouse.down();await page.mouse.move(handle.screen[0]+dx/2,handle.screen[1]+dy/2,{steps:2});await delay(100);await page.mouse.move(handle.screen[0]+dx,handle.screen[1]+dy,{steps:2});await delay(100);
 const active=await page.evaluate(()=>({edit:window.shellStudy.wallEdit,drag:window.shellStudy.view.wallDrag,state:window.shellStudy.state}));
 assert.equal(active.edit.active,true);assert.equal(active.edit.valid,true);assert.ok(Math.abs(active.drag.offsetIn-6)<.2);assert.notDeepEqual(active.state,before.state);
 await page.locator('#three').press('Escape');await page.mouse.up();const restored=await read();physicalEqual(before,restored);
 for(const key of ['position','target'])before.view.camera[key].forEach((v,i)=>assert.ok(Math.abs(restored.view.camera[key][i]-v)<1e-5));
 check('Actual 3D wall follows two pointer moves and Escape restores canonical state, quantities and camera',{segmentId:edge.id,displayRebase:active.drag.displayRebase});
}

try{
 await page.goto(url);await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.view?.engine==='three');
 assert.ok((await page.locator('body').innerText()).trim().length>100);assert.equal(await page.locator('.vite-error-overlay,[data-nextjs-dialog]').count(),0);
 // Import the actual prior study, then save its identity before creating a copy.
 await page.locator('#file').setInputFiles({name:'design-before-guided-refresh.json',mimeType:'application/json',buffer:Buffer.from(originalText)});await page.waitForFunction(()=>document.querySelector('#file').files.length===0);
 assert.deepEqual((await read()).state,originalState);
 await step(1);await field('houseName',originalName);
 for(const next of [2,3,4,5]){await page.locator('#workflowNext').click();await page.waitForFunction(n=>window.shellStudy.workflow.step===n,next);}
 await downloadPair('footprint-handover-original');const original=await read();
 await page.locator('#createVariant').click();await step(1);await field('houseName',variantName);await page.locator('#workflowNext').click();await page.locator('#workflowNext').click();await page.waitForFunction(()=>window.shellStudy.workflow.step===3);
 const beforeShape=await read();assert.equal(beforeShape.design.parentId,original.design.id);
 await page.locator('[data-footprint-preset="l"]').click();physicalEqual(beforeShape,await read());assert.equal(await page.locator('#layoutSupportRecovery').isVisible(),true);
 await page.locator('#applyOutlineWithoutSupports').click();const manual=await read();assert.equal(manual.state.footprint.vertices.length,6);assert.deepEqual(manual.state.recess,original.state.recess);assert.deepEqual(manual.state.storyHeights,original.state.storyHeights);assert.deepEqual(manual.state.supportLayout.loads,original.state.supportLayout.loads);assert.deepEqual(manual.state.supportLayout.keepOpenZones,original.state.supportLayout.keepOpenZones);assert.equal(manual.state.supportLayout.assemblies.length,0);
 check('Original is retained; explicit recovery creates the L variant and removes only blocked supports',{originalId:original.design.id,variantId:manual.design.id,recesses:manual.state.recess,stories:manual.state.storyHeights.length});
 const west=manual.walls.find(e=>e.perpendicularAxis==='x'&&e.position===0),south=manual.walls.filter(e=>e.perpendicularAxis==='y').sort((a,b)=>a.position-b.position)[0];
 await dragAndCancel(west);await dragAndCancel(south);
 await page.locator('#layoutMaterialProposals > summary').click();
 await page.waitForFunction(()=>{const s=window.shellStudy,r=s.combinedResult;return r&&JSON.stringify(r.snapshot.state)===JSON.stringify(s.state)&&JSON.stringify(r.snapshot.intent)===JSON.stringify(s.intent)&&!s.combinedStatus.running;},null,{timeout:120000});
 const result=await page.evaluate(()=>window.shellStudy.combinedResult),index=result.candidates.findIndex(c=>c.applicable!==false&&c.state.supportLayout.assemblies.length>0&&c.quantities.completeStockFit===true&&c.model.bad.length===0);
 if(index<0){report.candidateDiagnostics=result.candidates.map(c=>({id:c.id,applicable:c.applicable,stockFitComplete:c.quantities?.completeStockFit,unassignedPieces:c.model?.bad?.length,conflicts:c.conflicts,reason:result.reason}));throw Error('No applicable, stock-complete supported concept was found for this actual L-shaped house.');}
 const candidate=result.candidates[index],beforePreview=await read();
 assert.deepEqual(candidate.state.recess,original.state.recess);assert.deepEqual(candidate.state.storyHeights,original.state.storyHeights);
 await page.locator(`#guidedEfficiencyChoices [data-layout-preview="${index}"]`).click();await page.waitForFunction(()=>window.shellStudy.preview.active);physicalEqual(beforePreview,await read());assert.ok((await read()).view.visibleSupportIds.length>0);report.previewPhysicalSaveAndQuantitiesUnchanged=true;
 await page.evaluate(()=>window.shellStudy.setViewOptions({section:.82}));await showNotchedSide();physicalEqual(beforePreview,await read());
 await page.locator('#designInspector').evaluate(el=>{const section=document.querySelector('#layoutMaterialProposals');el.scrollTop+=section.getBoundingClientRect().top-el.getBoundingClientRect().top-20;});
 await screenshot('footprint-handover-comparison.png');await page.keyboard.press('Escape');physicalEqual(beforePreview,await read());
 await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();assert.deepEqual((await read()).state,candidate.state);
 await page.locator('#undo').click();assert.deepEqual((await read()).state,beforePreview.state);await page.locator('#redo').click();assert.deepEqual((await read()).state,candidate.state);report.applySingleUndoAndReapply=true;
 const rebuilt=build(candidate.state,catalog,rules),solid=buildSolids(rebuilt),q=materialQuantities(rebuilt,solid),afterApply=await read();
 assert.equal(rebuilt.bad.length,0);assert.deepEqual(afterApply.q,q);assert.equal(afterApply.approval,false);check('Actual supported proposal previews without adoption, applies atomically, undoes once and reapplies',{candidateId:candidate.id,stockCount:q.stockCount,assemblies:candidate.state.supportLayout.assemblies.length});
 await step(5);report.downloads=await downloadPair('footprint-handover-house');const saved=await read();
 fs.copyFileSync(new URL('footprint-handover-house-material-review.json',qa),new URL('footprint-handover-material-review.json',qa));report.downloads.review='footprint-handover-material-review.json';
 const portable=fs.readFileSync(new URL('footprint-handover-house.json',qa),'utf8'),review=JSON.parse(fs.readFileSync(new URL('footprint-handover-house-material-review.json',qa),'utf8'));
 assertDesignPhysicalEqual(portable,saved.save);assert.deepEqual(JSON.parse(portable).intent,saved.intent);assert.equal(review.structuralApproval,false);assert.equal(review.engineeringReviewNeeded,true);assert.deepEqual(review.takeoff.materials,saved.q);
 await page.reload();await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');assert.deepEqual((await read()).state,saved.state);assert.deepEqual((await read()).q,saved.q);assert.deepEqual((await read()).intent,saved.intent);report.variantExactPostReload=true;
 await step(5);const designs=page.locator('.saved-designs');if(await designs.getAttribute('open')===null)await designs.locator(':scope > summary').click();
 await page.locator(`[data-restore-design="${original.design.id}"]`).click();assert.deepEqual((await read()).state,original.state);assert.deepEqual((await read()).q,original.q);assert.deepEqual((await read()).intent,original.intent);report.originalNamedStudyRetained=true;
 await page.reload();await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');assert.deepEqual((await read()).state,original.state);report.originalExactPostReload=true;
 await step(5);if(await designs.getAttribute('open')===null)await designs.locator(':scope > summary').click();await page.locator(`[data-restore-design="${saved.design.id}"]`).click();assert.deepEqual((await read()).state,saved.state);assert.deepEqual((await read()).q,saved.q);
 await step(3);const walls=(await read()).walls,edge=walls.find(e=>e.editableFootprintWallId&&e.perpendicularAxis==='x'&&e.position>0&&e.position<saved.state.length)||walls.find(e=>e.editableFootprintWallId);await page.locator(`[data-exterior-wall="${edge.id}"]`).click();await page.locator('#editExterior3D').click();await page.locator('#roofVisible').uncheck();await page.locator('#section').check();await page.locator('#sectionPosition').fill('0.88');await page.locator('#sectionPosition').dispatchEvent('input');await page.locator('#resetView').click();await showNotchedSide();await page.locator('#designInspector').evaluate(el=>{const editor=document.querySelector('#exteriorWallEditor');el.scrollTop+=editor.getBoundingClientRect().top-el.getBoundingClientRect().top-300;});
 const final=await read();assert.deepEqual(final.state,saved.state);assert.deepEqual(final.q,saved.q);assert.equal(final.workflow.step,3);assert.ok(final.view.visibleParts.length>0);assert.equal(final.view.selectedExteriorSegmentId,edge.id);assert.equal(final.draft.status,'saved');
 await page.locator('#fileStatus').waitFor({state:'hidden',timeout:15000});await screenshot('footprint-handover-building.png');
 report.stockFitComplete=final.unassignedPieces===0&&final.q.purchasedCltVolumeIn3!==null;report.unassignedPieces=final.unassignedPieces;report.stockCount=final.stockCount;report.structuralApproval=final.approval;report.draftStatus=final.draft.status;report.name=final.design.name;report.originalName=original.design.name;report.wallUI={step:3,selectedExteriorSegmentId:edge.id,wallCount:final.walls.length,threeVisible:await page.locator('#three').isVisible(),wallLengthVisible:await page.locator('#exteriorWallLength').isVisible(),editExterior3DVisible:await page.locator('#editExterior3D').isVisible()};
 report.savedNames=await page.locator('[data-restore-design]').allTextContents();report.screenshotBytes=report.screenshots.reduce((n,name)=>n+fs.statSync(new URL(name,qa)).size,0);
 assert.equal(report.stockFitComplete,true);assert.deepEqual(report.pageErrors,[]);report.completed=true;check('Original and variant reload exactly; downloads match actual quantities; Layout stays open with the selected wall and 3D');
}catch(error){report.errors.push(error.message);report.failure=error.stack;report.diagnostic=await page.evaluate(()=>({name:window.shellStudy?.design?.name,step:window.shellStudy?.workflow?.step,error:document.querySelector('#workflowError')?.textContent,layout:document.querySelector('#layoutEditStatus')?.textContent,combined:window.shellStudy?.combinedStatus})).catch(()=>null);console.error(error.stack);process.exitCode=1;
}finally{write();await browser.close();}
console.log(JSON.stringify({completed:report.completed,endpoint,profile,errors:report.errors,screenshots:report.screenshots,screenshotBytes:report.screenshotBytes}));
