// An old house whose walls were saved as beams, imported in desktop Chrome (1440 × 900). It must look and price the
// same as before, its beams must be beams (the wall card says "Open, beam above" and leads to the beam's card, whose
// post choices work), and Builder view must offer only Stud / CLT on a wall's chips.
//   STERLING_QA_URL=http://127.0.0.1:4187 node beam-wall-journey.mjs            (this checkout)
//   STERLING_QA_URL=http://127.0.0.1:4188 BASE=1 node beam-wall-journey.mjs     (an older checkout: import and price only)
// Screenshots go to ./beam-wall-journey/ (base-*.png for an older checkout).
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173',base=Boolean(process.env.BASE),prefix=base?'base-':'';
const output=new URL('./beam-wall-journey/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const houses=(process.env.HOUSES??'family-kitchen-wall-posts,carriage-garage-wall-posts').split(',');
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const report={url,base,houses:{},errors:[]};
const inject=`\nwindow.beamQA={state:()=>{const s=current();return {project:s.project,quantities:s.built.quantities}},canvas:()=>canvas,selection:()=>selection};\n`;
async function boot({builder=false}={}){
  const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.addInitScript(on=>{try{localStorage.setItem('sterling-builder-view',on?'1':'0');}catch{}},builder);
  await page.route('**/visualizer/builder-app.mjs',async route=>{const response=await route.fetch(),body=await response.text();await route.fulfill({response,body:body+inject});});
  await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});await page.waitForFunction(()=>window.beamQA?.canvas());
  return {context,page};
}
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving!=='true',null,{timeout:60000}).then(()=>page.waitForTimeout(400));
async function importHouse(page,name){
  const text=fs.readFileSync(new URL('./fixtures/beam-walls/'+name+'.json',import.meta.url),'utf8'),rooms=JSON.stringify(JSON.parse(text).project.architecture.floors.map(f=>f.rooms));
  await page.locator('#importFile').setInputFiles(new URL('./fixtures/beam-walls/'+name+'.json',import.meta.url).pathname);
  await page.waitForFunction(rooms=>JSON.stringify(window.beamQA.state().project.architecture.floors.map(f=>f.rooms))===rooms,rooms,{timeout:60000});await settle(page);
  assert.equal(await page.locator('#errorBanner').isVisible(),false,'the import was refused');
  if(await page.locator('#startScreen').isVisible())await page.keyboard.press('Escape');
  if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
async function pick(page,id){
  // Walls are picked in the Rooms step, on the plan.
  if(!await page.locator('#stepRail [data-category="rooms"][aria-current], #stepRail [data-category="rooms"].active').count())await page.locator('#stepRail [data-category="rooms"]').click().catch(()=>{});
  await page.locator('[data-preset="top"]').first().click().catch(()=>{});await page.waitForTimeout(400);
  if(await page.locator('.tool-palette').isVisible())await page.locator('.tool-palette [data-tool="select"]').click().catch(()=>{});
  if(await page.locator('#objectMenu').isVisible())await page.locator('#objectMenu [data-action="close-menu"]').click();
  const at=await page.evaluate(id=>{const c=window.beamQA.canvas(),o=c.getState().architecturalObjects.find(o=>o.id===id);if(!o)return null;
    for(const p of [o.center,...(o.points??[])].filter(Boolean))for(const [dx,dy] of [[0,0],[3,0],[-3,0],[0,3],[0,-3],[6,0],[0,6]]){const q=[p[0]+dx,p[1]+dy];if(c.pickAt(...q)?.id===id&&document.elementFromPoint(...q)?.id==='builderCanvas')return q;}return null;},id);
  assert.ok(at,'no place to click '+id);await page.mouse.click(...at);await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.beamQA.selection()?.id),id);
}
const price=page=>page.evaluate(()=>{const m=document.querySelector('#summaryCard')?.innerText.match(/\$[\d,]+(?:\s*[–-]\s*\$[\d,]+)?/);return m?m[0]:null;});
const take=(page,name)=>page.screenshot({path:new URL(prefix+name+'.png',output).pathname});

for(const name of houses){
  const {context,page}=await boot(),r={};report.houses[name]=r;
  try{
    await importHouse(page,name);
    const s=await page.evaluate(()=>window.beamQA.state()),q=s.quantities;
    r.price=await price(page);r.stockCount=q.clt.stockCount;r.purchasedFt2=q.clt.purchasedFt2;r.framingFt2=q.framing.partitionAreaFt2;r.beams=q.timber.beamCount;r.posts=q.timber.postCount;r.timberIn3=q.timber.volumeIn3;
    await page.locator('[data-preset="iso"]').first().click().catch(()=>{});await page.waitForTimeout(400);await take(page,name+'-3d');
    if(!base){
      const walls=s.project.architecture.floors.flatMap(f=>f.walls.filter(w=>w.open&&s.project.shell.supportLayout.assemblies.some(a=>a.id==='wallbeam-'+w.id)).map(w=>({id:w.id,level:f.level})));
      assert.ok(walls.length,'the beam wall became an open edge with its beam');
      assert.ok(!s.project.architecture.floors.some(f=>f.walls.some(w=>['beam_posts','beam_clt','mixed'].includes(w.construction))),'no beam constructions remain');
      // The wall card: "Open, beam above" is the wall's look, and it leads to the beam.
      await page.locator('[data-preset="top"]').first().click().catch(()=>{});
      if(walls[0].level!==1)await page.locator('#floorSelect').selectOption(String(walls[0].level)).catch(()=>{});
      await page.waitForTimeout(400);await pick(page,walls[0].id);
      const open=page.locator('#objectMenu [data-wall-look="open"]');assert.equal(await open.getAttribute('aria-pressed'),'true');assert.equal((await open.innerText()).trim(),'Open, beam above');
      await take(page,name+'-open-edge-card');
      await page.locator('#objectMenu [data-select="wallbeam-'+walls[0].id+'"]').click();await page.waitForTimeout(300);
      assert.equal(await page.evaluate(()=>window.beamQA.selection()?.kind),'support');
      const card=await page.locator('#objectMenu').innerText();r.beamCard=card.slice(0,300);assert.match(card,/Held up by/i);
      await take(page,name+'-beam-card');
      // The beam's own controls work: pick another post count that is offered.
      const tiles=page.locator('#objectMenu [data-beam-posts]');r.postTiles=await tiles.count();assert.ok(r.postTiles>0,'post tiles are offered');
      const before=await page.evaluate(()=>JSON.stringify(window.beamQA.state().project.shell.supportLayout));
      for(let i=0;i<r.postTiles;i++){const t=tiles.nth(i);if(await t.getAttribute('aria-pressed')==='true'||await t.isDisabled())continue;await t.click();await settle(page);break;}
      r.postsChanged=before!==await page.evaluate(()=>JSON.stringify(window.beamQA.state().project.shell.supportLayout));
      assert.equal(await page.locator('#errorBanner').isVisible(),false,'nothing refused');
    }
  }catch(e){r.error=e.message;console.log('FAIL '+name+': '+e.message);await take(page,name+'-failure').catch(()=>{});process.exitCode=1;}
  finally{await context.close();}
}
if(!base){
  // Builder view: a wall's chips offer Auto / Stud / CLT only.
  const {context,page}=await boot({builder:true}),r={};report.builderView=r;
  try{
    await importHouse(page,houses[0]);await page.locator('[data-preset="top"]').first().click().catch(()=>{});await page.waitForTimeout(300);
    const s=await page.evaluate(()=>window.beamQA.state()),wall=s.project.architecture.floors[0].walls.find(w=>w.source!=='exterior'&&!w.open&&w.roomIds.length===2);
    await pick(page,wall.id);
    r.chips=await page.locator('#objectMenu .chips button').allInnerTexts();
    assert.deepEqual(r.chips.map(t=>t.trim()),['Auto','Stud','CLT']);assert.equal(await page.locator('[data-construction="beam_posts"],[data-construction="beam_clt"],[data-construction="mixed"]').count(),0);
    await take(page,'builder-view-wall-chips');
  }catch(e){r.error=e.message;console.log('FAIL builder view: '+e.message);await take(page,'builder-view-failure').catch(()=>{});process.exitCode=1;}
  finally{await context.close();}
}
await browser.close();
fs.writeFileSync(new URL(prefix+'results.json',output),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,1));
if(report.errors.length)process.exitCode=1;
