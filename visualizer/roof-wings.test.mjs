import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,validate} from './model.mjs';
import {footprintPreset,resizeFootprint,rectangleUnion,effectiveFootprint} from './footprint.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {inspectFootprintIntersections} from './footprint-mesh-qa.mjs';
import {createSupportContext} from './support-context.mjs';
import {serializeBuilderProject,parseBuilderProject,validateBuilderProject} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {roofWingLayout,compoundRoof,roofWingSettings,liveRoofWings,MAIN_ROOF_ID} from './roof-wings.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
const area=p=>Math.abs(p.reduce((n,v,i)=>{const q=p[(i+1)%p.length];return n+v[0]*q[1]-q[0]*v[1];},0))/2;
const shell=patch=>({...structuredClone(defaults),...patch});
const ranch=()=>starterProject('ranch').shell;
const E=108;

test('an L splits into a main roof and a wing whose ridge runs into the main slope; ids come from the tip wall',()=>{
 const s=ranch(),layout=roofWingLayout(s);
 assert.equal(layout.segments.length,2);
 const [main,wing]=layout.segments;assert.equal(main.id,MAIN_ROOF_ID);
 assert.deepEqual(main.rect,{x0:0,x1:345.59999999999997,y0:0,y1:336});assert.equal(main.autoRidge,'width');
 assert.equal(wing.id,'wing-'+s.footprint.wallIds[1]);assert.equal(wing.autoRidge,'length');assert.equal(wing.side,'x0');
 // A resize keeps the wing and its id, so its settings stay with it.
 const bigger=resizeFootprint(s,{length:600,width:360});assert.equal(roofWingLayout(bigger).segments[1].id,wing.id);
 assert.equal(roofWingLayout(shell({})),null);assert.equal(roofWingLayout(footprintPreset(shell({}),'rectangle')),null);
});

test('a gable L is a cross-gable: the wing ridge dies into the main slope and valleys meet it there',()=>{
 const s=shell({...ranch(),eaveOverhang:0,rakeOverhang:0}),c=compoundRoof(s,{eaveZ:E}),k=5/12;
 const wing=c.segments[1];near(wing.ext.buried,100.8,1e-6);assert.equal(wing.ext.through,false);
 // Main ridge along y at x=172.8, 14.4′ span; wing ridge along x at y=100.8, ending where it meets the main slope.
 near(c.heightAt(172.8,200),E+k*172.8);near(c.heightAt(500,100.8),E+k*100.8);near(c.heightAt(244.8,100.8),E+k*100.8);
 // Valleys from both inside corners to that junction: the main slope and the wing slope are equal along them.
 for(const [x,y] of [[300,45.6],[300,155.999]])near(c.heightAt(x,y),E+k*(345.6-x),1e-3);
 // Faces tile the roof exactly once and never leave the wing roofs.
 const union=rectangleUnion(c.summary.wings.map(w=>w.roofRect)).reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0);
 near(c.faces.reduce((n,f)=>n+area(f.polygon),0),union,1e-3);near(union,area(effectiveFootprint(s)),1e-6);
 assert.ok(c.faces.every(f=>f.polygon.every(([x,y])=>!(x>345.6+1e-6&&y>201.6+1e-6))),'nothing over the notch');
});

test('a hip L is the equal-pitch hip roof of the whole outline (the distance to the nearest wall in plan)',()=>{
 const s=shell({...ranch(),roof:'hip',pitch:6,eaveOverhang:0,rakeOverhang:0}),c=compoundRoof(s,{eaveZ:E}),k=.5,poly=effectiveFootprint(s);
 const toWall=(x,y)=>Math.min(...poly.map((a,i)=>{const b=poly[(i+1)%poly.length];
  if(Math.abs(a[1]-b[1])<1e-9){const lo=Math.min(a[0],b[0]),hi=Math.max(a[0],b[0]);return Math.max(Math.abs(y-a[1]),x<lo?lo-x:x>hi?x-hi:0);}
  const lo=Math.min(a[1],b[1]),hi=Math.max(a[1],b[1]);return Math.max(Math.abs(x-a[0]),y<lo?lo-y:y>hi?y-hi:0);}));
 for(let x=6;x<576;x+=23)for(let y=6;y<336;y+=17){if(x>345.6&&y>201.6)continue;near(c.heightAt(x,y),E+k*toWall(x,y),1e-6);}
});

test('stepped and T outlines give a wing per arm, each buried in the roof it joins, and every solid is closed',()=>{
 const stepped=footprintPreset(shell({}),'stepped'),layout=roofWingLayout(stepped);
 assert.equal(layout.segments.length,3);assert.ok(layout.segments.slice(1).every(s=>s.parent===0&&s.side==='x0'));
 const T=shell({length:480,width:360,footprint:{version:1,vertices:[[0,0],[480,0],[480,192],[336,192],[336,360],[144,360],[144,192],[0,192]],wallIds:['a','b','c','d','e','f','g','h']}});
 validate(T);const tl=roofWingLayout(T);assert.equal(tl.segments.length,2);assert.equal(tl.segments[1].id,'wing-e');
 for(const s of [stepped,T])for(const roof of ['gable','hip']){
  const state={...s,roof,pitch:7,storyHeights:[108,96],joint:'butt',eaveOverhang:14,rakeOverhang:9},m=build(state,catalog,joints),solids=buildSolids(m);
  assert.ok(m.roofWings&&solids.parts.every(p=>validateSolid(p).valid));
  const c=createSupportContext(state).compoundRoof;assert.ok(c.segments.slice(1).every(w=>w.ext&&!w.ext.through));
  assert.deepEqual(inspectFootprintIntersections(m,solids).collisions,[]);
 }
});

test('each wing has its own style, steepness, overhangs and ridge; mixed roofs stay closed and collision-free',()=>{
 const base=shell({...ranch(),storyHeights:[108,99],joint:'butt'}),wing=roofWingLayout(base).segments[1];
 for(const [roof,pitch] of [['hip',7],['shed',2],['flat',0],['gable',9]]){
  const s={...base,roofWings:{[wing.id]:{roof,pitch,eaveOverhang:20,rakeOverhang:6}}};validate(s);
  const st=roofWingSettings(s,wing);assert.equal(st.roof,roof);assert.equal(st.match,false);
  const m=build(s,catalog,joints),solids=buildSolids(m);assert.ok(solids.parts.every(p=>validateSolid(p).valid),roof);
  assert.deepEqual(inspectFootprintIntersections(m,solids).collisions,[],roof);
  assert.equal(m.roofWings.wings[1].roof,roof);assert.equal(m.structuralApproval,false);
 }
 // A ridge turned across the wing, and the main roof's ridge chosen by the owner, are kept.
 const turned={...base,roofWings:{[wing.id]:{ridge:'width'},[MAIN_ROOF_ID]:{ridge:'length'}}};validate(turned);
 const c=compoundRoof(turned,{eaveZ:E});assert.equal(c.segments[0].st.ridge,'length');assert.equal(c.segments[1].st.ridge,'width');assert.equal(c.segments[1].st.match,true);
 assert.ok(buildSolids(build(turned,catalog,joints)).parts.every(p=>validateSolid(p).valid));
});

test('owner edits: a wing breaks from the main roof keeping its look, matches again, and eaves stay above the ground',async()=>{
 const {withRoofWingSetting,roofWingValue}=await import('./roof-wings.mjs'),{designShell,sliderSpecs,applySliderPatch}=await import('./builder-sliders.mjs'),{roofWingsHTML}=await import('./builder-roof-wings-ui.mjs');
 const p=starterProject('ranch'),s=p.shell,id=roofWingLayout(s).segments[1].id,k=f=>`wing:${id}:${f}`;
 const steeper=withRoofWingSetting(s,k('pitch'),9);assert.deepEqual(steeper.roofWings[id],{roof:'gable',pitch:9,eaveOverhang:s.eaveOverhang,rakeOverhang:s.rakeOverhang});
 assert.equal(roofWingValue(steeper,k('match')),false);assert.equal(Object.hasOwn(withRoofWingSetting(steeper,k('match'),true),'roofWings'),false);
 const hip=withRoofWingSetting(s,k('roof'),'hip');assert.equal(hip.roofWings[id].roof,'hip');assert.equal(withRoofWingSetting(s,k('roof'),'flat').roofWings[id].pitch,0);
 assert.equal(Object.hasOwn(withRoofWingSetting(s,k('ridge'),'length'),'roofWings'),false,'the default ridge is not stored');
 assert.deepEqual(withRoofWingSetting(s,'wing:main:ridge','length').roofWings,{main:{ridge:'length'}});
 const notes=[],low=withRoofWingSetting(withRoofWingSetting({...s,storyHeights:[84]},k('pitch'),18),k('eaveOverhang'),60,notes);validate(low);assert.equal(notes.length,1);assert.ok(low.roofWings[id].eaveOverhang<60);
 // Sliders, previews and guidance use the same keys.
 assert.equal(designShell({[k('pitch')]:8},s).roofWings[id].pitch,8);assert.ok(sliderSpecs(steeper).some(x=>x.key===k('pitch')));assert.ok(!sliderSpecs(s).some(x=>x.key.startsWith('wing:')));
 const moved=applySliderPatch(p,{[k('eaveOverhang')]:30});assert.equal(moved.project.shell.roofWings[id].eaveOverhang,30);assert.deepEqual(moved.roofWingNotes,[]);
 const h={tile:(a,l,on)=>`<button ${a} aria-pressed="${on}">${l}</button>`,slider:key=>`<input data-slider="${key}">`,esc:v=>String(v),pitchText:v=>v+'/12',roofTileIcons:{},ridgeIcon:()=>''};
 const html=roofWingsHTML(steeper,id,h);assert.match(html,/data-roof-wing="main"/);assert.match(html,new RegExp(`data-slider="wing:${id}:pitch"`));assert.match(html,/Match the main roof/);
 assert.match(roofWingsHTML(s,id,h),/Follows the main roof/);assert.equal(roofWingsHTML(starterProject('cabin').shell,'main',h),null);
});

test('wing settings round-trip, old files open unchanged, and bad entries or eaves below the datum are refused',()=>{
 const p=starterProject('ranch'),id=roofWingLayout(p.shell).segments[1].id;
 assert.equal(Object.hasOwn(p.shell,'roofWings'),false);
 const old=parseBuilderProject(serializeBuilderProject(p));assert.equal(Object.hasOwn(old.shell,'roofWings'),false);assert.deepEqual(old,p);
 const next=structuredClone(p);next.shell.roofWings={[id]:{roof:'hip',pitch:8,eaveOverhang:24,rakeOverhang:12}};validateBuilderProject(next);
 assert.deepEqual(parseBuilderProject(serializeBuilderProject(next)).shell.roofWings,next.shell.roofWings);
 for(const bad of [{[id]:{roof:'dome'}},{[id]:{pitch:30}},{[id]:{extra:1}},{main:{roof:'hip'}},{'bad id':{}},[]])assert.throws(()=>validate({...p.shell,roofWings:bad}));
 assert.throws(()=>validate({...p.shell,storyHeights:[30],roofWings:{[id]:{pitch:18,eaveOverhang:60}}}),/base datum/);
 // Settings of a wing the outline no longer has are dropped by liveRoofWings, kept otherwise.
 assert.deepEqual(liveRoofWings({...p.shell,roofWings:{[id]:{pitch:8},'wing-gone':{pitch:4}}}),{[id]:{pitch:8}});
 assert.equal(liveRoofWings({...p.shell,footprint:null,roofWings:{[id]:{pitch:8}}}),null);
});
