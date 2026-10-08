// Hip roof framing: beams under every hip and the ridge, posts where they meet, as takeoff members with real geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {validateSolid} from './solid.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {createSupportContext} from './support-context.mjs';
import {footprintPreset} from './footprint.mjs';
import {sizeBeam} from './beam-sizing.mjs';
import {areaLoads,loadsFor,MAX_RIDGE_DEPTH_IN} from './builder-sizing.mjs';
import {hipRoofFraming,hipRoofLines,hipRoofWings,HIP_PLACEHOLDER_IN} from './hip-framing.mjs';
import {autoBuild} from './builder-autobuild.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const shell=patch=>({...structuredClone(defaults),roof:'hip',pitch:6,...patch});
const run=p=>buildBuilderProject(p,catalog,joints);
const near=(a,b,t=1e-6,m='')=>assert.ok(Math.abs(a-b)<=t,`${m} ${a} != ${b}`);
const parts=b=>b.solids.parts.filter(p=>p.hipRole);

test('a hip roof gets a beam under every hip, a ridge beam between the peaks and a post at each peak',()=>{
  const s=shell({length:360,width:216}),b=run(createBuilderProject(s)),h=b.quantities.timber.hipFraming,ctx=createSupportContext(s);
  assert.equal(h.hipCount,4);assert.equal(h.ridgeCount,1);assert.equal(h.postCount,2);
  const ridge=h.items.find(x=>x.role==='ridge'),hips=h.items.filter(x=>x.role==='hip'),k=s.pitch/12;
  near(ridge.lengthIn,360-216,1e-6,'ridge runs between the peaks');
  for(const x of hips){near(x.planLengthIn,108*Math.SQRT2,1e-6,'corner to peak');near(x.lengthIn,Math.hypot(108*Math.SQRT2,108*k),1e-6,'along the slope');assert.equal(x.rests,'outside_wall');assert.equal(x.sizeStatus,'placeholder');}
  // Every member is a closed solid that stays under the roof panels and inside the house.
  assert.equal(parts(b).length,7,'4 hips, the ridge and 2 posts are solids');
  for(const p of parts(b)){assert.ok(validateSolid(p).valid,p.id);for(const v of p.vertices){assert.ok(v[2]<=ctx.heightAtWorld(v[0],v[1])+1e-6,p.id+' under the roof');assert.ok(v[0]>=-1e-6&&v[0]<=360+1e-6&&v[1]>=-1e-6&&v[1]<=216+1e-6);}}
  // Posts stand on the floor and reach the beams' underside where the hips meet.
  for(const p of parts(b).filter(p=>p.application==='column'))near(Math.min(...p.vertices.map(v=>v[2])),0,1e-6,'post on the ground floor');
});

test('the ridge is sized like a gable ridge; hips carry a stated placeholder no smaller than the ridge',()=>{
  const s=shell({length:480,width:240}),p=createBuilderProject(s),h=run(p).quantities.timber.hipFraming,ridge=h.items.find(x=>x.role==='ridge');
  const area=areaLoads(s,'roof',loadsFor(p)),trib=(240-createSupportContext(s).t)/2,expect=sizeBeam({spanIn:240,totalPlf:area.totalPsf*trib/12,livePlf:area.livePsf*trib/12,kind:'roof',maxDepthIn:MAX_RIDGE_DEPTH_IN});
  assert.equal(ridge.sizeStatus,'preliminary');assert.equal(ridge.widthIn,expect.widthIn);assert.equal(ridge.depthIn,expect.depthIn);
  for(const x of h.items.filter(x=>x.role==='hip')){assert.ok(x.widthIn>=Math.max(HIP_PLACEHOLDER_IN.widthIn,ridge.widthIn));assert.ok(x.depthIn>=Math.max(HIP_PLACEHOLDER_IN.depthIn,ridge.depthIn));}
  assert.equal(h.hipSectionSource,'placeholder');assert.ok(h.stillNeedsEngineer.some(x=>/hip beam sizes/.test(x)));
});

test('a square hip roof is a pyramid: four hips to one post, no ridge',()=>{
  const lines=hipRoofLines({x0:0,x1:240,y0:0,y1:240});assert.equal(lines.peaks.length,1);assert.equal(lines.ridge,null);
  const h=run(createBuilderProject(shell({length:240,width:240}))).quantities.timber.hipFraming;
  assert.equal(h.hipCount,4);assert.equal(h.ridgeCount,0);assert.equal(h.postCount,1);
});

test('hip framing is takeoff: counted with the beams and posts, and the panel takeoff does not change',()=>{
  const s=shell({storyHeights:[108,99]}),hip=run(createBuilderProject(s)),gable=run(createBuilderProject({...s,roof:'gable'}));
  const h=hip.quantities.timber.hipFraming,t=hip.quantities.timber;
  assert.equal(t.beamCount,h.hipCount+h.ridgeCount);assert.equal(t.postCount,h.postCount);near(t.volumeIn3,h.volumeIn3,1e-6);
  assert.equal(gable.quantities.timber.hipFraming,null,'other roofs have no hip framing');
  // Two storeys: the posts stand on the floor 2 panels, which needs design.
  assert.ok(h.needsDesign.some(x=>/floor 2 panels/.test(x)));
  for(const p of parts(hip).filter(p=>p.application==='column'))assert.equal(p.floorLevel,2);
  // Deterministic: the same house gives the same members.
  assert.deepEqual(run(createBuilderProject(s)).quantities.timber.hipFraming,h);
});

test('a stud outside corner gets a post under the hip end; an L outline frames only the hips over the house',()=>{
  const p=createBuilderProject(shell()),w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[0]===0&&w.b[0]===0);
  const h=run(applyBuilderCommand(p,{type:'setWall',level:1,id:w.id,patch:{construction:'framed'}})).quantities.timber.hipFraming;
  assert.equal(h.items.filter(x=>x.role==='hip'&&x.rests==='corner_post').length,2);assert.equal(h.items.filter(x=>x.at==='hip_end').length,2);
  const L=footprintPreset(shell({length:576,width:336}),'l'),b=run(createBuilderProject(L)),poly=L.footprint.vertices;
  const inside=([x,y])=>{let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;}return hit;};
  for(const p of parts(b))if(p.application==='beam'){const c=[0,1].map(i=>(Math.min(...p.vertices.map(v=>v[i]))+Math.max(...p.vertices.map(v=>v[i])))/2);assert.ok(inside(c),p.id+' over the house');assert.ok(validateSolid(p).valid);}
  assert.ok(b.quantities.timber.hipFraming.items.some(x=>x.role==='hip'&&x.planLengthIn<100),'the hip toward the missing corner stops at the wall it reaches');
});

test('framing follows each hip roof wing of a compound roof (as roof-wings.mjs supplies them)',()=>{
  // A compound roof as the combined branch hands it over: a gable main roof and one hip wing.
  const s=shell({length:400,width:300}),base=createSupportContext(s),k=.5,E=base.eaveZ;
  const rect={x0:0,x1:200,y0:200,y1:300},planes=[{a:0,b:k,c:E-k*200},{a:0,b:-k,c:E+k*300},{a:k,b:0,c:E-k*0},{a:-k,b:0,c:E+k*200}];
  const compound={segments:[{id:'main',st:{roof:'gable'},planes:[],rect:{x0:0,x1:400,y0:0,y1:200},ends:{lo:0,hi:400}},{id:'w1',st:{roof:'hip',ridge:'length'},planes,rect,ends:{lo:0,hi:200}}]};
  const z=(x,y)=>Math.min(...planes.map(p=>p.a*x+p.b*y+p.c)),ctx={...base,compoundRoof:compound,heightAtWorld:(x,y)=>y>=200?z(x,y):E};
  const wings=hipRoofWings(s,ctx);assert.deepEqual(wings.map(w=>w.id),['w1']);assert.deepEqual(wings[0].box,{x0:0,x1:200,y0:200,y1:300});
  const f=hipRoofFraming(createBuilderProject(s),ctx);
  assert.ok(f.members.every(p=>p.roofWingId==='w1'&&p.id.startsWith('hip-framing-w1-')));
  assert.equal(f.summary.items.filter(x=>x.role==='hip').length,4);assert.equal(f.summary.items.filter(x=>x.role==='ridge').length,1);
});

test('the decisions say the hip framing is modelled, what is placeholder, and what an engineer designs',()=>{
  const r=autoBuild(createBuilderProject(shell()),catalog,joints,spans),d=r.decisions.find(x=>x.title==='Hip roof framing');
  assert.ok(d);assert.doesNotMatch(d.value+d.note,/not modelled/);assert.match(d.value,/4 hip beams \+ ridge beam · 2 posts/);
  assert.match(d.note,/placeholder: size needs design/);assert.match(d.note,/engineer/);assert.doesNotMatch(d.note,/undefined|NaN|hip-framing/);
});
