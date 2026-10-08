// Desktop check for hip roof framing and beams over a stair, in the live app at 1440 × 900.
// Run: PORT=4184 node visualizer/server.mjs, then STERLING_QA_URL=http://127.0.0.1:4184 node visualizer/browser-roof-stair-check.mjs
// 1. A hip roof chosen in the Roof step builds without a refusal; the design package says what hip framing is modelled
//    and what needs an engineer; the 3D cut-open view shows the posts where the hips meet; a render with the roof
//    panels hidden shows the hip and ridge beams themselves.
// 2. A beam drawn low over the stair is refused in words during the drag, the receipt offers a one-click fix that
//    lands as one Undo step, and dragging that beam onto the stairwell is refused the same way.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4184';
const out=new URL('../qa/live-desktop-regressions/roof-stair/',import.meta.url);fs.mkdirSync(out,{recursive:true});
const shot=(page,name)=>page.screenshot({path:new URL(name,out).pathname});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[],results=[];
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(200));
const engineWords=/\b(hip-framing|support-\d+|auto-[a-z]+|undefined|NaN|null)\b/;
async function boot(){
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});return {context,page};
}
async function starter(page,id){
  await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
  if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const savedProject=page=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc);});
async function check(name,fn){
  const {context,page}=await boot(),before=errors.length;
  try{await fn(page);assert.equal(errors.length,before,'page errors: '+errors.slice(before).join('; '));results.push({name,status:'pass'});console.log('PASS '+name);}
  catch(e){results.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await shot(page,'failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png').catch(()=>{});}
  finally{await context.close();}
}

await check('hip roof framing is built, shown and reported',async page=>{
  await starter(page,'family');await page.locator('#stepRail [data-category="roof"]').click();
  await page.locator('[data-set="roof:hip"]').click();await settle(page);
  assert.ok(await page.locator('#errorBanner').isHidden(),'the hip roof is not refused');
  await page.waitForTimeout(800);await shot(page,'hip-roof-3d.png');
  // Cut open at the top floor: the posts where the hips meet the ridge stand in the house.
  await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(800);await shot(page,'hip-roof-cutaway.png');
  // On the top floor's plan the posts where the hips meet stand in the rooms, drawn as solid squares.
  await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(800);await shot(page,'hip-roof-plan-floor2.png');
  await page.locator('[data-view="house"]').click().catch(()=>{});
  // The design package names the framing and the engineering it still needs.
  await page.locator('#getDesign').click();await page.locator('#designPackage').waitFor();
  const text=await page.locator('#designPackage').innerText();
  assert.match(text,/Hip roof: 4 hip beams \([^)]*each along the slope\), a [^ ]+( [^ ]+)? ridge beam and \d+ posts? are modelled/,'package: '+text.slice(text.indexOf('Hip roof'),text.indexOf('Hip roof')+300));
  assert.match(text,/hip sections are placeholders/);assert.doesNotMatch(text,/not modelled here/);assert.doesNotMatch(text.slice(text.indexOf('Hip roof'),text.indexOf('Hip roof')+400),engineWords);
  assert.match(text,/Beams · posts/,'the beams and posts count in the parts');
  console.log('  package: '+text.slice(text.indexOf('Hip roof:'),text.indexOf('\n',text.indexOf('Hip roof:'))));
  await page.locator('#designPackage h2',{hasText:'What still needs engineering'}).scrollIntoViewIfNeeded();await page.locator('#designPackage h2',{hasText:'What still needs engineering'}).evaluate(e=>e.scrollIntoView({block:'start'}));await shot(page,'hip-roof-package.png');
  // The same house rendered with the roof panels hidden, to see the hip and ridge beams in the app's beam look.
  const counts=await page.evaluate(async()=>{
    const [{createViewer},{autoBuild},{buildBuilderProject},{starterProject},{applyBuilderCommand}]=await Promise.all(['viewer','builder-autobuild','builder-build','builder-starters','builder-model'].map(m=>import('/visualizer/'+m+'.mjs')));
    const [catalog,joints,spans]=await Promise.all([fetch('/data/panels.json').then(r=>r.json()).then(v=>v.records),fetch('/visualizer/joints.json').then(r=>r.json()),fetch('/data/span_tables.json').then(r=>r.json())]);
    const p0=starterProject('family'),p=applyBuilderCommand(p0,{type:'setShell',shell:{...structuredClone(p0.shell),roof:'hip'}}),solved=autoBuild(p,catalog,joints,spans).project,built=buildBuilderProject(solved,catalog,joints);
    const holder=document.createElement('div');Object.assign(holder.style,{position:'fixed',inset:'0',zIndex:99999,background:'#f4f1ea'});const c=document.createElement('canvas');c.width=1440;c.height=900;Object.assign(c.style,{width:'1440px',height:'900px'});holder.append(c);document.body.append(holder);
    const v=await createViewer(c,{});v.setModel(built.model,built.solids);v.setOptions({roofVisible:false,seams:false,splines:false,decorations:false});v.setPreset('iso');v.fit();
    const h=built.quantities.timber.hipFraming;return {hips:h.hipCount,ridges:h.ridgeCount,posts:h.postCount,parts:built.solids.parts.filter(p=>p.hipRole).length};
  });
  assert.equal(counts.hips,4);assert.equal(counts.ridges,1);assert.ok(counts.posts>=2);assert.equal(counts.parts,counts.hips+counts.ridges+counts.posts);
  await page.waitForTimeout(600);await shot(page,'hip-roof-framing-roof-hidden.png');
});

await check('a beam over the stair is refused in words with a one-click fix',async page=>{
  await starter(page,'family');await page.locator('#stepRail [data-category="rooms"]').click();await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(800);
  // House inches to screen, from the outside walls drawn on the plan (x 72″–432″ behind the 6′ porch, y 0″–288″).
  const h=await page.evaluate(()=>{const r=[...document.querySelectorAll('svg polyline[stroke="#826941"]')].map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  // The plan draws y up the screen (the back wall at the top).
  const at=(x,y)=>[h.x0+(x-72)*(h.x1-h.x0)/360,h.y1-y*(h.y1-h.y0)/288];
  const p=await savedProject(page),stair=p.architecture.floors[0].stairs[0];
  const o=await page.evaluate(async({shell,stair})=>(await import('/visualizer/builder-stairs.mjs')).stairGeometry(shell,1,stair).openings[0],{shell:p.shell,stair});
  // Across the climb, just in front of the stairwell: wall to wall it needs a beam too deep for the headroom over the first steps.
  const y=o.y0-14;
  await page.locator('#toolDock [data-tool="beam"]').click();
  await page.mouse.move(...at(300,y));await page.mouse.down();await page.mouse.move(...at(400,y),{steps:10});await page.waitForTimeout(300);
  await shot(page,'stair-beam-drag-refused.png');
  await page.mouse.up();await page.waitForTimeout(400);
  const toast=page.locator('#toast');assert.ok(await toast.isVisible(),'a receipt explains the refusal');
  const said=await toast.innerText();assert.match(said,/headroom|stairwell/,'said in words: '+said);assert.doesNotMatch(said,engineWords);
  assert.ok(await page.locator('#errorBanner').isHidden(),'no error banner, just the receipt with a fix');
  await shot(page,'stair-beam-fix-offered.png');
  const before=(await savedProject(page)).shell.supportLayout.assemblies.map(a=>a.id).sort().join(' ');
  await toast.locator('[data-action="stair-beam-fix"]').click();await settle(page);
  const after=await savedProject(page),owner=after.shell.supportLayout.assemblies.filter(a=>/^support-\d+$/.test(a.id));
  assert.equal(owner.length,1,'the fixed beam is the owner’s');
  const ok=await page.evaluate(async({p,id})=>{const {beamStairConflict}=await import('/visualizer/builder-beams.mjs');return beamStairConflict(p,p.shell.supportLayout.assemblies.find(a=>a.id===id));},{p:after,id:owner[0].id});
  assert.equal(ok,null,'the fixed beam is clear of the stair');
  assert.match(await page.locator('#objectMenu').innerText(),/Beam/,'its card opens');
  await shot(page,'stair-beam-fixed.png');
  // One Undo takes the fix back.
  await page.keyboard.press('Escape');await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');await settle(page);
  assert.equal((await savedProject(page)).shell.supportLayout.assemblies.map(a=>a.id).sort().join(' '),before,'one Undo step');
  await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+z':'Control+y');await settle(page);
  // A beam drawn beside the stair, along the climb, then dragged onto the stairwell: refused the same way, and it stays put.
  assert.ok((await savedProject(page)).shell.supportLayout.assemblies.some(a=>/^support-\d+$/.test(a.id)),'redo brings the fixed beam back');
  await page.keyboard.press('Escape');await page.locator('#toolDock [data-tool="beam"]').click();
  await page.mouse.move(...at(330,150));await page.mouse.down();await page.mouse.move(...at(330,230),{steps:10});await page.mouse.up();await settle(page);
  const ids=new Set(after.shell.supportLayout.assemblies.map(a=>a.id)),b=(await savedProject(page)).shell.supportLayout.assemblies.find(a=>/^support-\d+$/.test(a.id)&&a.axis==='width'&&Math.abs(a.position-330)<13);
  assert.ok(b,'the second beam is drawn beside the stair');
  await page.keyboard.press('Escape');await page.keyboard.press('v');
  const grab=[b.position,150],to=[(o.x0+o.x1)/2,150];
  await page.mouse.click(...at(...grab));await page.waitForTimeout(300);
  await page.mouse.move(...at(...grab));await page.mouse.down();await page.mouse.move(...at(...to),{steps:10});await page.waitForTimeout(300);
  await shot(page,'stair-beam-move-refused.png');await page.mouse.up();await page.waitForTimeout(400);
  assert.match(await toast.innerText(),/stairwell|headroom/,'the drag onto the stairwell is refused in words: '+await toast.innerText());
  assert.ok(await toast.locator('[data-action="stair-beam-fix"]').count(),'with a one-click fix');
  await shot(page,'stair-beam-move-fix-offered.png');
  const still=(await savedProject(page)).shell.supportLayout.assemblies.find(a=>a.id===b.id);assert.equal(still.position,b.position,'the beam stays where it was');
});

fs.writeFileSync(new URL('report.json',out),JSON.stringify({created:new Date().toISOString(),url,results,errors},null,1));
await browser.close();
if(results.some(r=>r.status==='fail'))process.exit(1);
