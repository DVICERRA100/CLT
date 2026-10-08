// Desktop check for roof framing in the live app at 1440 × 900.
// Run: PORT=4185 node visualizer/server.mjs, then STERLING_QA_URL=http://127.0.0.1:4185 node visualizer/browser-roof-framing-check.mjs
// 1. A cross-gable (the L-shaped ranch, and a T built in the page) frames its valleys: the beams show with the roof panels
//    hidden, the plan draws them dashed, a valley's card says what it hangs from, and the design package names them.
// 2. A hip house's post where the hips meet has its own card on the top floor's plan: a room wall drawn under it can
//    take over (the post goes, the wall holds up the roof, one Undo brings the post back), and it slides along the ridge.
import {chromium} from './node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4185';
const out=new URL('../qa/live-desktop-regressions/roof-framing/',import.meta.url);fs.mkdirSync(out,{recursive:true});
const shot=(page,name)=>page.screenshot({path:new URL(name,out).pathname});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const errors=[],results=[];
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(300));
const engineWords=/\b(hip-framing|support-\d+|auto-[a-z]+|wall-\d+|undefined|NaN|null)\b/;
const undoKey=process.platform==='darwin'?'Meta+z':'Control+z';
async function boot(){
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});return {context,page};
}
async function starter(page,id){
  await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
  if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const savedProject=page=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc);});
const marks=(page,prefix)=>page.evaluate(prefix=>[...document.querySelectorAll('[data-roof-framing^="'+prefix+'"]')].map(e=>{const r=e.getBoundingClientRect();return {id:e.dataset.roofFraming,tag:e.tagName,x:r.x+r.width/2,y:r.y+r.height/2};}),prefix);
async function check(name,fn){
  const {context,page}=await boot(),before=errors.length;
  try{await fn(page);assert.equal(errors.length,before,'page errors: '+errors.slice(before).join('; '));results.push({name,status:'pass'});console.log('PASS '+name);}
  catch(e){results.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await shot(page,'failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png').catch(()=>{});}
  finally{await context.close();}
}
// The house rendered in the app's viewer with the roof panels hidden, so the framing under it shows.
async function roofHidden(page,which,direction=null){
  return page.evaluate(async ({which,direction})=>{
    const [{createViewer},{autoBuild},{buildBuilderProject},{starterProject},{createBuilderProject,applyBuilderCommand},{defaults}]=await Promise.all(['viewer','builder-autobuild','builder-build','builder-starters','builder-model','model'].map(m=>import('/visualizer/'+m+'.mjs')));
    const [catalog,joints,spans]=await Promise.all([fetch('/data/panels.json').then(r=>r.json()).then(v=>v.records),fetch('/visualizer/joints.json').then(r=>r.json()),fetch('/data/span_tables.json').then(r=>r.json())]);
    const T={...structuredClone(defaults),roof:'gable',pitch:7,length:480,width:336,footprint:{version:1,vertices:[[0,0],[480,0],[480,192],[312,192],[312,336],[168,336],[168,192],[0,192]],wallIds:['a','b','c','d','e','f','g','h']}};
    const p0=which==='T'?createBuilderProject(T):starterProject('ranch'),p=applyBuilderCommand(p0,{type:'setShell',shell:{...structuredClone(p0.shell),roof:'gable'}});
    const solved=autoBuild(p,catalog,joints,spans),built=buildBuilderProject(solved.project,catalog,joints);
    document.querySelector('#roofHiddenHolder')?.remove();
    const holder=document.createElement('div');holder.id='roofHiddenHolder';Object.assign(holder.style,{position:'fixed',inset:'0',zIndex:99999,background:'#f4f1ea'});const c=document.createElement('canvas');c.width=1440;c.height=900;Object.assign(c.style,{width:'1440px',height:'900px'});holder.append(c);document.body.append(holder);
    const v=await createViewer(c,{});v.setModel(built.model,built.solids);v.setOptions({roofVisible:false,seams:false,splines:false,decorations:false});v.setPreset('iso',direction?{direction}:{});v.fit();
    const h=built.quantities.timber.hipFraming;return {buildable:solved.buildable,valleys:h?.valleyCount??0,hips:h?.hipCount??0,tops:h?.items.filter(x=>x.role==='valley').map(x=>x.restsTop),parts:built.solids.parts.filter(p=>p.hipRole==='valley').length};
  },{which,direction});
}

await check('a cross-gable frames its valleys: shown, picked and reported',async page=>{
  await starter(page,'ranch');await page.locator('#stepRail [data-category="roof"]').click();
  await page.locator('[data-set="roof:gable"]').click();await settle(page);
  assert.equal((await savedProject(page)).shell.roof,'gable');
  // The plan draws both valleys dashed, like the other overhead beams; a valley is picked by its line (in the Rooms step:
  // in the Roof step a click picks a part of the roof).
  await page.locator('#stepRail [data-category="rooms"]').click();await page.locator('[data-view="floor"]').click();await page.waitForTimeout(800);
  const lines=(await marks(page,'hip-framing-valley')).filter(m=>m.tag==='polyline');assert.equal(new Set(lines.map(m=>m.id)).size,2,'two valleys on the plan');
  await shot(page,'gable-L-plan-valleys.png');
  const v=lines[0];await page.mouse.click(v.x,v.y);await page.waitForTimeout(400);
  const card=await page.locator('#objectMenu').innerText();assert.match(card,/Valley beam/);assert.match(card,/ridge beam it hangs from/);assert.match(card,/Placeholder size: needs design/);assert.doesNotMatch(card,engineWords);
  await shot(page,'gable-L-valley-card.png');await page.keyboard.press('Escape');
  // The design package says what is framed and what an engineer still designs.
  await page.locator('#getDesign').click();await page.locator('#designPackage').waitFor();
  const text=await page.locator('#designPackage').innerText(),line=text.slice(text.indexOf('Valley framing:'),text.indexOf('\n',text.indexOf('Valley framing:')));
  assert.match(line,/Valley framing: 2 valley beams run under the valleys/,'package: '+line);assert.match(line,/placeholders/);assert.doesNotMatch(line,engineWords);
  assert.doesNotMatch(text,/Valley framing \(the beams under the valleys\)|not modelled/);
  console.log('  package: '+line);
  // The T is seen from behind its wing, where both valleys run up to the wing's ridge beam.
  for(const which of ['L','T']){const r=await roofHidden(page,which,which==='T'?[.55,1,.75]:null);assert.ok(r.buildable,which+' builds');assert.equal(r.valleys,2,which+' valleys');assert.equal(r.parts,2);assert.ok(r.tops.every(t=>t==='ridge_beam'),which+' hang from the ridge beam');
    await page.waitForTimeout(600);await shot(page,'gable-'+which+'-roof-hidden-valleys.png');}
});

await check('a post where the hips meet can stand on a room wall or move along the ridge',async page=>{
  await starter(page,'family');await page.locator('#stepRail [data-category="roof"]').click();await page.locator('[data-set="roof:hip"]').click();await settle(page);
  await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(800);
  let posts=(await marks(page,'hip-framing-post')).filter(m=>m.tag==='circle');assert.equal(posts.length,2,'two posts where the hips meet, as dots on the top floor’s plan');
  assert.ok((await marks(page,'hip-framing-hip')).length>=4&&(await marks(page,'hip-framing-ridge')).length>=1,'hips and the ridge drawn dashed');
  await shot(page,'hip-plan-floor2.png');
  // Its own card, in words: what it holds up and where it stands.
  const p1=posts.find(m=>m.id==='hip-framing-post-1');await page.mouse.click(p1.x,p1.y);await page.waitForTimeout(400);
  let card=await page.locator('#objectMenu').innerText();assert.match(card,/Roof post/);assert.match(card,/Holds up the ridge and two hips where they meet/);assert.match(card,/Move along the ridge/);assert.doesNotMatch(card,engineWords);
  assert.ok(await page.locator('#objectMenu [data-roof-post="wall"]').isDisabled(),'no wall under it yet');
  await shot(page,'hip-post-card.png');await page.keyboard.press('Escape');
  // Draw a room wall through the post's point; now Wall is offered and takes over in one step.
  const unchanged=await page.locator('#summaryCard').innerText();assert.doesNotMatch(unchanged,/needs a change/);
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(p1.x,p1.y-6);await page.mouse.down();await page.mouse.move(p1.x,p1.y+80,{steps:6});await page.mouse.move(p1.x,p1.y+160,{steps:6});await page.mouse.up();await settle(page);
  await page.keyboard.press('Escape');await page.keyboard.press('v');
  await page.mouse.click(p1.x,p1.y);await page.waitForTimeout(400);card=await page.locator('#objectMenu').innerText();assert.match(card,/Roof post/,'the post card again: '+card.slice(0,60));
  assert.match(card,/runs under it: pick Wall/);await shot(page,'hip-post-card-wall-offered.png');
  const before=await savedProject(page);
  await page.locator('#objectMenu [data-roof-post="wall"]').click();await settle(page);
  const after=await savedProject(page),choice=after.roofPosts?.[0],wall=after.architecture.floors[1].walls.find(w=>w.id===choice?.wallId);
  assert.equal(choice?.id,'hip-framing-post-1');assert.ok(wall,'the chosen wall is on floor 2');assert.equal(wall.construction,'framed','a painted wall is built as studs');
  assert.deepEqual(wall,before.architecture.floors[1].walls.find(w=>w.id===wall.id),'the wall carries that point as it is; the roof panels do not rest on it');
  assert.doesNotMatch(await page.locator('#summaryCard').innerText(),/needs a change/,'the house still builds');
  assert.equal((await marks(page,'hip-framing-post-1')).length,0,'the post is gone from the plan');
  card=await page.locator('#objectMenu').innerText();assert.match(card,/Also holds up the roof where its lines meet/,'the wall’s card says so: '+card.slice(0,120));assert.doesNotMatch(card,engineWords);
  await shot(page,'hip-post-replaced-by-wall.png');
  // 3D, cut open at floor 2: the wall stands where the post was.
  await page.locator('[data-view="house"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(900);await shot(page,'hip-post-replaced-by-wall-3d.png');
  await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(500);
  // One Undo puts the post back and the wall as it was.
  await page.keyboard.press('Escape');await page.keyboard.press(undoKey);await settle(page);
  const undone=await savedProject(page);assert.equal(undone.roofPosts,undefined);assert.deepEqual(undone.architecture,before.architecture,'one Undo step');
  assert.equal((await marks(page,'hip-framing-post-1')).filter(m=>m.tag==='circle').length,1,'the post is back');
  // Slide the other post 2′ along the ridge toward the middle of the house.
  posts=(await marks(page,'hip-framing-post')).filter(m=>m.tag==='circle');const p2=posts.find(m=>m.id==='hip-framing-post-2');
  await page.mouse.click(p2.x,p2.y);await page.waitForTimeout(400);
  await page.locator('#objectMenu [data-roof-post-shift]').evaluate(e=>{e.value='24';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});await settle(page);
  const moved=await savedProject(page);assert.deepEqual(moved.roofPosts,[{id:'hip-framing-post-2',shiftIn:24}]);
  const p2now=(await marks(page,'hip-framing-post-2')).find(m=>m.tag==='circle');assert.ok(p2now.x<p2.x-20,'the dot moved toward the middle of the house');
  card=await page.locator('#objectMenu').innerText();assert.match(card,/2′ 0″ from where the lines meet/);assert.match(card,/ridge now reaches past the post/);assert.doesNotMatch(card,engineWords);
  await shot(page,'hip-post-moved-along-ridge.png');
  await page.locator('[data-view="house"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(900);await shot(page,'hip-post-moved-along-ridge-3d.png');
  await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(500);
  // And back.
  const p2b=(await marks(page,'hip-framing-post-2')).find(m=>m.tag==='circle');await page.mouse.click(p2b.x,p2b.y);await page.waitForTimeout(400);
  await page.locator('#objectMenu [data-roof-post="reset"]').click();await settle(page);assert.equal((await savedProject(page)).roofPosts,undefined,'back where the lines meet');
});

fs.writeFileSync(new URL('report.json',out),JSON.stringify({created:new Date().toISOString(),url,results,errors},null,1));
await browser.close();
if(results.some(r=>r.status==='fail'))process.exit(1);
