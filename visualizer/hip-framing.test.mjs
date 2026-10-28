// Hip roof framing: beams under every hip and the ridge, posts where they meet, as takeoff members with real geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {validateSolid} from './solid.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {createSupportContext} from './support-context.mjs';
import {footprintPreset,effectiveFootprint} from './footprint.mjs';
import {starterProject} from './builder-starters.mjs';
import {roofWingLayout} from './roof-wings.mjs';
import {sizeBeam} from './beam-sizing.mjs';
import {areaLoads,loadsFor,MAX_RIDGE_DEPTH_IN} from './builder-sizing.mjs';
import {hipRoofLines,hipRoofWings,HIP_PLACEHOLDER_IN} from './hip-framing.mjs';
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

test('a stud outside corner gets a post under the hip end',()=>{
  const p=createBuilderProject(shell()),w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[0]===0&&w.b[0]===0);
  const h=run(applyBuilderCommand(p,{type:'setWall',level:1,id:w.id,patch:{construction:'framed'}})).quantities.timber.hipFraming;
  assert.equal(h.items.filter(x=>x.role==='hip'&&x.rests==='corner_post').length,2);assert.equal(h.items.filter(x=>x.at==='hip_end').length,2);
});

// Compound roofs (roof-wings.mjs): the framing follows the roof's actual lines. Along every framed beam the roof surface is
// the beam's top line; beside a hip or ridge the roof falls away on both sides, beside a valley it rises on both sides.
const ranchShell=()=>starterProject('ranch').shell;
const outlines={
  L:()=>({...ranchShell(),roof:'hip',pitch:6}),
  T:()=>shell({roof:'hip',pitch:7,length:480,width:360,footprint:{version:1,vertices:[[0,0],[480,0],[480,192],[336,192],[336,360],[144,360],[144,192],[0,192]],wallIds:['a','b','c','d','e','f','g','h']}}),
  U:()=>shell({roof:'hip',pitch:7,length:480,width:360,footprint:{version:1,vertices:[[0,0],[480,0],[480,360],[336,360],[336,168],[144,168],[144,360],[0,360]],wallIds:['a','b','c','d','e','f','g','h']}}),
  stepped:()=>({...footprintPreset(shell({}),'stepped'),roof:'hip',pitch:7}),
};
function followsRoof(s,b){
  const c=createSupportContext(s).compoundRoof,h=b.quantities.timber.hipFraming,poly=effectiveFootprint(s);
  assert.ok(c&&h.compound,'a compound roof is framed from its own lines');
  const meets=h.items.flatMap(x=>x.planEnds??[]);
  for(const x of h.items.filter(x=>x.role!=='post')){
    const [P,A]=x.planEnds,d=[A[0]-P[0],A[1]-P[1]],L=Math.hypot(...d),n=[-d[1]/L,d[0]/L];
    for(const f of [.05,.25,.5,.75,.95]){
      const q=[P[0]+d[0]*f,P[1]+d[1]*f],z=c.heightAt(...q),side=sgn=>c.heightAt(q[0]+n[0]*3*sgn,q[1]+n[1]*3*sgn)-z;
      if(meets.some(m=>Math.hypot(m[0]-q[0],m[1]-q[1])<6))continue;// where another line meets this one
      const zLine=c.heightAt(...P)+(c.heightAt(...A)-c.heightAt(...P))*f;near(z,zLine,1e-6,x.id+' lies on the roof');
      if(x.role==='valley')assert.ok(side(1)>0&&side(-1)>0,x.id+' the roof rises on both sides of a valley');else assert.ok(side(1)<0&&side(-1)<0,x.id+' the roof falls on both sides of a '+x.role);
      assert.ok(inside(poly,q),x.id+' over the house');
    }
    if(x.role==='ridge')near(c.heightAt(...P),c.heightAt(...A),1e-6,'a ridge is level');
  }
  for(const p of parts(b)){assert.ok(validateSolid(p).valid,p.id);for(const v of p.vertices)assert.ok(v[2]<=c.heightAt(v[0],v[1])+1e-6||!inside(poly,[v[0],v[1]]),p.id+' stays under the roof');}
  return h;
}
const inside=(poly,[x,y])=>{let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;}return hit||poly.some((a,i)=>{const b=poly[(i+1)%poly.length],t=Math.max(0,Math.min(1,((x-a[0])*(b[0]-a[0])+(y-a[1])*(b[1]-a[1]))/((b[0]-a[0])**2+(b[1]-a[1])**2)));return Math.hypot(x-a[0]-t*(b[0]-a[0]),y-a[1]-t*(b[1]-a[1]))<1e-6;});};

test('a hip L is framed along the whole-outline hip roof: hips, a valley from the inside corner, the wing ridge and posts where they meet',()=>{
  const s=outlines.L(),h=followsRoof(s,run(createBuilderProject(s)));
  assert.deepEqual([h.hipCount,h.valleyCount,h.ridgeCount,h.postCount],[6,1,1,3]);
  const valley=h.items.find(x=>x.role==='valley');assert.ok(valley.planEnds.some(p=>Math.hypot(p[0]-345.6,p[1]-201.6)<1e-6),'the valley starts at the inside corner');assert.equal(valley.rests,'outside_wall');
  // The valley, the wing's ridge and the buried main hip meet at one point, where a post stands.
  const meet=[244.8,100.8];for(const role of ['valley','ridge'])assert.ok(h.items.find(x=>x.role===role).planEnds.some(p=>Math.hypot(p[0]-meet[0],p[1]-meet[1])<1e-6));
  assert.ok(h.items.filter(x=>x.role==='hip'&&x.rests==='outside_wall').length===5,'five hips run up from outside corners');
  assert.equal(h.items.filter(x=>x.role==='post').length,3);assert.ok(h.items.filter(x=>x.role!=='post').every(x=>x.sizeStatus!=='over_limit'));
});

test('T, U and stepped hip houses follow their roof lines; a wing ridge and valleys meeting a ridge mid-span rest on it',()=>{
  const counts={};
  for(const name of ['T','U','stepped']){const s=outlines[name](),h=followsRoof(s,run(createBuilderProject(s)));counts[name]=[h.hipCount,h.valleyCount,h.ridgeCount,h.postCount];
    assert.ok(h.items.filter(x=>x.role==='valley').every(x=>x.rests==='outside_wall'),name+' valleys start at the inside corners');}
  assert.deepEqual(counts,{T:[6,2,2,3],U:[8,2,3,6],stepped:[8,2,3,6]});
  const T=run(createBuilderProject(outlines.T())).quantities.timber.hipFraming,main=T.items.find(x=>x.role==='ridge'&&x.planLengthIn>200);
  assert.equal(main.sizeStatus,'placeholder','the main ridge carries the wing ridge and valleys part-way along, so its size needs design');
  assert.ok(T.needsDesign.some(x=>/part-way along/.test(x)));
});

test('a hip wing on a gable house is framed with its valleys; a gable-only compound roof frames its valleys only',()=>{
  const s=ranchShell(),wing=roofWingLayout(s).segments[1].id,mixed={...s,roof:'gable',pitch:6,roofWings:{[wing]:{roof:'hip',pitch:6,eaveOverhang:12,rakeOverhang:12}}};
  const h=followsRoof(mixed,run(createBuilderProject(mixed)));
  assert.deepEqual([h.hipCount,h.valleyCount,h.ridgeCount],[2,2,1]);assert.ok(h.items.filter(x=>x.role!=='post').every(x=>x.wingIds.includes(wing)),'only lines of the hip wing');
  // A cross-gable has no hips and its ridges are the app's ridge beams: only its valleys are framed (valley-framing.test.mjs).
  const g=run(createBuilderProject({...s,roof:'gable',pitch:6})).quantities.timber.hipFraming;assert.deepEqual([g.roof,g.hipCount,g.valleyCount,g.ridgeCount],['valleys',0,2,0]);
  assert.equal(hipRoofWings(s,createSupportContext({...s,roof:'hip'})).length,0,'the box-hip layout is only for a house with one roof');
});

test('a hip house with wings says in its decisions what is framed along the roof lines and what needs design',()=>{
  const r=autoBuild(createBuilderProject(outlines.L()),catalog,joints,spans),d=r.decisions.find(x=>x.title==='Hip roof framing'),w=r.decisions.find(x=>x.title==='Roof wings');
  assert.match(d.value,/hip beams · 1 valley beam · 1 ridge beam · \d+ posts/);assert.match(d.note,/placeholders/);assert.match(d.note,/engineer/);assert.doesNotMatch(d.value+d.note,/undefined|NaN|hip-framing/);
  assert.match(w.note,/Hip roofs are framed along their hips, valleys and ridges/);assert.doesNotMatch(w.note,/not modelled/);
});

test('the decisions say the hip framing is modelled, what is placeholder, and what an engineer designs',()=>{
  const r=autoBuild(createBuilderProject(shell()),catalog,joints,spans),d=r.decisions.find(x=>x.title==='Hip roof framing');
  assert.ok(d);assert.doesNotMatch(d.value+d.note,/not modelled/);assert.match(d.value,/4 hip beams \+ ridge beam · 2 posts/);
  assert.match(d.note,/placeholder: size needs design/);assert.match(d.note,/engineer/);assert.doesNotMatch(d.note,/undefined|NaN|hip-framing/);
});
