// The estimate by part (user direction 2026-10-06): visible while designing, in every step, on the three starters; moves
// with a resize; a door or window changes Doors and windows and Cutouts; a drawn wall shows under Framed walls;
// builder view and the package carry the subtotals. Desktop Chrome at 1440x900 against the live app.
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4186/visualizer/index.html';
const shots=new URL('../../qa/agent-price2/',import.meta.url);fs.mkdirSync(shots,{recursive:true});
const errors=[],results=[];
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const builderWords=/\b(ply|psf|sku|TL[357]00S\d*|layup|span table|stock panel|saw cut|strong direction|keep-open|zone-\d+|wall-\d+|room-\d+|null|undefined|NaN|cutout_\w+|clt_panel)\b/i;
async function boot(){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});return {context,page};
}
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:30000}).then(()=>page.waitForTimeout(200));
async function starter(page,id){
 if(!await page.locator('#startScreen').isVisible()){await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();}
 await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
 if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const step=(page,name)=>page.locator('#stepRail [data-category="'+name+'"]').click().then(()=>settle(page));
const typeValue=async(page,key,text)=>{await page.locator('[data-edit="'+key+'"]').click();await page.keyboard.type(text);await page.keyboard.press('Enter');await settle(page);};
// What the breakdown shows: [{id,label,amount}], plus the total line.
const rows=async page=>{if(await page.locator('#summaryCard .summary-compact').count()){await page.locator('#summaryCard .summary-compact').click();await page.waitForTimeout(250);}return page.evaluate(()=>[...document.querySelectorAll('#summaryCard .price-breakdown .pb-row')].map(r=>({id:r.dataset.category,label:r.querySelector('.pb-label').firstChild.textContent.trim(),amount:r.querySelector('.pb-amount').textContent.trim(),sub:r.querySelector('.pb-sub')?.textContent.trim()??'',delta:r.querySelector('.stat-delta')?.textContent.trim()??''})));};
const total=page=>page.locator('#summaryCard .price-line strong').innerText();
const num=s=>Number(s.replace(/[^\d]/g,''));
const range=a=>a.match(/\$([\d,]+) to \$([\d,]+)/).slice(1).map(num);
// The card must not cover the model: it takes at most 30% of the canvas width and stays inside it.
async function geometry(page){
 return page.evaluate(()=>{const c=document.getElementById('summaryCard').getBoundingClientRect(),stage=document.getElementById('modelCanvas')?.getBoundingClientRect()??document.querySelector('canvas')?.getBoundingClientRect();return {card:[c.x,c.y,c.width,c.height].map(Math.round),stage:stage?[stage.x,stage.y,stage.width,stage.height].map(Math.round):null};});
}
async function suite(name,fn){
 if(process.env.STERLING_QA_ONLY&&!name.includes(process.env.STERLING_QA_ONLY))return;
 console.log('SUITE '+name);const {context,page}=await boot();const before=errors.length;
 try{await fn(page);assert.equal(errors.length,before,'page errors: '+errors.slice(before).join('; '));results.push({name,status:'pass'});console.log('PASS '+name);}
 catch(e){results.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await page.screenshot({path:new URL('failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase().slice(0,40)+'.png',shots).pathname}).catch(()=>{});}
 await context.close();
}
try{
 for(const id of ['cabin','family','ranch'])await suite('the breakdown is visible on load and in every step on the '+id,async page=>{
  await starter(page,id);
  let first=null;
  for(const name of ['size','floors','roof','porch','look','rooms']){
   await step(page,name);
   if(name==='rooms'){
    // Rooms opens on the plan, where the card is one line: the estimate stays on it and the breakdown opens with the card.
    const line=await page.locator('#summaryCard .summary-compact').innerText();assert.match(line,/about \$[\d,]+ to \$[\d,]+/,'the plan line carries the estimate: '+line);
    assert.equal(await page.locator('#summaryCard .price-breakdown').count(),0,'the plan keeps the card to one line');
    await page.screenshot({path:new URL(id+'-rooms-plan.png',shots).pathname});
    await page.locator('#summaryCard .summary-compact').click();await page.waitForTimeout(250);
   }
   const r=await rows(page);assert.ok(r.length>=4&&r.length<=6,name+': '+r.length+' rows');
   for(const x of r){assert.ok(/^\$[\d,]+ to \$[\d,]+$|^not priced$/.test(x.amount),name+': '+x.label+' reads '+x.amount);}
   assert.ok(r.find(x=>x.id==='panels')&&r.find(x=>x.id==='framed')||id!=='cabin','panels are priced');
   const cut=r.find(x=>x.id==='cutouts');assert.ok(cut&&cut.amount==='not priced'&&/cutouts?, \d+ ft² removed/.test(cut.sub)&&/ask Sterling/.test(cut.sub),name+': Cutouts says how many and "not priced": '+JSON.stringify(cut));
   const text=await page.locator('#summaryCard').innerText();assert.equal(text.match(builderWords),null,name+': builder words: '+text.match(builderWords)?.[0]);
   assert.match(text,/approximate, materials only/);assert.ok(await page.locator('#summaryCard .price-note>summary').isVisible(),'the "How we estimated this" note is still there');
   const g=await geometry(page);
   if(g.stage){assert.ok(g.card[2]/g.stage[2]<=.3,name+': the card is '+g.card[2]+' of '+g.stage[2]+' px');}
   assert.ok(g.card[0]+g.card[2]<=1440&&g.card[1]+g.card[3]<=900,name+': the card fits the window '+g.card);
   const sum=r.filter(x=>x.amount!=='not priced').reduce((n,x)=>n+range(x.amount)[0],0),[tl]=range(await total(page));
   assert.ok(sum>=tl*.97,name+': rows are rounded outward and add to about the total ('+sum+' vs '+tl+')');
   first??=r;
   if(name==='size'||name==='rooms')await page.screenshot({path:new URL(id+'-'+name+'.png',shots).pathname});
  }
 });
 await suite('resizing moves the breakdown; a door or a window changes Doors and windows and Cutouts',async page=>{
  await starter(page,'cabin');await step(page,'size');
  const base=await rows(page),t0=num(await total(page));
  await typeValue(page,'length',"30'");
  const wide=await rows(page);assert.ok(num(await total(page))>t0,'a longer house costs more');
  const panels=(a,b)=>range(b.find(x=>x.id==='panels').amount)[0]-range(a.find(x=>x.id==='panels').amount)[0];
  assert.ok(panels(base,wide)>0,'CLT panels moved with the size');
  await page.screenshot({path:new URL('cabin-resized.png',shots).pathname});
  // Add a window in Rooms (the tool stays picked); the plan shows the house.
  await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  const b0=await rows(page),cuts0=Number(b0.find(x=>x.id==='cutouts').sub.match(/(\d+) cutouts?/)[1]);
  const box=await page.evaluate(()=>{const els=[...document.querySelectorAll('svg polyline[stroke="#826941"]')];const r=els.map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  await page.locator('#toolDock [data-tool="window"]').click();await page.waitForTimeout(300);
  await page.mouse.move(box.x0+(box.x1-box.x0)*.62,box.y1);await page.waitForTimeout(150);await page.mouse.click(box.x0+(box.x1-box.x0)*.62,box.y1);await settle(page);
  await page.keyboard.press('Escape');
  const b1=await rows(page),cuts1=Number(b1.find(x=>x.id==='cutouts').sub.match(/(\d+) cutouts?/)[1]);
  assert.equal(cuts1,cuts0+1,'one more cutout: '+cuts0+' to '+cuts1);
  assert.ok(range(b1.find(x=>x.id==='openings').amount)[0]>range(b0.find(x=>x.id==='openings').amount)[0],'Doors and windows costs more');
  await page.screenshot({path:new URL('cabin-window-added.png',shots).pathname});
 });
 await suite('while a size slider is dragged each row shows its own change, then it settles to none',async page=>{
  await starter(page,'cabin');await step(page,'size');
  const input=page.locator('.slider[data-key="length"] input[type=range]'),box=await input.boundingBox();
  const frac=await input.evaluate(el=>(el.value-el.min)/(el.max-el.min)),x0=box.x+10+(box.width-20)*frac,y=box.y+box.height/2;
  await page.mouse.move(x0,y);await page.mouse.down();await page.mouse.move(x0+70,y,{steps:10});await page.waitForTimeout(900);
  const dragging=await rows(page);
  await page.screenshot({path:new URL('cabin-dragging.png',shots).pathname});
  const moved=dragging.filter(r=>r.delta);
  assert.ok(moved.some(r=>r.id==='panels'&&/^\+\$[\d,]+$/.test(r.delta)),'CLT panels shows its own change while dragging: '+JSON.stringify(dragging.map(r=>r.id+':'+r.delta)));
  assert.ok(await page.locator('#summaryCard .price-line .stat-delta').count(),'and so does the total');
  await page.mouse.up();await settle(page);
  const rest=await rows(page);assert.ok(rest.every(r=>!r.delta),'no change shown once it settles');
 });
 await suite('a selected door, stud wall and stair each show one quiet price line',async page=>{
  const line=()=>page.locator('#objectMenu .object-price').innerText();
  await starter(page,'cabin');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  await page.locator('#houseBody .item-list button[data-kind="room"]',{hasText:'Living'}).click();await page.waitForTimeout(300);
  const living=await page.locator('svg polygon[stroke="#e1743f"]').first().boundingBox();await page.keyboard.press('Escape');await page.waitForTimeout(200);
  await page.mouse.click(living.x+2,living.y+living.height/2);await page.waitForTimeout(300);
  assert.match(await page.locator('#objectMenu').innerText(),/^Door/);assert.match(await line(),/^about \$\d+ to \$\d+ approximate, materials only$/,'the door');
  await page.screenshot({path:new URL('card-door-price.png',shots).pathname});
  await starter(page,'blank');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  const b=await page.evaluate(()=>{const els=[...document.querySelectorAll('svg polyline[stroke="#826941"]')];const r=els.map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  const x=b.x0+(b.x1-b.x0)*.4;
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(x,b.y1-2);await page.mouse.down();await page.mouse.move(x,(b.y0+b.y1)/2,{steps:6});await page.mouse.move(x,b.y0+2,{steps:6});await page.mouse.up();await settle(page);
  await page.keyboard.press('Escape');await page.locator('[data-tool="select"]').click();await page.mouse.click(x,(b.y0+b.y1)/2);await page.waitForTimeout(300);
  assert.match(await line(),/^about \$\d+ to \$\d+ approximate, materials only$/,'the stud wall');
  await page.screenshot({path:new URL('card-wall-price.png',shots).pathname});
  await starter(page,'family');await step(page,'floors');await page.locator('[data-show-stair]').click();await page.locator('[data-view="floor"]').click();await page.waitForTimeout(400);
  assert.equal(await line(),'Not priced: ask Sterling','the stair has no sourced price');
 });
 await suite('a drawn wall shows under Framed walls in builder view and the package',async page=>{
  await starter(page,'blank');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  const none=await rows(page);assert.ok(!none.find(x=>x.id==='framed'),'no framed walls yet: '+JSON.stringify(none.map(x=>x.id)));
  const b=await page.evaluate(()=>{const els=[...document.querySelectorAll('svg polyline[stroke="#826941"]')];const r=els.map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  const x=b.x0+(b.x1-b.x0)*.4;
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(x,b.y1-2);await page.mouse.down();await page.mouse.move(x,(b.y0+b.y1)/2,{steps:6});await page.mouse.move(x,b.y0+2,{steps:6});await page.mouse.up();await settle(page);
  await page.keyboard.press('Escape');
  const after=await rows(page),framed=after.find(x=>x.id==='framed');
  assert.ok(framed&&/^\$[\d,]+ to \$[\d,]+$/.test(framed.amount),'a drawn wall adds Framed walls: '+JSON.stringify(after.map(x=>x.id)));
  await page.screenshot({path:new URL('blank-wall-drawn.png',shots).pathname});
  // Builder view: subtotals first, the framed wall components beneath it, then the line by line table.
  await page.locator('#fileMenu').click();await page.locator('[data-action="toggle-builder"]').click();await page.keyboard.press('Escape');
  await step(page,'build');await page.locator('[data-build-tab="parts"]').click();await page.waitForTimeout(300);
  const builder=await page.locator('.price-builder').innerText();
  assert.ok(builder.indexOf('BY PART')>=0||builder.indexOf('By part')>=0,'builder view has By part');
  assert.match(builder,/Framed walls[\s\S]*Stud wall framing[\s\S]*1\/2 inch drywall/,'components under Framed walls');
  assert.match(builder,/(?:Line by line|LINE BY LINE)[\s\S]*Stud wall framing/,'the line table is still there');
  await page.locator('.price-builder').scrollIntoViewIfNeeded();await page.screenshot({path:new URL('builder-parts.png',shots).pathname});
  await page.locator('#getDesign').click();await page.locator('#designPackage').waitFor();
  const pkg=await page.locator('#designPackage').innerText();assert.match(pkg,/By part[\s\S]*Framed walls[\s\S]*Stud wall framing[\s\S]*Line by line/,'the package carries the subtotals above the line table');
  await page.locator('#designPackage .price-by-part').scrollIntoViewIfNeeded();await page.screenshot({path:new URL('package-by-part.png',shots).pathname});
 });
}finally{
 await browser.close();
 const failed=results.filter(r=>r.status!=='pass').length;console.log(JSON.stringify({passed:results.length-failed,failed,pageErrors:errors.length}));
 if(failed||errors.length)process.exitCode=1;
}
