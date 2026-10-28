// Beams over a stair: a beam the owner draws, drags or extends may not cross the stairwell cut in the floor above or
// hang into the stair's 6′8″ headroom; the refusal says so and carries one-click fixes. The app's stair headers stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBuilderCommand,getFloor} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {beamStairConflict,beamStairCheck,drawnBeamStairFix,sizedDrawnBeam} from './builder-beams.mjs';
import {stairGeometry,stairBeamConflict,STAIR_RULES} from './builder-stairs.mjs';
import {builderPreviewCommand,builderGestureCommand} from './builder-canvas.mjs';

// The family starter: a straight stair on floor 1 climbing along y, its stairwell cut in floor 2; front porch to x=72.
const house=()=>starterProject('family');
const stairOf=p=>{const st=getFloor(p,1).stairs[0];return {st,g:stairGeometry(p.shell,1,st)};};
const beam=(over={})=>({id:'support-1',supportedFloor:2,axis:'width',position:300,start:4.125,end:283.875,kind:'beam_columns',beam:{material:'glulam',width:5.125,depth:12},columns:[],...over});
const rectOf=a=>{const w=a.beam.width/2;return a.axis==='length'?{x0:a.start,x1:a.end,y0:a.position-w,y1:a.position+w}:{x0:a.position-w,x1:a.position+w,y0:a.start,y1:a.end};};
const overlaps=(r,o)=>Math.min(r.x1,o.x1)-Math.max(r.x0,o.x0)>.5&&Math.min(r.y1,o.y1)-Math.max(r.y0,o.y0)>.5;

test('a beam across the stairwell or low over the steps conflicts; one beside it or a 12″ header at its edge does not',()=>{
  const p=house(),{st,g}=stairOf(p),o=g.openings[0],mid=(o.x0+o.x1)/2,clear=p.shell.storyHeights[0];
  assert.equal(stairBeamConflict(p.shell,1,[st],rectOf(beam({position:mid})),12)?.kind,'stairwell');
  assert.equal(stairBeamConflict(p.shell,1,[st],rectOf(beam({position:o.x0-30})),24),null,'beside the stair the room keeps its own headroom');
  // Just outside the stairwell's low edge, across the climb: the 12″ the stairwell is cut for passes, a deeper beam does not.
  const edge=beam({axis:'length',position:o.y0-2.5625,start:76.125,end:427.875});
  assert.equal(stairBeamConflict(p.shell,1,[st],rectOf(edge),12),null);
  const deep=stairBeamConflict(p.shell,1,[st],rectOf(edge),18);assert.equal(deep?.kind,'headroom');
  for(const step of deep.steps)assert.ok(clear-18-step.top<STAIR_RULES.headroomIn);
  // Touching the stairwell's edge is fine.
  assert.equal(stairBeamConflict(p.shell,1,[st],{x0:o.x1,x1:o.x1+5,y0:o.y0,y1:o.y1},12),null);
});

test('the app’s own stair headers frame the stairwell and stay allowed, unless the owner moves one',()=>{
  const p=house(),{st,g}=stairOf(p),o=g.openings[0],header=beam({id:`auto-stair-${st.id}-a`,axis:'length',position:o.y0+1,start:o.x0-20,end:o.x1+20});
  assert.equal(beamStairConflict(p,header),null);
  assert.equal(beamStairConflict(p,header,{edited:true})?.kind,'stairwell');
});

test('a refused beam offers fixes that clear the stair, keep posts off the treads and apply as one step',()=>{
  const p=applyBuilderCommand(house(),{type:'addSupport',level:1,assembly:beam()}),{g}=stairOf(p),o=g.openings[0];
  const moved=applyBuilderCommand(p,{type:'moveSupport',level:1,id:'support-1',delta:[(o.x0+o.x1)/2-300,0]}),a=moved.shell.supportLayout.assemblies.find(x=>x.id==='support-1');
  const check=beamStairCheck(moved,a,{base:p,id:'support-1',edited:true});
  assert.equal(check.kind,'stairwell');assert.match(check.message,/stairwell/);assert.doesNotMatch(check.message,/support-|auto-|undefined/);
  const labels=check.fixes.map(f=>f.label);assert.ok(labels.includes('Move it to the stairwell’s edge'),labels.join());assert.ok(labels.includes('Stop it at the stairwell'),labels.join());
  for(const f of check.fixes){
    assert.ok(['addSupport','batch'].includes(f.command.type),'one command, so one Undo step');
    const next=applyBuilderCommand(p,f.command),fixed=next.shell.supportLayout.assemblies.find(x=>x.id===f.id);
    assert.equal(f.id,'support-1','the owner’s beam keeps its id');assert.equal(next.shell.supportLayout.assemblies.filter(x=>x.id==='support-1').length,1);
    assert.equal(beamStairConflict(next,fixed),null,f.label+' clears the stair');
    for(const r of g.openings)assert.ok(!overlaps(rectOf(fixed),r));
    for(const c of fixed.columns){const pt=fixed.axis==='length'?[c.at,fixed.position]:[fixed.position,c.at];assert.ok(!g.footprints.some(r=>pt[0]>r.x0+.5&&pt[0]<r.x1-.5&&pt[1]>r.y0+.5&&pt[1]<r.y1-.5),'no post on the treads');}
  }
  const edge=check.fixes.find(f=>f.label==='Move it to the stairwell’s edge').assembly;
  assert.ok(Math.abs(edge.position+edge.beam.width/2-o.x0)<.01||Math.abs(edge.position-edge.beam.width/2-o.x1)<.01,'it sits on the stairwell’s edge');
});

test('a deep beam low over the steps is moved clear of the headroom, not just to the stairwell edge',()=>{
  const p=house(),{g}=stairOf(p),o=g.openings[0],a=beam({id:'support-4',axis:'length',position:o.y0-6,start:76.125,end:427.875,beam:{material:'glulam',width:5.125,depth:21}});
  const check=beamStairCheck(p,a,{id:null});assert.equal(check.kind,'headroom');assert.match(check.message,/6′ 8″/);
  assert.ok(check.fixes.length);for(const f of check.fixes){const next=applyBuilderCommand(p,f.command);assert.equal(beamStairConflict(next,next.shell.supportLayout.assemblies.find(x=>x.id===f.id)),null);}
});

test('the drag preview refuses a beam over the stairwell in words and carries the fix; elsewhere it is allowed',()=>{
  const p=applyBuilderCommand(house(),{type:'addSupport',level:1,assembly:beam()}),{g}=stairOf(p),o=g.openings[0];
  const bad=builderPreviewCommand(p,{type:'moveSupport',level:1,id:'support-1',delta:[(o.x0+o.x1)/2-300,0]});
  assert.equal(bad.valid,false);assert.match(bad.message,/stairwell/);assert.ok(bad.stairFix?.command&&bad.stairFix.label&&bad.stairFix.message);
  assert.equal(builderPreviewCommand(p,{type:'moveSupport',level:1,id:'support-1',delta:[36,0]}).valid,true);
  // Drawn across the climb just below the stairwell: the beam runs wall to wall over the first steps, and the depth it
  // needs for that span hangs into the headroom, so it is refused with a fix.
  const h=house(),y=o.y0-14,across=builderGestureCommand(h,1,{kind:'beam',start:[300,y]},[400,y]),sized=sizedDrawnBeam(h,1,[300,y],[400,y]),depth=(sized.command.commands??[sized.command]).at(-1).assembly.beam.depth;
  assert.ok(depth>20.5,'this span needs a deep beam ('+depth+'″)');
  const pre=builderPreviewCommand(h,across);
  assert.equal(pre.valid,false);assert.match(pre.message,/headroom/);assert.ok(pre.stairFix);
  const next=applyBuilderCommand(h,pre.stairFix.command);assert.equal(beamStairConflict(next,next.shell.supportLayout.assemblies.find(x=>x.id===pre.stairFix.id)),null);
});

test('a beam drawn along the stairwell is refused with a one-click version beside it',()=>{
  const p=house(),{g}=stairOf(p),o=g.openings[0],y=(o.y0+o.y1)/2;
  assert.throws(()=>builderGestureCommand(p,1,{kind:'beam',start:[o.x0+4,y]},[o.x1-4,y+1]),e=>Boolean(e.stairFix?.command)&&/stairwell/.test(e.message));
  const fix=drawnBeamStairFix(p,1,[o.x0+4,y],[o.x1-4,y]);assert.match(fix.label,/beside the stairwell/);
  const next=applyBuilderCommand(p,fix.command),added=next.shell.supportLayout.assemblies.find(x=>x.id===fix.id);
  assert.equal(beamStairConflict(next,added),null);assert.ok(sizedDrawnBeam(p,1,[o.x0+4,y],[o.x1-4,y]).reason,'the stroke itself is still refused');
});
