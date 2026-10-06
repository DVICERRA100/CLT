import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createBuilderProject,applyBuilderCommand,addMissingStairs} from './builder-model.mjs';
import {stairGeometry,stairProblem,stairShapeProblem,straightCeilingIn,autoPlaceStair,fitStairNear,reversedStair,turnedStair,STAIR_RULES,HEADER_DEPTH_IN} from './builder-stairs.mjs';
import {starterProject} from './builder-starters.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoConstruct} from './builder-autobuild.mjs';
import {resizeHouse} from './builder-resize.mjs';
import {resizeFootprint} from './footprint.mjs';
import {defaults} from './model.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const house=(patch={},size={length:432,width:288})=>createBuilderProject(resizeFootprint({...structuredClone(defaults),...patch},size));
const overlaps=(a,b)=>Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>1e-6&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>1e-6;
const boxOf=poly=>({x0:Math.min(...poly.map(p=>p[0])),x1:Math.max(...poly.map(p=>p[0])),y0:Math.min(...poly.map(p=>p[1])),y1:Math.max(...poly.map(p=>p[1]))});

test('stair geometry follows the stair rules from the floor-to-floor height',()=>{
  const p=house({storyHeights:[108,108]}),g=stairGeometry(p.shell,1,{point:[100,50],axis:'x',dir:1,width:36});
  assert.ok(g.riserIn<=STAIR_RULES.maxRiserIn+1e-9);
  assert.ok(Math.abs(g.riserIn*g.risers-g.floorToFloorIn)<1e-9,'risers add up to the floor-to-floor height');
  assert.equal(g.treads,g.risers-1);assert.equal(g.runIn,g.treads*STAIR_RULES.treadIn);assert.equal(g.landing,false);
  // Every step outside the stairwell keeps 6′8″ under the header beam at the stairwell's low end.
  const clear=p.shell.storyHeights[0]-HEADER_DEPTH_IN,openFrom=g.runIn-g.openingLengthIn;
  for(const s of g.steps.filter(s=>s.start<openFrom-1e-9))assert.ok(clear-s.top>=STAIR_RULES.headroomIn-1e-6);
  // A tall storey needs a landing partway up.
  const tall=stairGeometry(house({storyHeights:[156,108]}).shell,1,{point:[100,50],axis:'x',dir:1,width:36});
  assert.equal(tall.landing,true);assert.equal(tall.steps.filter(s=>s.landing).length,1);
});

test('a stair must fit: floor above, inside the house, clear of walls',()=>{
  const one=house();assert.match(stairProblem(one,1,{id:'s',point:[100,50],axis:'x',dir:1,width:36}),/floor above/);
  const two=house({storyHeights:[108,108]});
  assert.match(stairProblem(two,1,{id:'s',point:[400,50],axis:'x',dir:1,width:36}),/outside/);
  assert.match(stairProblem(two,1,{id:'s',point:[100,50],axis:'x',dir:1,width:30}),/3′ wide/);
  assert.equal(stairProblem(two,1,{id:'s',point:[100,50],axis:'x',dir:1,width:36}),null);
  const walled=applyBuilderCommand(two,{type:'addWall',level:1,a:[180,0],b:[180,120]});
  assert.throws(()=>applyBuilderCommand(walled,{type:'addStair',level:1,point:[100,50],axis:'x',dir:1}),/through a wall/);
});

test('the two-storey starters come with a stair in a sensible place, and the floor above is cut around it',()=>{
  for(const id of ['family','carriage']){
    const p=starterProject(id),st=p.architecture.floors[0].stairs?.[0];
    assert.ok(st,id+' has a stair');assert.equal(stairProblem(p,1,st),null);
    const built=buildBuilderProject(p,catalog,joints),opening=stairGeometry(p.shell,1,st).opening;
    const floorPieces=built.model.pieces.filter(x=>x.application==='floor'&&x.storyIndex===0);
    assert.ok(floorPieces.length>0);
    for(const piece of floorPieces)assert.ok(!overlaps(boxOf(piece.polygon),opening),id+': floor piece '+piece.id+' covers the stairwell');
    assert.equal(built.quantities.stairs.length,1);
  }
  // The family stair stands in the living room, against the kitchen wall, not in a bedroom or bath.
  const fam=starterProject('family'),g=stairGeometry(fam.shell,1,fam.architecture.floors[0].stairs[0]);
  assert.ok(g.footprint.x0>=72&&g.footprint.x1<=260,'inside the living room');
});

test('the solver frames the stairwell with header beams and keeps their posts off the stair',()=>{
  const p=starterProject('family'),r=autoConstruct(p,catalog,joints,spans);
  assert.equal(r.buildable,true);
  const headers=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-stair-'));
  assert.ok(headers.length>=1,'stairwell headers added');
  const st=r.project.architecture.floors[0].stairs[0],g=stairGeometry(r.project.shell,1,st);
  for(const a of headers){
    assert.equal(a.supportedFloor,2);
    for(const c of a.columns){const pt=a.axis==='length'?[c.at,a.position]:[a.position,c.at],post={x0:pt[0]-3,x1:pt[0]+3,y0:pt[1]-3,y1:pt[1]+3};
      assert.ok(!overlaps({...post,x0:post.x0+1,x1:post.x1-1,y0:post.y0+1,y1:post.y1-1},g.footprint),'post '+c.id+' stands on the stair');}
  }
  assert.ok(r.decisions.some(d=>d.title==='Stair opening headers'));
});

test('stairs move out of the way of edits, follow resizes, and leave with their floor',()=>{
  let p=addMissingStairs(house({storyHeights:[108,108]}));const st=p.architecture.floors[0].stairs[0];
  const g=stairGeometry(p.shell,1,st),mid=st.axis==='x'?[(g.footprint.x0+g.footprint.x1)/2,0]:[0,(g.footprint.y0+g.footprint.y1)/2];
  // A wall drawn through the stair moves the stair, keeping its id.
  const wall=st.axis==='x'?{a:[mid[0],0],b:[mid[0],288]}:{a:[0,mid[1]],b:[432,mid[1]]};
  const walled=applyBuilderCommand(p,{type:'addWall',level:1,...wall}),moved=walled.architecture.floors[0].stairs?.[0];
  assert.ok(moved&&moved.id===st.id);assert.equal(stairProblem(walled,1,moved),null);
  // A smaller house keeps a stair that fits.
  const small=resizeHouse(p,{length:300,width:220});
  const kept=small.architecture.floors[0].stairs?.[0];assert.ok(kept);assert.equal(stairProblem(small,1,kept),null);
  // One floor: no stair.
  const shell={...structuredClone(p.shell),storyHeights:[108]};
  const single=applyBuilderCommand(p,{type:'setShell',shell});assert.equal(single.architecture.floors[0].stairs,undefined);
  assert.equal(autoPlaceStair(single,1),null);
});

test('a door drags along its wall and onto another wall, keeping its size where it fits',()=>{
  let p=createBuilderProject();p=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'door',point:[100,0]});
  const id=p.architecture.floors[0].openings[0].id;
  p=applyBuilderCommand(p,{type:'moveOpening',level:1,id,point:[150,6]});
  let o=p.architecture.floors[0].openings[0];assert.deepEqual(o.center,[150,0]);assert.equal(o.axis,'x');
  // Dragged near the end wall it turns onto that wall.
  p=applyBuilderCommand(p,{type:'moveOpening',level:1,id,point:[355,100]});
  o=p.architecture.floors[0].openings[0];assert.equal(o.axis,'y');assert.equal(o.center[0],360);assert.equal(o.width,36);
  assert.throws(()=>applyBuilderCommand(p,{type:'moveOpening',level:1,id,point:[180,100]}),/onto a wall/);
});

test('a quarter-turn stair climbs two flights at right angles round a square landing',()=>{
  const shell=house({storyHeights:[108,108]}).shell,base={point:[200,40],axis:'x',dir:1,width:36};
  const straight=stairGeometry(shell,1,{...base,shape:'straight'});
  for(const [shape,turnTo] of [['left',[0,1]],['right',[0,-1]]]){
    const g=stairGeometry(shell,1,{...base,shape});
    assert.equal(g.risers,straight.risers,'the same rise');assert.equal(g.treads,straight.treads-1,'one tread becomes the landing');
    const land=g.steps.find(s=>s.landing);assert.equal(land.x1-land.x0,36);assert.equal(land.y1-land.y0,36);
    // The flights meet the landing on two of its sides: the second flight leaves at right angles.
    const lastLeg=[g.path.at(-1)[0]-g.path.at(-2)[0],g.path.at(-1)[1]-g.path.at(-2)[1]].map(Math.sign);
    assert.deepEqual(lastLeg,turnTo,shape);
    // Steps climb one riser at a time and never overlap.
    g.steps.forEach((s,i)=>assert.ok(Math.abs(s.top-(i+1)*g.riserIn)<1e-9));
    for(let i=0;i<g.steps.length;i++)for(let j=i+1;j<g.steps.length;j++)assert.ok(!overlaps(g.steps[i],g.steps[j]),shape+' steps '+i+' and '+j);
    // The footprint is an L: the corner beside the lower flight is left as floor.
    const area=g.footprints.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0),box=(g.footprint.x1-g.footprint.x0)*(g.footprint.y1-g.footprint.y0);
    assert.ok(area<box-36*36,'the L leaves its corner free');
    assert.ok(g.openings.every(o=>g.footprints.some(f=>o.x0>=f.x0-1e-9&&o.x1<=f.x1+1e-9&&o.y0>=f.y0-1e-9&&o.y1<=f.y1+1e-9)),'the stairwell is over the stair');
  }
});

test('the landing can move up or down a step at a time, within the rise rules',()=>{
  const shell=house({storyHeights:[108,108]}).shell,st={point:[200,40],axis:'x',dir:1,width:36,shape:'landing'},g=stairGeometry(shell,1,st);
  assert.equal(g.landingAt,Math.ceil(g.risers/2));
  const low=stairGeometry(shell,1,{...st,landingAt:3});assert.equal(low.landingAt,3);assert.equal(low.steps[2].landing,true);
  assert.equal(stairShapeProblem(shell,1,{...st,landingAt:1}),'The landing needs at least two steps above and below it.');
  // A tall storey cannot go straight, and a landing too near either end leaves one flight too tall.
  const tall=house({storyHeights:[200,108]}).shell;
  assert.match(stairShapeProblem(tall,1,{...st,shape:'straight'}),/needs a landing/);
  assert.equal(stairShapeProblem(tall,1,{...st}),null);
  assert.match(stairShapeProblem(tall,1,{...st,landingAt:2}),/nearer the middle/);
});

test('reversing or turning a shaped stair keeps it on the same floor area, and shapes survive the model',()=>{
  const p=house({storyHeights:[108,108]});
  for(const shape of ['straight','landing','left','right']){
    const st={point:[200,40],axis:'x',dir:1,width:36,shape,landingAt:shape==='straight'?undefined:6},r=reversedStair(p.shell,1,st);
    assert.deepEqual(stairGeometry(p.shell,1,r).footprint,stairGeometry(p.shell,1,st).footprint,shape);
    if(shape==='left'||shape==='right')assert.equal(r.shape,shape==='left'?'right':'left');
    const t=turnedStair(p.shell,1,st),[a,b]=[st,t].map(s=>stairGeometry(p.shell,1,s).footprint);
    assert.ok(Math.abs((a.x0+a.x1)-(b.x0+b.x1))<.25&&Math.abs((a.y0+a.y1)-(b.y0+b.y1))<.25,'turns about its middle');
  }
  let q=applyBuilderCommand(p,{type:'addStair',level:1,point:[200,40],axis:'x',dir:1,shape:'left',landingAt:6});
  const id=q.architecture.floors[0].stairs[0].id;assert.equal(q.architecture.floors[0].stairs[0].shape,'left');
  q=applyBuilderCommand(q,{type:'setStair',level:1,id,patch:{shape:null,landingAt:null}});
  assert.deepEqual(Object.keys(q.architecture.floors[0].stairs[0]).sort(),['axis','dir','id','point','width'],'null clears the choice');
  assert.throws(()=>applyBuilderCommand(q,{type:'setStair',level:1,id,patch:{shape:'spiral'}}),/straight stair/);
  // The floor above is cut only over the stair's pieces.
  q=applyBuilderCommand(q,{type:'setStair',level:1,id,patch:{shape:'left'}});
  const built=buildBuilderProject(q,catalog,joints),g=stairGeometry(q.shell,1,q.architecture.floors[0].stairs[0]);
  for(const piece of built.model.pieces.filter(x=>x.application==='floor'&&x.storyIndex===0))for(const o of g.openings)assert.ok(!overlaps(boxOf(piece.polygon),o),piece.id);
});

test('a shaped stair that has to move keeps its shape when it still fits',()=>{
  const p=applyBuilderCommand(house({storyHeights:[108,108]}),{type:'addStair',level:1,point:[300,40],axis:'x',dir:1,shape:'left'});
  const q=resizeHouse(p,{length:360,width:288});
  assert.equal(q.architecture.floors[0].stairs[0].shape,'left');assert.equal(stairProblem(q,1,q.architecture.floors[0].stairs[0]),null);
});

test('a turning stair is framed along its L: no header crosses the stairwell and every post stands beside the stair',()=>{
  const p=starterProject('family'),st=p.architecture.floors[0].stairs[0];let tried=0;
  for(const shape of ['left','right']){
    const fit=fitStairNear(p,1,{...st,shape},{radius:360});if(!fit)continue;tried++;
    const q=applyBuilderCommand(p,{type:'setStair',level:1,id:st.id,patch:{point:fit.point,shape}});
    const r=autoConstruct(q,catalog,joints,spans),g=stairGeometry(r.project.shell,1,r.project.architecture.floors[0].stairs[0]);
    const headers=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-stair-'));
    for(const a of headers){
      // A header may sit on the stairwell's edge, never run on through it: no point of its line has stairwell on both sides.
      const inOpening=pt=>g.openings.some(o=>pt[0]>=o.x0&&pt[0]<=o.x1&&pt[1]>=o.y0&&pt[1]<=o.y1);
      for(let v=a.start+.5;v<a.end;v++){const at=(d)=>a.axis==='length'?[v,a.position+d]:[a.position+d,v];
        assert.ok(!(inOpening(at(-1))&&inOpening(at(1))),shape+' '+a.id+' runs through the stairwell at '+v);}
      for(const c of a.columns){const pt=a.axis==='length'?[c.at,a.position]:[a.position,c.at],box={x0:pt[0]-c.width/2,x1:pt[0]+c.width/2,y0:pt[1]-c.depth/2,y1:pt[1]+c.depth/2};
        for(const fp of g.footprints)assert.ok(!overlaps(box,fp),shape+' post '+c.id+' stands on the stair');}
    }
  }
  assert.equal(tried,2,'both turns fit somewhere in the family house');
});

test('a straight stair fits under the ceiling the card offers, whichever floor panel is chosen',()=>{
  const cap=straightCeilingIn(1);
  for(const floorPly of ['TL300S','TL500S','TL700S']){const shell=house({storyHeights:[cap,108],floorPly}).shell;
    assert.equal(stairShapeProblem(shell,1,{point:[200,40],axis:'x',dir:1,width:36,shape:'straight'}),null,floorPly);}
  assert.match(stairShapeProblem(house({storyHeights:[cap+3,108],floorPly:'TL700S'}).shell,1,{point:[200,40],axis:'x',dir:1,width:36,shape:'straight'}),/needs a landing/);
});

test('a stair can be placed where the owner clicks, and only below the top floor',async()=>{
  const {stairAt}=await import('./builder-stairs.mjs');
  const p=starterProject('family'),f=p.architecture.floors[0],q=applyBuilderCommand(p,{type:'remove',level:1,id:f.stairs[0].id});
  const st=stairAt(q,1,[150,150]);assert.equal(st.reason,undefined);assert.equal(stairProblem(q,1,{...st,id:'x'},{ignoreId:null}),null);
  const g=stairGeometry(q.shell,1,st);assert.ok(Math.hypot((g.footprint.x0+g.footprint.x1)/2-150,(g.footprint.y0+g.footprint.y1)/2-150)<130,'near the click');
  assert.doesNotThrow(()=>applyBuilderCommand(q,{type:'addStair',level:1,...st}));
  assert.match(stairAt(q,2,[150,150]).reason,/top floor/);
});
