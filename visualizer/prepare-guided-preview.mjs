// Prepare the dedicated handover browser, preserving the preceding study as a
// named original. Other browsers, tabs and storage contexts are never used.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const endpoint=process.argv[2];
if(!endpoint)throw Error('Supply the dedicated handover browser CDP endpoint.');
const qa=new URL('../qa/rebuild/',import.meta.url);
const original=JSON.parse(fs.readFileSync(new URL('design-before-guided-refresh.json',qa),'utf8'));
const browser=await chromium.connectOverCDP(endpoint);
const context=browser.contexts()[0];
const page=context.pages().find(p=>p.url().startsWith('http://127.0.0.1:4173'))||await context.newPage();
await page.setViewportSize({width:1440,height:1000});
await page.goto('http://127.0.0.1:4173/visualizer/index.html');
await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');
// Seed only this new handover profile, retaining any named designs already there.
await page.evaluate(async document=>{
  const p=await import('/visualizer/project-state.mjs'),m=await import('/visualizer/model.mjs');
  const store=p.createProjectStore({storage:localStorage,savePhysical:m.saveState,loadPhysical:m.loadState,validatePhysical:m.validate});
  const restored=store.recover();
  if(!store.listDesigns().some(item=>item.design.name==='Existing three-floor study')){
    const state=m.loadState(JSON.stringify(document)),design=p.createDesign('Existing three-floor study');
    const result=store.saveNamed({state,intent:{...p.defaultIntent},design},design.name,{workflow:{...p.defaultWorkflow}});
    if(!result.ok)throw Error(result.message);
  }
  const savedOriginal=store.listDesigns().find(item=>item.design.name==='Existing three-floor study');
  const restoredOriginal=store.restoreDesign(savedOriginal.design.id);
  const result=store.saveDraft(restoredOriginal.project,{workflow:{...p.defaultWorkflow}});
  if(!result.ok)throw Error(result.message);
},original);
await page.reload();await page.waitForFunction(()=>window.shellStudy?.view?.engine==='three');
await page.locator('#workflowNext').click(); // accept the original brief
await page.locator('#workflowNext').click(); // compare the original shape
await page.locator('#keepExactDimensions').click();
await page.locator('#workflowNext').click();
await page.locator('#workflowNext').click();
const namedVariant=page.locator('[data-restore-design]').filter({hasText:/^Guided CLT house study$/});
if(await namedVariant.count()){
  await page.locator('.saved-designs > summary').click();
  await namedVariant.first().click();
}else await page.locator('#createVariant').click();
await page.locator('[data-workflow-step="1"]').click();
await page.locator('#houseName').fill('Guided CLT house study');await page.locator('#houseName').press('Enter');
await page.locator('#supportPreference').selectOption('open_rooms');
await page.locator('#workflowNext').click();
await page.locator('#workflowNext').click();
await page.waitForFunction(()=>window.shellStudy.combinedResult?.candidates?.length&&!window.shellStudy.combinedStatus.busy,null,{timeout:120000});
const result=await page.evaluate(()=>window.shellStudy.combinedResult);
const index=result.candidates.findIndex(c=>c.patternId==='central-beam');
assert.ok(index>=0,'The handover has a full beam/post concept');
const before=await page.evaluate(()=>({save:window.shellStudy.save(),q:window.shellStudy.model.materials}));
await page.locator(`#guidedEfficiencyChoices [data-comparison-preview="${index}"]`).click();
assert.deepEqual(await page.evaluate(()=>({save:window.shellStudy.save(),q:window.shellStudy.model.materials})),before);
assert.match(await page.locator('#sizeLabel').innerText(),/Proposal:/);
await page.screenshot({path:new URL('guided-handover-comparison.png',qa).pathname,fullPage:true});
await page.keyboard.press('Escape');
await page.locator(`#guidedEfficiencyChoices [data-layout-apply="${index}"]`).click();
assert.deepEqual(await page.evaluate(()=>window.shellStudy.state),result.candidates[index].state);
await page.locator('#workflowNext').click();
await page.locator('#workflowNext').click();
const recipeDownload=page.waitForEvent('download',{predicate:d=>!d.suggestedFilename().includes('-material-review')});
const reviewDownload=page.waitForEvent('download',{predicate:d=>d.suggestedFilename().includes('-material-review')});
await page.locator('#workflowNext').click();
await (await recipeDownload).saveAs(new URL('guided-handover-house.json',qa).pathname);
await (await reviewDownload).saveAs(new URL('guided-handover-material-review.json',qa).pathname);
await page.locator('#floorView').selectOption('');
await page.locator('#roofVisible').uncheck();
await page.locator('[data-preset="iso"]').click();
await page.locator('#section').check();
await page.locator('#sectionPosition').fill('0.8');
await page.locator('#sectionPosition').dispatchEvent('input');
await page.locator('#resetView').click();
await page.locator('#designInspector').evaluate(el=>{el.scrollTop=0;});
const canonical=await page.evaluate(()=>window.shellStudy.save());
const proof=await page.evaluate(()=>({
  name:window.shellStudy.design.name,roof:window.shellStudy.state.roof,
  stories:window.shellStudy.state.storyHeights.length,stockCount:window.shellStudy.model.stocks.length,
  unassignedPieces:window.shellStudy.model.bad.length,stockFitComplete:window.shellStudy.model.bad.length===0,
  assemblies:window.shellStudy.state.supportLayout.assemblies.length,
  structuralApproval:window.shellStudy.model.structuralApproval,
  draftStatus:window.shellStudy.draftStatus.status,pageErrors:window.__consoleErrors||[],
  savedNames:[...document.querySelectorAll('[data-restore-design]')].map(el=>el.textContent),
}));
assert.equal(proof.structuralApproval,false);assert.equal(proof.unassignedPieces,0);
assert.deepEqual(proof.pageErrors,[]);assert.equal(proof.draftStatus,'saved');
assert.ok(proof.savedNames.includes('Existing three-floor study')&&proof.savedNames.includes('Guided CLT house study'));
assert.equal(JSON.parse(fs.readFileSync(new URL('guided-handover-house.json',qa))).state.length,JSON.parse(canonical).state.length);
await page.locator('#fileStatus').waitFor({state:'hidden',timeout:15000});
await page.screenshot({path:new URL('guided-handover-building.png',qa).pathname,fullPage:true});
fs.writeFileSync(new URL('guided-preview-validation.json',qa),JSON.stringify({completed:true,errors:[],previewPhysicalSaveAndQuantitiesUnchanged:true,originalNamedStudyRetained:true,...proof},null,2)+'\n');
console.log(JSON.stringify(proof));
// Disconnect while leaving the local handover page and server running.
await browser.close();
