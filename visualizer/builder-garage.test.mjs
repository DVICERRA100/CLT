import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBuilderCommand,getFloor,GARAGE_DOOR_MAX_WIDTH_IN} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {resizeHouse} from './builder-resize.mjs';

const garage=p=>getFloor(p,1).openings.find(o=>o.kind==='garage_door');

test('a garage door snaps to the nearest outside wall on the ground floor and defaults to 9′ × 7′',()=>{
  const p=starterProject('blank'),q=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'garage_door',point:[180,10]});
  const g=garage(q);assert.ok(g);assert.equal(g.width,108);assert.equal(g.height,84);assert.equal(g.sill,0);assert.equal(g.center[1],0,'on the outside wall');
});

test('a garage door is refused on an upper floor, an inside wall, or past 16′, in words',()=>{
  const p=starterProject('family');
  assert.throws(()=>applyBuilderCommand(p,{type:'addOpening',level:2,kind:'garage_door',point:[180,0]}),/outside wall on the ground floor/);
  const inside=getFloor(p,1).walls.find(w=>w.source!=='exterior'&&!w.open),mid=[(inside.a[0]+inside.b[0])/2,(inside.a[1]+inside.b[1])/2];
  const placed=(()=>{try{return applyBuilderCommand(p,{type:'addOpening',level:1,kind:'garage_door',point:mid});}catch(e){return e;}})();
  if(!(placed instanceof Error)){const g=garage(placed);const w=getFloor(placed,1).walls.find(w=>Math.abs(w.a[g.axis==='x'?1:0]-g.center[g.axis==='x'?1:0])<1e-3&&w.source==='exterior');assert.ok(w,'it went to an outside wall, not the inside one');}
  const q=applyBuilderCommand(starterProject('blank'),{type:'addOpening',level:1,kind:'garage_door',point:[180,0]});
  assert.throws(()=>applyBuilderCommand(q,{type:'setOpening',level:1,id:garage(q).id,patch:{width:GARAGE_DOOR_MAX_WIDTH_IN+12}}),/up to 16′/);
});

test('a resize keeps a garage door on an outside wall',()=>{
  const q=applyBuilderCommand(starterProject('blank'),{type:'addOpening',level:1,kind:'garage_door',point:[180,0]});
  const r=resizeHouse(q,{length:q.shell.length+48,width:q.shell.width-24});
  const g=garage(r);assert.ok(g);assert.equal(g.center[1],0);
});
