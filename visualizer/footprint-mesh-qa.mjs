// Independent final-mesh intersection oracle. It never calls the production
// prism/clipping kernel or trusts production machining cells. Nonconvex meshes
// are partitioned by coordinates measured from their actual boundary vertices.
import {Vector3} from './node_modules/three/build/three.module.js';
import {ConvexGeometry} from './node_modules/three/examples/jsm/geometries/ConvexGeometry.js';
import {convexIntersectionVolume,independentMeshAudit} from './support-view-qa.mjs';
const EPS=1e-7;
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=p=>Math.hypot(...p),unit=p=>p.map(v=>v/norm(p));
const breaks=v=>v.sort((a,b)=>a-b).filter((n,i,a)=>!i||n-a[i-1]>EPS);
const bounds=points=>[0,1,2].map(i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))]);
const overlaps=(a,b)=>a.every(([lo,hi],i)=>Math.min(hi,b[i][1])-Math.max(lo,b[i][0])>EPS);
function containsMesh(part,p){
  const direction=[1,.382719,.217361],hits=[];
  for(const triangle of part.triangles){
    const [a,b,c]=triangle.map(i=>part.vertices[i]),e1=sub(b,a),e2=sub(c,a),h=cross(direction,e2),det=dot(e1,h);if(Math.abs(det)<1e-12)continue;
    const s=sub(p,a),u=dot(s,h)/det;if(u<0||u>1)continue;const q=cross(s,e1),v=dot(direction,q)/det;if(v<0||u+v>1)continue;const distance=dot(e2,q)/det;if(distance>EPS)hits.push(distance);
  }
  hits.sort((a,b)=>a-b);return hits.filter((v,i)=>!i||v-hits[i-1]>EPS).length%2===1;
}
function triangleClip(poly,normal,constant){
  const out=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=dot(a,normal)-constant,db=dot(b,normal)-constant;
    if(da<=EPS)out.push(a);
    if(da*db<0){const t=da/(da-db);out.push(a.map((v,j)=>v+t*(b[j]-v)));}
  }
  return out;
}
function hull(points,id){
  const unique=points.filter((p,i)=>!points.slice(0,i).some(q=>norm(sub(p,q))<EPS));
  if(unique.length<4)return null;
  const first=unique[0],second=unique.find(p=>norm(sub(p,first))>EPS),third=unique.find(p=>norm(cross(sub(second,first),sub(p,first)))>EPS);
  if(!third)return null;const plane=unit(cross(sub(second,first),sub(third,first)));if(!unique.some(p=>Math.abs(dot(plane,sub(p,first)))>EPS))return null;
  const geometry=new ConvexGeometry(unique.map(p=>new Vector3(...p))),positions=geometry.getAttribute('position'),vertices=[],triangles=[];
  for(let i=0;i<positions.count;i+=3){const tri=[];for(let j=0;j<3;j++){const p=[positions.getX(i+j),positions.getY(i+j),positions.getZ(i+j)];let index=vertices.findIndex(q=>norm(sub(p,q))<EPS);if(index<0){index=vertices.length;vertices.push(p);}tri.push(index);}triangles.push(tri);}
  geometry.dispose();
  const result={id,vertices,triangles};
  // Float32 geometry storage is only an implementation detail of Three's hull;
  // restore exact candidate coordinates before measuring or intersecting it.
  result.vertices=result.vertices.map(p=>unique.reduce((best,q)=>norm(sub(p,q))<norm(sub(p,best))?q:best,unique[0]));
  const reference=result.vertices[0];result.volumeIn3=result.triangles.reduce((n,t)=>n+dot(sub(result.vertices[t[0]],reference),cross(sub(result.vertices[t[1]],reference),sub(result.vertices[t[2]],reference)))/6,0);
  const exact=independentMeshAudit(result);if(Math.abs(exact.volumeIn3)<EPS)return null;
  if(!exact.valid)throw Error(`${id}: independent convex-cell hull is invalid: ${exact.errors.join('; ')}`);
  return {...result,bounds:bounds(result.vertices),volumeIn3:exact.volumeIn3};
}
function cells(part,piece){
  const own=convexIntersectionVolume(part,part);
  if(own!==null)return [{...part,bounds:bounds(part.vertices),volumeIn3:own}];
  if(!piece)throw Error(`${part.id}: missing source frame for independent concave-mesh partition`);
  const width=unit(piece.widthAxis),normal=unit(cross(piece.widthAxis,piece.lengthAxis??sub(piece.polygon[1],piece.polygon[0])));
  const ws=breaks(part.vertices.map(p=>dot(p,width))),ds=breaks(part.vertices.map(p=>dot(p,normal))),result=[];
  for(let w=0;w<ws.length-1;w++)for(let d=0;d<ds.length-1;d++){
    let points=[];
    for(const triangle of part.triangles){let poly=triangle.map(i=>part.vertices[i]);for(const [axis,lo,hi]of [[width,ws[w],ws[w+1]],[normal,ds[d],ds[d+1]]]){poly=triangleClip(poly,axis,hi);poly=triangleClip(poly,axis.map(v=>-v),-lo);}points.push(...poly);}
    const cell=hull(points,`${part.id}-qa-cell-${w}-${d}`);
    if(cell){const center=[0,1,2].map(i=>cell.vertices.reduce((n,p)=>n+p[i]/cell.vertices.length,0));if(containsMesh(part,center))result.push(cell);}
  }
  const actual=independentMeshAudit(part),sum=result.reduce((n,c)=>n+c.volumeIn3,0),volume=actual.signedVolumeIn3??actual.volumeIn3;
  if(Math.abs(sum-volume)>Math.max(1e-5,volume*1e-8))throw Error(`${part.id}: final mesh cell volumes ${sum} do not reconcile with independent mesh volume ${volume}`);
  return result;
}
export function inspectFootprintIntersections(model,solids){
  const source=new Map([...model.pieces,...(model.supports?.members??[]),...model.seams.flatMap(s=>s.splineSpec?[{...s.splineSpec,lengthAxis:model.pieces.find(p=>s.participants.some(a=>a.pieceId===p.id))?.lengthAxis}]:[])].map(p=>[p.id,p]));
  const parts=solids.parts.map(p=>({...p,qaBounds:bounds(p.vertices)})),cache=new Map(),result={partCount:parts.length,candidatePairs:0,cellPairChecks:0,concaveParts:0,skippedPairs:0,maxIntersectionVolumeIn3:0,collisions:[]};
  const obtain=p=>{if(!cache.has(p.id)){const c=cells(p,source.get(p.id));cache.set(p.id,c);if(c.length>1)result.concaveParts++;}return cache.get(p.id);};
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){
    const a=parts[i],b=parts[j];if(!overlaps(a.qaBounds,b.qaBounds))continue;result.candidatePairs++;let volume=0;
    for(const x of obtain(a))for(const y of obtain(b)){if(!overlaps(x.bounds,y.bounds))continue;const intersection=convexIntersectionVolume(x,y);if(intersection===null)throw Error(`${x.id}/${y.id}: independent cell is not convex`);result.cellPairChecks++;volume+=intersection;}
    result.maxIntersectionVolumeIn3=Math.max(result.maxIntersectionVolumeIn3,volume);if(volume>1e-5)result.collisions.push({a:a.id,b:b.id,volumeIn3:volume});
  }
  return result;
}
