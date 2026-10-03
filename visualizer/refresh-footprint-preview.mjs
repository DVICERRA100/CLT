// Refresh only the retained, owned handover after a display-only viewer change.
// No proposal search, adoption, download, named-study creation or physical edits.
import {chromium} from './node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const profile=process.argv[2]||'/tmp/sterling-clt-footprint-handover-final-profile';
assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'footprint-preview-owned.json'),'utf8')).owner,'prepare-footprint-preview.mjs');
const [port,endpointPath]=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').trim().split('\n'),endpoint=`ws://127.0.0.1:${port}${endpointPath}`;
const qa=new URL('../qa/rebuild/',import.meta.url),proof=JSON.parse(fs.readFileSync(new URL('footprint-preview-validation.json',qa),'utf8'));
assert.equal(proof.completed,true);assert.deepEqual(proof.errors,[]);assert.equal(proof.endpoint,endpoint);
const report={completed:false,errors:[],pageErrors:[],profile,endpoint,sourceFeature:'Selected exterior wall CSS minimum display size'};
const browser=await chromium.connectOverCDP(endpoint),page=browser.contexts()[0].pages().find(p=>p.url().startsWith('http://127.0.0.1:4173/visualizer/'));assert.ok(page);
await page.setViewportSize({width:1440,height:1000});
page.on('pageerror',e=>report.pageErrors.push(e.message));
const read=()=>page.evaluate(()=>{const s=window.shellStudy;return {state:s.state,save:s.save(),csv:s.csv(),q:s.model.materials,intent:s.intent,design:s.design,solids:s.solids,view:s.view,draft:s.draftStatus,stored:JSON.parse(localStorage.getItem('sterling-shell-project-v1'))};});
try{
 const before=await read();assert.equal(before.design.name,'Editable L-shaped CLT house');assert.equal(before.view.selectedExteriorSegmentId,'exterior-wall-4');
 await page.reload();await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');
 const reloaded=await read();for(const key of ['state','save','csv','q','intent','solids'])assert.deepEqual(reloaded[key],before[key],key);
 // Preserve both named physical recipes as stored, including the original study.
 assert.deepEqual(reloaded.stored.designs,before.stored.designs);
 await page.locator('#workflowSteps [data-workflow-step="3"]').click();await page.locator('[data-exterior-wall="exterior-wall-4"]').click();await page.locator('#editExterior3D').click();
 await page.locator('#roofVisible').setChecked(before.view.options.roofVisible);await page.locator('#section').setChecked(before.view.options.section!==false);
 if(before.view.options.section!==false){await page.locator('#sectionPosition').fill(String(before.view.options.section));await page.locator('#sectionPosition').dispatchEvent('input');}
 await page.locator('#resetView').click();await page.locator('#three').focus();for(let i=0;i<38;i++)await page.locator('#three').press('ArrowLeft');
 await page.locator('#designInspector').evaluate(el=>{const editor=document.querySelector('#exteriorWallEditor');el.scrollTop+=editor.getBoundingClientRect().top-el.getBoundingClientRect().top-300;});
 const after=await read();for(const key of ['state','save','csv','q','intent','solids'])assert.deepEqual(after[key],before[key],key);
 assert.deepEqual(after.view.options,before.view.options);assert.equal(after.view.mode,before.view.mode);assert.equal(after.view.selectedExteriorSegmentId,'exterior-wall-4');assert.equal(after.draft.status,'saved');
 const h=after.view.handles.find(h=>h.segmentId==='exterior-wall-4'&&h.visible);assert.ok(h);assert.ok(h.markerDiameterCss>=20&&h.markerDiameterCss<=28);assert.ok(h.labelSizeCss[0]>=72&&h.labelSizeCss[0]<=96);
 assert.deepEqual(after.stored.designs,before.stored.designs);assert.deepEqual(report.pageErrors,[]);
 await page.locator('#fileStatus').waitFor({state:'hidden',timeout:15000});await page.screenshot({path:new URL('footprint-handover-building.png',qa).pathname,scale:'css'});
 report.markerDiameterCss=h.markerDiameterCss;report.labelSizeCss=h.labelSizeCss;report.physicalSaveCsvAndQuantitiesUnchanged=true;report.originalAndVariantRecipesRetainedExactly=true;report.displayOptionsAndSelectionRestored=true;report.draftStatus=after.draft.status;report.completed=true;
 proof.viewerSourceRefresh=report;proof.screenshotBytes=proof.screenshots.reduce((n,name)=>n+fs.statSync(new URL(name,qa)).size,0);assert.ok(proof.screenshotBytes<750000);fs.writeFileSync(new URL('footprint-preview-validation.json',qa),JSON.stringify(proof,null,2)+'\n');
}catch(e){report.errors.push(e.message);report.failure=e.stack;console.error(e.stack);process.exitCode=1;}
finally{fs.writeFileSync(new URL('footprint-preview-source-refresh-validation.json',qa),JSON.stringify(report,null,2)+'\n');await browser.close();}
console.log(JSON.stringify(report));
