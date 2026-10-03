import {enterAdvancedControls,assertSelectedPiece} from './browser-workflow-helpers.mjs';
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {defaults} from './model.mjs';
const qa=new URL('../qa/rebuild/',import.meta.url);
const browser=await chromium.connectOverCDP(process.argv[2]);
const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage();
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const evidence={checks:[],errors,screenshots:[]};
const fresh=patch=>({...structuredClone(defaults),...patch});
const end=(patch={})=>({depth:36,segment:null,balconyFloor:null,accessRequired:true,...patch});
const check=(name,data={})=>evidence.checks.push({name,status:'passed',...data});
async function set(patch={}){await page.evaluate(state=>window.shellStudy.setState(state),fresh(patch));await page.waitForTimeout(40);}
async function field(id,value){await page.locator('#'+id).fill(value);await page.locator('#'+id).press('Enter');}
async function shot(name){await page.screenshot({path:new URL(name,qa).pathname,fullPage:true});evidence.screenshots.push(name);}
try{
 await page.setViewportSize({width:1440,height:900});await page.goto('http://127.0.0.1:4173');await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.solids,{timeout:20000});await enterAdvancedControls(page);
 assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.recess),{front:null,back:null});
 await set({storyHeights:[108,96]});
 await page.locator('#recessGroup > summary').click();await page.locator('#recessFrontEnabled').check();
 await field('recessFrontDepth',`3' 0"`);await page.locator('#recessFrontMode').selectOption('partial');
 await field('recessFrontStart',`4' 0"`);await field('recessFrontWidth',`9' 0"`);await page.locator('#recessFrontBalcony').selectOption('2');
 const active=await page.evaluate(()=>({state:window.shellStudy.state,model:window.shellStudy.model,solids:window.shellStudy.solids}));
 assert.deepEqual(active.state.recess.front,end({segment:{start:48,width:108},balconyFloor:2}));
 assert.ok(active.model.pieces.some(piece=>piece.application==='balcony'));
 assert.ok(active.model.pieces.some(piece=>piece.source?.geometry?.part==='return_wall'));
 assert.ok(active.model.totals.balconyFt2>0);assert.equal(active.model.structuralApproval,false);
 for(const metadata of active.model.recess.ends)assert.equal(metadata.accessOpeningGenerated,false);
 for(const outline of active.model.recess.guardOutlines){assert.equal(outline.heightIn,null);assert.equal(outline.volumeIn3,null);assert.equal(outline.hardwareCount,null);}
 await page.locator('[data-preset="iso"]').click();await page.locator('#resetView').click();await shot('recess-partial-balcony.png');
 check('actual partial facade/return/deck controls change geometry with unresolved guard and access flags',{interiorFloorFt2:active.model.totals.floorFt2,balconyFt2:active.model.totals.balconyFt2,stockCount:active.model.stocks.length});
 const whole=await page.evaluate(()=>JSON.stringify(window.shellStudy.solids.totals));
 await page.locator('#floorView').selectOption('0');const deck=await page.evaluate(()=>window.shellStudy.model.pieces.find(piece=>piece.application==='balcony'));
 assert.ok((await page.evaluate(()=>window.shellStudy.view.visiblePartIds)).includes(deck.id));
 assert.equal(await page.evaluate(()=>JSON.stringify(window.shellStudy.solids.totals)),whole);
 await page.locator('#planView').click();await page.locator('[data-mode="orbit"]').click();await page.locator('#resetView').click();
 assert.ok((await page.evaluate(()=>window.shellStudy.planVisiblePieces)).includes(deck.id));
 const center=deck.polygon.reduce((v,p)=>[v[0]+p[0]/deck.polygon.length,v[1]+p[1]/deck.polygon.length],[0,0]);
 const frame=await page.evaluate(()=>window.shellStudy.planFrame),rect=await page.locator('#plan').boundingBox();
 await page.mouse.click(rect.x+frame.ox+center[0]*frame.scale,rect.y+frame.oy+center[1]*frame.scale);
 await assertSelectedPiece(page,deck.id);await shot('recess-floor-plan.png');
 await page.locator('[data-preset="iso"]').click();await shot('recess-floor-3d.png');
 await page.locator('#takeoffOpen').click();assert.match(await page.locator('#takeoff').innerText(),/balcony/i);await page.locator('#takeoffClose').click();
 check('actual balcony participates in floor isolation, plan picking and takeoff without changing whole quantities');
 const canonical=await page.evaluate(()=>window.shellStudy.save());fs.writeFileSync(new URL('design-recess.json',qa),canonical);
 await set();await page.evaluate(text=>window.shellStudy.load(text),canonical);assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);
 await page.locator('#undo').click();assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.recess),{front:null,back:null});await page.locator('#redo').click();assert.equal(await page.evaluate(()=>window.shellStudy.save()),canonical);
 const legacy=JSON.parse(canonical);delete legacy.state.recess;await page.evaluate(text=>window.shellStudy.load(text),JSON.stringify(legacy));assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.recess),{front:null,back:null});
 check('recess exact canonical save/load/undo/redo and disabled legacy migration');
 for(const ridge of ['length','width'])for(const levels of [1,4]){
  await set({ridge,storyHeights:Array(levels).fill(96),eaveOverhang:0,rakeOverhang:0,recess:{front:end({depth:24,balconyFloor:levels===1?null:4}),back:end({depth:24})}});
  const m=await page.evaluate(()=>window.shellStudy.model);assert.equal(m.recess.ends.length,2);assert.equal(m.pieces.filter(piece=>piece.application==='balcony').length>0,levels>1);
  assert.equal(m.totals.balconyFt2>0,levels>1);assert.equal(m.state.eaveOverhang,0);assert.equal(m.state.rakeOverhang,0);
 }
 check('whole front/back/both ends, one/four floors, both reference axes and zero overhang');
 await set({storyHeights:[108,96],recess:{front:end({segment:{start:48,width:108},balconyFloor:2}),back:null}});
 const preserved=await page.evaluate(()=>window.shellStudy.state.recess),roofChecks=[];for(const roof of ['hip','flat','shed','gable']){await page.locator('#roof').selectOption(roof);const actual=await page.evaluate(()=>({state:window.shellStudy.state,model:window.shellStudy.model}));assert.equal(actual.state.roof,roof);assert.deepEqual(actual.state.recess,preserved);assert.equal(actual.model.recess.active,true);assert.ok(actual.model.pieces.some(p=>p.application==='roof'));assert.ok(actual.model.pieces.some(p=>p.application==='balcony'));roofChecks.push({roof,roofPieces:actual.model.pieces.filter(p=>p.application==='roof').length,balconyFt2:actual.model.totals.balconyFt2});}
 check('actual active inset rebuilds on gable, hip, flat and shed roof changes without deleting recess or balcony', {roofChecks});const before=await page.evaluate(()=>window.shellStudy.save());
 await page.locator('#recessFrontDepth').fill(`40'`);assert.equal(await page.locator('#recessFrontDepth').getAttribute('aria-invalid'),'true');assert.deepEqual(await page.evaluate(()=>window.shellStudy.state),JSON.parse(before).state);await page.locator('#recessFrontDepth').press('Escape');
 await page.locator('#recessFrontStart').fill(`30'`);assert.equal(await page.locator('#recessFrontStart').getAttribute('aria-invalid'),'true');assert.equal(await page.evaluate(()=>window.shellStudy.state.recess.front.segment.start),48);await page.locator('#recessFrontStart').press('Escape');
 check('invalid setback and partial segment retain prior valid model');
 await page.locator('#efficiencyOpen').click();await page.waitForFunction(()=>window.shellStudy.efficiencyResult,{timeout:30000});
 const result=await page.evaluate(()=>window.shellStudy.efficiencyResult);for(const candidate of result.candidates)assert.deepEqual(candidate.state.recess,endState());
 function endState(){return {front:end({segment:{start:48,width:108},balconyFloor:2}),back:null};}
 if(result.candidates.length){await page.locator('[data-efficiency-apply="0"]').click();assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.recess),endState());}
 else await page.locator('#efficiencyDialog').evaluate(dialog=>dialog.close());
 check('bounded efficiency search preserves exact recess and balcony settings',{searchStatus:result.status,candidates:result.candidates.length});
 await set({storyHeights:[108,96,84]});await page.locator('#recessBackEnabled').check();await page.locator('#recessBackMode').selectOption('partial');
 await field('recessBackDepth',`3'`);await field('recessBackStart',`4'`);await field('recessBackWidth',`9'`);await page.locator('#recessBackBalcony').selectOption('3');
 assert.deepEqual(await page.evaluate(()=>window.shellStudy.state.recess.back),end({segment:{start:48,width:108},balconyFloor:3}));
 await page.locator('#stories').selectOption('2');assert.equal((await page.evaluate(()=>window.shellStudy.state.storyHeights)).length,3);assert.equal(await page.locator('#stories').inputValue(),'3');
 await page.locator('#recessBackBalcony').selectOption('2');await page.locator('#stories').selectOption('2');assert.equal((await page.evaluate(()=>window.shellStudy.state.storyHeights)).length,2);
 await page.locator('#ridge').selectOption('width');assert.match(await page.locator('#recessDirectionNote').innerText(),/building length/);
 await page.locator('#floorView').selectOption('0');await page.locator('#planView').click();assert.ok((await page.evaluate(()=>window.shellStudy.planVisiblePieces)).some(id=>id.startsWith('B')));
 check('actual back controls, upper-floor changes and rotated starting-side explanation preserve valid state');
 await set({storyHeights:[108,96],recess:{front:end({segment:{start:48,width:108},balconyFloor:2}),back:null}});
 await page.locator('[data-preset="iso"]').click();await page.locator('#floorView').selectOption('0');await page.setViewportSize({width:390,height:844});await page.locator('#inspectorOpen').click();await page.locator('#recessFrontBalcony').scrollIntoViewIfNeeded();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('#recessFrontBalcony').isVisible(),true);
 const canvas=await page.locator('#three').boundingBox(),dock=await page.locator('#designInspector').boundingBox();assert.ok(canvas.y+canvas.height<=dock.y+2);await page.waitForTimeout(5200);await shot('recess-mobile-controls.png');
 check('mobile recess and balcony controls remain visible beside the model');
 assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.__consoleErrors),[]);evidence.completed=true;
}catch(error){evidence.completed=false;evidence.failure=error.stack;await shot('recess-failure.png');console.error(error);process.exitCode=1;}
finally{fs.writeFileSync(new URL('browser-recess-validation.json',qa),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));await context.close();await browser.close();}
