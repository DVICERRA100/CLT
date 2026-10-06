import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBuilderCommand} from './builder-model.mjs';
import {starterProject,starters} from './builder-starters.mjs';
import {designIssues,addAccessDoors,reachableRooms,roomChanges,frontDoorCommand} from './builder-notices.mjs';

test('every starter can be walked through once the app adds its inside doors',()=>{
 for(const {id} of starters.filter(s=>s.id!=='blank')){
  const p=addAccessDoors(starterProject(id));
  assert.deepEqual(designIssues(p).filter(i=>i.id.startsWith('issue:access')),[],id+' has a way into every room');
  for(const f of p.architecture.floors)assert.equal(reachableRooms(p).get(f.level).size,f.rooms.length,id+' floor '+f.level);
 }
});

test('a room with no door says so, and its one fix is a single Undo step that reaches it',()=>{
 const p=starterProject('family'),issue=designIssues(p).find(i=>i.title==='Office has no way in');
 assert.ok(issue?.fix,'the office offers a fix');
 const after=applyBuilderCommand(p,issue.fix.command);
 assert.ok(reachableRooms(after).get(1).has(issue.objectIds[0]));
 assert.ok(!designIssues(after).some(i=>i.title==='Office has no way in'));
 // Doors only: no room, wall or construction choice changes.
 const strip=x=>x.architecture.floors.map(f=>[f.rooms,f.walls]);
 assert.deepEqual(strip(after),strip(p));
});

test('an empty house asks for a front door and the fix puts one on the front',()=>{
 const p=starterProject('blank'),issue=designIssues(p)[0];
 assert.equal(issue.title,'No front door yet');
 const after=applyBuilderCommand(p,frontDoorCommand(p));
 assert.equal(designIssues(after).length,0);
});

test('deleting a shared wall reports which room joined which',()=>{
 const p=starterProject('family'),w=p.architecture.floors[0].walls.find(w=>w.id==='wall-30');
 const after=applyBuilderCommand(p,{type:'remove',level:1,id:w.id});
 assert.deepEqual(roomChanges(p,after).map(n=>n.text),['Bath joined Kitchen']);
});
