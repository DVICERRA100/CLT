import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderProject,applyBuilderCommand} from './builder-model.mjs';
import {resizeHouse,resizeFromWallPush,refitForShell,changeShell,fitShape,axisMap} from './builder-resize.mjs';
import {footprintPreset,enclosureEdges} from './footprint.mjs';
import {defaults} from './model.mjs';

const area=r=>{const xs=r.polygon.map(p=>p[0]),ys=r.polygon.map(p=>p[1]);return (Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))/144;};
function carriage(){
  let p=createBuilderProject({...structuredClone(defaults),storyHeights:[108,108],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},back:null}});
  for(const c of [{type:'addRoom',level:1,a:[48,24],b:[168,96],name:'Workshop'},{type:'addZone',level:1,a:[192,24],b:[312,180],name:'Open garage'},{type:'addRoom',level:2,a:[48,24],b:[168,108],name:'Living'},{type:'addRoom',level:2,a:[168,24],b:[288,108],name:'Bedroom'}])p=applyBuilderCommand(p,c);
  return p;
}

test('axis maps keep rigid intervals and stretch the rest',()=>{
  const m=axisMap(100,150,[[20,40]]);
  assert.equal(m(0),0);assert.equal(m(100),150);assert.equal(m(40)-m(20),20);
  assert.throws(()=>axisMap(100,50,[[0,100]]),/Locked rooms leave no space/);
});

const rooms=p=>p.architecture.floors.flatMap(f=>f.rooms);
const named=(p,name)=>rooms(p).find(r=>r.name===name);
const sharedWallStays=q=>{const f2=q.architecture.floors[1],ids=['Living','Bedroom'].map(n=>f2.rooms.find(r=>r.name===n).id);
  assert.equal(f2.walls.filter(w=>!w.open&&ids.every(id=>w.roomIds.includes(id))).length,1,'the shared wall stays shared');};

test('growing the house extends it at the back: rooms in front keep their size and place',()=>{
  const p=carriage();
  for(const [length,width] of [[384,216],[480,288],[360,264]]){
    const q=resizeHouse(p,{length,width});
    assert.equal(q.shell.length,length);assert.equal(q.shell.width,width);
    for(const name of ['Workshop','Living','Bedroom'])assert.deepEqual(named(q,name).polygon,named(p,name).polygon,name+' keeps its size and place');
    assert.ok(rooms(q).reduce((n,r)=>n+area(r),0)>rooms(p).reduce((n,r)=>n+area(r),0),'the rooms at the back take the extra');
    sharedWallStays(q);
  }
});

test('dragging the front wall grows the front instead, so the back stays put',()=>{
  const p=carriage(),q=resizeHouse(p,{length:400,grow:'low'});
  for(const name of ['Workshop','Living','Bedroom']){const a=named(p,name).polygon,b=named(q,name).polygon;assert.deepEqual(b.map(v=>[v[0]-40,v[1]]),a,name+' moves back by the 40″ added in front');}
});

test('shrinking frees bands from the back forward, and stretches evenly only when nothing else fits',()=>{
  const p=carriage();
  // 72″ behind the bedroom: a 36″ cut leaves 36″, under the 6′ band minimum, so the bedroom band gives too.
  const q=resizeHouse(p,{length:324});
  assert.deepEqual(named(q,'Workshop').polygon,named(p,'Workshop').polygon,'the front keeps its rooms');
  assert.ok(area(named(q,'Bedroom'))<area(named(p,'Bedroom')),'the bedroom band absorbs part of the cut');
  sharedWallStays(q);
  for(const [length,width] of [[240,168],[180,144]]){const r=resizeHouse(p,{length,width});assert.equal(r.shell.length,length);for(const room of rooms(r))assert.ok(area(room)>0);sharedWallStays(r);}
});

test('a locked room keeps its size and the others absorb the change',()=>{
  const p=carriage(),living=p.architecture.floors[1].rooms.find(r=>r.name==='Living');
  const locked=applyBuilderCommand(p,{type:'setRoom',level:2,id:living.id,patch:{locked:true}});
  const q=resizeHouse(locked,{length:480,width:216});
  assert.equal(area(q.architecture.floors[1].rooms.find(r=>r.id===living.id)),area(living));
  const even=resizeHouse(locked,{length:200});
  assert.equal(area(even.architecture.floors[1].rooms.find(r=>r.id===living.id)),area(living),'even when every other band has to give');
  assert.throws(()=>resizeHouse(locked,{length:130}),/Locked rooms/);
});

test('only explicit footprint locks refuse a resize',()=>{
  const p=applyBuilderCommand(carriage(),{type:'setRequirements',patch:{lockWidth:true}});
  assert.throws(()=>resizeHouse(p,{width:240}),/width is locked/);
  assert.equal(resizeHouse(p,{length:400}).shell.length,400);
});

test('dragging an outside wall of a rectangle resizes the whole house',()=>{
  const p=carriage(),edge=enclosureEdges(p.shell).find(e=>Math.abs(e.start[0]-e.end[0])<1e-6&&Math.abs(e.start[0]-p.shell.length)<1e-6);
  const q=resizeFromWallPush(p,{id:edge.id,offsetIn:-48});
  assert.equal(q.shell.length,p.shell.length+48);
});

test('a deeper porch refits the rooms instead of blocking',()=>{
  const p=carriage(),shell={...structuredClone(p.shell),recess:{...structuredClone(p.shell.recess),front:{...p.shell.recess.front,depth:72}}};
  const q=refitForShell(p,shell);
  assert.equal(q.shell.recess.front.depth,72);assert.deepEqual(q.architecture.floors[1].rooms.filter(r=>['Living','Bedroom'].includes(r.name)).length,2);
});

// A plain two-room house: the most common first-session state.
function twoRooms(){
  let p=createBuilderProject();
  p=applyBuilderCommand(p,{type:'addRoom',level:1,a:[0,0],b:[144,216],name:'Living'});
  p=applyBuilderCommand(p,{type:'addRoom',level:1,a:[144,0],b:[360,216],name:'Bedroom'});
  return applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:[0,100]});
}
const withPorch=(p,end,kind,depth=72)=>{const s=structuredClone(p.shell),L=s.ridge==='length'?s.width:s.length;s.recess={...s.recess,[end]:kind==='none'?null:{depth,segment:kind==='part'?{start:0,width:L/2}:null,balconyFloor:null,accessRequired:true}};return changeShell(p,s);};

test('adding any porch to a house with rooms never refuses',()=>{
  const p=twoRooms();
  for(const end of ['front','back'])for(const kind of ['full','part']){
    const r=withPorch(p,end,kind);
    assert.equal(r.project.architecture.floors[0].rooms.length,2,end+' '+kind+' keeps both rooms');
    assert.equal(r.removed.length,0);
    assert.equal(r.project.architecture.floors[0].openings.length,1,end+' '+kind+' keeps the front door');
  }
  const full=withPorch(p,'front','full').project;
  assert.deepEqual(['Living','Bedroom'].map(n=>Math.round(area(full.architecture.floors[0].rooms.find(r=>r.name===n)))),[173,259],'full-width porches move rooms in proportion');
  assert.equal(withPorch(full,'front','none').project.architecture.floors[0].rooms.length,2,'removing the porch again works');
});

test('L and stepped shapes fit around rooms, trimming only when no corner is free',()=>{
  let p=createBuilderProject();p=applyBuilderCommand(p,{type:'addRoom',level:1,a:[240,120],b:[360,216],name:'Corner'});
  const r=fitShape(p,'l');
  assert.deepEqual(r.trimmed,[],'another corner avoids the room');
  assert.equal(area(r.project.architecture.floors[0].rooms[0]),area(p.architecture.floors[0].rooms[0]));
  const full=twoRooms();
  for(const kind of ['l','stepped','rectangle']){const s=fitShape(full,kind);assert.equal(s.removed.length,0,kind);assert.equal(s.project.architecture.floors[0].rooms.length,2,kind);}
  assert.ok(fitShape(full,'l').trimmed.length>=1,'a full plan is trimmed rather than refused');
});

test('an L or step bites the house itself, as big as keeps every room, and rooms make room',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),{effectiveEnclosure}=await import('./footprint.mjs');
  const enclosed=p=>Math.abs(effectiveEnclosure(p.shell).reduce((a,q,i,v)=>{const w=v[(i+1)%v.length];return a+q[0]*w[1]-w[0]*q[1];},0))/2/144;
  const family=starterProject('family');// front porch, rooms filling both floors
  for(const [kind,share] of [['l',.09],['stepped',.09]]){
    const r=fitShape(family,kind),cut=enclosed(family)-enclosed(r.project);
    assert.ok(cut>=share*family.shell.length*family.shell.width/144*.9,kind+' takes a real bite out of the house, not the porch ('+cut.toFixed(0)+' ft²)');
    assert.deepEqual(r.removed,[],kind+' keeps every room');
    for(const f of family.architecture.floors)assert.equal(r.project.architecture.floors[f.level-1].rooms.length,f.rooms.length,kind+' floor '+f.level);
    assert.ok(r.trimmed.length>0,'rooms got smaller to make room');
  }
});

test('a room that disappears into its neighbour during a shape change is reported as removed',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),family=starterProject('family'),s=structuredClone(family.shell);
  s.supportLayout.assemblies=s.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));
  // The biggest L at this corner leaves Bath 2 too small to be a room once rooms are rebuilt from the walls.
  const r=changeShell(family,{...footprintPreset(s,'l'),footprint:{...footprintPreset(s,'l').footprint,vertices:[[0,0],[259.2,0],[259.2,115.2],[432,115.2],[432,288],[0,288]]}});
  const gone=family.architecture.floors.flatMap(f=>f.rooms.filter(x=>!r.project.architecture.floors[f.level-1].rooms.some(y=>y.id===x.id)).map(x=>x.name));
  assert.ok(gone.length>0,'this corner does remove a room');
  assert.deepEqual([...r.removed].sort(),[...gone].sort());for(const n of r.removed)assert.ok(!r.trimmed.includes(n));
});

test('when the outline grows back, the rooms beside the regained corner stay themselves and one grows into it',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),ranch=starterProject('ranch');// an L
  for(const kind of ['rectangle','stepped']){const r=fitShape(ranch,kind);
    assert.deepEqual(r.removed,[],kind);
    assert.deepEqual(r.project.architecture.floors[0].rooms.map(x=>x.name).sort(),ranch.architecture.floors[0].rooms.map(x=>x.name).sort(),kind+' keeps every room');
    assert.ok(r.project.architecture.floors[0].rooms.some(x=>!/^Room \d+$/.test(x.name)&&area(x)>area(ranch.architecture.floors[0].rooms.find(y=>y.id===x.id))+1),kind+': a room grows into the new space');}
  let q=starterProject('cabin');for(const k of ['l','stepped','rectangle'])q=fitShape(q,k).project;
  assert.deepEqual(q.architecture.floors[0].rooms.map(x=>x.name).sort(),['Bath','Bedroom','Living'],'L, stepped and back to a box keeps the cabin’s rooms');
});

test('a full-width porch made part-width keeps the rooms where they are',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),full=withPorch(starterProject('cabin'),'back','full').project,r=withPorch(full,'back','part');
  assert.deepEqual(r.removed,[]);assert.deepEqual(r.project.architecture.floors[0].rooms.map(x=>x.name).sort(),['Bath','Bedroom','Living']);
  const bedroom=n=>n.architecture.floors[0].rooms.find(x=>x.name==='Bedroom');assert.ok(Math.abs(area(bedroom(r.project))-area(bedroom(full)))<1,'the bedroom stays its size');
});

test('a room set to keep its size is never trimmed by a shape change',()=>{
  const p=twoRooms(),[living,bedroom]=p.architecture.floors[0].rooms;
  const both=applyBuilderCommand(applyBuilderCommand(p,{type:'setRoom',level:1,id:living.id,patch:{locked:true}}),{type:'setRoom',level:1,id:bedroom.id,patch:{locked:true}});
  assert.throws(()=>fitShape(both,'l'),/keep its size/);
});

test('shape, porch and resize chain without blocking',()=>{
  let q=withPorch(twoRooms(),'front','full').project;q=fitShape(q,'l').project;q=resizeHouse(q,{length:420,width:240});
  assert.equal(q.architecture.floors[0].rooms.length,2);
});
