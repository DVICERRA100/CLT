import {enterAdvancedControls,assertDesignPhysicalEqual} from './browser-workflow-helpers.mjs';
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {defaults} from './model.mjs';

// Lead runs this against the shared, already started browser. This check opens
// only its own page and changes designs through actual controls and file input.
const qa=new URL('../qa/rebuild/',import.meta.url);fs.mkdirSync(qa,{recursive:true});
const browser=await chromium.connectOverCDP(process.argv[2]);
const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const evidence={completed:false,checks:[],errors,screenshots:[]};
const check=(name,data={})=>evidence.checks.push({name,status:'passed',...data});
const current=()=>page.evaluate(()=>window.shellStudy.state);
const saved=()=>page.evaluate(()=>window.shellStudy.save());
async function open(selector){const detail=page.locator(selector);if(await detail.getAttribute('open')===null)await detail.locator(':scope > summary').click();}
async function field(id,value){const input=page.locator('#'+id);await input.fill(String(value));await input.press('Enter');assert.notEqual(await input.getAttribute('aria-invalid'),'true',`${id}: ${await page.locator('#'+id+'Error').textContent()}`);}
async function shot(name){await page.screenshot({path:new URL(name,qa).pathname,fullPage:true});evidence.screenshots.push(name);}
async function importText(text,name='support-import.json'){await page.locator('#file').setInputFiles({name,mimeType:'application/json',buffer:Buffer.from(text)});await page.waitForFunction(()=>document.querySelector('#file').files.length===0);}
async function importFile(path){await page.locator('#file').setInputFiles(path);await page.waitForFunction(()=>document.querySelector('#file').files.length===0);}
async function compare(){await page.locator('#supportCompare').click();await page.waitForFunction(()=>window.shellStudy.supportCandidates.length>=2||document.querySelector('#supportCompareStatus').textContent.startsWith('Comparison could not run'),{timeout:30000});const candidates=await page.evaluate(()=>window.shellStudy.supportCandidates);assert.ok(candidates.length>=2,await page.locator('#supportCompareStatus').innerText());return candidates;}

try{
  await page.setViewportSize({width:1440,height:900});await page.goto(process.argv[3]||'http://127.0.0.1:4173');
  await page.waitForFunction(()=>window.shellStudy?.model&&window.shellStudy?.view.engine==='three',{timeout:20000});await enterAdvancedControls(page);
  await open('#supportGroup');assert.match(await page.locator('#supportSingleStory').innerText(),/no interstory slab/i);assert.equal(await page.locator('#supportControls').isVisible(),true);assert.equal(await page.locator('#supportFloor').inputValue(),'roof');
  await page.locator('#stories').selectOption('3');assert.equal((await current()).storyHeights.length,3);await page.locator('#supportFloor').selectOption('2');assert.equal(await page.locator('#supportFloor').inputValue(),'2');
  await page.locator('#supportAddWall').click();let state=await current(),wall=state.supportLayout.assemblies[0];
  assert.equal(wall.kind,'bearing_wall');assert.equal(wall.supportedFloor,2);assert.equal(wall.axis,'length');
  assert.equal(await page.locator('#supportAssemblyEditor').isVisible(),true);
  assert.equal((await page.evaluate(()=>window.shellStudy.model.supports.bays.filter(b=>b.supportedFloor===2))).length,2);
  await field('supportPosition',`8'`);await field('supportStart',`1'`);await field('supportEnd',`29'`);
  await page.locator('#supportWallLayup').selectOption('TL500S');state=await current();wall=state.supportLayout.assemblies[0];
  assert.equal(wall.position,96);assert.equal(wall.start,12);assert.equal(wall.end,348);assert.equal(wall.layup,'TL500S');
  assert.equal((await page.evaluate(()=>window.shellStudy.model.supports.bays.filter(b=>b.supportedFloor===2))).length,1,'Partial wall does not shorten global panel span');
  await page.locator('#supportAxis').selectOption('width');assert.equal((await current()).supportLayout.assemblies[0].axis,'width');
  await page.locator(`#supportAssemblyList [data-support-delete="${wall.id}"]`).click();assert.equal((await current()).supportLayout.assemblies.length,0);
  await page.locator('#undo').click();assert.equal((await current()).supportLayout.assemblies.length,1);await page.locator('#redo').click();assert.equal((await current()).supportLayout.assemblies.length,0);
  check('real wall add, manual extent/position/layup/axis, partial-span preservation, delete and history');

  await page.locator('#supportAddBeam').click();state=await current();let beam=state.supportLayout.assemblies[0];
  assert.deepEqual(beam.beam,{material:'glulam',width:6,depth:12});assert.equal(beam.columns.length,2);
  await field('supportPostAt0',`2'`);await field('supportPostAt1',`27'`);
  await field('supportBeamWidth','7');await field('supportBeamDepth','14');
  await field('supportPostWidth0','7');await field('supportPostDepth0','9');await page.locator('#supportPostMaterial0').selectOption('generic_timber');
  await page.locator('#supportBeamMaterial').selectOption('generic_timber');
  state=await current();beam=state.supportLayout.assemblies[0];assert.equal(beam.beam.width,7);assert.equal(beam.beam.depth,14);assert.equal(beam.columns[0].at,24);assert.equal(beam.columns[0].width,7);assert.equal(beam.columns[0].depth,9);
  const beforeUnits=await saved();await page.locator('#units').selectOption('metric');assert.equal(await saved(),beforeUnits);assert.equal(await page.locator('#supportBeamWidth').inputValue(),'7','Section fields remain explicit inches');
  await field('supportPosition','2438.4');assert.ok(Math.abs((await current()).supportLayout.assemblies[0].position-96)<1e-8);
  await page.locator('#units').selectOption('feet');await page.locator('#supportAxis').selectOption('width');
  let member=await page.evaluate(()=>window.shellStudy.model.supports.members.find(m=>m.application==='column'&&m.columnId===window.shellStudy.state.supportLayout.assemblies[0].columns[0].id));
  assert.equal(member.bounds.x1-member.bounds.x0,7);assert.equal(member.bounds.y1-member.bounds.y0,9);assert.match(await page.locator('.support-post').first().innerText(),/world X.*world Y/);
  await page.locator('#supportAxis').selectOption('length');
  await page.locator('#supportAddPost').click();assert.equal((await current()).supportLayout.assemblies[0].columns.length,3);
  await open('.support-post:last-child');await field('supportPostAt2',`15'`);await field('supportPostWidth2','8');await field('supportPostDepth2','6');
  await page.locator('[data-support-delete-post]').last().click();assert.equal((await current()).supportLayout.assemblies[0].columns.length,2);
  const valid=await saved();await page.locator('#supportBeamWidth').fill('');assert.equal(await page.locator('#supportBeamWidth').getAttribute('aria-invalid'),'true');assert.equal(await page.locator('#save').isDisabled(),true);assert.equal(JSON.stringify((await current()).supportLayout),JSON.stringify(JSON.parse(valid).state.supportLayout));await page.locator('#supportBeamWidth').press('Escape');assert.equal(await saved(),valid);
  check('real beam/post positions, material alternatives, inch concept sections, nonsquare world X/Y posts, metric position units, add/delete post and draft cancellation');

  await open('#supportGroup details:has(> #supportAddZone)');await page.locator('#supportAddZone').click();let zone=(await current()).supportLayout.keepOpenZones[0];
  await field('supportZoneX',`5'`);await field('supportZoneY',`7'`);await field('supportZoneWidth',`4'`);await field('supportZoneDepth',`4'`);await field('supportHeadroom',`9'`);
  let conflicts=await page.evaluate(()=>window.shellStudy.model.supports.conflicts);assert.ok(conflicts.some(c=>c.type==='headroom'));assert.equal((await current()).supportLayout.keepOpenZones.length,1,'Conflicting zone is retained');
  await open('#supportReviewDetails');assert.match(await page.locator('#supportReview').innerText(),/NOT_EVALUATED/);assert.match(await page.locator('#supportReview').innerText(),/foundation.*unsized/i);assert.match(await page.locator('#supportReview').innerText(),/Panel clear span/);assert.match(await page.locator('#supportReview').innerText(),/Beam clear span/);
  await field('supportHeadroom',`7'`);assert.equal((await page.evaluate(()=>window.shellStudy.model.supports.conflicts)).filter(c=>c.type==='headroom').length,0);
  await field('supportZoneX',`1'`);assert.ok((await page.evaluate(()=>window.shellStudy.model.supports.conflicts)).some(c=>c.type==='keep_open_obstruction'));
  const t=await page.evaluate(()=>window.shellStudy.model.t),dimensions=await current();
  await field('supportZoneX',`${t} in`);await field('supportZoneY',`${t} in`);await field('supportZoneWidth',`${dimensions.length-2*t} in`);await field('supportZoneDepth',`${dimensions.width-2*t} in`);
  const blockedSnapshot=await saved(),blocked=await compare();assert.ok(blocked.every(c=>c.applicable===false));assert.equal(await saved(),blockedSnapshot);assert.equal(await page.locator('[data-support-apply]:enabled').count(),0);await shot('support-conflict-comparison.png');await page.locator('#supportCompareCancel').click();
  await page.locator(`#supportZoneList [data-support-zone-delete="${zone.id}"]`).click();assert.equal((await current()).supportLayout.keepOpenZones.length,0);
  check('real keep-open rectangles/headroom retain conflicts, no applicable alternatives explanation, explicit no-mutation comparison and delete');

  await open('#supportGroup details:has(> label > #supportTarget)');await field('supportTarget',`7.5'`);await field('supportLiveLoad','40');await field('supportDeadLoad','12.5');
  assert.equal((await current()).supportLayout.manualTargetBayIn,90);assert.deepEqual((await current()).supportLayout.loads,{livePsf:40,superimposedDeadPsf:12.5,snowPsf:null});
  await page.locator('#supportFloor').selectOption('3');const baseline=await saved(),candidates=await compare();
  assert.ok(candidates.length>=2&&candidates.length<=3);
  for(const candidate of candidates){assert.equal(candidate.state.length,(await current()).length);assert.equal(candidate.state.width,(await current()).width);assert.deepEqual(candidate.state.storyHeights,(await current()).storyHeights);assert.equal(candidate.structural.status,'NOT_EVALUATED');assert.equal(candidate.quantities.evaluated,true);assert.ok(Number.isFinite(candidate.quantities.stockCount)||candidate.quantities.completeStockFit===false);}
  assert.equal(await saved(),baseline,'Compare must not mutate design');assert.match(await page.locator('#supportDialog').innerText(),/6 in × 12 in/);assert.match(await page.locator('#supportDialog').innerText(),/6 in × 6 in/);assert.match(await page.locator('#supportDialog').innerText(),/Beam clear spans/);await shot('support-layout-comparison.png');
  const beamIndex=candidates.findIndex(c=>c.applicable!==false&&c.state.supportLayout.assemblies.some(a=>a.kind==='beam_columns'));assert.ok(beamIndex>=0);
  await page.locator(`[data-support-apply="${beamIndex}"]`).click();assert.deepEqual(await current(),candidates[beamIndex].state);assert.equal(await page.locator('#supportDialog').isVisible(),false);
  const applied=await saved();await page.locator('#undo').click();assert.equal(await saved(),baseline);await page.locator('#redo').click();assert.equal(await saved(),applied);
  state=await current();assert.ok(state.supportLayout.assemblies.some(a=>a.supportedFloor===2));assert.ok(state.supportLayout.assemblies.some(a=>a.supportedFloor===3));
  check('manual target/optional loads, bounded actual-quantity same-envelope alternatives, visible concept sections, explicit Apply and aligned lower-floor history',{candidateCount:candidates.length,candidates:candidates.map(c=>({id:c.id,rank:c.rank,applicable:c.applicable,stockCount:c.quantities.stockCount,unassignedCount:c.quantities.unassignedCount,status:c.structural.status}))});

  const upper=state.supportLayout.assemblies.find(a=>a.supportedFloor===3&&a.kind==='beam_columns');await page.locator(`#supportAssemblyList [data-support-select="${upper.id}"]`).click();await page.locator('#supportBeamMaterial').selectOption('generic_timber');
  await page.locator('#takeoffOpen').click();assert.match(await page.locator('#quantities').innerText(),/Concept glulam members/);assert.match(await page.locator('#quantities').innerText(),/Concept generic timber members/);assert.match(await page.locator('#supportTimberTakeoff').innerText(),/Unknown stock.*Engineering review needed/i);
  await page.locator('#supportTimberTakeoff [data-piece]').filter({has:page.locator('button')}).first().locator('button').click();assert.match(await page.locator('#takeoffSelected').innerText(),/Engineering review needed/i);await page.locator('#takeoffClose').click();
  const designDownload=page.waitForEvent('download');await page.locator('#save').click();await(await designDownload).saveAs(new URL('design-support.json',qa).pathname);
  const canonical=await saved();assertDesignPhysicalEqual(fs.readFileSync(new URL('design-support.json',qa),'utf8'),canonical);
  await importFile(new URL('design-support.json',qa).pathname);assert.equal(await saved(),canonical);
  const legacy=JSON.parse(canonical);delete legacy.state.supportLayout;await importText(JSON.stringify(legacy),'legacy-without-supports.json');assert.deepEqual((await current()).supportLayout,structuredClone(defaults.supportLayout));
  await importFile(new URL('design-support.json',qa).pathname);assert.equal(await saved(),canonical);await page.locator('#undo').click();assert.equal((await current()).supportLayout.assemblies.length,0);await page.locator('#redo').click();assert.equal(await saved(),canonical);
  for(const invalid of [null,{}, {...JSON.parse(canonical).state.supportLayout,unknown:1}]){const text=JSON.parse(canonical);text.state.supportLayout=invalid;await importText(JSON.stringify(text),'invalid-support-layout.json');await page.waitForFunction(()=>document.querySelector('#fileStatus').textContent.startsWith('Import failed:'));assert.equal(await saved(),canonical);}
  await importFile(new URL('design-support.json',qa).pathname);assert.equal(await saved(),canonical);
  check('takeoff real selectable timber members, actual canonical download/import, empty legacy migration, strict malformed layouts and import history');

  await page.locator('#floorView').selectOption('1');assert.equal((await page.evaluate(()=>window.shellStudy.view.visibleParts)).filter(p=>['beam','column','bearing_wall'].includes(p.application)).length,0);
  const quantities=await page.evaluate(()=>JSON.stringify(window.shellStudy.solids.totals));
  await page.locator('#floorView').selectOption('through:-1');let shown=await page.evaluate(()=>window.shellStudy.view.visibleParts);assert.ok(shown.some(p=>p.application==='beam'&&p.supportedFloor===2));assert.equal(shown.some(p=>p.application==='beam'&&p.supportedFloor===3),false);
  await page.locator('#floorView').selectOption('through:0');shown=await page.evaluate(()=>window.shellStudy.view.visibleParts);assert.ok(shown.some(p=>p.application==='beam'&&p.supportedFloor===3));assert.equal(await page.evaluate(()=>JSON.stringify(window.shellStudy.solids.totals)),quantities);
  await page.locator('#floorView').selectOption('1');await page.locator('#planView').click();await page.locator('[data-mode="orbit"]').click();await page.locator('#resetView').click();
  let footprint=(await page.evaluate(()=>window.shellStudy.planSupportFootprints)).find(p=>p.kind==='assembly'&&p.id===upper.id);assert.ok(footprint);
  let rect=await page.locator('#plan').boundingBox(),center=footprint.points.reduce((p,q)=>[p[0]+q[0]/4,p[1]+q[1]/4],[0,0]);await page.mouse.click(rect.x+center[0],rect.y+center[1]);assert.equal((await page.evaluate(()=>window.shellStudy.supportSelection)).assemblyId,upper.id);assert.match(await page.locator('#selected').innerText(),/Engineering review needed/i);await shot('support-floor-plan.png');
  await page.locator('[data-preset="iso"]').click();await page.locator('#floorView').selectOption('through:1');await page.locator('#section').check();await page.locator('[data-preset="end"]').click();await page.locator('#resetView').click();rect=await page.locator('#three').boundingBox();
  const hit=await page.evaluate(r=>{
    const view=window.shellStudy.view,c=view.camera,sub=(a,b)=>a.map((n,i)=>n-b[i]),dot=(a,b)=>a.reduce((sum,n,i)=>sum+n*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>a.map(n=>n/Math.hypot(...a));
    const forward=unit(sub(c.target,c.position)),right=unit(cross(forward,c.up)),up=cross(right,forward),shown=new Map(view.visibleParts.map(p=>[p.pieceId||p.id,p]));
    for(const part of window.shellStudy.solids.parts){const display=shown.get(part.pieceId||part.id);if(!display||!['beam','column','bearing_wall'].includes(part.application))continue;
      const vertices=part.vertices,offset=display.displayOffset||[0,0,0],points=part.triangles.map(tri=>[0,1,2].map(axis=>tri.reduce((sum,i)=>sum+vertices[i][axis]/3,0)+offset[axis]));
      const mins=[0,1,2].map(axis=>Math.min(...vertices.map(p=>p[axis]))+offset[axis]),maxs=[0,1,2].map(axis=>Math.max(...vertices.map(p=>p[axis]))+offset[axis]);
      if(view.section&&view.section.constant>=mins[0]&&view.section.constant<=maxs[0])points.unshift([view.section.constant,(mins[1]+maxs[1])/2,(mins[2]+maxs[2])/2]);
      for(const point of points){const v=sub(point,c.position),sx=dot(v,right)*view.zoom,sy=dot(v,up)*view.zoom,x=r.x+(sx-c.left)/(c.right-c.left)*r.width,y=r.y+(c.top-sy)/(c.top-c.bottom)*r.height,p=window.shellStudy.pickDetailsAt(x,y);if(p?.kind==='support_part')return{x,y,...p};}
    }return null;
  },rect);assert.ok(hit,'Section view exposes a real selectable support face');await page.mouse.click(hit.x,hit.y);assert.match(await page.locator('#selected').innerText(),/Engineering review needed/i);assert.ok((await page.evaluate(()=>window.shellStudy.supportSelection)).assemblyId);await shot('support-story-3d.png');await page.locator('#section').uncheck();
  check('Only slab excludes supports; Through follows supporting lower story; view leaves quantities unchanged; actual plan/3D support picking');

  await page.setViewportSize({width:390,height:844});await page.locator('#inspectorOpen').click();await open('#supportGroup');await page.locator('#supportBeamDepth').scrollIntoViewIfNeeded();await page.waitForTimeout(80);
  let canvas=await page.locator('#three').boundingBox(),dock=await page.locator('#designInspector').boundingBox();assert.ok(canvas.height>=200);assert.ok(canvas.y+canvas.height<=dock.y+2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await field('supportBeamDepth','13');const mobileSelection=await page.evaluate(()=>window.shellStudy.supportSelection);assert.equal((await current()).supportLayout.assemblies.find(a=>a.id===mobileSelection.assemblyId).beam.depth,13);await shot('support-mobile-controls.png');
  await page.locator('#inspectorClose').click();await page.locator('#planView').click();await page.locator('#inspectorOpen').click();await page.waitForTimeout(80);await page.locator('#resetView').click();canvas=await page.locator('#plan').boundingBox();dock=await page.locator('#designInspector').boundingBox();assert.ok(canvas.height>=200);assert.ok(canvas.y+canvas.height<=dock.y+2);await shot('support-mobile-plan.png');await page.locator('#inspectorClose').click();
  check('mobile support controls and plan keep at least 200px visible canvas without overflow',{canvasHeight:canvas.height,canvasBottom:canvas.y+canvas.height,dockTop:dock.y});

  await page.setViewportSize({width:1440,height:900});await importText(JSON.stringify(legacy));await page.locator('#stories').selectOption('2');await open('#recessGroup');await page.locator('#recessFrontEnabled').check();await page.locator('#supportFloor').selectOption('2');assert.equal(await page.locator('#supportAddWall').isDisabled(),false);assert.equal(await page.locator('#supportCompare').isDisabled(),false);const activeRecess=(await current()).recess;await page.locator('#supportAddWall').click();assert.deepEqual((await current()).recess,activeRecess);assert.ok((await current()).supportLayout.assemblies.some(a=>a.supportedFloor===2));
  await importText(JSON.stringify(legacy));await page.locator('#stories').selectOption('1');assert.equal(await page.locator('#supportControls').isVisible(),true);assert.equal(await page.locator('#supportFloor').inputValue(),'roof');assert.match(await page.locator('#supportSingleStory').innerText(),/no interstory slab/);await page.locator('#supportAddBeam').click();assert.ok((await current()).supportLayout.assemblies.some(a=>a.supportedFloor==='roof'));
  check('active recessed floor remains editable and single-story roof support is available through actual controls');
  await importFile(new URL('design-support.json',qa).pathname);
  assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.__consoleErrors),[]);evidence.completed=true;
}catch(error){evidence.failure=error.stack;await shot('support-browser-failure.png');console.error(error);process.exitCode=1;}
finally{fs.writeFileSync(new URL('browser-support-validation.json',qa),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));await context.close();await browser.close();}
