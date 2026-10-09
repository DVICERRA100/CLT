import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {starters,starterProject} from './builder-starters.mjs';
import {applyBuilderCommand,getFloor,serializeBuilderProject,parseBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {changeShell,fitShape} from './builder-resize.mjs';
import {applySliderPatch,sliderSpecs} from './builder-sliders.mjs';
import {effectiveEnclosure,shellAtLevel,pushFloorOutlineWall,enclosureEdges} from './footprint.mjs';
import {openTops,setExposedUse} from './floor-outlines.mjs';
import {outlineSetbacks,porchSpec,withOutlineSetback,outlineSetbacksForStories} from './porch-outlines.mjs';
import {validate} from './model.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const xs=poly=>[Math.min(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[0]))];
const noAuto=sh=>{const s=structuredClone(sh);s.supportLayout.assemblies=s.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));return s;};
// The family home with its front porch turned into a balcony open to the sky over rooms, the way the Porch step does it.
function skyFamily(spec={}){
  const p=starterProject('family'),r=p.shell.recess.front,sh=noAuto(p.shell);sh.recess={...sh.recess,front:null};
  return changeShell(p,withOutlineSetback(sh,'front',{depth:r.depth,segment:null,startFloor:2,...spec})).project;
}

test('a balcony open to the sky is floor 2\'s own outline: the ground floor keeps the end, floor 2 steps back, and it builds',()=>{
  const q=skyFamily(),s=q.shell;
  assert.equal(s.recess.front,null,'no setback left in shell.recess');assert.equal(s.floorOutlines.length,1);assert.equal(s.floorOutlines[0].level,2);
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(s,1))),[0,432],'the ground floor reaches the old porch');assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(s,2))),[72,432],'floor 2 steps back 6 ft');
  assert.doesNotThrow(()=>validate(s));
  assert.deepEqual(outlineSetbacks(s),{front:{depth:72,segment:null,startFloor:2},back:null,custom:false},'read back as the Porch step wrote it');
  assert.deepEqual(porchSpec(s,'front'),{depth:72,segment:null,balconyFloor:2,accessRequired:true,startFloor:2,outline:true});
  // An ordinary open top: a deck with a railing on its three open edges, which can be a roof.
  const [top]=openTops(s,{wallThickness:4.125});assert.equal(top.use,'balcony');assert.equal(top.slopeable,true);
  const m=buildBuilderProject(q,catalog,joints).model;assert.equal(m.guardOutlines.length,3);
  assert.ok(Math.max(...m.pieces.filter(x=>x.application==='roof').flatMap(x=>x.polygon.map(p=>p[0])))>432,'the main roof covers floor 2');
  assert.ok(Math.min(...m.pieces.filter(x=>x.application==='roof').flatMap(x=>x.polygon.map(p=>p[0])))>=72-s.rakeOverhang-1,'and not the balcony');
  const r=autoBuild(q,catalog,joints,spans);assert.equal(r.buildable,true);
  assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-setback-f2')),'a beam under floor 2\'s stepped-back wall');
  assert.ok(Math.min(...getFloor(r.project,2).rooms.flatMap(x=>x.polygon.map(p=>p[0])))>=72,'floor 2 rooms stay behind it');
});

test('it reads back only what the Porch step writes; a floor shaped on the plan is left to the plan',()=>{
  const q=skyFamily(),s=q.shell;
  // Dragging the stepped-back wall on the plan keeps it a balcony, just deeper.
  const facade=enclosureEdges(shellAtLevel(s,2)).find(e=>e.axis==='width'&&e.position===72),deeper=pushFloorOutlineWall(s,2,facade.id,24);
  assert.equal(outlineSetbacks(deeper).front.depth,96);
  // A side wall dragged in too: that is the floor's own outline now.
  const side=enclosureEdges(shellAtLevel(s,2)).find(e=>e.axis==='length'&&e.position===0),shaped=pushFloorOutlineWall(s,2,side.id,24);
  assert.equal(outlineSetbacks(shaped).custom,true);assert.equal(porchSpec(shaped,'front'),null);
  assert.throws(()=>withOutlineSetback(shaped,'back',{depth:48,segment:null,startFloor:2}),/Match floor 1/);
});

test('part width, the back end, both ends and a third floor, in and out again to the same house',()=>{
  const p=starterProject('family'),base=noAuto(p.shell);base.recess={front:null,back:null};
  const part=withOutlineSetback(base,'back',{depth:60,segment:{start:48,width:144},startFloor:2});
  assert.deepEqual(outlineSetbacks(part).back,{depth:60,segment:{start:48,width:144},startFloor:2});
  const both=withOutlineSetback(part,'front',{depth:48,segment:null,startFloor:2});
  assert.deepEqual(outlineSetbacks(both),{front:{depth:48,segment:null,startFloor:2},back:{depth:60,segment:{start:48,width:144},startFloor:2},custom:false});
  assert.doesNotThrow(()=>buildBuilderProject(changeShell(p,both).project,catalog,joints));
  // Removing them both is the box house again, exactly.
  const gone=withOutlineSetback(withOutlineSetback(both,'front',null),'back',null);
  assert.equal(JSON.stringify(gone),JSON.stringify(base));
  // Three floors: floor 3 steps back, floors 1 and 2 keep the end; with two floors it steps back on floor 2, with one it is a porch.
  const three={...structuredClone(base),storyHeights:[108,108,108]},on3=withOutlineSetback(three,'front',{depth:72,segment:null,startFloor:3});
  assert.deepEqual(on3.floorOutlines.map(f=>f.level),[3]);
  const two=outlineSetbacksForStories(on3,2);assert.deepEqual(outlineSetbacks(two).front,{depth:72,segment:null,startFloor:2});
  const one=outlineSetbacksForStories(on3,1);assert.equal(one.floorOutlines,undefined);assert.equal(one.footprint,null);
  assert.deepEqual(one.recess.front,{depth:72,segment:null,balconyFloor:null,accessRequired:true},'an open porch at one floor');
  assert.throws(()=>withOutlineSetback({...structuredClone(base),recess:{front:p.shell.recess.front,back:null}},'front',{depth:72,segment:null,startFloor:2}),/already has a porch/);
});

test('the porch sliders and tiles reshape a balcony open to the sky, and an L shape keeps it',()=>{
  const q=skyFamily(),spec=sliderSpecs(q.shell).find(x=>x.key==='recessDepth-front');assert.ok(spec&&spec.value===72,'its depth slider');
  const deeper=applySliderPatch(q,{'recessDepth-front':96}).project;assert.equal(outlineSetbacks(deeper.shell).front.depth,96);
  const part=applySliderPatch(q,{'outlineSetback-front':{depth:72,segment:{start:0,width:144},startFloor:2}}).project;assert.deepEqual(outlineSetbacks(part.shell).front.segment,{start:0,width:144});
  const narrower=applySliderPatch(part,{'recessWidth-front':120}).project;assert.equal(outlineSetbacks(narrower.shell).front.segment.width,120);
  const l=fitShape(q,'l').project;assert.ok(l.shell.footprint.vertices.length>4,'an L');assert.equal(outlineSetbacks(l.shell).front?.startFloor,2,'the balcony stays on the L');
  assert.doesNotThrow(()=>buildBuilderProject(l,catalog,joints));
  // It is an ordinary open top: it can be a sloped low roof.
  const [top]=openTops(q.shell,{wallThickness:4.125}),roofed=changeShell(q,setExposedUse(q.shell,top.id,'sloped',{wallThickness:4.125})).project;
  assert.equal(outlineSetbacks(roofed.shell).front.depth,72,'still the Porch step\'s balcony');assert.equal(autoBuild(roofed,catalog,joints,spans).buildable,true);
});

test('saved houses keep their porches: nothing is converted on load, so every starter, import and legacy file builds as before',()=>{
  const files=[new URL('../qa/rebuild/',import.meta.url),new URL('../qa/live-desktop-regressions/fixtures/',import.meta.url)].flatMap(d=>fs.readdirSync(d).filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(new URL(f,d),'utf8')));
  const houses=[...starters.map(s=>starterProject(s.id)),...files.flatMap(t=>{try{return [parseBuilderProject(t)];}catch{return [];}})];
  assert.ok(houses.length>10);
  for(const p of houses){
    const again=parseBuilderProject(serializeBuilderProject(p));assert.equal(JSON.stringify(again.shell),JSON.stringify(p.shell),'no conversion on load');
    for(const end of ['front','back'])assert.equal(porchSpec(p.shell,end),p.shell.recess[end],'the Porch step reads the saved porch');
  }
});
