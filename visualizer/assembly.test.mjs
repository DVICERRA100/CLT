// Independent assembly checks. Plane/bounds assertions are analytical;
// occupancy and collision probes are finite sampling, not exhaustive proofs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build} from './model.mjs';
import {buildSolids} from './solid.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const EPS=1e-6,dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0),sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,k)=>a.map(x=>x*k),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>Math.hypot(...a);
const extent=(points,axis)=>{const values=points.map(p=>dot(p,axis));return [Math.min(...values),Math.max(...values)];};
const between=(v,lo,hi,label)=>assert.ok(v>=lo-EPS&&v<=hi+EPS,`${label}: ${v} outside [${lo},${hi}]`);
function prepare(part){return {...part,bounds:[0,1,2].map(i=>extent(part.vertices,[0,1,2].map(j=>i===j?1:0)))};}
// Ray-triangle parity, with co-located hits welded so a ray meeting triangulation
// edges/centers counts one surface. Test points stay away from physical boundaries.
function contains(part,p){
  if(part.bounds.some(([lo,hi],i)=>p[i]<lo-EPS||p[i]>hi+EPS))return false;
  const direction=[1,.382719,.217361],hits=[];
  for(const [ai,bi,ci] of part.triangles){
    const a=part.vertices[ai],b=part.vertices[bi],c=part.vertices[ci],e1=sub(b,a),e2=sub(c,a),h=cross(direction,e2),det=dot(e1,h);
    if(Math.abs(det)<1e-12)continue;
    const s=sub(p,a),u=dot(s,h)/det;if(u<-1e-10||u>1+1e-10)continue;
    const q=cross(s,e1),v=dot(direction,q)/det;if(v<-1e-10||u+v>1+1e-10)continue;
    const t=dot(e2,q)/det;if(t>1e-8)hits.push(t);
  }
  hits.sort((a,b)=>a-b);const unique=hits.filter((t,i)=>!i||Math.abs(t-hits[i-1])>1e-7);return unique.length%2===1;
}
const owners=(parts,p)=>parts.filter(part=>contains(part,p));
const world=(m,u,v,z)=>m.state.ridge==='length'?[u,v,z]:[v,u,z];
const local=(m,p)=>m.state.ridge==='length'?p:[p[1],p[0],p[2]];
const fixture=state=>{const m=build({...defaults,...state},catalog,joints),s=buildSolids(m);return {m,s,parts:s.parts.map(prepare),byId:new Map(s.parts.map(p=>[p.id,prepare(p)]))};};

test('analytical stock rectangles contain every physical mesh vertex in width/strong-axis/depth coordinates',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const joint of ['butt','half_lap','recessed_spline']){
    const {m,byId}=fixture({roof,pitch:roof==='flat'?0:6,ridge,joint,storyHeights:[96,108],eaveOverhang:13,rakeOverhang:7,splineThickness:joint==='recessed_spline'?.5:null});
    for(const piece of m.pieces){
      const part=byId.get(piece.id),raw=piece.solidPolygon,wb=extent(raw,piece.widthAxis),lb=extent(raw,piece.lengthAxis),shift=dot(piece.extrusion,piece.lengthAxis),l0=lb[0]+Math.min(0,shift),l1=lb[1]+Math.max(0,shift);
      assert.ok(wb[1]-wb[0]<=piece.cutWidth+EPS,`${piece.id}: width blank undersized`);assert.ok(l1-l0<=piece.cutLength+EPS,`${piece.id}: strong-axis blank undersized`);
      const normal=cross(sub(raw[1],raw[0]),sub(raw[2],raw[0])),denominator=dot(normal,piece.extrusion);
      for(const p of part.vertices){between(dot(p,piece.widthAxis),wb[0],wb[1],`${piece.id} width`);between(dot(p,piece.lengthAxis),l0,l1,`${piece.id} length`);between(dot(normal,sub(p,raw[0]))/denominator,0,1,`${piece.id} depth`);}
    }
  }
});

test('analytical separating planes establish corner/floor ownership, roof-face miters and walls below the roof',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const joint of ['butt','half_lap','recessed_spline']){
    const {m,byId}=fixture({roof,pitch:roof==='flat'?0:9,ridge,joint,storyHeights:[96,108],splineThickness:joint==='recessed_spline'?.5:null});
    for(const piece of m.pieces){
      const vertices=byId.get(piece.id).vertices;
      for(const point of vertices){const [u,v,z]=local(m,point);
        if(piece.application==='floor'){between(u,m.t,m.U-m.t,`${piece.id} floor u`);between(v,m.t,m.V-m.t,`${piece.id} floor v`);}
        if(piece.application==='wall'||piece.application==='gable'){
          between(u,0,m.U,`${piece.id} exterior u`);between(v,0,m.V,`${piece.id} exterior v`);
          if(piece.regionId.includes('side-low'))between(v,0,m.t,`${piece.id} side ownership`);
          if(piece.regionId.includes('side-high'))between(v,m.V-m.t,m.V,`${piece.id} side ownership`);
          if(piece.regionId.includes('end-')||piece.application==='gable')between(v,m.t,m.V-m.t,`${piece.id} end ownership`);
          if(piece.regionId.includes('end-low'))between(u,0,m.t,`${piece.id} end ownership u`);
          if(piece.regionId.includes('end-high'))between(u,m.U-m.t,m.U,`${piece.id} end ownership u`);
          if(piece.application==='gable')assert.ok(z>=m.eaveZ-EPS,`${piece.id} intrudes into end wall below eave`);
          else{
            assert.ok(z>=m.stories[piece.storyIndex].baseZ-EPS,`${piece.id} intrudes into prior storey`);
            if(piece.storyIndex<m.stories.length-1||piece.regionId.includes('end-')&&roof!=='hip')assert.ok(z<=m.stories[piece.storyIndex].wallTopZ+EPS,`${piece.id} crosses storey/end infill boundary`);
          }
          if(piece.storyIndex===m.stories.length-1)for(const plane of m.roofPlanes)assert.ok(z<=plane.a*u+plane.b*v+plane.c+EPS,`${piece.id} intrudes into roof underside`);
        }
        if(piece.application==='roof'){
          const plane=m.roofPlanes.find(p=>p.id===piece.regionId),underside=plane.a*u+plane.b*v+plane.c;
          assert.ok(z>=underside-EPS,`${piece.id} below its underside`);
          for(const other of m.roofPlanes)assert.ok(plane.a*u+plane.b*v+plane.c<=other.a*u+other.b*v+other.c+EPS,`${piece.id} crosses ${other.id} miter ownership plane`);
        }
      }
    }
    // Side/end regions have disjoint interior plan ranges; floors begin at the
    // side/end interior boundaries. Distinct roofs are separated by their shared
    // minimum-plane boundary. These vertex inequalities hold for every triangle.
  }
});

test('sampled contacts across wall thickness find material immediately below and above the roof underside',()=>{
  let contacts=0;
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const ply of ['TL300S','TL500S','TL700S']){
    const {m,parts}=fixture({roof,pitch:roof==='flat'?0:6,ridge,joint:'butt',wallPly:ply,storyHeights:[96,108],eaveOverhang:13,rakeOverhang:7}),walls=parts.filter(p=>['wall','gable'].includes(p.application)),roofs=parts.filter(p=>p.application==='roof');
    const plan=[];
    for(const u of [.173*m.U,.431*m.U,.797*m.U])for(const d of [.21*m.t,.5*m.t,.79*m.t]){plan.push([u,d],[u,m.V-d]);}
    for(const v of [.173*m.V,.431*m.V,.797*m.V])for(const d of [.21*m.t,.5*m.t,.79*m.t]){plan.push([d,v],[m.U-d,v]);}
    for(const [u,v] of plan){const z=Math.min(...m.roofPlanes.map(p=>p.a*u+p.b*v+p.c)),below=owners(walls,world(m,u,v,z-1e-4)),above=owners(roofs,world(m,u,v,z+1e-4));assert.equal(below.length,1,`${roof}/${ridge}/${ply} missing/overlapping wall roof-seat contact at ${u},${v}`);assert.equal(above.length,1,`${roof}/${ridge}/${ply} missing/overlapping roof at ${u},${v}`);contacts++;}
  }
  assert.equal(contacts,864);
});

test('sampled half-lap mating occupancy is complementary on each side of every actual seam',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width']){
    const {m,byId}=fixture({roof,pitch:roof==='flat'?0:6,ridge,joint:'half_lap',storyHeights:[96,108]});
    for(const seam of m.seams){
      const left=m.pieces.find(p=>p.id===seam.participants[0].pieceId),participants=seam.participants.map(p=>byId.get(p.pieceId)),op=left.operations.find(o=>seam.operationIds.includes(o.id)),width=(op.end-op.start)*.23;
      for(const along of [.27,.53,.79])for(const offset of [-width,width])for(const depth of [.25,.75]){
        const p=add(add(seam.points[0],mul(sub(seam.points[1],seam.points[0]),along)),add(mul(left.widthAxis,offset),mul(left.extrusion,depth))),inside=owners(participants,p);
        assert.equal(inside.length,1,`${roof}/${ridge}/${seam.id} lap void/overlap offset ${offset} depth ${depth}`);
      }
    }
  }
});

test('sampled recessed spline is separate, lies within both recesses, and does not occupy retained CLT',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width']){
    const {m,byId}=fixture({roof,pitch:roof==='flat'?0:6,ridge,joint:'recessed_spline',storyHeights:[96,108],splineThickness:.5});
    for(const seam of m.seams){
      const left=m.pieces.find(p=>p.id===seam.participants[0].pieceId),participants=seam.participants.map(p=>byId.get(p.pieceId)),spline=byId.get(seam.splineSpec.id),half=seam.splineSpec.polygon.length?3.875:0;
      for(const along of [.27,.53,.79])for(const offset of [-half*.43,half*.43]){
        const outer=add(add(seam.points[0],mul(sub(seam.points[1],seam.points[0]),along)),mul(left.widthAxis,offset));
        const inSpline=add(outer,mul(left.extrusion,.25/left.thickness)),inCLT=add(outer,mul(left.extrusion,(.75+(left.thickness-.75)*.5)/left.thickness));
        assert.equal(owners(participants,inSpline).length,0,`${seam.id} retained CLT intrudes into spline`);assert.equal(contains(spline,inSpline),true,`${seam.id} spline misses recess probe`);assert.equal(owners(participants,inCLT).length,1,`${seam.id} deep recess material missing/overlapping`);assert.equal(contains(spline,inCLT),false,`${seam.id} spline intrudes into retained CLT`);
      }
    }
  }
});

test('finite candidate-AABB sampling finds no unexpected positive-volume assembled collisions',t=>{
  let candidates=0,probes=0;
  for(const roof of ['gable','shed','flat','hip'])for(const joint of ['butt','half_lap','recessed_spline']){
    const {parts}=fixture({roof,pitch:roof==='flat'?0:6,joint,storyHeights:[96,108],splineThickness:joint==='recessed_spline'?.5:null});
    for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){
      const a=parts[i],b=parts[j],bounds=a.bounds.map(([lo,hi],axis)=>[Math.max(lo,b.bounds[axis][0]),Math.min(hi,b.bounds[axis][1])]);
      if(bounds.some(([lo,hi])=>hi-lo<=EPS))continue;candidates++;
      for(const x of [.211,.503,.787])for(const y of [.211,.503,.787])for(const z of [.211,.503,.787]){
        const p=[x,y,z].map((q,axis)=>bounds[axis][0]+q*(bounds[axis][1]-bounds[axis][0]));probes++;
        assert.ok(!(contains(a,p)&&contains(b,p)),`${roof}/${joint}: positive-volume collision sampled between ${a.id} and ${b.id} at ${p.join(',')}`);
      }
    }
  }
  assert.ok(candidates>0&&probes>0);
  t.diagnostic(`${candidates} positive-volume candidate AABB intersections; ${probes} interior collision probes; finite sampling only`);
});

// Intersect an infinite world-axis line with the final indexed solid surface.
// Measurements below do not read operation intervals or fit metadata.
function meshLineExtent(part,through,direction){
  const origin=sub(through,mul(direction,10000)),hits=[];
  for(const [ai,bi,ci] of part.triangles){
    const a=part.vertices[ai],e1=sub(part.vertices[bi],a),e2=sub(part.vertices[ci],a),h=cross(direction,e2),det=dot(e1,h);
    if(Math.abs(det)<1e-12)continue;
    const s=sub(origin,a),u=dot(s,h)/det;if(u<-1e-9||u>1+1e-9)continue;
    const q=cross(s,e1),v=dot(direction,q)/det;if(v<-1e-9||u+v>1+1e-9)continue;
    const t=dot(e2,q)/det;hits.push(dot(add(origin,mul(direction,t)),direction));
  }
  assert.ok(hits.length>=2,`${part.id}: measurement line missed solid`);return [Math.min(...hits),Math.max(...hits)];
}
const near=(a,b,label)=>assert.ok(Math.abs(a-b)<EPS,`${label}: ${a} != ${b}`);

test('final spline meshes measure both 4-inch recesses, source side clearances, chosen panel gap and nominal depth',t=>{
  let measurements=0;
  for(const ridge of ['length','width'])for(const ply of ['TL300S','TL500S','TL700S'])for(const gap of [0,.125,.25]){
    const {m,byId}=fixture({ridge,wallPly:ply,joint:'recessed_spline',splineThickness:.75,splinePanelGap:gap}),seam=m.seams.find(j=>j.application==='wall');
    const [left,right]=seam.participants.map(q=>m.pieces.find(p=>p.id===q.pieceId)),[a,b]=seam.participants.map(q=>byId.get(q.pieceId)),spline=byId.get(seam.splineSpec.id),w=left.widthAxis;
    const base=add(seam.points[0],mul(sub(seam.points[1],seam.points[0]),.53));
    const front=add(base,mul(left.extrusion,.375/left.thickness)),deep=add(base,mul(left.extrusion,.5));
    const af=meshLineExtent(a,front,w),bf=meshLineExtent(b,front,w),ad=meshLineExtent(a,deep,w),bd=meshLineExtent(b,deep,w),sp=extent(spline.vertices,w);
    near(ad[1]-af[1],4,'left recess');near(bf[0]-bd[0],4,'right recess');near(bd[0]-ad[1],gap,'full-depth panel gap');near(sp[1]-sp[0],7.75,'plywood strip width');
    const clearance=.125+gap/2;near(sp[0]-af[1],clearance,'left shoulder-to-plywood edge');near(bf[0]-sp[1],clearance,'right shoulder-to-plywood edge');
    const raw=left.solidPolygon,n0=cross(sub(raw[1],raw[0]),sub(raw[2],raw[0])),normal=mul(n0,1/norm(n0)),depth=extent(spline.vertices,normal);near(depth[1]-depth[0],.75,'nominal physical plywood thickness');
    near(seam.fit.residualDepthClearanceIn,0,'zero nominal vertical fit');assert.equal(seam.fit.plywoodActualThicknessStatus,'unverified');
    assert.ok(seam.participants.every(q=>q.edge?.length===2));
    for(const [lo,hi] of [[af[1],sp[0]],[sp[1],bf[0]]]){const p=add(front,mul(w,(lo+hi)/2-dot(front,w)));assert.equal(owners([a,b,spline],p).length,0,'source lateral clearance contains no material');}
    const p=add(deep,mul(w,(ad[1]+bd[0])/2-dot(deep,w)));if(gap>EPS)assert.equal(owners([a,b,spline],p).length,0,'chosen panel gap contains no deep material');
    measurements++;
  }
  t.diagnostic(`${measurements} independent final-mesh cases: gap 0 / 0.125 / 0.25 in; side clearance 0.125 / 0.1875 / 0.25 in; recesses 4 in; spline 7.75 × 0.75 in`);
});

test('final half-lap meshes measure 4-inch profiles and both horizontal quarter-inch shoulder clearances',t=>{
  let measurements=0;
  for(const ridge of ['length','width'])for(const ply of ['TL300S','TL500S','TL700S']){
    const {m,byId}=fixture({ridge,wallPly:ply,joint:'half_lap'}),seam=m.seams.find(j=>j.application==='wall'),left=m.pieces.find(p=>p.id===seam.participants[0].pieceId),participants=seam.participants.map(q=>byId.get(q.pieceId)),w=left.widthAxis;
    const base=add(seam.points[0],mul(sub(seam.points[1],seam.points[0]),.53)),front=add(base,mul(left.extrusion,.25)),back=add(base,mul(left.extrusion,.75));
    const af=meshLineExtent(participants[0],front,w),bf=meshLineExtent(participants[1],front,w),ab=meshLineExtent(participants[0],back,w),bb=meshLineExtent(participants[1],back,w);
    near(ab[1]-af[1],4,'left source profile width');near(bb[0]-bf[0],4,'right source profile width');near(bf[0]-af[1],.25,'front lip to opposing shoulder');near(bb[0]-ab[1],.25,'back lip to opposing shoulder');near(ab[1]-bf[0],3.75,'effective assembled overlap');
    for(const [through,lo,hi] of [[front,af[1],bf[0]],[back,ab[1],bb[0]]]){const p=add(through,mul(w,(lo+hi)/2-dot(through,w)));assert.equal(owners(participants,p).length,0,'source shoulder clearance contains no material');}
    const midpoint=(bf[0]+ab[1])/2;for(const through of [front,back])assert.equal(owners(participants,add(through,mul(w,midpoint-dot(through,w)))).length,1,'central overlap has exactly one material owner');
    measurements++;
  }
  t.diagnostic(`${measurements} final-mesh cases: each raw profile 4 in; front and back horizontal clearance 0.25 in; effective overlap 3.75 in`);
});
