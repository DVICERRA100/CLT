import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBuilderCommand} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {holdsFor,releaseAndRun,describeHold,lockedObjects} from './builder-holds.mjs';

const shared=p=>p.architecture.floors[0].walls.find(w=>w.source!=='exterior'&&!w.open&&w.roomIds.length===2);
const lock=(p,type,id)=>applyBuilderCommand(p,{type,level:1,id,patch:{locked:true}});

test('a wall that deletes freely has no holds',()=>{
 const p=starterProject('family'),w=shared(p);
 assert.equal(holdsFor(p,{type:'remove',level:1,id:w.id}),null);
});

test('deleting a wall names exactly the pins in the way and releasing them deletes it in one edit',()=>{
 let p=starterProject('family');const w=shared(p),[roomA]=w.roomIds;
 // An unrelated pin elsewhere must keep its pin.
 const other=p.architecture.floors[0].rooms.find(r=>!w.roomIds.includes(r.id));
 p=lock(p,'setRoom',roomA);p=lock(p,'setWall',w.id);p=lock(p,'setRoom',other.id);
 const c={type:'remove',level:1,id:w.id};
 assert.throws(()=>applyBuilderCommand(p,c),/locked/);
 const holds=holdsFor(p,c);
 assert.deepEqual(holds.map(h=>h.id).sort(),[roomA,w.id].sort());
 const after=applyBuilderCommand(p,releaseAndRun(holds,c));
 assert.ok(!after.architecture.floors[0].walls.some(x=>x.id===w.id));
 assert.ok(after.architecture.floors[0].rooms.find(r=>r.id===other.id).locked,'unrelated pin kept');
 assert.match(describeHold(holds.find(h=>h.kind==='room'),p).what,/keeps its size$/);
});

test('a failure that pins cannot explain is not offered as a release',()=>{
 let p=starterProject('family');const ext=p.architecture.floors[0].walls.find(w=>w.source==='exterior');
 p=lock(p,'setRoom',shared(p).roomIds[0]);
 assert.equal(holdsFor(p,{type:'remove',level:1,id:ext.id}),null);
 assert.equal(lockedObjects(p).length,1);
});
