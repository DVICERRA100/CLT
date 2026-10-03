import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,validate,cloneState,saveState,loadState} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {suggestEfficientDimensions} from './efficiency.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const EPS=1e-6;
const spec=patch=>({depth:24,segment:null,balconyFloor:null,accessRequired:true,...patch});
const state=patch=>({...cloneState(defaults),length:210,width:180,joint:'butt',storyHeights:[96,108],...patch});
const near=(a,b)=>assert.ok(Math.abs(a-b)<EPS*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
function fixture(s){const m=build(s,catalog,joints),solids=buildSolids(m);return {m,solids,q:materialQuantities(m,solids),world:(u,v,z)=>s.ridge==='length'?[u,v,z]:[v,u,z]};}
function positiveOccupancy(part,point){
  return part.faces.every(face=>{
    const p=face.map(i=>part.vertices[i]),center=p.reduce((a,b)=>a.map((v,i)=>v+b[i]/p.length),[0,0,0]);
    let n=[0,0,0];for(let i=0;i<p.length;i++)n=n.map((v,j)=>v+cross(sub(p[i],center),sub(p[(i+1)%p.length],center))[j]);
    return dot(n,sub(point,p[0]))< -1e-7*norm(n);
  });
}
function noConvexCollisions(parts){
  const records=parts.map(p=>({p,b:[0,1,2].map(i=>[Math.min(...p.vertices.map(v=>v[i])),Math.max(...p.vertices.map(v=>v[i]))])}));
  let probes=0;
  for(let i=0;i<records.length;i++)for(let j=i+1;j<records.length;j++){
    const a=records[i],b=records[j],overlap=a.b.map(([lo,hi],axis)=>[Math.max(lo,b.b[axis][0]),Math.min(hi,b.b[axis][1])]);
    if(overlap.some(([lo,hi])=>hi-lo<=EPS))continue;
    for(const x of [.17,.53,.83])for(const y of [.19,.47,.79])for(const z of [.23,.51,.81]){
      const point=[x,y,z].map((q,axis)=>overlap[axis][0]+q*(overlap[axis][1]-overlap[axis][0]));probes++;
      assert.ok(!(positiveOccupancy(a.p,point)&&positiveOccupancy(b.p,point)),`${a.p.id}/${b.p.id} overlap at ${point}`);
    }
  }
  return probes;
}

test('disabled recess is canonical and existing roofs/source joint clearances remain unchanged',()=>{
  assert.deepEqual(defaults.recess,{front:null,back:null});
  for(const roof of ['gable','shed','flat','hip'])for(const joint of ['butt','half_lap','recessed_spline']){
    const s=state({roof,joint,pitch:roof==='flat'?0:6}),{m,solids}=fixture(s);
    assert.equal(m.recess.active,false);assert.equal(m.totals.balconyFt2,0);assert.equal(m.guardOutlines.length,0);
    assert.ok(m.pieces.every(p=>p.application!=='balcony'));
    assert.equal(m.joint.source.geometryRevision,'source-clearance-1');
    near(m.joint.effectiveOverlapIn,joint==='half_lap'?3.75:joint==='recessed_spline'?-.125:0);
    assert.ok(solids.parts.every(p=>validateSolid(p).valid));
  }
});

test('state validation retains malformed-recess and crossing-facade rejection across supported roofs',()=>{
  for(const recess of [null,{},[],{front:null},{front:spec({doorWidth:36}),back:null},{front:spec({depth:0}),back:null},
    {front:spec({segment:{start:1,width:48}}),back:null},{front:spec({segment:{start:24,width:4}}),back:null},
    {front:spec({segment:{start:170,width:30}}),back:null},{front:spec({accessRequired:false}),back:null},
    {front:spec({balconyFloor:1}),back:null},{front:spec({balconyFloor:3}),back:null},
    {front:spec({depth:110}),back:spec({depth:110})}])assert.throws(()=>validate(state({recess})));
  validate(state({recess:{front:spec({depth:120,segment:{start:12,width:48}}),back:spec({depth:120,segment:{start:100,width:48}})}}));
});

test('inset facades and returns follow actual roof underside planes for all four roof types and both axes',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const partial of [false,true]){
    const s=state({roof,ridge,pitch:roof==='flat'?0:6,recess:{front:spec({segment:partial?{start:24,width:84}:null,balconyFloor:2}),back:null}});
    assert.equal(validate(s),s);const {m,solids,q}=fixture(s);
    assert.equal(m.recess.active,true);assert.ok(m.pieces.some(p=>p.application==='balcony'));assert.equal(m.guardOutlines.length,1);
    assert.ok(solids.parts.every(p=>validateSolid(p).valid));
    const topWalls=solids.parts.filter(p=>['wall','gable'].includes(p.application)&&p.storyIndex===1);
    for(const part of topWalls)for(const point of part.vertices)for(const plane of m.roofPlanes)assert.ok(dot(plane.normal,point)<=plane.constant+EPS,`${roof}/${ridge}/${part.id} exceeds roof underside`);
    near(q.demandedCltVolumeIn3,solids.totals.cltVolumeIn3);assert.equal(q.structuralApproval,false);
    const regionArea=m.regions.filter(r=>r.application==='floor').reduce((n,r)=>{const p=r.polygon;return n+Math.abs((p[1][0]-p[0][0])*(p[2][1]-p[1][1])-(p[1][1]-p[0][1])*(p[2][0]-p[1][0]));},0);
    near(regionArea,m.recess.floorAreaPerLevelIn2);
  }
});

test('build, clone, save/load, legacy migration and efficiency candidate state own deep copies',()=>{
  const s=state({recess:{front:null,back:spec({depth:36,segment:{start:24,width:108},balconyFloor:2})}}),m=build(s,catalog,joints),original=JSON.stringify(s);
  assert.notEqual(m.state.recess,s.recess);assert.notEqual(m.state.recess.back,s.recess.back);assert.notEqual(m.state.recess.back.segment,s.recess.back.segment);
  const clone=cloneState(s);clone.recess.back.segment.start=30;assert.equal(s.recess.back.segment.start,24);
  const saved=saveState(s),loaded=loadState(saved);assert.deepEqual(loaded,s);loaded.recess.back.segment.start=30;assert.equal(s.recess.back.segment.start,24);
  const old=JSON.parse(saved);delete old.state.recess;
  const notices=[],v=loadState(JSON.stringify(old),{onMigration:t=>notices.push(t)});assert.deepEqual(v.recess,{front:null,back:null});assert.equal(notices.length,1);assert.match(notices[0],/disabled/);
  for(const recess of [null,{}, {front:null}]){const malformed=JSON.parse(saved);malformed.state.recess=recess;assert.throws(()=>loadState(JSON.stringify(malformed)));}
  const r=suggestEfficientDimensions(s,catalog,joints,{maxDeltaIn:12,maxAreaChangePct:10,maxCandidates:2});
  assert.notEqual(r.baseline.state.recess,s.recess);assert.deepEqual(r.baseline.state.recess,s.recess);
  for(const c of r.candidates){assert.deepEqual(c.state.recess,s.recess);assert.notEqual(c.state.recess.back.segment,s.recess.back.segment);c.state.recess.back.segment.start=30;assert.equal(s.recess.back.segment.start,24);}
  assert.equal(JSON.stringify(s),original);
});

test('whole/partial front/back/both setbacks apply all stories while roof and original side geometry remain exact',()=>{
  for(const ridge of ['length','width'])for(const count of [1,2,3,4])for(const shape of ['whole-front','partial-back','both']){
    const heights=[96,108,120,132].slice(0,count),V=ridge==='length'?180:210;
    const recess=shape==='whole-front'?{front:spec(),back:null}:shape==='partial-back'?{front:null,back:spec({segment:{start:24,width:V-48},balconyFloor:count>1?count:null})}:
      {front:spec({segment:{start:0,width:72},balconyFloor:count>1?2:null}),back:spec({segment:{start:V-84,width:84},balconyFloor:count>1?count:null})};
    const s=state({ridge,storyHeights:heights,recess,eaveOverhang:0,rakeOverhang:0}),{m,solids}=fixture(s),base=build({...s,recess:{front:null,back:null}},catalog,joints);
    assert.equal(m.recess.active,true);assert.ok(solids.parts.every(p=>validateSolid(p).valid));
    const geometry=p=>({region:p.regionId,polygon:p.polygon,raw:p.solidPolygon,extrusion:p.extrusion,clips:p.clipPlanes,operations:p.operations.map(o=>({kind:o.kind,start:o.start,end:o.end,depthStart:o.depthStart,depthEnd:o.depthEnd}))});
    for(const predicate of [p=>p.application==='roof',p=>p.regionId.includes('-side-')])assert.deepEqual(m.pieces.filter(predicate).map(geometry),base.pieces.filter(predicate).map(geometry));
    for(const end of m.recess.ends){
      for(let st=0;st<count;st++)assert.ok(m.pieces.some(p=>p.storyIndex===st&&p.regionId===`story-${st+1}-end-${end.end}-recess`));
      assert.equal(end.accessRequired,true);assert.equal(end.accessOpeningGenerated,false);assert.equal(end.roofSupportApproval,false);
    }
    assert.equal(new Set(m.pieces.filter(p=>p.application==='floor').map(p=>p.storyIndex)).size,count-1);
    if(count===1){assert.equal(m.pieces.filter(p=>['floor','balcony'].includes(p.application)).length,0);assert.equal(m.guardOutlines.length,0);}
  }
});

test('interior slab subtraction, separate balcony coverage and selected deck datum/grain reconcile actual takeoff',()=>{
  for(const floorAxis of ['length','width'])for(const floorPly of ['TL300S','TL500S','TL700S']){
    const s=state({floorAxis,floorPly,recess:{front:null,back:spec({depth:36,segment:{start:36,width:108},balconyFloor:2})}}),{m,solids,q}=fixture(s);
    near(m.recess.floorAreaRemovedPerLevelIn2,36*108);
    near(m.totals.floorFt2,((m.U-2*m.t)*(m.V-2*m.t)-36*108)/144);
    near(m.totals.balconyFt2,36*(108-2*m.t)/144);
    const balconies=m.pieces.filter(p=>p.application==='balcony');assert.ok(balconies.length);
    for(const p of balconies){assert.match(p.id,/^B/);assert.equal(p.layup,floorPly);assert.equal(p.strongAxis,floorAxis);assert.equal(p.storyIndex,0);assert.equal(p.floorNumber,2);near(p.polygon[0][2],96+m.ft);near(p.extrusion[2],-m.ft);}
    near(solids.totals.balconyVolumeIn3,m.totals.balconyFt2*144*m.ft);
    near(q.demandedCltVolumeIn3,solids.totals.cltVolumeIn3);near(q.purchasedCltVolumeIn3,q.assignedCltVolumeIn3+q.potentialOffcutVolumeIn3+q.assignedScrapVolumeIn3);
    near(m.totals.installedFt2,m.pieces.reduce((n,p)=>n+p.area/144,0));
    assert.equal(m.takeoffComplete,true);assert.equal(q.structuralApproval,false);
  }
});

test('balcony/guard/access source metadata has no invented openings, guard quantities or approval',()=>{
  const s=state({joint:'recessed_spline',floorAxis:'length',recess:{front:spec({balconyFloor:2}),back:null}}),{m,solids}=fixture(s);
  const guards=solids.outlines.filter(p=>p.application==='guard');assert.equal(guards.length,1);
  for(const g of guards){assert.equal(g.points.length,2);assert.equal(g.outlineOnly,true);for(const k of ['heightIn','volumeIn3','hardwareCount'])assert.equal(g[k],null);assert.equal(g.status,'unresolved');assert.equal(g.storyIndex,0);assert.ok(g.participantIds.length);assert.ok(g.participantIds.every(id=>m.pieces.find(p=>p.id===id)?.application==='balcony'));assert.equal(g.balconyRegionId,'balcony-front-floor-2');}
  assert.equal(solids.totals.guardVolumeIn3,null);assert.ok(solids.parts.every(p=>p.application!=='guard'));
  assert.equal(m.joint.balconyJointStatus,'conceptual_extension_not_in_sterling_application_list');
  const balconySeams=m.seams.filter(s=>s.application==='balcony');assert.ok(balconySeams.length);
  for(const seam of balconySeams){assert.match(seam.profileScopeStatus,/conceptual_extension/);assert.equal(seam.source.weatherExposureApproval,false);assert.equal(seam.source.balconySupportApproval,false);assert.match(seam.source.interpretation,/weather-exposed balcony/);}
  assert.equal(m.recess.ends[0].accessOpeningGenerated,false);assert.ok(m.review.some(s=>s.includes('No door or window')));
});

test('floor-domain boundary contacts are reported separately without automatic matching profiles or cross-span splices',()=>{
  for(const floorAxis of ['length','width']){
    const s=state({floorAxis,joint:'half_lap',recess:{front:null,back:spec({depth:36,segment:{start:36,width:108},balconyFloor:2})}}),{m}=fixture(s);
    assert.ok(m.recess.partitionConnections.length);assert.ok(m.joint.excludedJoints.includes('recess floor-domain partition connections'));
    for(const c of m.recess.partitionConnections){assert.equal(c.application,'floor');assert.equal(c.status,'unmodeled');assert.equal(c.operationsModeled,false);assert.equal(c.structuralApproval,false);near(c.lengthIn,norm(sub(c.points[1],c.points[0])));assert.ok(c.regionIds.every(id=>m.regions.find(r=>r.id===id)?.application==='floor'));}
    assert.ok(m.seams.every(s=>s.participants.every(p=>m.pieces.find(q=>q.id===p.pieceId)?.regionId===s.regionId)));
    for(const p of m.pieces.filter(p=>p.application==='floor')){assert.equal(p.strongAxis,floorAxis);const source=m.regions.find(r=>r.id===p.regionId).localBounds;near(p.cutLength,floorAxis===s.ridge?source.u1-source.u0:source.v1-source.v0);}
    assert.ok(m.review.some(s=>s.includes('no modeled matching/profile connection')));
  }
});

test('actual new facade and ridge-crossing return meshes contact the roof across all wall layups and ridge axes',()=>{
  let probes=0;
  for(const ridge of ['length','width'])for(const wallPly of ['TL300S','TL500S','TL700S']){
    const V=ridge==='length'?180:210,t=catalog.find(p=>p.layup===wallPly).thickness_in;
    const s=state({ridge,wallPly,eaveOverhang:0,rakeOverhang:0,recess:{front:spec({segment:{start:V/2-t/2,width:48}}),back:null}}),{m,solids,world}=fixture(s);
    const featureIds=new Set(m.pieces.filter(p=>p.source.geometry.feature==='gable_end_recess').map(p=>p.id));
    const walls=solids.parts.filter(p=>featureIds.has(p.id)&&['wall','gable'].includes(p.application)),roofs=solids.parts.filter(p=>p.application==='roof');
    const end=m.recess.ends[0],returns=m.regions.filter(r=>r.source.part==='return_wall'&&r.storyIndex===1);
    const planSamples=[...returns.flatMap(r=>[.13,.43,.81].map(f=>{
      const u=(Math.min(...r.polygon.map(p=>p[ridge==='length'?0:1]))+Math.max(...r.polygon.map(p=>p[ridge==='length'?0:1])))/2;
      const v=r.polygon[0][ridge==='length'?1:0],extrusion=m.pieces.find(p=>p.regionId===r.id).extrusion[ridge==='length'?1:0];return [u,v+f*extrusion];
    })),[end.facadePlaneU+m.t*.43,(end.clearRecess[0]+end.clearRecess[1])/2]];
    for(const [u,v]of planSamples){const h=m.eaveZ+s.pitch/12*Math.min(v,m.V-v),below=world(u,v,h-1e-4),above=world(u,v,h+1e-4);assert.ok(walls.some(p=>positiveOccupancy(p,below)),`wall seat gap at ${below}`);assert.ok(roofs.some(p=>positiveOccupancy(p,above)),`roof seat gap at ${above}`);probes+=2;}
  }
  assert.equal(probes,84);
});

test('finite actual-mesh collision sampling finds no overlapping wall, floor, balcony or roof volume',t=>{
  let probes=0;
  for(const ridge of ['length','width'])for(const floorAxis of ['length','width'])for(const both of [false,true]){
    const V=ridge==='length'?180:210;
    const s=state({ridge,floorAxis,recess:{front:spec({segment:{start:24,width:V-48},balconyFloor:2}),back:both?spec({depth:30,segment:{start:0,width:72},balconyFloor:2}):null}}),{solids}=fixture(s);
    assert.ok(solids.parts.every(p=>validateSolid(p).valid));probes+=noConvexCollisions(solids.parts);
  }
  t.diagnostic(`${probes} finite collision probes over positive-volume candidate AABB intersections; sampling is not a general collision proof`);
});
