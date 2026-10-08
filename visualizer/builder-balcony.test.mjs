import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {starterProject} from './builder-starters.mjs';
import {applyBuilderCommand,getFloor} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {changeShell} from './builder-resize.mjs';
import {effectiveEnclosure,shellAtLevel,enclosureEdges,footprintPreset} from './footprint.mjs';
import {fitShape} from './builder-resize.mjs';
import {validateRecess} from './recess.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const xs=poly=>[Math.min(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[0]))];
const twoFloors=()=>{const p=starterProject('blank');return applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});};
const withSetback=(p,spec)=>applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),recess:{front:{depth:96,segment:null,balconyFloor:2,accessRequired:true,startFloor:2,...spec},back:null}}});

test('a setback can start on any upper floor; it is a balcony on that floor, on any outline',()=>{
  const p=twoFloors(),s=structuredClone(p.shell);
  s.recess.front={depth:96,segment:null,balconyFloor:2,accessRequired:true,startFloor:2};assert.doesNotThrow(()=>validateRecess(s,4.125));
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,startFloor:3}}},4.125),/existing upper floor/);
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,balconyFloor:null}}},4.125),/balcony on the floor where it starts/);
  assert.throws(()=>validateRecess({...s,recess:{...s.recess,front:{...s.recess.front,startFloor:1}}},4.125),/existing upper floor/);
  assert.doesNotThrow(()=>validateRecess(footprintPreset(s,'l'),4.125),'an L-shaped house can have one too');
  const three={...s,storyHeights:[108,108,108],recess:{...s.recess,front:{...s.recess.front,startFloor:3,balconyFloor:3}}};assert.doesNotThrow(()=>validateRecess(three,4.125));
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

const floors=n=>{const p=starterProject('blank');return applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:Array(n).fill(108)}});};
const lShaped=p=>applyBuilderCommand(p,{type:'setShell',shell:footprintPreset(structuredClone(p.shell),'l')});
const span=(pieces,q)=>[Math.min(...pieces.flatMap(x=>x.polygon.map(p=>p[q]))),Math.max(...pieces.flatMap(x=>x.polygon.map(p=>p[q])))];
const near=(a,b)=>Math.abs(a-b)<1e-6;

test('on a three-floor house the setback can start on floor 3: floors 1 and 2 keep the end, floor 3 has the balcony',()=>{
  const q=withSetback(floors(3),{startFloor:3,balconyFloor:3});
  assert.deepEqual([1,2,3].map(l=>xs(effectiveEnclosure(shellAtLevel(q.shell,l)))[0]),[0,0,96]);
  const m=buildBuilderProject(q,catalog,joints).model,decks=m.pieces.filter(x=>x.application==='balcony');
  assert.ok(decks.length&&decks.every(x=>x.storyIndex===1),'the deck is the slab on top of floor 2');
  assert.ok(m.pieces.some(x=>x.application==='floor'&&x.storyIndex===0&&near(span([x],0)[0],4.125)),'floor 2 is whole');
  const r=autoBuild(q,catalog,joints,spans),beam=r.project.shell.supportLayout.assemblies.find(a=>a.id==='auto-setback-front');
  assert.equal(r.buildable,true);assert.equal(beam.supportedFloor,3,'the beam is on floor 2, under floor 3\'s new wall');
});

test('a part-width setback over rooms: deck and railing over the part, a beam with a post at each end in the room below',()=>{
  const q=withSetback(floors(2),{segment:{start:60,width:96}}),m=buildBuilderProject(q,catalog,joints).model;
  const decks=m.pieces.filter(x=>x.application==='balcony'),[y0,y1]=span(decks,1),[x0,x1]=span(decks,0);
  assert.ok(near(y0,60)&&near(y1,156)&&near(x0,4.125)&&near(x1,96+4.125),'the deck covers the setback, under its new walls');
  assert.ok(m.pieces.some(x=>x.application==='floor'&&span([x],1)[0]<60&&near(span([x],0)[0],4.125)),'the floor beside it runs to the front wall');
  const g=m.guardOutlines;assert.equal(g.length,1);assert.deepEqual(g[0].points.map(p=>p[0]),[0,0]);
  const r=autoBuild(q,catalog,joints,spans),beam=r.project.shell.supportLayout.assemblies.find(a=>a.id==='auto-setback-front');
  assert.equal(r.buildable,true);assert.ok(near(beam.start,60)&&near(beam.end,156)&&beam.columns.length===2,'posts where the beam ends over the room');
});

test('an L-shaped house can have a balcony over rooms: each floor builds its own walls, slab and deck',()=>{
  const q=withSetback(lShaped(floors(2)),{});
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,1))),[0,360]);assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,2))),[96,360]);
  const m=buildBuilderProject(q,catalog,joints).model,t=4.125,walls=i=>m.pieces.filter(x=>x.application==='wall'&&x.storyIndex===i);
  assert.ok(walls(0).some(x=>span([x],0)[1]<=t+1e-6),'the ground floor keeps its front wall');
  assert.ok(!walls(1).some(x=>span([x],0)[1]<=t+1e-6&&span([x],1)[1]-span([x],1)[0]>2*t),'floor 2 has no wall across the old front');
  assert.ok(walls(1).some(x=>near(span([x],0)[0],96)&&span([x],1)[1]-span([x],1)[0]>48),'floor 2 stands back at 8 ft');
  const decks=m.pieces.filter(x=>x.application==='balcony'),floors2=m.pieces.filter(x=>x.application==='floor');
  assert.ok(near(span(decks,0)[0],t)&&near(span(decks,0)[1],96+t),'deck from the front wall to under the new wall');
  assert.ok(near(span(floors2,0)[0],96+t),'the floor starts behind the new wall');
  assert.equal(m.guardOutlines.length,1,'a railing along the front only (the sides have floor 2\'s porch walls)');
  const r=autoBuild(q,catalog,joints,spans);assert.equal(r.buildable,true);
  assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-setback-front')),'a beam under the new wall');
});

test('switching a house with a balcony over rooms to an L keeps the balcony',()=>{
  const q=withSetback(floors(2),{}),r=fitShape(q,'l');
  assert.ok(r.project.shell.footprint,'it is L-shaped');assert.equal(r.project.shell.recess.front.startFloor,2);
  assert.doesNotThrow(()=>buildBuilderProject(r.project,catalog,joints));
});

test('moving the step back up a floor gives floor 2 its end back; its rooms stay where they were',()=>{
  const q=autoBuild(withSetback(floors(3),{}),catalog,joints,spans).project,sh=structuredClone(q.shell);sh.recess.front.startFloor=sh.recess.front.balconyFloor=3;
  const n=changeShell(q,sh).project;
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(n.shell,2))),[0,360]);assert.equal(xs(getFloor(n,2).rooms[0].polygon)[0],0,'the room grows into the end');
  assert.deepEqual(getFloor(n,1).rooms.map(r=>r.polygon),getFloor(q,1).rooms.map(r=>r.polygon));
});
