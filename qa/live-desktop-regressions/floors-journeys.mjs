// Floor-by-floor outlines, in desktop Chrome against the live app: balconies over rooms on any upper floor, on part of
// an end and on drawn outlines. Uses only the controls a homeowner sees; screenshots go to ./floors/.
import {chromium} from '../../visualizer/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

const url=process.env.STERLING_QA_URL??'http://127.0.0.1:4173';
const output=new URL('./floors/',import.meta.url);fs.mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const results=[];let failed=0;
const settle=page=>page.waitForFunction(()=>document.body.dataset.solving==='false',null,{timeout:60000}).then(()=>page.waitForTimeout(200));
async function starter(page,id){
 if(!await page.locator('#startScreen').isVisible()){await page.locator('#fileMenu').click();await page.locator('[data-action="open-start"]').click();}
 await page.locator('[data-starter="'+id+'"]').click();await page.locator('#startScreen').waitFor({state:'hidden'});await settle(page);
 if(await page.locator('#gestureHelp').isVisible())await page.keyboard.press('Escape');
}
const step=(page,name)=>page.locator('#stepRail [data-category="'+name+'"]').click();
const set=async(page,spec)=>{await page.locator('[data-set="'+spec+'"]').first().click();await settle(page);};
const refused=page=>page.evaluate(()=>document.getElementById('errorBanner').hidden?null:document.getElementById('errorText').textContent);
const asking=page=>page.evaluate(()=>document.getElementById('summaryCard').classList.contains('asking'));
const stored=page=>page.evaluate(()=>{const raw=JSON.parse(localStorage.getItem('sterling-house-builder-v3'));const d=typeof raw.draft==='string'?JSON.parse(raw.draft):raw.draft;const doc=typeof d.document==='string'?JSON.parse(d.document):d.document;const f=o=>o?.shell&&o?.architecture?o:o&&typeof o==='object'?Object.values(o).map(f).find(Boolean):null;return f(doc);});
const shot=(page,name)=>page.screenshot({path:new URL(name+'.png',output).pathname});
async function plans(page,name,levels){
 await page.locator('[data-view="floor"]').click();await page.waitForTimeout(500);
 for(const l of levels){await page.locator('#floorStack [data-level="'+l+'"]').click();await page.waitForTimeout(500);await shot(page,name+'-plan-'+l);}
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(700);await shot(page,name+'-3d');
}
async function journey(name,fn){
 if(process.env.STERLING_QA_ONLY&&!name.includes(process.env.STERLING_QA_ONLY))return;
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.locator('#loading').waitFor({state:'hidden'});
 try{await fn(page);assert.deepEqual(errors,[],'page errors');results.push({name,status:'pass'});console.log('PASS '+name);}
 catch(e){failed++;results.push({name,status:'fail',error:e.message});console.log('FAIL '+name+': '+e.message);await shot(page,'failure-'+name.replace(/[^a-z0-9]+/gi,'-').toLowerCase()).catch(()=>{});}
 finally{await context.close();}
}

await journey('a three-floor house steps back on floor 3: floors 1 and 2 keep the end',async page=>{
 // The blank starter: the family home grows too tall for stock gable panels at three floors, porch or not.
 await starter(page,'blank');await step(page,'floors');await set(page,'stories:3');
 await step(page,'porch');await set(page,'porch-front:full');await set(page,'below-front:enclosed');await set(page,'sky-front:roofed');
 assert.ok(await page.locator('[data-set="stepback-front:3"]').isVisible(),'the floor choice shows on a three-floor house');
 await set(page,'stepback-front:3');assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);
 assert.equal(p.shell.recess.front.startFloor,3);assert.equal(p.shell.recess.front.balconyFloor,3);
 assert.match(await page.locator('#houseBody').innerText(),/Floors 1–2 keep this end; floor 3 steps back/);
 await plans(page,'floor3-balcony',[1,2,3]);
});
await journey('a part-width porch becomes rooms with a balcony above',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'porch-front:part');await set(page,'below-front:enclosed');await set(page,'sky-front:roofed');
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.recess.front.segment&&p.shell.recess.front.startFloor===2);
 await plans(page,'part-balcony',[1,2]);
});
await journey('an L-shaped house can have a balcony over rooms',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'below-front:enclosed');await set(page,'sky-front:roofed');
 await step(page,'size');await page.locator('[data-shape="l"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.footprint,'L-shaped');assert.equal(p.shell.recess.front.startFloor,2,'the balcony stays');
 await step(page,'porch');assert.equal(await page.locator('[data-set="below-front:enclosed"]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('[data-set="below-front:enclosed"]').isDisabled(),false,'not refused on a drawn outline');
 await plans(page,'l-balcony',[1,2]);
});
// Where the balcony-coloured pixels are in a screenshot (8-bit RGB/RGBA PNG, as Chrome writes it): their centre, or null.
function tealCentre(png){
 let at=8,w=0,h=0,channels=4;const idat=[];
 while(at<png.length){const len=png.readUInt32BE(at),type=png.toString('ascii',at+4,at+8),data=png.subarray(at+8,at+8+len);
  if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);channels=data[9]===6?4:3;}if(type==='IDAT')idat.push(data);at+=12+len;}
 const raw=zlib.inflateSync(Buffer.concat(idat)),stride=w*channels,out=Buffer.alloc(h*stride);
 for(let y=0;y<h;y++){const f=raw[y*(stride+1)],row=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1));
  for(let x=0;x<stride;x++){const a=x>=channels?out[y*stride+x-channels]:0,b=y?out[(y-1)*stride+x]:0,c=y&&x>=channels?out[(y-1)*stride+x-channels]:0;
   const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c),pred=f===1?a:f===2?b:f===3?(a+b)>>1:f===4?(pa<=pb&&pa<=pc?a:pb<=pc?b:c):0;out[y*stride+x]=(row[x]+pred)&255;}}
 // Near the deck's own colour (0x73a69d, lit), in the 3D area left of the summary card; the hit nearest the middle of
 // them, so railings and siding in front of the deck do not move the click off it.
 const hits=[];for(let y=120;y<h-120;y++)for(let x=400;x<1120;x++){const i=y*stride+x*channels,r=out[i],g=out[i+1],b=out[i+2];if(g-r>22&&b-r>14&&g>120&&g>=b&&g-b<40)hits.push([x,y]);}
 if(hits.length<40)return null;const c=hits.reduce((a,p)=>[a[0]+p[0]/hits.length,a[1]+p[1]/hits.length],[0,0]);
 return hits.reduce((best,p)=>Math.hypot(p[0]-c[0],p[1]-c[1])<Math.hypot(best[0]-c[0],best[1]-c[1])?p:best);
}
// The family home's floor 2 plan: outside walls x 72″–432″ (behind the 6′ porch), y 0″–288″; house inches to screen.
async function planMap(page,x0=72,x1=432,y1=288){
 const h=await page.evaluate(()=>{const r=[...document.querySelectorAll('svg polyline[stroke="#826941"]')].map(e=>e.getBoundingClientRect());return {x0:Math.min(...r.map(b=>b.left)),x1:Math.max(...r.map(b=>b.right)),y0:Math.min(...r.map(b=>b.top)),y1:Math.max(...r.map(b=>b.bottom))};});
 return (x,y)=>[h.x0+(x-x0)*(h.x1-h.x0)/(x1-x0),h.y0+y*(h.y1-h.y0)/y1];
}
async function dragOn(page,at,from,to){await page.mouse.move(...at(...from));await page.mouse.down();await page.mouse.move(...at(...to),{steps:10});await page.mouse.up();await settle(page);}
await journey('on floor 2\'s plan, its back wall drags in: floor 1 gets a balcony on top, which can be a roof, and Match floor 1 undoes it',async page=>{
 await starter(page,'family');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 const at=await planMap(page);await dragOn(page,at,[430,40],[334,40]);
 // In Rooms the supports wait for the owner (user direction 2026-10-05): plan them now.
 await page.locator('[data-action="plan-supports"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 let p=await stored(page);assert.equal(p.shell.floorOutlines?.[0]?.level,2,'floor 2 has its own outline');
 const maxX=Math.max(...p.shell.floorOutlines[0].vertices.map(v=>v[0]));assert.ok(maxX>300&&maxX<380,'floor 2 stops short: '+maxX);
 assert.ok(p.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-setback-f2')),'a beam under floor 2\'s new end wall');
 await page.waitForTimeout(400);await shot(page,'shaped-floor2-plan');
 await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(500);await shot(page,'shaped-floor1-plan');
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(800);await shot(page,'shaped-balcony-3d');
 // Its card, from the deck in 3D: Balcony or Roof.
 const deck=tealCentre(await page.screenshot());assert.ok(deck,'the deck shows in 3D');await page.mouse.click(...deck);await page.waitForTimeout(500);
 assert.match(await page.locator('#objectMenu').innerText(),/^Balcony[\s\S]*on top of floor 1[\s\S]*Flat roof[\s\S]*Sloped roof/,'the open top\'s card offers Balcony / Flat roof / Sloped roof');await shot(page,'shaped-balcony-card');
 await page.keyboard.press('Escape');
 await step(page,'floors');assert.match(await page.locator('#houseBody').innerText(),/Open top of floor 1/);
 await page.locator('#houseBody [data-open-top$=":roof"]').click();await settle(page);assert.equal(await refused(page),null);
 p=await stored(page);assert.ok(p.shell.floorOutlines[0].lowRoofs?.length,'the open top is a roof');
 await page.waitForTimeout(500);await shot(page,'shaped-low-roof-3d');
 await page.locator('[data-floor-match="2"]').click();await settle(page);
 p=await stored(page);assert.equal(p.shell.floorOutlines,undefined);assert.equal(p.shell.footprint,null,'the box house again');
});
await journey('on floor 2\'s plan, its back wall drags out: it overhangs with posts at its corners',async page=>{
 await starter(page,'family');await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 const at=await planMap(page);await dragOn(page,at,[430,40],[478,40]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.length>440,'the house is longer overall: '+p.shell.length);
 const edge=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-setback-overhang-f2'));assert.ok(edge.length>=3,'beams under the overhang');
 const corners=edge.flatMap(a=>a.columns.filter(c=>/-\d+$/.test(c.id)&&!/-(carry|span)-/.test(c.id)));assert.equal(corners.length,2,'a post at each outer corner');
 assert.ok(edge.every(a=>a.columns.every(c=>/-(carry|span)-|-\d+$/.test(c.id))),'and only posts the overhang needs');
 await shot(page,'overhang-floor2-plan');await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(500);await shot(page,'overhang-floor1-plan');
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(800);await shot(page,'overhang-3d');
});
await journey('floor 2 dragged out along the long side overhangs on posts along the way, sized for what it carries',async page=>{
 // A 50 ft house: a 44 ft overhang is longer than the deepest beam the 9 ft ceiling below allows can span.
 await starter(page,'family');await step(page,'size');await page.locator('[data-edit="length"]').click();await page.keyboard.type("50'");await page.keyboard.press('Enter');await settle(page);
 await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 const at=await planMap(page,72,600,288);await dragOn(page,at,[330,286],[330,334]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(p.shell.width>320,'the house is wider overall: '+p.shell.width);
 const edge=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-setback-overhang-f2')),long=edge.reduce((m,a)=>!m||a.end-a.start>m.end-m.start?a:m,null);
 assert.ok(long.end-long.start>300,'a beam under the whole long side');assert.ok(long.columns.some(c=>/-span-/.test(c.id)),'posts along the way under the long side');
 assert.ok(long.beam.width===5.125&&long.beam.depth>=9,'sized: '+JSON.stringify(long.beam));
 await shot(page,'overhang-long-floor2-plan');await page.locator('#floorStack [data-level="1"]').click();await page.waitForTimeout(500);await shot(page,'overhang-long-floor1-plan');
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(900);await shot(page,'overhang-long-3d');
 await page.locator('#viewsButton').click();await page.locator('[data-preset="right"]').click();await page.waitForTimeout(900);await shot(page,'overhang-long-side');
});
// With the Look step and roof wings: the balcony over rooms and open tops get real railings, the siding wraps every floor.
const lookSet=async(page,spec)=>{await page.locator('[data-look="'+spec+'"]').first().click();await page.waitForTimeout(400);};
await journey('an L house with a hip wing roof and a balcony over rooms on floor 2 has a picket railing along the balcony',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'below-front:enclosed');await set(page,'sky-front:roofed');
 await step(page,'size');await page.locator('[data-shape="l"]').click();await settle(page);
 await step(page,'roof');const wings=page.locator('[data-roof-wing]');assert.ok(await wings.count()>1,'the L has a wing roof');
 await wings.nth(1).click();await page.waitForTimeout(300);
 const own=page.locator('[data-set$=":match:false"]');if(await own.count())await set(page,(await own.first().getAttribute('data-set')));
 const hip=page.locator('[data-set^="wing:"][data-set$=":roof:hip"]');assert.ok(await hip.count(),'the wing offers a hip roof');await set(page,await hip.first().getAttribute('data-set'));
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.ok(Object.values(p.shell.roofWings??{}).some(w=>w.roof==='hip')||JSON.stringify(p.shell.roofWings??{}).includes('hip'),'a hip wing');assert.equal(p.shell.recess.front.startFloor,2);
 await step(page,'look');await lookSet(page,'rail:picket');await lookSet(page,'wall.kind:batten');
 await page.waitForTimeout(800);await shot(page,'look-l-hip-wing-balcony-3d');
});
await journey('an L hip house with a balcony over rooms on floor 2: hip framing under the wing roof, railing along the balcony',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'below-front:enclosed');await set(page,'sky-front:roofed');
 await step(page,'size');await page.locator('[data-shape="l"]').click();await settle(page);
 await step(page,'roof');await set(page,'roof:hip');
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 const p=await stored(page);assert.equal(p.shell.roof,'hip');assert.ok(p.shell.footprint);assert.equal(p.shell.recess.front.startFloor,2);
 await step(page,'look');await lookSet(page,'rail:picket');await page.waitForTimeout(800);await shot(page,'look-l-hip-balcony-3d');
 // Cut open under floor 2's ceiling: the hip and valley beams over the rooms and the balcony railing.
 await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(900);await shot(page,'look-l-hip-balcony-cut-3d');
});
await journey('with siding: floor 2 dragged in to a low roof, and floor 2 dragged out over posts',async page=>{
 await starter(page,'family');await step(page,'look');await lookSet(page,'wall.kind:batten');
 await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 let at=await planMap(page);await dragOn(page,at,[430,40],[334,40]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 await step(page,'floors');await page.locator('#houseBody [data-open-top$=":roof"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'the low roof builds');
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(900);await shot(page,'look-low-roof-3d');
 await page.locator('[data-floor-match="2"]').click();await settle(page);
 await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 at=await planMap(page);await dragOn(page,at,[430,40],[478,40]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'the overhang builds');
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(900);await shot(page,'look-overhang-3d');
});
await journey('floor 2 dragged in: its open top becomes a sloped low roof with the Look roofing and trim, and its steepness slides',async page=>{
 await starter(page,'family');await step(page,'look');await lookSet(page,'roof.kind:metal');
 await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 const at=await planMap(page);await dragOn(page,at,[430,40],[334,40]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 await step(page,'floors');await page.locator('#houseBody [data-open-top$=":sloped"]').click();await settle(page);
 assert.equal(await refused(page),null);assert.equal(await asking(page),false,'the sloped low roof builds');
 let p=await stored(page);const pitch=p.shell.floorOutlines[0].lowRoofPitch;assert.ok(pitch&&Object.values(pitch).every(v=>v===3),'a gentle 3 in 12: '+JSON.stringify(pitch));
 assert.match(await page.locator('#houseBody').innerText(),/Falls away from floor 2[\s\S]*higher there than at the edge/);
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(900);await shot(page,'sloped-low-roof-3d');
 await page.locator('#viewsButton').click();await page.locator('[data-preset="front"]').click();await page.waitForTimeout(900);await shot(page,'sloped-low-roof-side');
 // Steeper with the slider, one Undo step.
 const range=page.locator('[data-slider^="lowroof:"]');await range.focus();await page.keyboard.press('End');await page.locator('body').click({position:{x:5,y:5}});await settle(page);
 p=await stored(page);assert.ok(Object.values(p.shell.floorOutlines[0].lowRoofPitch).every(v=>v===6),'the slider sets its steepness');
 await page.waitForTimeout(600);await shot(page,'sloped-low-roof-steeper-side');
 // Flat again from the same switch.
 await page.locator('#houseBody [data-open-top$=":roof"]').click();await settle(page);p=await stored(page);
 assert.equal(p.shell.floorOutlines[0].lowRoofPitch,undefined);assert.ok(p.shell.floorOutlines[0].lowRoofs?.length,'a flat low roof');
 await page.locator('#viewsButton').click();await page.locator('[data-preset="iso"]').click();await page.waitForTimeout(900);await shot(page,'flat-low-roof-look-3d');
 // Down to one floor: floor 2's own outline goes with it.
 await set(page,'stories:1');assert.equal(await refused(page),null);p=await stored(page);
 assert.equal(p.shell.storyHeights.length,1);assert.equal(p.shell.floorOutlines,undefined,'no outline left for a floor that is gone');
});
await journey('the Porch step\'s balcony open to the sky is floor 2\'s own outline: shaped on the plan, a roof if wanted, and back under the roof',async page=>{
 await starter(page,'family');await step(page,'porch');await set(page,'below-front:enclosed');
 assert.equal(await page.locator('[data-set="sky-front:open"]').getAttribute('aria-pressed'),'true','open to the sky by default');assert.equal(await refused(page),null);assert.equal(await asking(page),false,'it builds');
 let p=await stored(page);assert.equal(p.shell.recess.front,null,'no porch setback left');assert.equal(p.shell.floorOutlines?.[0]?.level,2,'floor 2 has its own outline');
 assert.deepEqual([Math.min(...p.shell.floorOutlines[0].vertices.map(v=>v[0])),Math.max(...p.shell.floorOutlines[0].vertices.map(v=>v[0]))],[72,432],'floor 2 steps back 6 ft');
 assert.equal(await page.locator('[data-set="sky-front:open"]').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#houseBody').innerText(),/open to the sky/);
 await page.waitForTimeout(800);await shot(page,'sky-balcony-3d');
 // The porch depth slider moves floor 2's wall.
 await page.locator('[data-edit="recessDepth-front"]').click();await page.keyboard.type("8'");await page.keyboard.press('Enter');await settle(page);
 p=await stored(page);assert.equal(Math.min(...p.shell.floorOutlines[0].vertices.map(v=>v[0])),96,'2 ft deeper');
 // On floor 2's plan its front wall drags like any outline wall (no "change it in the Porch step").
 await step(page,'rooms');await page.locator('[data-view="floor"]').click();await page.locator('#floorStack [data-level="2"]').click();await page.waitForTimeout(600);
 const at=await planMap(page,96,432,288);await dragOn(page,at,[97,150],[121,150]);await page.locator('[data-action="plan-supports"]').click();await settle(page);
 assert.equal(await refused(page),null);p=await stored(page);assert.equal(Math.min(...p.shell.floorOutlines[0].vertices.map(v=>v[0])),120,'dragged 2 ft further on the plan');
 await shot(page,'sky-balcony-floor2-plan');
 // A sloped low roof over it, from the Floors step.
 await step(page,'floors');await page.locator('#houseBody [data-open-top$=":sloped"]').click();await settle(page);assert.equal(await refused(page),null);
 await page.locator('[data-view="house"]').click();await page.waitForTimeout(800);await shot(page,'sky-balcony-as-sloped-roof-3d');
 await page.locator('#houseBody [data-open-top$=":balcony"]').click();await settle(page);
 // Back under the roof: a setback again, at the same depth.
 await step(page,'porch');assert.equal(await page.locator('[data-slider="recessDepth-front"]').inputValue(),'120');
 await set(page,'sky-front:roofed');assert.equal(await refused(page),null);p=await stored(page);
 assert.equal(p.shell.floorOutlines,undefined);assert.equal(p.shell.recess.front.startFloor,2);assert.equal(p.shell.recess.front.depth,120);
 await set(page,'below-front:open');p=await stored(page);assert.equal(p.shell.recess.front.startFloor,undefined,'an open porch again');
});
fs.writeFileSync(new URL('results.json',output),JSON.stringify({created:new Date().toISOString(),url,results},null,1));
await browser.close();
console.log(failed?failed+' failed':'all '+results.length+' passed');process.exit(failed?1:0);
