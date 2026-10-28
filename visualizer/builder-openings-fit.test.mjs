import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand,getFloor} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {fitOpenings,planHeaders,openingHost,headerLoad,carriedBy} from './builder-headers.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const cmd=(p,c)=>applyBuilderCommand(p,c);
const carriageWithGarage=()=>{
  let p=starterProject('carriage');
  p=cmd(p,{type:'remove',level:1,id:getFloor(p,1).openings.find(o=>o.kind==='double_door').id});
  return cmd(p,{type:'addOpening',level:1,kind:'garage_door',point:[264,0]});
};

test('an opening too wide for any header is narrowed by the least that works, said in the receipt, and Undo puts it back',()=>{
  const p=carriageWithGarage(),g=getFloor(p,1).openings.find(o=>o.kind==='garage_door'),session=createBuilderSession(p,catalog,joints);
  // A tall garage door under a floor and a roof leaves a 12 in header: 16 ft is more than it can span.
  const state=session.command({type:'setOpening',level:1,id:g.id,patch:{width:192,height:96}});
  const now=getFloor(state.project,1).openings.find(o=>o.id===g.id);
  assert.ok(now.width<192&&now.width>=96,'narrowed, not refused: '+now.width);
  assert.equal(now.height,96);
  const h=planHeaders(state.project).find(x=>x.openingId===g.id);
  assert.ok(h.ok&&h.spanIn===now.width,'a header fits the opening that is left');
  assert.equal(state.beamNotes.length,1);assert.match(state.beamNotes[0],/garage door is .* wide now/);
  assert.doesNotMatch(state.beamNotes[0],/header|span|psf|ply|null/i,'house words only');
  // The widest that works: one inch more does not.
  const wider=cmd(state.project,{type:'setOpening',level:1,id:g.id,patch:{width:now.width+1}});
  assert.equal(planHeaders(wider).find(x=>x.openingId===g.id).ok,false);
  // One edit, one Undo step.
  assert.equal(state.historyDepth,1);
  const back=session.undo();assert.equal(getFloor(back.project,1).openings.find(o=>o.id===g.id).width,getFloor(p,1).openings.find(o=>o.id===g.id).width);
  // Nothing to fit leaves the project untouched.
  assert.equal(fitOpenings(p).project,p);assert.deepEqual(fitOpenings(p).notes,[]);
});

test('an opening with no room above it is lowered just enough for the smallest header',()=>{
  const p=carriageWithGarage(),g=getFloor(p,1).openings.find(o=>o.kind==='garage_door');
  const tall=cmd(p,{type:'setOpening',level:1,id:g.id,patch:{height:104}});
  assert.equal(planHeaders(tall).find(x=>x.openingId===g.id).reason,'headroom');
  const fit=fitOpenings(tall),now=getFloor(fit.project,1).openings.find(o=>o.id===g.id);
  assert.equal(now.height,99,'lowered to leave the 9 in the smallest header needs');
  assert.match(fit.notes[0],/tall now/);
  assert.ok(planHeaders(fit.project).find(x=>x.openingId===g.id).ok);
});

test('headers follow the load: outside walls carry the roof or floor that bears on them, a wall parallel to the panels carries none',()=>{
  const p=starterProject('family'),f=getFloor(p,1);
  const loads=f.openings.map(o=>{const h=openingHost(p,1,o);return {o,host:h,carries:carriedBy(p,1,h.wall),load:headerLoad(p,1,o,h)};});
  assert.ok(loads.some(x=>x.carries.includes('roof')||x.carries.includes(2)),'some outside wall carries the floor or roof above');
  const none=loads.filter(x=>!x.carries.length);
  for(const x of none)assert.ok(x.load.totalPlf<250,'a wall that carries nothing only holds up itself');
  for(const x of loads.filter(x=>x.carries.length))assert.ok(x.load.totalPlf>400);
  // Stud partitions get a flat framing header, not a sized glulam one.
  const partition=cmd(p,{type:'addOpening',level:1,kind:'door',point:(w=>[(w.a[0]+w.b[0])/2,(w.a[1]+w.b[1])/2])(f.walls.find(x=>x.source!=='exterior'&&!x.open))});
  const opening=getFloor(partition,1).openings.at(-1);
  assert.equal(planHeaders(partition).find(h=>h.openingId===opening.id).framing,true);
});

test('every starter, with every opening, has a header that fits and builds without a held edit',()=>{
  for(const id of ['cabin','adu','family','ranch','carriage']){
    const p=starterProject(id);assert.ok(planHeaders(p).every(h=>h.ok),id);
    assert.equal(fitOpenings(p).project,p,id+': nothing needs narrowing');
  }
});
