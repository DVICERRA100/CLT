// Independent integration QA: expected occupancy comes from the requested
// setbacks, while all observed occupancy comes from final indexed triangles.
// No recess domain-factory, operation, region or localBounds values are used
// to construct expected wall/slab/deck footprints.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const EPS=1e-6,dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const near=(a,b,label)=>assert.ok(Math.abs(a-b)<EPS*Math.max(1,Math.abs(b)),`${label}: ${a} != ${b}`);
const spec=(depth,segment=null,balconyFloor=null)=>({depth,segment,balconyFloor,accessRequired:true});
const world=(s,u,v,z)=>s.ridge==='length'?[u,v,z]:[v,u,z];
const axes=s=>({U:s.ridge==='length'?s.length:s.width,V:s.ridge==='length'?s.width:s.length});
const prepare=p=>({...p,bounds:[0,1,2].map(i=>[Math.min(...p.vertices.map(v=>v[i])),Math.max(...p.vertices.map(v=>v[i]))])});
function contains(part,p){
  if(part.bounds.some(([lo,hi],i)=>p[i]<lo-EPS||p[i]>hi+EPS))return false;
  const direction=[1,.382719,.217361],hits=[];
  for(const [ai,bi,ci] of part.triangles){
    const a=part.vertices[ai],e1=sub(part.vertices[bi],a),e2=sub(part.vertices[ci],a),h=cross(direction,e2),det=dot(e1,h);if(Math.abs(det)<1e-12)continue;
    const s=sub(p,a),u=dot(s,h)/det;if(u<-1e-10||u>1+1e-10)continue;
    const q=cross(s,e1),v=dot(direction,q)/det;if(v<-1e-10||u+v>1+1e-10)continue;
    const t=dot(e2,q)/det;if(t>1e-8)hits.push(t);
  }
  hits.sort((a,b)=>a-b);return hits.filter((t,i)=>!i||Math.abs(t-hits[i-1])>1e-7).length%2===1;
}
const owners=(parts,p)=>parts.filter(part=>contains(part,p));
function fixture(patch={}){const state={...defaults,storyHeights:[96,108],joint:'butt',eaveOverhang:0,rakeOverhang:0,recess:{front:null,back:null},...patch};const m=build(state,catalog,joints),s=buildSolids(m);return {state,m,s,parts:s.parts.map(prepare)};}
function requestedBounds(state,t){
  const {U,V}=axes(state);return ['front','back'].flatMap(end=>{
    const r=state.recess[end];if(!r)return [];
    const a=r.segment?.start??0,b=r.segment?a+r.segment.width:V,facade=end==='front'?r.depth:U-r.depth,interior=facade+(end==='front'?t:-t);
    return [{end,a,b,facade,interior,clearA:a===0?t:a+t,clearB:b===V?V-t:b-t,...r}];
  });
}
const within=(x,a,b)=>x>a+EPS&&x<b-EPS;
function expectedWall(state,t,u,v){
  const {U,V}=axes(state);if(!within(u,0,U)||!within(v,0,V))return false;
  if(within(v,0,t)||within(v,V-t,V))return true;
  const rs=requestedBounds(state,t);
  for(const end of ['front','back']){
    const r=rs.find(r=>r.end===end),original=within(u,end==='front'?0:U-t,end==='front'?t:U);
    if(!r){if(original&&within(v,t,V-t))return true;continue;}
    if(original&&(within(v,t,r.a)||within(v,r.b,V-t)))return true;
    const facade=within(u,Math.min(r.facade,r.interior),Math.max(r.facade,r.interior));if(facade&&within(v,r.clearA,r.clearB))return true;
    const returnU=within(u,end==='front'?0:r.interior,end==='front'?r.interior:U);
    if(returnU&&((r.a>0&&within(v,r.a,r.a+t))||(r.b<V&&within(v,r.b-t,r.b))))return true;
  }
  return false;
}
function expectedFloor(state,t,u,v){const {U,V}=axes(state);if(!within(u,t,U-t)||!within(v,t,V-t))return false;return !requestedBounds(state,t).some(r=>within(v,Math.max(t,r.a),Math.min(V-t,r.b))&&within(u,r.end==='front'?t:r.interior,r.end==='front'?r.interior:U-t));}
function expectedDeck(state,t,level,u,v){const {U}=axes(state);return requestedBounds(state,t).some(r=>r.balconyFloor===level+2&&within(v,r.clearA,r.clearB)&&within(u,r.end==='front'?0:r.facade,r.end==='front'?r.facade:U));}
function sampleCoordinates(state,t){
  const {U,V}=axes(state),us=[0,t,U-t,U],vs=[0,t,V-t,V];
  for(const r of requestedBounds(state,t)){us.push(r.facade,r.interior);vs.push(r.a,r.a+t,r.b-t,r.b);}
  const middle=values=>[...new Set(values)].sort((a,b)=>a-b).slice(1).map((x,i)=>{const a=[...new Set(values)].sort((a,b)=>a-b)[i];return a+(x-a)*.417;}).filter(Number.isFinite);
  return {us:middle(us),vs:middle(vs)};
}
function patterns(V,stories){const floor=stories>1?2:null,last=stories>1?stories:null,p={start:Math.round(V*.21),width:Math.round(V*.43)};return [
  {front:spec(36,null,floor),back:null},{front:null,back:spec(48,null,last)},
  {front:spec(36,null,floor),back:spec(48,null,last)},
  {front:spec(36,p,floor),back:null},{front:null,back:spec(48,p,last)},
  {front:spec(36,p,floor),back:spec(48,p,last)},
];}

test('integrated recess solids stay closed/outward across whole/partial/front/back/both, axes, one to four stories and zero overhangs',t=>{
  let cases=0,parts=0;
  for(const ridge of ['length','width'])for(const floorAxis of ['length','width'])for(const count of [1,2,3,4]){
    const heights=[96,108,120,132].slice(0,count),V=ridge==='length'?defaults.width:defaults.length;
    for(const recess of patterns(V,count)){
      const f=fixture({ridge,floorAxis,storyHeights:heights,recess});assert.ok(f.parts.length);assert.equal(f.m.structuralApproval,false);
      for(const p of f.parts){const q=validateSolid(p);assert.ok(q.valid,`${p.id}: ${q.errors.join('; ')}`);assert.equal(q.boundaryEdgeCount,0);assert.equal(q.nonManifoldEdgeCount,0);assert.equal(q.inconsistentEdgeCount,0);parts++;}
      const floors=f.m.pieces.filter(p=>p.application==='floor'),balconies=f.m.pieces.filter(p=>p.application==='balcony');
      assert.equal(new Set(floors.map(p=>p.storyIndex)).size,count-1);assert.equal(new Set(balconies.map(p=>p.storyIndex)).size,count===1?0:recess.front&&recess.back&&count>2?2:1);
      near(f.s.totals.cltVolumeIn3,f.parts.filter(p=>p.material==='clt').reduce((n,p)=>n+p.volumeIn3,0),'physical CLT quantity');cases++;
    }
  }
  t.diagnostic(`${cases} integrated configurations; ${parts} actual indexed solids checked for closure/orientation`);
});

test('actual triangles match requested wall, floor and balcony footprints with no invented access openings',t=>{
  let probes=0;
  for(const ridge of ['length','width'])for(const floorAxis of ['length','width']){
    const V=ridge==='length'?defaults.width:defaults.length;
    for(const recess of patterns(V,4)){
      const f=fixture({ridge,floorAxis,storyHeights:[96,108,120,132],recess}),walls=f.parts.filter(p=>['wall','gable'].includes(p.application)),floors=f.parts.filter(p=>p.application==='floor'),decks=f.parts.filter(p=>p.application==='balcony'),samples=sampleCoordinates(f.state,f.m.t);
      for(const u of samples.us)for(const v of samples.vs){
        for(const st of f.m.stories){const point=world(f.state,u,v,st.baseZ+st.clearHeight*.373),count=owners(walls,point).length;assert.equal(count,expectedWall(f.state,f.m.t,u,v)?1:0,`${ridge}/${floorAxis} wall footprint at ${u},${v},${st.index}`);probes++;}
        for(const st of f.m.stories.slice(0,-1)){const p=world(f.state,u,v,st.floorTopZ-f.m.ft*.431);assert.equal(owners(floors,p).length,expectedFloor(f.state,f.m.t,u,v)?1:0,`floor ${st.index} footprint at ${u},${v}`);assert.equal(owners(decks,p).length,expectedDeck(f.state,f.m.t,st.index,u,v)?1:0,`deck ${st.index} footprint at ${u},${v}`);assert.ok(owners([...walls,...floors,...decks],p).length<=1,'wall/slab/deck interiors overlap');probes+=3;}
      }
    }
  }
  t.diagnostic(`${probes} independent final-triangle occupancy probes; finite sampling only`);
});

test('roof and original side-wall physical envelopes remain invariant while facades are recessed',()=>{
  for(const ridge of ['length','width']){
    const base=fixture({ridge,storyHeights:[96,108,120]}),V=axes(base.state).V;
    for(const recess of patterns(V,3)){
      const f=fixture({ridge,storyHeights:[96,108,120],recess});
      for(const kind of ['roof','original_side_wall']){
        // Stable region naming identifies original side walls; no factory bounds are read.
        const select=(fixture,p)=>kind==='roof'?p.application==='roof':fixture.m.pieces.find(q=>q.id===p.pieceId)?.regionId.includes('-side-');
        const a=base.parts.filter(p=>select(base,p)),b=f.parts.filter(p=>select(f,p));assert.ok(a.length&&b.length);
        near(a.reduce((n,p)=>n+p.volumeIn3,0),b.reduce((n,p)=>n+p.volumeIn3,0),'unchanged envelope volume');
        for(const axis of [0,1,2]){near(Math.min(...a.flatMap(p=>p.vertices.map(v=>v[axis]))),Math.min(...b.flatMap(p=>p.vertices.map(v=>v[axis]))),'unchanged envelope min');near(Math.max(...a.flatMap(p=>p.vertices.map(v=>v[axis]))),Math.max(...b.flatMap(p=>p.vertices.map(v=>v[axis]))),'unchanged envelope max');}
      }
      for(const p of f.parts.filter(p=>['wall','gable'].includes(p.application)))for(const vertex of p.vertices){const [u,v,z]=ridge==='length'?vertex:[vertex[1],vertex[0],vertex[2]];assert.ok(z<=Math.min(...f.m.roofPlanes.map(q=>q.a*u+q.b*v+q.c))+EPS,'new wall intrudes into retained roof');}
      const roofA=base.parts.filter(p=>p.application==='roof'),roofB=f.parts.filter(p=>p.application==='roof'),{U}=axes(f.state),slope=f.state.pitch/12,separation=f.m.rt*Math.sqrt(1+slope*slope),eave=f.state.storyHeights.reduce((n,h)=>n+h,0)+(f.state.storyHeights.length-1)*f.m.ft;
      for(const p of roofB)for(const vertex of p.vertices){const [u,v,z]=ridge==='length'?vertex:[vertex[1],vertex[0],vertex[2]],bottom=eave+slope*Math.min(v,V-v);assert.ok(u>=-EPS&&u<=U+EPS&&v>=-EPS&&v<=V+EPS,'roof leaves original projected rectangle');assert.ok(z>=bottom-EPS&&z<=bottom+separation+EPS,'roof leaves original gable slab envelope');}
      for(const u of [.173*U,.431*U,.797*U])for(const v of [.137*V,.357*V,.643*V,.863*V])for(const offset of [-1e-4,separation*.417,separation+1e-4]){const point=world(f.state,u,v,eave+slope*Math.min(v,V-v)+offset),expected=offset>0&&offset<separation?1:0;assert.equal(owners(roofA,point).length,expected,'baseline roof surface occupancy');assert.equal(owners(roofB,point).length,expected,'retained roof surface occupancy');}
    }
  }
});

test('recess facade/deck/floor contacts meet on opposing faces, and guard remains a null-volume open datum',()=>{
  for(const ridge of ['length','width']){
    const V=ridge==='length'?defaults.width:defaults.length;
    for(const recess of patterns(V,4)){
      const f=fixture({ridge,storyHeights:[96,108,120,132],recess}),walls=f.parts.filter(p=>['wall','gable'].includes(p.application)),floors=f.parts.filter(p=>p.application==='floor'),decks=f.parts.filter(p=>p.application==='balcony');
      for(const r of requestedBounds(f.state,f.m.t)){
        const st=f.m.stories[r.balconyFloor-2],z=st.floorTopZ-f.m.ft*.417,v=r.clearA+(r.clearB-r.clearA)*.317,sign=r.end==='front'?1:-1;
        assert.equal(owners(decks,world(f.state,r.facade-sign*1e-4,v,z)).length,1,'deck ends at facade exterior');assert.equal(owners(walls,world(f.state,r.facade+sign*1e-4,v,z)).length,1,'facade contacts deck');
        assert.equal(owners(walls,world(f.state,r.interior-sign*1e-4,v,z)).length,1,'facade contacts interior slab');assert.equal(owners(floors,world(f.state,r.interior+sign*1e-4,v,z)).length,1,'slab begins at facade interior');
      }
      const guards=f.s.outlines.filter(o=>o.application==='guard');assert.equal(guards.length,Object.values(recess).filter(Boolean).length);
      for(const guard of guards){assert.equal(guard.heightIn,null);assert.equal(guard.volumeIn3,null);assert.equal(guard.hardwareCount,null);assert.equal(guard.status,'unresolved');assert.equal(guard.points.length,2);assert.ok(guard.participantIds.length);assert.ok(guard.participantIds.every(id=>f.m.pieces.find(p=>p.id===id)?.application==='balcony'));}
    }
  }
});

test('corrected source joints retain manifold profiles and finite collision freedom in recessed assemblies',t=>{
  let candidates=0,probes=0;
  for(const ridge of ['length','width'])for(const joint of ['butt','half_lap','recessed_spline']){
    const V=ridge==='length'?defaults.width:defaults.length,f=fixture({ridge,joint,splineThickness:joint==='recessed_spline'?.5:defaults.splineThickness,recess:{front:spec(36,{start:Math.round(V*.21),width:Math.round(V*.43)},2),back:spec(48,null,2)}});
    for(const p of f.parts)assert.ok(validateSolid(p).valid);
    if(joint==='half_lap')near(f.m.joint.effectiveOverlapIn,3.75,'source lap overlap');if(joint==='recessed_spline')near(f.m.joint.horizontalClearanceIn,.1875,'source spline side clearance');
    for(let i=0;i<f.parts.length;i++)for(let j=i+1;j<f.parts.length;j++){
      const a=f.parts[i],b=f.parts[j],box=a.bounds.map(([lo,hi],axis)=>[Math.max(lo,b.bounds[axis][0]),Math.min(hi,b.bounds[axis][1])]);if(box.some(([lo,hi])=>hi-lo<=EPS))continue;candidates++;
      for(const x of [.217,.503,.781])for(const y of [.217,.503,.781])for(const z of [.217,.503,.781]){const p=[x,y,z].map((q,k)=>box[k][0]+q*(box[k][1]-box[k][0]));assert.ok(!(contains(a,p)&&contains(b,p)),`positive-volume collision ${a.id}/${b.id}`);probes++;}
    }
  }
  t.diagnostic(`${candidates} candidate bounds, ${probes} triangle-based finite collision probes`);
});
