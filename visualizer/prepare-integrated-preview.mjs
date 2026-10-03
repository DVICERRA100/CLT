import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const qa=new URL('../qa/rebuild/',import.meta.url);
const browser=await chromium.connectOverCDP(process.argv[2]);
const context=browser.contexts()[0];
const page=context.pages().find(p=>p.url().startsWith('http://127.0.0.1:4173'))||await context.newPage();
await page.setViewportSize({width:1440,height:1000});
await page.goto('http://127.0.0.1:4173');
await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.view?.engine==='three');
await page.locator('#file').setInputFiles(new URL('design-integrated-support.json',qa).pathname);
await page.waitForFunction(()=>document.querySelector('#file').files.length===0);
const original=await page.evaluate(()=>window.shellStudy.state);
await page.locator('#roof').selectOption('hip');
const chosen=await page.evaluate(()=>window.shellStudy.state);
assert.deepEqual(chosen,{...original,roof:'hip'});
const canonical=await page.evaluate(()=>window.shellStudy.save());
const download=page.waitForEvent('download');
await page.locator('#save').click();
await (await download).saveAs(new URL('design-integrated-handover.json',qa).pathname);
assert.equal(fs.readFileSync(new URL('design-integrated-handover.json',qa),'utf8'),canonical);
if(await page.locator('#supportGroup').getAttribute('open')===null)await page.locator('#supportGroup > summary').click();
await page.locator('#supportFloor').selectOption('roof');
await page.locator('#supportCompare').click();
await page.waitForFunction(()=>window.shellStudy.supportCandidates.length===3);
const candidates=await page.evaluate(()=>window.shellStudy.supportCandidates);
assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);
assert.ok(candidates.every(c=>c.structural.status==='NOT_EVALUATED'));
await page.screenshot({path:new URL('integrated-support-handover-comparison.png',qa).pathname,fullPage:true});
await page.locator('#supportDialog').getByRole('button',{name:'Keep current support layout'}).click();
await page.locator('#floorView').selectOption('');
await page.locator('#roofVisible').uncheck();
await page.locator('#floorView').selectOption('through:1');
await page.locator('#exploded').uncheck();
await page.locator('#section').uncheck();
await page.locator('[data-preset="iso"]').click();
await page.locator('[data-mode="orbit"]').click();
await page.locator('#resetView').click();
await page.locator('#supportGroup > summary').scrollIntoViewIfNeeded();
assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);
const result=await page.evaluate(()=>({
  roof:window.shellStudy.state.roof,recess:window.shellStudy.state.recess,
  stories:window.shellStudy.state.storyHeights.length,
  assemblies:window.shellStudy.state.supportLayout.assemblies.length,
  roofMembers:window.shellStudy.model.supports.members.filter(p=>p.supportedFloor==='roof').length,
  stockFitComplete:window.shellStudy.model.bad.length===0,
  unassignedPieces:window.shellStudy.model.bad.length,
  stockCount:window.shellStudy.model.totals.stockCount,
  structuralApproval:window.shellStudy.model.structuralApproval,
  roofVisible:window.shellStudy.effectiveRoofVisible,
  visibleRoofSupports:window.shellStudy.view.visibleParts.filter(p=>p.supportedFloor==='roof'&&['beam','column','bearing_wall'].includes(p.application)).length,
  floorMode:window.shellStudy.floorMode,
  pageErrors:window.__consoleErrors||[]
}));
assert.equal(result.roof,'hip');assert.equal(result.structuralApproval,false);
assert.ok(result.roofMembers>0&&result.visibleRoofSupports>0);
assert.equal(result.roofVisible,false);assert.deepEqual(result.pageErrors,[]);
await page.screenshot({path:new URL('integrated-support-handover-building.png',qa).pathname,fullPage:true});
fs.writeFileSync(new URL('integrated-preview-validation.json',qa),JSON.stringify({completed:true,errors:[],physicalSaveUnchangedByDisplay:true,design:'design-integrated-handover.json',...result},null,2)+'\n');
console.log(JSON.stringify(result));
// Disconnect only: retain the authorized local app tab and preview server.
await browser.close();
