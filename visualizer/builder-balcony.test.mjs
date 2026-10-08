import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {starterProject} from './builder-starters.mjs';
import {applyBuilderCommand,getFloor} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {changeShell} from './builder-resize.mjs';
import {effectiveEnclosure,shellAtLevel,enclosureEdges} from './footprint.mjs';
import {validateRecess} from './recess.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const xs=poly=>[Math.min(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[0]))];
const twoFloors=()=>{const p=starterProject('blank');return applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});};
const withSetback=(p,spec)=>applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),recess:{front:{depth:96,segment:null,balconyFloor:2,accessRequired:true,startFloor:2,...spec},back:null}}});

test('a setback can start on an upper floor; it is a balcony on that floor, in a box-shaped house',()=>{
  const p=twoFloors(),s=structuredClone(p.shell);
  s.recess.front={depth:96,segment:null,balconyFloor:2,accessRequired:true,startFloor:2};assert.doesNotThrow(()=>validateRecess(s,4.125));
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,startFloor:3}}},4.125),/existing upper floor/);
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,balconyFloor:null}}},4.125),/balcony on the floor where it starts/);
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,startFloor:1}}},4.125),/existing upper floor/);
});

test('each floor has its own outline: the ground floor keeps its end, the floor above steps back',()=>{
  const q=withSetback(twoFloors(),{});
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,1))),[0,360]);
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,2))),[96,360]);
  assert.deepEqual(xs(getFloor(q,1).rooms[0].polygon),[0,360]);assert.deepEqual(xs(getFloor(q,2).rooms[0].polygon),[96,360]);
  assert.ok(getFloor(q,1).walls.some(w=>w.source==='exterior'&&w.a[0]===0&&w.b[0]===0),'the ground floor keeps its front wall');
  // A room drawn into the setback strip is fine downstairs and outside the house upstairs.
  assert.doesNotThrow(()=>applyBuilderCommand(q,{type:'addRoom',level:1,a:[0,0],b:[60,120]}));
  assert.throws(()=>applyBuilderCommand(q,{type:'addRoom',level:2,a:[0,0],b:[60,120]}),/outside the house/);
  // With no setback that starts higher up, every floor sees the same shell.
  const plain=twoFloors();assert.equal(shellAtLevel(plain.shell,1),plain.shell);
});

test('the balcony is a deck over the ground floor, under the new wall, and the slab inside is floor',()=>{
  const q=withSetback(twoFloors(),{}),b=buildBuilderProject(q,catalog,joints),t=4.125;
  const decks=b.model.pieces.filter(x=>x.application==='balcony'),floors=b.model.pieces.filter(x=>x.application==='floor');
  assert.ok(decks.length>0,'there is a deck');
  const [d0,d1]=[Math.min(...decks.flatMap(x=>x.polygon.map(p=>p[0]))),Math.max(...decks.flatMap(x=>x.polygon.map(p=>p[0])))];
  assert.ok(Math.abs(d0-t)<1e-6,'inside the ground floor end wall');assert.ok(Math.abs(d1-(96+t))<1e-6,'and on under the new wall');
  assert.ok(Math.abs(Math.min(...floors.flatMap(x=>x.polygon.map(p=>p[0])))-(96+t))<1e-6,'the floor starts behind the new wall');
  // The ground floor end wall stays; the floor above stands back.
  const ends=b.model.pieces.filter(x=>x.application==='wall'&&x.regionId?.includes('end-front'));
  assert.ok(ends.some(x=>x.storyIndex===0&&x.regionId.endsWith('original')),'ground floor keeps its end wall');
  assert.ok(ends.some(x=>x.storyIndex===1&&x.regionId.endsWith('recess')),'floor 2 has the stepped-back wall');
});

test('planning puts a beam under the stepped-back wall, or uses the owner\'s wall there',()=>{
  const q=withSetback(twoFloors(),{}),r=autoBuild(q,catalog,joints,spans);
  assert.equal(r.buildable,true);
  const beam=r.project.shell.supportLayout.assemblies.find(a=>a.id==='auto-setback-front');
  assert.ok(beam&&Math.abs(beam.position-(96+4.125/2))<1e-6&&beam.supportedFloor===2&&beam.columns.length===0,'a beam side wall to side wall');
  const walled=applyBuilderCommand(q,{type:'addWall',level:1,a:[98,0],b:[98,216]}),w=autoBuild(walled,catalog,joints,spans).project;
  assert.ok(!w.shell.supportLayout.assemblies.some(a=>a.id==='auto-setback-front'),'no beam beside the owner\'s wall');
  assert.equal(getFloor(w,1).walls.find(x=>x.a[0]===98&&x.b[0]===98).bearing,'candidate');
});

test('turning an open porch into rooms with a balcony keeps the ground floor rooms where they are',()=>{
  const p=autoBuild(starterProject('family'),catalog,joints,spans).project,sh=structuredClone(p.shell);sh.recess.front={...sh.recess.front,startFloor:2,balconyFloor:2};
  const q=changeShell(p,sh).project,before=getFloor(p,1).rooms,after=getFloor(q,1).rooms;
  for(const r of before.filter(r=>r.name!=='Living'))assert.deepEqual(after.find(x=>x.id===r.id).polygon,r.polygon,r.name+' stays put');
  assert.equal(xs(after.find(r=>r.name==='Living').polygon)[0],0,'the front room grows into the old porch');
  assert.deepEqual(getFloor(q,2).rooms.map(r=>r.polygon),getFloor(p,2).rooms.map(r=>r.polygon),'upstairs is unchanged');
});
