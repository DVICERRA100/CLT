// Supports on one line count together: a beam that ends where a load-bearing wall carries on along the same line
// reaches across the floor with it, so the panels above rest on both.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {applySliderPatch} from './builder-sliders.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {supportCarries,supportReach,drawnBeam,sizedDrawnBeam,beamEndRest,refitOwnerBeams} from './builder-beams.mjs';
import {lineCoverage} from './support-geometry.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const build=p=>buildBuilderProject(p,catalog,joints);
// A blank two-storey 40′ × 25′ house as the app plans it: floor panels span the length, so lines across the width carry.
let planned=null;
function house(){
  if(!planned){let p=starterProject('blank');p=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});
    planned=autoBuild(applySliderPatch(p,{length:480,width:300}).project,catalog,joints,spans).project;}
  return structuredClone(planned);
}
const beam=(start,end,columns=[])=>({id:'support-1',supportedFloor:2,axis:'width',position:260,start,end,kind:'beam_columns',beam:{material:'glulam',width:5.125,depth:12},columns});
const markedWall=(p,finish=null)=>{let q=applyBuilderCommand(p,{type:'addWall',level:1,a:[260,0],b:[260,150],support:true});const w=q.architecture.floors[0].walls.find(x=>x.support);
  if(finish)q=applyBuilderCommand(q,{type:'setWall',level:1,id:w.id,patch:{finish}});return q;};
const wallOf=p=>p.architecture.floors[0].walls.find(x=>x.support);
const beamOf=p=>p.shell.supportLayout.assemblies.find(a=>a.id==='support-1');

test('a short beam meeting a load-bearing wall on its line carries the floor with it; either alone does not',()=>{
  const base=house();assert.equal(base.shell.floorAxis,'length');
  const both=applyBuilderCommand(markedWall(base),{type:'addSupport',level:1,assembly:beam(150,295.875)}),b=build(both);
  assert.equal(supportCarries(both,b,{assembly:beamOf(both)}).carries,true,'the beam carries');
  assert.equal(supportCarries(both,b,{wall:wallOf(both),level:1}).carries,true,'and so does the wall');
  const lines=b.model.supports.bearingLines.filter(l=>Math.abs(l.position-260)<1e-6);
  assert.equal(lines.length,2);assert.ok(lines.every(l=>l.eligibleForPanelBays&&l.combinedWithAssemblyIds?.length===1));
  // The floor panels above split on the line, and the bay ends name both supports.
  const ends=b.model.supports.bays.flatMap(x=>x.endBearings).filter(e=>Math.abs(e.position-260)<1e-6);
  assert.ok(ends.length&&ends.every(e=>e.assemblyIds?.includes('support-1')),'the bay ends rest on the beam and the wall together');
  assert.equal(b.relationships.find(r=>r.architecturalId===wallOf(both).id).eligibleForPanelBays,true);
  assert.ok(b.findings.some(f=>f.id==='bearing-'+wallOf(both).id&&f.title==='Candidate bearing line affects panel bays'));
  // Alone, neither reaches across.
  const alone=applyBuilderCommand(base,{type:'addSupport',level:1,assembly:beam(150,295.875)}),c=supportCarries(alone,build(alone),{assembly:beamOf(alone)});
  assert.equal(c.carries,false);assert.match(c.why,/doesn’t reach across/);
  const wall=markedWall(base);assert.equal(supportCarries(wall,build(wall),{wall:wallOf(wall),level:1}).carries,false);
  // Deterministic: the same house builds byte-identically.
  assert.equal(JSON.stringify(build(both).quantities),JSON.stringify(b.quantities));
});

test('a gap along the line keeps it from carrying, and the card offers just the stretch to the wall',()=>{
  const p=applyBuilderCommand(markedWall(house()),{type:'addSupport',level:1,assembly:beam(160,295.875)}),c=supportCarries(p,build(p),{assembly:beamOf(p)});
  assert.equal(c.carries,false);assert.match(c.why,/doesn’t meet the wall or beam that carries on along its line/);
  assert.deepEqual(c.reach.map(v=>Math.round(v*1000)/1000),[150,295.875],'it only has to reach back to the wall');
  assert.deepEqual(supportReach(p,1,'width',260,{start:160,end:295.875,except:'support-1'}).map(v=>Math.round(v*1000)/1000),[150,295.875]);
  const r=supportReach(p,1,'width',260);assert.ok(r[0]<5&&r[1]>295,'without its own ends it is the whole floor');
  const met=applyBuilderCommand(p,{type:'setSupport',level:1,id:'support-1',patch:{start:150}});
  assert.equal(supportCarries(met,build(met),{assembly:beamOf(met)}).carries,true,'met, it carries');
});

test('a stud wall running on under the beam end still joins the line; a CLT wall the beam overlaps does not',()=>{
  const stud=applyBuilderCommand(markedWall(house()),{type:'addSupport',level:1,assembly:beam(140,295.875)}),b=build(stud);
  assert.equal(supportCarries(stud,b,{assembly:beamOf(stud)}).carries,true,'the stud wall is a support line where the beam isn’t');
  const piece=b.model.state.supportLayout.assemblies.find(a=>a.id.startsWith('architecture-1-'));assert.ok(piece&&Math.abs(piece.end-140)<1e-6,'mapped up to the beam');
  const clt=applyBuilderCommand(markedWall(house(),'wood'),{type:'addSupport',level:1,assembly:beam(140,295.875)});
  assert.equal(wallOf(clt).construction,'clt');
  assert.equal(supportCarries(clt,build(clt),{assembly:beamOf(clt)}).carries,false,'overlapping members never combine');
});

test('a beam drawn toward a load-bearing wall stops at it, rests on it with no post, and carries',()=>{
  const p=markedWall(house()),d=drawnBeam(p,1,[260,200],[260,250]);
  assert.equal(d.wallStop,true);assert.ok(Math.abs(d.assembly.start-150)<1e-6&&d.assembly.end>295,'from the wall’s end to the outside wall');
  assert.equal(beamEndRest(p,{...d.assembly},'start'),'wall_end','its end rests on the wall’s end');
  const s=sizedDrawnBeam(p,1,[260,200],[260,250]);assert.ok(s.ok);
  const q=applyBuilderCommand(p,s.command),a=q.shell.supportLayout.assemblies.find(x=>x.id===s.id);
  assert.ok(a.columns.every(c=>c.at>160),'no post at the end on the wall');
  assert.equal(supportCarries(q,build(q),{assembly:a}).carries,true);
  // A stroke over the wall still runs wall to wall, over it.
  const over=drawnBeam(p,1,[260,100],[260,250]);assert.equal(over.wallStop,false);assert.ok(over.assembly.start<5);
});

test('a beam resting on the end of the wall on its line follows that end when the wall is stretched',()=>{
  const p=applyBuilderCommand(markedWall(house()),{type:'addSupport',level:1,assembly:beam(150,295.875)}),w=wallOf(p);
  const q=applyBuilderCommand(p,{type:'stretchWall',level:1,id:w.id,end:'b',point:[260,120]}),{project:r}=refitOwnerBeams(p,q),a=beamOf(r);
  assert.ok(Math.abs(a.start-120)<1e-6,'the beam end moved with the wall end: '+a.start);
  assert.equal(supportCarries(r,build(r),{assembly:a}).carries,true);
});

test('planning keeps the owner’s line and adds no beam beside it',()=>{
  const p=applyBuilderCommand(markedWall(house()),{type:'addSupport',level:1,assembly:beam(150,295.875)}),r=autoBuild(p,catalog,joints,spans);
  assert.equal(r.buildable,true);
  const own=r.project.shell.supportLayout.assemblies.find(a=>a.id==='support-1');assert.ok(own,'the owner’s beam stays');
  assert.equal(supportCarries(r.project,r.built,{assembly:own}).carries,true);
  const beside=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-')&&a.supportedFloor===2&&a.axis==='width'&&Math.abs(a.position-260)<=24);
  assert.deepEqual(beside.map(a=>a.id),[],'no beam of the app’s on or beside the owner’s line');
});

test('line coverage joins touching stretches only',()=>{
  assert.deepEqual(lineCoverage([[150,300],[0,150]]),[[0,300]]);
  assert.deepEqual(lineCoverage([[0,149.5],[150,300]]),[[0,300]]);
  assert.deepEqual(lineCoverage([[0,140],[150,300]]),[[0,140],[150,300]]);
});

// One system underneath: a load-bearing wall built as a beam is the same kind of beam assembly as any other beam.
const plain=()=>{let p=starterProject('blank');p=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108],floorAxis:'length'}});return applySliderPatch(p,{length:360,width:300}).project;};
const drawWall=(p,a,b)=>{const q=applyBuilderCommand(p,{type:'addWall',level:1,a,b});return [q,q.architecture.floors[0].walls.find(w=>w.source!=='exterior'&&String(w.a)===String(a)&&String(w.b)===String(b)).id];};
const setWall=(p,id,patch)=>applyBuilderCommand(p,{type:'setWall',level:1,id,patch});

test('a load-bearing wall built as a beam on posts is a derived beam assembly with the same members and quantities',()=>{
  let [p,id]=drawWall(plain(),[180,24],[180,216]);p=setWall(p,id,{construction:'beam_posts',bearing:'candidate'});
  const b=build(p),a=b.model.state.supportLayout.assemblies.find(x=>x.id==='architecture-1-'+id);
  assert.ok(a&&a.kind==='beam_columns','the wall is a beam assembly underneath');assert.deepEqual(p.shell.supportLayout.assemblies.filter(x=>x.supportedFloor===2),[],'derived, never saved');
  assert.equal(b.quantities.timber.beamCount,1);assert.equal(b.quantities.timber.postCount,2);
  const parts=b.solids.parts.filter(x=>x.supportAssemblyId===a.id);assert.equal(parts.length,3);assert.ok(parts.every(x=>x.architecturalId===id&&x.floorLevel===1),'picked as the wall');
  const len=a.end-a.start;assert.ok(Math.abs(b.quantities.timber.volumeIn3-(len*6*12+2*6*6*96))<1e-6);
  // Alone it doesn't reach across; it says so the way a short beam does.
  assert.equal(b.relationships.find(r=>r.architecturalId===id).eligibleForPanelBays,false);
  assert.ok(b.findings.some(f=>f.id==='bearing-'+id&&f.title==='Candidate support needs a transfer strategy'));
  // Not load-bearing, it stays an ordinary wall-built beam.
  const n=build(setWall(p,id,{bearing:'nonbearing'}));assert.equal(n.model.state.supportLayout.assemblies.some(x=>x.id==='architecture-1-'+id),false);assert.equal(n.quantities.timber.beamCount,1);
});

test('a beam-on-posts wall and a stud wall on one line carry together, like any two supports',()=>{
  let [p,beamWall]=drawWall(plain(),[180,0],[180,150]);p=setWall(p,beamWall,{construction:'beam_posts',bearing:'candidate'});
  let [q,stud]=drawWall(p,[180,150],[180,300]);q=setWall(q,stud,{support:true});
  const b=build(q);
  for(const id of [beamWall,stud])assert.equal(b.relationships.find(r=>r.architecturalId===id).eligibleForPanelBays,true,id);
  assert.equal(supportCarries(q,b,{wall:q.architecture.floors[0].walls.find(w=>w.id===beamWall),level:1}).carries,true);
});
