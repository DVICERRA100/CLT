// Homeowner journeys from UX-AUDIT-2026-10-03.md §7, run in desktop Chrome against the live app.
// Every journey starts from a starter house and uses only the controls a homeowner sees.
// Pass criteria: no page errors, no refused change, no engine text, no builder vocabulary on the
// design screen, readable text, and a design package that carries the parts and engineer checklist.
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173';
const output=new URL('./journeys/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const report={phase:'homeowner journeys',created:new Date().toISOString(),url,checks:[],errors:[]};
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
// Words that belong to the builder view and the design package, never the homeowner's design screen.
const builderWords=/\b(ply|psf|sku|TL[357]00S\d*|layup|span table|stock panel|saw cut|strong direction|keep-open|zone-\d+|wall-\d+|room-\d+|null|undefined|NaN)\b/i;
const homeSurfaces=['#stepRail','#houseBody','#summaryCard','#objectMenu','#toast','#errorBanner','#viewBar','#modeBar','#noticePill','#toolDock'];

async function boot(){
 const context=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});
 return {context,page};
}
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:30000}).then(()=>page.waitForTimeout(150));
async function starter(page,id){
 if(!await page.locator('#startScreen').isVisible()){await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();}
 await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
 // The first-run "moving around" card is shown once; dismiss it like a person would.
 if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const step=(page,name)=>page.locator('#stepRail [data-category="'+name+'"]').click();
async function tile(page,spec){await page.locator('[data-set="'+spec+'"]').click();await settle(page);}
async function typeValue(page,key,text){await page.locator('[data-edit="'+key+'"]').click();await page.keyboard.type(text);await page.keyboard.press('Enter');await settle(page);}
// After any homeowner change: nothing refused, no engine text, no builder words.
async function clean(page,label){
 const state=await page.evaluate(({surfaces})=>({error:document.getElementById('errorBanner').hidden?null:document.getElementById('errorText').textContent,
  text:surfaces.map(s=>[...document.querySelectorAll(s)].filter(e=>!e.hidden&&e.offsetParent!==null).map(e=>e.innerText).join(' ')).join(' | '),asking:document.getElementById('summaryCard').classList.contains('asking')}),{surfaces:homeSurfaces});
 assert.equal(state.error,null,label+': a change was refused: '+state.error);
 const word=state.text.match(builderWords);assert.equal(word,null,label+': builder vocabulary on the design screen: '+word?.[0]);
 return state;
}
async function suite(name,fn){
 if(process.env.STERLING_QA_ONLY&&!name.includes(process.env.STERLING_QA_ONLY))return;
 console.log('SUITE '+name);const {context,page}=await boot();const before=report.errors.length;
 try{await fn(page);assert.equal(report.errors.length,before,'page errors: '+report.errors.slice(before).join('; '));report.checks.push({name,status:'pass'});console.log('PASS '+name);}
 catch(e){report.checks.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await page.screenshot({path:new URL('failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()+'.png',output).pathname}).catch(()=>{});}
 finally{await context.close();}
}

try{
 await suite('first visit opens the starter screen and every starter opens as a complete house',async page=>{
  assert.ok(await page.locator('#startScreen').isVisible(),'start screen on first visit');
  for(const id of ['cabin','adu','family','ranch','carriage','blank']){
   await starter(page,id);const s=await clean(page,id);
   assert.equal(s.asking,false,id+' opens buildable');
   assert.match(await page.locator('#summaryCard').innerText(),/ft²/,id+' shows floor area');
  }
  await page.screenshot({path:new URL('starter-blank.png',output).pathname});
 });

 await suite('porches, shapes and resizes never refuse a house with rooms',async page=>{
  await starter(page,'cabin');
  for(const spec of ['porch-back:full','porch-back:part','porch-front:part','porch-front:none','porch-front:full','porch-back:none']){await step(page,'porch');await tile(page,spec);await clean(page,spec);}
  for(const shape of ['l','stepped','rectangle']){await step(page,'size');await page.locator('[data-shape="'+shape+'"]').click();await settle(page);await clean(page,'shape '+shape);}
  await step(page,'size');
  for(const [key,value] of [['length',"34'"],['length',"17'"],['width',"21'"],['width',"11'"],['length',"24'"],['width',"16'"]]){await typeValue(page,key,value);await clean(page,key+' '+value);}
  assert.ok(await page.locator('#houseBody .area-readout').isVisible());
  await step(page,'rooms');const names=(await page.locator('#houseBody .item-list button').allInnerTexts()).map(t=>t.split('\n')[0].trim()).sort();
  assert.deepEqual(names,['Bath','Bedroom','Living'],'all three rooms survive, still the rooms the starter named: '+names.join(', '));
 });

 await suite('every slider at its minimum and maximum applies without getting stuck',async page=>{
  await starter(page,'family');
  for(const [name,keys] of [['size',['length','width']],['floors',['height0','height1']],['roof',['pitch','eaveOverhang','rakeOverhang']],['porch',['recessDepth-front']]]){
   await step(page,name);
   for(const key of keys)for(const press of ['End','Home']){
    const range=page.locator('[data-slider="'+key+'"]');await range.focus();await page.keyboard.press(press);await page.locator('body').click({position:{x:5,y:5}});await settle(page);
    const s=await clean(page,key+' '+press);assert.equal(await page.locator('#summaryCard').innerText().then(t=>/Previewing/.test(t)),false,key+' not stuck previewing');
    if(s.asking)await page.locator('#summaryCard [data-action="toast-undo"]').click().then(()=>settle(page));
   }
  }
 });

 await suite('size sliders round down to fewer panels or up to fully used panels, in one click and one Undo',async page=>{
  // The blank starter has 9′ ceilings, a few inches past a wall-panel cliff (see builder-guidance.test.mjs).
  await starter(page,'blank');await step(page,'floors');
  const row=page.locator('.slider[data-key="height0"] .slider-round'),down=row.locator('.round-down');
  await down.waitFor({state:'visible',timeout:60000});
  const text=await down.innerText();assert.match(text,/↓[\s\S]*\d+′[\s\S]*\d+ fewer panels?/,'round down says the size and what it saves: '+text);
  assert.ok(await row.locator('.round-up, .round-full').count(),'round up (or fully used) sits beside it');
  const panels=async()=>Number((await page.locator('.panels-stat').innerText()).match(/\d+/)[0]);
  const before=await panels(),saved=Number(text.match(/(\d+) fewer/)[1]),height=await page.locator('.slider[data-key="height0"] .slider-value').innerText();
  await down.click();await settle(page);await clean(page,'rounded down');
  assert.equal(await panels(),before-saved,'the house needs exactly the panels the button promised');
  assert.notEqual(await page.locator('.slider[data-key="height0"] .slider-value').innerText(),height);
  await row.locator('.round-full, .round-up').first().waitFor({state:'visible',timeout:60000});
  await page.screenshot({path:new URL('slider-guidance.png',output).pathname});
  await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');await settle(page);
  assert.equal(await page.locator('.slider[data-key="height0"] .slider-value').innerText(),height,'one Undo restores the ceiling');
  assert.equal(await panels(),before,'one Undo restores the panel count');
  // A large two-storey house: every slider row reads in words, and nothing smaller is called unbuildable.
  await step(page,'size');await page.locator('.slider[data-key="length"] .round-down, .slider[data-key="length"] .round-up, .slider[data-key="length"] .round-full').first().waitFor({state:'visible',timeout:60000});
  assert.equal(await page.locator('.slider .limit').count(),0);
 });
 await suite('every roof, porch and floor count ends in a house or a house-terms question',async page=>{
  await starter(page,'carriage');
  for(const floors of [1,2,3,4]){
   await step(page,'floors');await tile(page,'stories:'+floors);await clean(page,'floors '+floors);
   for(const roof of ['gable','hip','shed','flat']){
    await step(page,'roof');await tile(page,'roof:'+roof);const s=await clean(page,floors+' floors '+roof);
    if(s.asking){const card=await page.locator('#summaryCard').innerText();assert.match(card,/needs a change|different approach|taller than Sterling makes/,'question in house terms');
     assert.match(card,/Undo my last change/,'the question always offers Undo');}
   }
   await step(page,'porch');await tile(page,'porch-back:full');await clean(page,floors+' back porch');await tile(page,'porch-back:none');
  }
 });

 await suite('rooms come from walls: draw walls, then label the space; walls offer only house choices',async page=>{
  await starter(page,'blank');await step(page,'rooms');
  assert.equal(await page.locator('[data-add-room]').count(),0,'rooms are not placed by type');
  await page.locator('.draw-tools [data-tool="room"]').click();
  const box=await page.locator('#builderCanvas').boundingBox();
  await page.mouse.move(box.x+box.width*.40,box.y+box.height*.42);await page.mouse.down();await page.mouse.move(box.x+box.width*.52,box.y+box.height*.60,{steps:8});await page.mouse.up();await settle(page);
  await clean(page,'draw a box of walls');
  const menu=page.locator('#objectMenu');await menu.waitFor({state:'visible'});
  assert.match(await menu.innerText(),/Pick a type|Room/,'the new space is an unlabelled room');
  await menu.locator('[data-action="room-type"]').click();await menu.locator('[data-room-use="bedroom"]').click();await settle(page);
  assert.match(await menu.innerText(),/Bedroom/,'the label is picked after the walls exist');
  assert.equal(await menu.locator('[data-construction]').count(),0,'no construction choices for homeowners');
  await page.keyboard.press('Escape');assert.equal(await menu.isVisible(),false,'Escape closes the menu');
 });

 await suite('a room labelled Garage offers a garage door in one click, on its outside wall',async page=>{
  await starter(page,'blank');await step(page,'rooms');
  await page.locator('.item-list [data-kind="room"]').first().click();
  const menu=page.locator('#objectMenu');await menu.locator('[data-action="room-type"]').click();await menu.locator('[data-room-use="garage"]').click();await settle(page);
  // The saved draft is the record of what the house has; the summary card is compact on the plan.
  const doors=()=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const find=o=>o?.shell&&o?.architecture?o:typeof o==='object'&&o?Object.values(o).map(find).find(Boolean):typeof o==='string'&&o.startsWith('{')?find(JSON.parse(o)):null;return find(raw).architecture.floors[0].openings?.filter(o=>o.kind==='garage_door').length??0;});
  const before=await doors();
  await menu.locator('[data-action="add-garage-door"]').click();await settle(page);await clean(page,'garage door');
  assert.equal(await doors(),before+1,'a garage door was added');
  assert.equal(await menu.locator('[data-action="add-garage-door"]').count(),0,'it is offered once');
  assert.ok(await page.locator('#toolDock [data-tool="garage_door"]').isVisible(),'the Garage tool is in the dock');
 });

 await suite('homeowner text is at least 12px and 4.5:1',async page=>{
  await starter(page,'family');
  for(const name of ['size','floors','roof','porch','rooms']){
   await step(page,name);
   const bad=await page.evaluate(()=>{const lum=c=>{const m=c.match(/[\d.]+/g).map(Number);const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2]);};
    const bg=el=>{while(el){const b=getComputedStyle(el).backgroundColor;if(b&&!/rgba\(0, 0, 0, 0\)|transparent/.test(b)&&!/, 0\)$/.test(b))return b;el=el.parentElement;}return 'rgb(255,255,255)';};
    const out=[];for(const root of document.querySelectorAll('#stepRail,#houseBody,#summaryCard,.project-bar')){const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const t=n.textContent.trim();if(!t)continue;const el=n.parentElement;if(el.offsetParent===null)continue;const cs=getComputedStyle(el),size=parseFloat(cs.fontSize),a=lum(cs.color),b=lum(bg(el)),cr=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(size<12||cr<4.5)out.push(t.slice(0,30)+' '+size+'px '+cr.toFixed(2));}}return out;});
   assert.deepEqual(bad,[],name+': small or faint text');
  }
 });

 await suite('the design package carries the plan, parts and engineer checklist',async page=>{
  await starter(page,'family');await page.locator('#getDesign').click();await page.locator('#designPackage').waitFor();
  const text=await page.locator('#designPackage').innerText();
  for(const part of ['Floor plans','Rooms','Parts','What still needs engineering','Print or save as PDF'])assert.ok(text.includes(part),'package has '+part);
  assert.ok(await page.locator('#designPackage svg').count()>=2,'a plan for each floor');
  await page.screenshot({path:new URL('design-package.png',output).pathname,fullPage:false});
  await page.keyboard.press('Escape');assert.equal(await page.locator('#designPackage').isVisible(),false);
 });

 await suite('camera follows Fusion 360: middle pans, Shift+middle orbits, wheel zooms, double middle fits, left-drag does not move the view',async page=>{
  await starter(page,'cabin');
  const box=await page.locator('#builderCanvas').boundingBox(),cx=box.x+box.width*.35,cy=box.y+box.height*.8;
  const image=async()=>page.locator('#builderCanvas').screenshot();
  const same=(a,b)=>Buffer.compare(a,b)===0;
  const drag=async(button,modifiers=[])=>{for(const m of modifiers)await page.keyboard.down(m);await page.mouse.move(cx,cy);await page.mouse.down({button});await page.mouse.move(cx+120,cy-60,{steps:10});await page.mouse.up({button});for(const m of modifiers)await page.keyboard.up(m);await page.waitForTimeout(250);};
  let before=await image();await drag('left');assert.ok(same(before,await image()),'left-drag on empty space leaves the camera alone');
  before=await image();await drag('middle');const panned=await image();assert.ok(!same(before,panned),'middle-drag pans');
  await drag('middle',['Shift']);const orbited=await image();assert.ok(!same(panned,orbited),'Shift + middle-drag orbits');
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await page.mouse.wheel(0,-300);await page.waitForTimeout(250);const zoomed=await image();assert.ok(!same(orbited,zoomed),'wheel zooms');
  await page.mouse.click(box.x+box.width*.5,box.y+box.height*.5,{button:'middle',clickCount:1});await page.waitForTimeout(80);await page.mouse.click(box.x+box.width*.5,box.y+box.height*.5,{button:'middle',clickCount:2});await page.waitForTimeout(300);
  assert.ok(!same(zoomed,await image()),'double middle-click fits');
  await page.locator('#builderCanvas').focus();await page.keyboard.press('o');before=await image();await drag('left');assert.ok(!same(before,await image()),'with the Orbit tool (O), left-drag orbits');
 });

 await suite('builder view shows every choice and every override can be undone in one click',async page=>{
  await starter(page,'cabin');await page.locator('#fileMenu').click();await page.locator('[data-action="toggle-builder"]').click();await page.keyboard.press('Escape');
  await step(page,'build');assert.ok(await page.locator('#buildBody').isVisible(),'the Build step');
  assert.equal(await page.locator('#inspector').isVisible(),false,'no right-hand column: the model keeps its width');
  await page.locator('[data-build-tab="overrides"]').click();
  await page.locator('.override-row button.name').first().click();await page.locator('#objectMenu [data-construction="clt"]').click();await settle(page);
  assert.equal(await page.locator('.override-row .state.locked').count(),1,'the lock is listed');
  await page.keyboard.press('Escape');await step(page,'rooms');assert.ok(await page.locator('[data-lock]').count()>=1,'a lock badge is on the plan');
  await step(page,'build');await page.locator('[data-action="reset-locks"]').click();await settle(page);
  assert.equal(await page.locator('.override-row .state.locked').count(),0,'Reset all returns to Auto');
  await page.screenshot({path:new URL('builder-view.png',output).pathname});
 });
 await suite('stairs come with a second floor, can be turned, reversed, widened, reshaped and dragged, and reach the package',async page=>{
  await starter(page,'cabin');await step(page,'floors');await tile(page,'stories:2');await clean(page,'add a floor');
  assert.match(await page.locator('#toast').innerText(),/Added a stair/,'adding a floor adds a stair and says so');
  assert.match(await page.locator('#houseBody').innerText(),/Floor 1 to 2\s*\d+ steps/,'the Floors step lists the stair');
  await starter(page,'family');await step(page,'floors');await page.locator('[data-show-stair]').click();await page.locator('[data-view="floor"]').click();await page.waitForTimeout(400);
  assert.match(await page.locator('#objectMenu').innerText(),/\d+ steps · 7½″ rise · 10½″ tread/,'the stair menu reads in house terms');
  for(const b of ['turn','flip','width:42']){await page.locator('#objectMenu [data-stair="'+b+'"]').click();await settle(page);await clean(page,'stair '+b);}
  // A stair can turn a quarter turn at a landing, and the landing moves a step at a time.
  await page.locator('#objectMenu [data-stair="shape:left"]').click();await settle(page);await clean(page,'stair turns left');
  assert.equal(await page.locator('#objectMenu [data-stair="shape:left"]').getAttribute('aria-pressed'),'true','the stair now turns left');
  const landing=async()=>Number(/Step (\d+) of/.exec(await page.locator('#objectMenu .stair-landing').innerText())[1]),before=await landing();
  await page.locator('#objectMenu [data-stair^="landing:"]').last().click();await settle(page);await clean(page,'landing higher');
  assert.equal(await landing(),before+1,'the landing moved up a step');
  await page.locator('#objectMenu [data-stair="shape:straight"]').click();await settle(page);await clean(page,'straight again');
  assert.equal(await page.locator('#objectMenu .stair-landing').count(),0,'a straight stair has no landing to move');
  await page.locator('#objectMenu [data-stair="shape:left"]').click();await settle(page);await clean(page,'turns left again');
  const box=await page.locator('svg polygon[stroke="#e1743f"]').first().boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2-60,box.y+box.height/2-30,{steps:8});await page.mouse.up();await settle(page);await clean(page,'stair drag');
  await page.screenshot({path:new URL('stairs-plan.png',output).pathname});
  await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(300);assert.match(await page.locator('#canvasStage').innerText(),/Down/,'the stairwell shows upstairs');
  await page.locator('#getDesign').click();await page.locator('#designPackage').waitFor();
  assert.match(await page.locator('#designPackage').innerText(),/Stairs\s+Floors\s+Risers[\s\S]*1 → 2\s+15/,'the package lists the stair');
  {const t=await page.locator('#designPackage').innerText();assert.match(t,/turns left/i,'the package says the stair turns: '+t.slice(t.indexOf('Stairs'),t.indexOf('Stairs')+300));}
 });
 await suite('walls make rooms: a wall across the floor splits it, an open edge keeps two rooms, and a door drags along its wall',async page=>{
  // The house outline on screen, from the outside walls drawn on the plan.
  const house=()=>page.evaluate(()=>{const els=[...document.querySelectorAll('svg polyline[stroke="#826941"]')];const r=els.map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  const list=()=>page.locator('#houseBody .item-list button[data-kind="room"]').count();
  await starter(page,'blank');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  assert.equal(await list(),1,'an empty floor is one open space');
  let b=await house();const x=b.x0+(b.x1-b.x0)*.4;
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(x,b.y1-2);await page.mouse.down();await page.mouse.move(x,(b.y0+b.y1)/2,{steps:6});await page.mouse.move(x,b.y0+2,{steps:6});await page.mouse.up();await settle(page);await clean(page,'draw a wall');
  assert.equal(await list(),2,'a wall across the floor makes two rooms');
  await page.keyboard.press('Escape');await page.locator('[data-tool="select"]').click();
  await page.mouse.click(x,(b.y0+b.y1)/2);await page.waitForTimeout(300);
  for(const look of ['painted','wood','open'])assert.ok(await page.locator('#objectMenu [data-wall-look="'+look+'"]').isVisible(),'the wall menu offers the '+look+' look');
  assert.equal(await page.locator('#objectMenu [data-wall-look="painted"]').getAttribute('aria-pressed'),'true','a new inside wall is painted');
  await page.locator('#objectMenu [data-wall-look="open"]').click();await settle(page);await clean(page,'open edge');
  assert.equal(await list(),2,'an open edge still divides two rooms');
  await page.screenshot({path:new URL('rooms-open-edge.png',output).pathname});
  // Doors drag along their wall.
  await starter(page,'cabin');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  // The cabin's front door is halfway along the living room's front wall: find that wall from the room's outline.
  await page.locator('#houseBody .item-list button[data-kind="room"]',{hasText:'Living'}).click();await page.waitForTimeout(300);
  const living=await page.locator('svg polygon[stroke="#e1743f"]').first().boundingBox();await page.keyboard.press('Escape');await page.waitForTimeout(200);
  const door=[living.x+2,living.y+living.height/2];
  await page.mouse.click(...door);await page.waitForTimeout(300);
  assert.match(await page.locator('#objectMenu').innerText(),/^Door/,'clicking the door selects it');
  const position=()=>page.locator('#objectMenu [data-opening-position]').inputValue();
  const before=Number(await position());
  await page.mouse.move(...door);await page.mouse.down();await page.mouse.move(door[0],door[1]-60,{steps:10});await page.mouse.up();await settle(page);await clean(page,'door drag');
  // The door stays selected after the drag, so its menu shows the new position.
  assert.ok(Math.abs(Number(await position())-before)>12,'the door moved along its wall ('+before+' → '+await position()+')');
 });
 await suite('beams read as beams on the plan, and the stair beam becomes the stair\'s wall in one click and back',async page=>{
  await starter(page,'family');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(600);
  const beams=()=>page.evaluate(()=>[...document.querySelectorAll('polyline[stroke="#5d4a8a"][stroke-dasharray]')].map(e=>{const s=e.ownerSVGElement.getBoundingClientRect();return e.getAttribute('points').split(' ').map(p=>p.split(',').map(Number)).map(p=>[p[0]+s.left,p[1]+s.top]);}));
  const before=await beams();assert.ok(before.length>=2,'beams are drawn dashed on the plan');
  // The stairwell beam is the one inside the house: pick it by its dashed line.
  // A point a quarter of the way along each beam's centre line (its two dashed edges come in pairs).
  let picked=false;for(let i=0;i<before.length;i+=2){const [e,f]=[before[i],before[i+1]],at=k=>(e[0][k]+f[0][k])/2*.75+(e[1][k]+f[1][k])/2*.25;
    await page.mouse.click(at(0),at(1));await page.waitForTimeout(300);if(/Stair opening beam/.test(await page.locator('#objectMenu').innerText().catch(()=>''))){picked=true;break;}await page.keyboard.press('Escape');}
  assert.ok(picked,'the stair beam is picked from its dashed line');
  assert.match(await page.locator('#objectMenu').innerText(),/Held up by\s*Beam\s*Wall/,'the beam card offers a wall instead');
  await page.locator('#objectMenu [data-action="beam-to-wall"]').click();await settle(page);await clean(page,'beam to wall');
  assert.equal((await beams()).length,before.length-2,'the beam gives way to the wall');
  assert.equal(await page.locator('text=That change needs a different approach').isVisible(),false,'the house still builds');
  await page.screenshot({path:new URL('beam-to-wall.png',output).pathname});
  await page.keyboard.press('Meta+z');await settle(page);assert.equal((await beams()).length,before.length,'one Undo brings the beam back');
 });
 await suite('in Rooms the supports wait: edits leave them alone, a drawn beam is the owner\'s, and Plan supports fills in around it',async page=>{
  await starter(page,'family');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(600);
  const supports=()=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc).shell.supportLayout.assemblies.map(a=>a.id).sort().join(' ');});
  assert.ok(await page.locator('#panelsAbove').isChecked(),'the panels overhead show on the plan');
  const before=await supports();
  // A wall drawn across the living room: the app's supports are not touched until asked.
  const b=await page.locator('#canvasStage').boundingBox();
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(b.x+b.width*.42,b.y+b.height*.62);await page.mouse.down();await page.mouse.move(b.x+b.width*.5,b.y+b.height*.62,{steps:6});await page.mouse.up();await settle(page);
  assert.equal(await supports(),before,'a Rooms edit leaves the supports as they were');
  assert.match(await page.locator('.supports-hold').innerText(),/Waiting for you/,'the Rooms step says the supports are waiting');
  await page.keyboard.press('Escape');
  // Draw a beam: it is the owner's, and its card opens.
  await page.locator('#toolDock [data-tool="beam"]').click();await page.mouse.move(b.x+b.width*.3,b.y+b.height*.2);await page.mouse.down();await page.mouse.move(b.x+b.width*.3,b.y+b.height*.5,{steps:6});await page.mouse.move(b.x+b.width*.3,b.y+b.height*.8,{steps:6});await page.mouse.up();await settle(page);await clean(page,'draw a beam');
  assert.match(await page.locator('#toast').innerText(),/Added a beam[\s\S]*(holds up the floor above|turns the floor panels|stops at)/,'the beam is added, and what it does is said in words');
  assert.match(await page.locator('#objectMenu').innerText(),/Beam[\s\S]*Posts/,'its card opens');
  assert.match(await supports(),/support-\d+/,'it is the owner\'s');
  await page.keyboard.press('Escape');
  await page.locator('[data-action="plan-supports"]').click();await settle(page);await page.waitForTimeout(400);
  assert.match(await page.locator('.supports-hold').innerText(),/Planned for this layout/,'Plan supports brings them up to date');
  assert.match(await supports(),/support-\d+/,'the owner\'s beam stays');
  await page.screenshot({path:new URL('rooms-supports.png',output).pathname});
 });
 await suite('a beam drawn across the panels holds up the floor at once; one that can’t says why, and nothing of the app’s is lost',async page=>{
  await starter(page,'family');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(600);
  const supports=()=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc).shell.supportLayout.assemblies.map(a=>a.id).sort().join(' ');});
  // House inches to screen, from the outside walls drawn on the plan (x 72″–432″ behind the 6′ porch, y 0″–288″).
  const h=await page.evaluate(()=>{const r=[...document.querySelectorAll('svg polyline[stroke="#826941"]')].map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  const at=(x,y)=>[h.x0+(x-72)*(h.x1-h.x0)/360,h.y0+y*(h.y1-h.y0)/288];
  const drag=async(from,to)=>{await page.mouse.move(...at(...from));await page.mouse.down();await page.mouse.move(...at(...to),{steps:8});await page.mouse.up();await settle(page);};
  await page.locator('#toolDock [data-tool="beam"]').click();
  assert.ok(await page.locator('svg .panel-direction').count()>4,'arrows show which way the panels above run while drawing a beam');
  // A short stroke across the arrows in the living room: the beam runs wall to wall and holds the floor up.
  await drag([140,150],[140,190]);await clean(page,'beam across');
  assert.match(await page.locator('#toast').innerText(),/Added a beam across the floor; it holds up the floor above/);
  assert.match(await page.locator('#objectMenu').innerText(),/^Beam[\s\S]*Holds up the floor above/,'its card says so first');
  assert.match(await supports(),/auto-stair-/,'the app’s stair beam is untouched');
  await page.keyboard.press('Escape');
  // A stroke along the panels into the stairwell: it stops short of the stair, and says why both in the receipt and the card.
  await page.locator('#toolDock [data-tool="beam"]').click();await drag([160,150],[195,150]);await clean(page,'beam into the stairwell');
  assert.match(await page.locator('#toast').innerText(),/stops at the stairwell, so the floor can’t rest on it/);
  assert.match(await page.locator('#objectMenu').innerText(),/Not holding anything up yet\.[\s\S]*stairwell/);
  assert.match(await supports(),/auto-stair-/,'the app’s stair beam is still untouched');
  await page.keyboard.press('Escape');
  await page.locator('[data-action="plan-supports"]').first().click();await settle(page);await page.waitForTimeout(400);
  assert.match(await page.locator('.supports-hold').innerText(),/Planned for this layout/);
  assert.equal(await page.locator('#summaryCard .question').count(),0,'the house still builds');
  await page.screenshot({path:new URL('beam-across.png',output).pathname});
 });
 await suite('an L-shape and back to a box restores the house, porch walls and panels included, and lost windows are named',async page=>{
  await starter(page,'family');await step(page,'size');
  const panels=async()=>Number((await page.locator('.panels-stat').innerText()).match(/\d+/)[0]);
  const footprint=()=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc).shell.footprint;});
  const before=await panels();
  await page.locator('[data-shape="l"]').click();await settle(page);await clean(page,'L-shape');
  assert.ok(await footprint(),'an L is a drawn outline');
  assert.match(await page.locator('#toast').innerText(),/(window|door)s? on a wall that was taken away (was|were) removed|got smaller/,'the change is named');
  await page.locator('[data-shape="rectangle"]').click();await settle(page);await clean(page,'back to a box');
  assert.equal(await footprint(),null,'a box is the plain plan again');
  assert.equal(await panels(),before,'the same panels as before the L, porch side walls included');
 });
 await suite('a porch can become rooms with a balcony above: the ground floor keeps its end, floor 2 steps back, and it builds',async page=>{
  await starter(page,'family');await step(page,'porch');
  await page.locator('[data-set="below-front:enclosed"]').click();await settle(page);await clean(page,'balcony over rooms');
  assert.equal(await page.locator('[data-set="sky-front:open"]').getAttribute('aria-pressed'),'true','a balcony over rooms starts open to the sky');
  await page.locator('[data-set="sky-front:roofed"]').click();await settle(page);await clean(page,'balcony under the roof');
  const p=await page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell&&o?.architecture?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc);});
  assert.equal(p.shell.recess.front.startFloor,2,'the setback starts on floor 2');
  const minX=f=>Math.min(...p.architecture.floors[f].rooms.flatMap(r=>r.polygon.map(q=>q[0])));
  assert.equal(minX(0),0,'the ground floor reaches the old porch');assert.ok(minX(1)>=72,'floor 2 stays stepped back');
  assert.equal(await page.locator('text=That change needs a different approach').isVisible(),false,'it builds');
  await page.locator('[data-view="house"]').click();await page.waitForTimeout(600);
  await page.screenshot({path:new URL('balcony-over-rooms.png',output).pathname});
  await page.locator('[data-set="below-front:open"]').click();await settle(page);await clean(page,'back to an open porch');
 });
 await suite('undo, redo and start over are in plain sight and say what they do; starting over is undoable, name and all',async page=>{
  await starter(page,'family');
  for(const id of ['undo','redo','startOver'])assert.ok(await page.locator('#'+id).isVisible(),id+' is in the top bar');
  assert.match(await page.locator('#undo').innerText(),/Undo/);assert.match(await page.locator('#startOver').innerText(),/Start over/);
  await step(page,'size');await page.locator('.slider[data-key="length"] [data-edit]').click();await page.keyboard.press('Meta+a');await page.keyboard.type("40'");await page.keyboard.press('Enter');await settle(page);
  assert.match(await page.locator('#undo').getAttribute('title'),/^Undo: length/,'Undo says what it will undo');
  await page.locator('#undo').click();await settle(page);
  assert.match(await page.locator('#toast').innerText(),/Undid: length/,'the receipt says what was undone');
  await page.locator('#toast [data-action="redo-step"]').click();await settle(page);
  assert.match(await page.locator('#toast').innerText(),/Redid: length/);
  await page.locator('#startOver').click();assert.match(await page.locator('#startScreen h1').innerText(),/Start a new house/);
  await page.locator('[data-starter="blank"]').click();await settle(page);
  assert.match(await page.locator('#toast').innerText(),/Undo brings back Two-storey family home/);
  await page.keyboard.press('Meta+z');await settle(page);
  assert.equal(await page.locator('#houseName').inputValue(),'Two-storey family home','the old house comes back with its name');
  assert.equal(await page.locator('#toast').innerText().then(t=>/Added posts/.test(t)),false,'nothing is announced as newly added');
 });
 await suite('a held wall says what holds it, in its menu, and one click releases it and deletes the wall',async page=>{
  const house=()=>page.evaluate(()=>{const els=[...document.querySelectorAll('svg polyline[stroke="#826941"]')];const r=els.map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
  const list=()=>page.locator('#houseBody .item-list button[data-kind="room"]').count();
  await starter(page,'blank');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
  const b=await house(),x=b.x0+(b.x1-b.x0)*.4;
  await page.locator('#toolDock [data-tool="wall"]').click();await page.mouse.move(x,b.y1-2);await page.mouse.down();await page.mouse.move(x,(b.y0+b.y1)/2,{steps:6});await page.mouse.move(x,b.y0+2,{steps:6});await page.mouse.up();await settle(page);await clean(page,'draw a wall');
  await page.keyboard.press('Escape');await page.locator('[data-tool="select"]').click();
  // One room keeps its size; that pins the wall it shares.
  await page.locator('#houseBody .item-list button[data-kind="room"]').first().click();await page.waitForTimeout(300);
  await page.locator('#objectMenu [data-keep]').check();await settle(page);await page.keyboard.press('Escape');await page.waitForTimeout(200);
  await page.mouse.click(x,(b.y0+b.y1)/2);await page.waitForTimeout(300);
  assert.match(await page.locator('#objectMenu .pins').innerText(),/keeps its size/,'the wall menu says what holds it before anything is tried');
  assert.match(await page.locator('#objectMenu [data-action="delete"]').innerText(),/Delete…/,'Delete says in advance that it will ask');
  await page.screenshot({path:new URL('state-2-wall-selected.png',output).pathname});
  await page.locator('#objectMenu [data-action="delete"]').click();await page.waitForTimeout(300);
  assert.ok(await page.locator('svg .builder-emphasis').count()>=1,'what holds the wall pulses on the plan');
  await page.screenshot({path:new URL('state-4-blocked-action.png',output).pathname});
  assert.ok(await page.locator('#objectMenu .hold-card').isVisible(),'Delete explains the hold next to the wall');
  assert.ok(await page.locator('#errorBanner').isHidden(),'no dead-end error banner');
  await page.locator('#objectMenu [data-action="hold-run"]').click();await settle(page);await clean(page,'release and delete');
  assert.equal(await list(),1,'the wall is gone and the two rooms are one');
  await page.locator('#toast [data-action="toast-undo"]').click();await settle(page);
  assert.equal(await list(),2,'one Undo brings back the wall and the pin');
 });
 await suite('nothing happens silently: a deleted wall says which rooms joined, and starters open with a way into every room',async page=>{
  await starter(page,'family');
  assert.equal(await page.locator('#noticePill').isVisible(),false,'a starter has a way into every room');
  await step(page,'rooms');
  const rooms=()=>page.locator('#houseBody .item-list button[data-kind="room"]').count(),before=await rooms();
  // Deleting the bathroom opens it into a neighbour: the receipt has to say which one.
  await page.locator('#houseBody .item-list button[data-kind="room"]',{hasText:'Bath'}).click();await page.waitForTimeout(200);
  await page.locator('#objectMenu [data-action="delete"]').click();await settle(page);
  assert.equal(await rooms(),before-1,'the bathroom opened into its neighbour');
  assert.match(await page.locator('#toast').innerText(),/Bath joined \w+/,'the receipt says which room it joined');
  assert.ok(await page.locator('#toast [data-action="toast-undo"]').isVisible(),'with Undo');
  await page.locator('#historyButton').click();assert.match(await page.locator('#historyMenu').innerText(),/Deleted Bath/,'History names the step');
 });
 await suite('tools work from every step, stay picked for windows, and never move the camera',async page=>{
  await starter(page,'cabin');await step(page,'roof');
  await page.locator('#toolDock [data-tool="window"]').click();await page.waitForTimeout(400);
  assert.ok(await page.locator('#modeBar').isVisible(),'the mode bar says a tool is on');
  assert.equal(await page.locator('[data-view="floor"]').getAttribute('aria-pressed'),'true','drawing happens on the plan');
  // Where the house outline sits on screen: picking a tool must not move it.
  const outline=()=>page.evaluate(()=>JSON.stringify([...document.querySelectorAll('svg polyline[stroke="#826941"]')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round);})));
  const first=await outline();await page.keyboard.press('Escape');await page.locator('#toolDock [data-tool="door"]').click();await page.waitForTimeout(300);
  assert.equal(await outline(),first,'switching tools leaves the view exactly where it was');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#modeBar').isVisible(),false,'Esc stops the tool');
 });
 await suite('right-click gives an object its verbs; the six main screens are captured for review',async page=>{
  await starter(page,'ranch');await page.screenshot({path:new URL('state-1-nothing-selected.png',output).pathname});
  await step(page,'rooms');
  const box=await page.locator('#builderCanvas').boundingBox();
  const label=await page.evaluate(()=>[...document.querySelectorAll('svg text')].find(t=>/^Living ·/.test(t.textContent))?.getBoundingClientRect().toJSON());
  await page.mouse.click(label.x+label.width/2,label.y+label.height+30,{button:'right'});await page.waitForTimeout(200);
  assert.ok(await page.locator('#contextMenu').isVisible(),'a context menu opens');
  assert.match(await page.locator('#contextMenu').innerText(),/Change room type[\s\S]*Delete/,'with the room verbs');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#contextMenu').isVisible(),false);
  await page.mouse.click(label.x+label.width/2,label.y+label.height+30);await page.waitForTimeout(250);
  await page.screenshot({path:new URL('state-3-room-selected.png',output).pathname});
  await page.locator('#objectMenu [data-keep]').check();await settle(page);await page.keyboard.press('Escape');
  await page.locator('#houseBody .item-list button[data-kind="room"]',{hasText:'Bedroom 2'}).click();await page.waitForTimeout(200);await page.keyboard.press('Escape');
  await page.locator('#toolDock [data-tool="wall"]').click();await page.waitForTimeout(250);await page.screenshot({path:new URL('state-5-drawing.png',output).pathname});await page.keyboard.press('Escape');
  await page.locator('#fileMenu').click();await page.locator('[data-action="toggle-builder"]').click();await page.keyboard.press('Escape');await step(page,'build');await settle(page);
  await page.screenshot({path:new URL('state-6-builder-view.png',output).pathname});
  assert.equal(await page.locator('#inspector').isVisible(),false,'builder view keeps the model full width');
 });
}finally{
 await browser.close();
 report.summary={passed:report.checks.filter(c=>c.status==='pass').length,failed:report.checks.filter(c=>c.status!=='pass').length,pageErrors:report.errors.length};
 fs.writeFileSync(new URL('results.json',output),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report.summary));
 if(report.summary.failed||report.summary.pageErrors)process.exitCode=1;
}
