import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBuilderCommand,getFloor,placeOpening} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';

// The family home's Living/Kitchen wall runs along y at x = 260 from y = 0 to 170 (floor 1).
const wallPoint=(y,dx=-12)=>[260+dx,y];

test('the side of the wall you point from picks the swing; the hinge goes on the end nearer a corner',()=>{
  const p=starterProject('family'),a=placeOpening(p,1,'door',wallPoint(60,-12)),b=placeOpening(p,1,'door',wallPoint(60,12));
  assert.ok(a.ok&&b.ok);assert.notEqual(a.swing,b.swing,'pointing from the other room swings the other way');
  assert.equal(placeOpening(p,1,'door',[248,30]).hinge,'left','near the low end');assert.equal(placeOpening(p,1,'door',[248,140]).hinge,'right','near the high end');
});

test('a door snaps to the middle of its wall, follows the pointer to the inch, and stays clear of the ends',()=>{
  const p=starterProject('blank'),w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[1]===0&&w.b[1]===0),lo=Math.min(w.a[0],w.b[0]),hi=Math.max(w.a[0],w.b[0]),mid=(lo+hi)/2;
  assert.equal(placeOpening(p,1,'door',[mid+4.3,10]).center[0],mid,'within 6″ of the middle it snaps there');
  assert.equal(placeOpening(p,1,'door',[mid+40.3,10]).center[0],mid+40,'otherwise to the inch');
  const atEnd=placeOpening(p,1,'door',[lo+14,6]);assert.ok(atEnd.ok&&atEnd.center[0]-18>=lo+4+4.125-1e-6,'kept clear of the corner');
  assert.ok(atEnd.gaps[0]>=8,'the gap to the corner is reported');
});

test('doors never overlap: a click on a door slides to the nearest free spot, or says there is no room',()=>{
  let p=starterProject('blank');const w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[1]===0&&w.b[1]===0),mid=(w.a[0]+w.b[0])/2;
  p=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:[mid,10]});
  const again=placeOpening(p,1,'door',[mid+5,10]),d=getFloor(p,1).openings[0];
  assert.ok(again.ok);assert.ok(Math.abs(again.center[0]-d.center[0])>=36+4-1e-6,'slid clear of the first door');
  for(let i=0;i<20;i++){const r=placeOpening(p,1,'door',[mid,10]);if(!r.ok){assert.match(r.reason,/No room for a 3′ door/);return;}p=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:r.center.map((v,k)=>k===1?10:v)});}
  assert.fail('the wall should fill up');
});

test('dragging a door keeps its swing on its wall and never lands on another opening',()=>{
  let p=starterProject('blank');const w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[1]===0&&w.b[1]===0),mid=(w.a[0]+w.b[0])/2;
  p=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:[mid-60,10],swing:'out'});p=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'window',point:[mid+60,10]});
  const door=getFloor(p,1).openings.find(o=>o.kind==='door');
  const q=applyBuilderCommand(p,{type:'moveOpening',level:1,id:door.id,point:[mid+60,10]}),moved=getFloor(q,1).openings.find(o=>o.id===door.id),win=getFloor(q,1).openings.find(o=>o.kind==='window');
  assert.equal(moved.swing,'out','it keeps its swing on the same wall');
  assert.ok(Math.abs(moved.center[0]-win.center[0])>=(36+36)/2+4-1e-6,'it stops beside the window');
});

test('a point with no wall within 3′ places nothing, and the command says why in words',()=>{
  const p=starterProject('family');assert.equal(placeOpening(p,1,'door',[130,100]),null);
  assert.throws(()=>applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:[130,100]}),/Point at a wall/);
});
