// Deterministic, dependency-free convex prism/cell geometry. Units: inches.
// Operations remove width strips over fractional inward extrusion depths.
const add=(a,b)=>a.map((x,i)=>x+b[i]);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,k)=>a.map(x=>x*k);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>mul(a,1/norm(a));
const distance=(a,b)=>norm(sub(a,b));
const average=ps=>mul(ps.reduce((a,p)=>add(a,p),[0,0,0]),1/ps.length);
const finiteVector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const clone=v=>v.map(p=>[...p]);

function tolerance(points){
  const ranges=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))-Math.min(...points.map(p=>p[i])));
  return Math.max(1e-8,Math.max(...ranges)*1e-10);
}

function areaVector(ps){
  if(ps.length<3)return [0,0,0];
  const o=ps[0];let n=[0,0,0];
  for(let i=1;i<ps.length-1;i++)n=add(n,cross(sub(ps[i],o),sub(ps[i+1],o)));
  return mul(n,.5);
}

function cleanPolygon(ps,eps){
  let q=[];
  for(const p of ps)if(!q.length||distance(p,q.at(-1))>eps)q.push(p);
  if(q.length>1&&distance(q[0],q.at(-1))<=eps)q.pop();
  let changed=true;
  while(changed&&q.length>3){
    changed=false;
    for(let i=0;i<q.length;i++){
      const a=q[(i+q.length-1)%q.length],b=q[i],c=q[(i+1)%q.length];
      const ac=sub(c,a),ab=sub(b,a),length=norm(ac);
      if(length>eps&&norm(cross(ac,ab))/length<=eps&&dot(ab,ac)>=-eps*length&&dot(sub(b,c),ac)<=eps*length){q.splice(i,1);changed=true;break;}
    }
  }
  return q.length>=3&&norm(areaVector(q))>eps*eps?q:[];
}

function prism(polygon,extrusion,d0,d1,eps){
  let top=polygon.map(p=>add(p,mul(extrusion,d0)));
  if(dot(areaVector(top),extrusion)>0)top.reverse();
  const bottom=top.map(p=>add(p,mul(extrusion,d1-d0)));
  const faces=[top,[...bottom].reverse()];
  for(let i=0;i<top.length;i++){const j=(i+1)%top.length;faces.push([top[i],bottom[i],bottom[j],top[j]]);}
  return faces.map(f=>cleanPolygon(f,eps)).filter(f=>f.length);
}

function capPolygon(points,normal,eps){
  const unique=[];
  for(const p of points)if(!unique.some(q=>distance(p,q)<=eps))unique.push(p);
  if(unique.length<3)return [];
  const n=unit(normal),ref=Math.abs(n[0])<.8?[1,0,0]:[0,1,0],u=unit(cross(ref,n)),v=cross(n,u),center=average(unique);
  unique.sort((a,b)=>Math.atan2(dot(sub(a,center),v),dot(sub(a,center),u))-Math.atan2(dot(sub(b,center),v),dot(sub(b,center),u)));
  return cleanPolygon(unique,eps);
}

function clip(faces,normal,constant,eps){
  if(!faces.length)return [];
  const nlen=norm(normal),n=mul(normal,1/nlen),c=constant/nlen;
  const vertices=faces.flat();
  if(vertices.every(p=>dot(n,p)-c<=eps))return faces;
  if(vertices.every(p=>dot(n,p)-c>eps))return [];
  const result=[],cap=[];
  for(const face of faces){
    const out=[];
    for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length],da=dot(n,a)-c,db=dot(n,b)-c,ina=da<=eps,inb=db<=eps;
      if(ina)out.push(Math.abs(da)<=eps?sub(a,mul(n,da)):a);
      if(ina!==inb){const t=da/(da-db),p=add(a,mul(sub(b,a),t));out.push(p);cap.push(p);}
      if(Math.abs(da)<=eps)cap.push(sub(a,mul(n,da)));
    }
    const cleaned=cleanPolygon(out,eps);if(cleaned.length)result.push(cleaned);
  }
  const capped=capPolygon(cap,n,eps);if(capped.length)result.push(capped);
  return result;
}

function clipAll(faces,planes,eps){
  for(const plane of planes){faces=clip(faces,plane.normal,plane.constant,eps);if(!faces.length)break;}
  return faces;
}

function polyhedronVolume(faces){
  if(!faces.length)return 0;
  const origin=average(faces.flat());let volume=0;
  for(const face of faces)for(let i=1;i<face.length-1;i++)volume+=dot(sub(face[0],origin),cross(sub(face[i],origin),sub(face[i+1],origin)))/6;
  return volume;
}

function sortedBreaks(values,eps){
  const result=[];
  for(const value of [...values].sort((a,b)=>a-b))if(!result.length||value-result.at(-1)>eps)result.push(value);
  return result;
}

function validateInput(piece){
  const polygon=piece.solidPolygon??piece.polygon;
  if(!Array.isArray(polygon)||polygon.length<3||!polygon.every(finiteVector))throw Error(`${piece.id}: solid polygon needs at least three finite world vertices`);
  if(!finiteVector(piece.extrusion)||norm(piece.extrusion)===0)throw Error(`${piece.id}: inward extrusion is required`);
  if(!finiteVector(piece.widthAxis)||Math.abs(norm(piece.widthAxis)-1)>1e-6)throw Error(`${piece.id}: widthAxis must be a unit vector`);
  const eps=tolerance([...polygon,...polygon.map(p=>add(p,piece.extrusion))]),clean=cleanPolygon(clone(polygon),eps),a=areaVector(clean);
  if(clean.length<3||norm(a)<=eps*eps)throw Error(`${piece.id}: solid polygon has zero area`);
  const n=unit(a),p0=clean[0];
  if(clean.some(p=>Math.abs(dot(n,sub(p,p0)))>eps*10))throw Error(`${piece.id}: solid polygon must be planar`);
  const normalDepth=Math.abs(dot(n,piece.extrusion));
  if(normalDepth<=eps)throw Error(`${piece.id}: extrusion is tangent to its surface`);
  if(piece.thickness!=null&&(!Number.isFinite(piece.thickness)||piece.thickness<=0||Math.abs(normalDepth-piece.thickness)>Math.max(eps*10,piece.thickness*1e-7)))throw Error(`${piece.id}: extrusion normal depth does not match thickness`);
  for(let i=0;i<clean.length;i++){
    const a=clean[i],edge=sub(clean[(i+1)%clean.length],a);
    if(clean.some(p=>dot(cross(edge,sub(p,a)),n)<-eps*norm(edge)))throw Error(`${piece.id}: solid polygon must be convex and simple`);
  }
  const operations=piece.operations??[];
  if(operations.length&&Math.abs(dot(piece.widthAxis,piece.extrusion))>eps*10)throw Error(`${piece.id}: strip widthAxis must be orthogonal to extrusion`);
  for(const operation of operations){
    if(!['half_lap','recess','cutout'].includes(operation.kind)||![operation.start,operation.end,operation.depthStart,operation.depthEnd].every(Number.isFinite)||operation.start>=operation.end||operation.depthStart<0||operation.depthEnd>1||operation.depthStart>=operation.depthEnd)throw Error(`${piece.id}: invalid strip operation ${operation.id??''}`);
    // A cut-out (a door, window or header pocket) also has a length range along the piece's lengthAxis.
    if(operation.kind==='cutout'&&(![operation.lengthStart,operation.lengthEnd].every(Number.isFinite)||operation.lengthStart>=operation.lengthEnd||!finiteVector(piece.lengthAxis)||Math.abs(norm(piece.lengthAxis)-1)>1e-6||Math.abs(dot(piece.lengthAxis,piece.widthAxis))>1e-6||Math.abs(dot(piece.lengthAxis,piece.extrusion))>eps*10))throw Error(`${piece.id}: invalid cut-out ${operation.id??''}`);
  }
  const planes=piece.clipPlanes??[];
  for(const plane of planes)if(!finiteVector(plane.normal)||!norm(plane.normal)||!Number.isFinite(plane.constant))throw Error(`${piece.id}: invalid clip plane`);
  return {polygon:clean,operations,planes,eps};
}

// Weld with neighbor-bucket lookup rather than rounded keys alone: vertices on
// opposite sides of a bucket boundary still receive one index.
function welder(eps){
  const vertices=[],buckets=new Map();
  const near=(p,q)=>{const dx=p[0]-q[0],dy=p[1]-q[1],dz=p[2]-q[2];return Math.sqrt(dx*dx+dy*dy+dz*dz)<=eps;};
  function index(p){
    const gx=Math.floor(p[0]/eps),gy=Math.floor(p[1]/eps),gz=Math.floor(p[2]/eps),own=gx+','+gy+','+gz;
    // The vertex's own cell holds almost every match; its 26 neighbours are checked only after a miss.
    for(const i of buckets.get(own)??[])if(near(p,vertices[i]))return i;
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++){
      if(!a&&!b&&!c)continue;
      const candidates=buckets.get((gx+a)+','+(gy+b)+','+(gz+c));
      if(candidates)for(const i of candidates)if(near(p,vertices[i]))return i;
    }
    const i=vertices.length;vertices.push(p.map(x=>Object.is(x,-0)?0:x));
    let bucket=buckets.get(own);if(!bucket)buckets.set(own,bucket=[]);bucket.push(i);return i;
  }
  return {vertices,index};
}

function pointOnEdge(p,a,b,eps){
  const ab=sub(b,a),len2=dot(ab,ab);if(len2<=eps*eps)return null;
  const t=dot(sub(p,a),ab)/len2;
  return t>eps/Math.sqrt(len2)&&t<1-eps/Math.sqrt(len2)&&distance(p,add(a,mul(ab,t)))<=eps?t:null;
}

function meshCells(cells,eps){
  const weld=welder(eps),faceMap=new Map();
  for(const cell of cells)for(const face of cell){
    let indices=face.map(weld.index).filter((v,i,a)=>!i||v!==a[i-1]);
    if(indices.length>1&&indices[0]===indices.at(-1))indices.pop();
    if(indices.length<3)continue;
    const key=[...indices].sort((a,b)=>a-b).join(',');
    if(faceMap.has(key))faceMap.delete(key);else faceMap.set(key,indices);
  }
  // Shared grid faces cancel above. Splitting every retained edge at all welded
  // boundary points also makes clipped intersections conforming at cell corners.
  const boundaryFaces=[...faceMap.values()],boundaryIds=[...new Set(boundaryFaces.flat())];
  const faces=[];
  for(const face of boundaryFaces){
    const out=[];
    for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length];out.push(a);
      const mids=[];
      // Only vertices inside the edge's box (grown by eps) can lie on it.
      const A=weld.vertices[a],B=weld.vertices[b],lo=[0,1,2].map(k=>Math.min(A[k],B[k])-eps),hi=[0,1,2].map(k=>Math.max(A[k],B[k])+eps);
      for(const id of boundaryIds){if(id===a||id===b)continue;const P=weld.vertices[id];
        if(P[0]<lo[0]||P[0]>hi[0]||P[1]<lo[1]||P[1]>hi[1]||P[2]<lo[2]||P[2]>hi[2])continue;
        const t=pointOnEdge(P,A,B,eps);if(t!==null)mids.push({id,t});}
      mids.sort((a,b)=>a.t-b.t||a.id-b.id);out.push(...mids.map(m=>m.id));
    }
    if(norm(areaVector(out.map(i=>weld.vertices[i])))>eps*eps)faces.push(out);
  }
  const triangles=[];
  // A face-interior center fan preserves every collinear boundary subdivision;
  // a fan from a boundary vertex would discard some through zero-area triangles.
  for(const face of faces){
    const center=weld.index(average(face.map(i=>weld.vertices[i])));
    for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length];
      if(norm(cross(sub(weld.vertices[a],weld.vertices[center]),sub(weld.vertices[b],weld.vertices[center])))>eps*eps)triangles.push([center,a,b]);
    }
  }
  const used=[...new Set([...faces.flat(),...triangles.flat()])].sort((a,b)=>a-b),remap=new Map(used.map((id,i)=>[id,i]));
  return {vertices:used.map(i=>weld.vertices[i]),faces:faces.map(f=>f.map(i=>remap.get(i))),triangles:triangles.map(t=>t.map(i=>remap.get(i)))};
}

function signedMeshVolume(vertices,triangles){
  if(!vertices.length)return 0;
  const origin=average(vertices);let result=0;
  for(const [a,b,c] of triangles)result+=dot(sub(vertices[a],origin),cross(sub(vertices[b],origin),sub(vertices[c],origin)))/6;
  return result;
}

// The kernel (clipping, machining cells, welded mesh, validation) is a pure function of a piece's geometry, so an
// identical piece reuses its result exactly and a rebuild of an unchanged house stays byte-identical. Live previews may
// also reuse a piece that only moved, shifting the cached mesh into place; that can differ from a fresh build in the
// last bits, so it is never used for a build that is kept.
const kernelCache=new Map(),KERNEL_CACHE_MAX=6000;
const opKey=o=>o.kind==='cutout'?[o.start,o.end,o.depthStart,o.depthEnd,o.lengthStart,o.lengthEnd]:[o.start,o.end,o.depthStart,o.depthEnd];
function kernelKey(polygon,extrusion,widthAxis,operations,planes,anchor,lengthAxis=null){
  if(!anchor)return JSON.stringify([polygon,extrusion,widthAxis,operations.map(opKey),planes.map(p=>[p.normal,p.constant])]);
  // Preview key: relative to the piece's first corner and rounded to a millionth of an inch, so a piece that only
  // moved, or differs by floating-point noise, finds its earlier mesh.
  const r=v=>Math.round(v*1e6)/1e6,w=dot(anchor,widthAxis),rv=v=>v.map(r),l=lengthAxis?dot(anchor,lengthAxis):0;
  return 'moved'+JSON.stringify([polygon.map(p=>p.map((x,i)=>r(x-anchor[i]))),rv(extrusion),rv(widthAxis),operations.map(o=>o.kind==='cutout'?[r(o.start-w),r(o.end-w),r(o.depthStart),r(o.depthEnd),r(o.lengthStart-l),r(o.lengthEnd-l)]:[r(o.start-w),r(o.end-w),r(o.depthStart),r(o.depthEnd)]),planes.map(p=>[rv(p.normal),r(p.constant-dot(p.normal,anchor))])]);
}
function remember(key,value){
  if(kernelCache.size>=KERNEL_CACHE_MAX)kernelCache.delete(kernelCache.keys().next().value);
  kernelCache.set(key,value);
}
function cachedKernel(key,shift){
  const hit=kernelCache.get(key);if(!hit)return null;
  kernelCache.delete(key);kernelCache.set(key,hit);if(hit.empty)return hit;
  const at=shift??[0,0,0];
  return {...hit,mesh:{vertices:hit.mesh.vertices.map(v=>[v[0]+at[0],v[1]+at[1],v[2]+at[2]]),faces:hit.mesh.faces.map(f=>[...f]),triangles:hit.mesh.triangles.map(t=>[...t])}};
}

function makePart(piece,material='clt',{reuseMoved=false}={}){
  const {polygon,operations,planes,eps}=validateInput(piece),extrusion=piece.extrusion,anchor=polygon[0];
  const exactKey=kernelKey(polygon,extrusion,piece.widthAxis,operations,planes,null);
  const movedKey=reuseMoved?kernelKey(polygon,extrusion,piece.widthAxis,operations,planes,anchor,piece.lengthAxis):null;
  const hit=cachedKernel(exactKey)??(movedKey?cachedKernel(movedKey,anchor):null);
  // A cached kernel was validated when it was made.
  if(hit)return hit.empty?null:assemblePart(piece,material,hit,operations,eps);
  const kernel=partKernel(piece,polygon,extrusion,operations,planes,eps);
  if(kernel.empty){remember(exactKey,kernel);return null;}
  const part=assemblePart(piece,material,kernel,operations,eps),diagnostic=validateSolid(part);
  if(!diagnostic.valid)throw Error(`${piece.id}: invalid generated solid: ${diagnostic.errors.join('; ')}`);
  // The cache keeps its own copy, so nothing a caller does to the part can change a later build.
  const own={...kernel,mesh:{vertices:kernel.mesh.vertices.map(v=>[...v]),faces:kernel.mesh.faces.map(f=>[...f]),triangles:kernel.mesh.triangles.map(t=>[...t])}};
  remember(exactKey,own);
  if(movedKey)remember(movedKey,{...own,mesh:{...own.mesh,vertices:own.mesh.vertices.map(v=>sub(v,anchor))}});
  return part;
}
function partKernel(piece,polygon,extrusion,operations,planes,eps){
  const base=clipAll(prism(polygon,extrusion,0,1,eps),planes,eps),baseVolumeIn3=Math.max(0,polyhedronVolume(base));
  if(baseVolumeIn3<=eps*eps*eps)return {empty:true};
  const widths=polygon.map(p=>dot(p,piece.widthAxis)),lo=Math.min(...widths),hi=Math.max(...widths);
  const wb=sortedBreaks([lo,hi,...operations.flatMap(o=>[Math.max(lo,Math.min(hi,o.start)),Math.max(lo,Math.min(hi,o.end))])],eps);
  const db=sortedBreaks([0,1,...operations.flatMap(o=>[o.depthStart,o.depthEnd])],eps/norm(extrusion));
  // Cut-outs add a third set of breaks along the length axis; a piece without one keeps its single full-length cell.
  const cutouts=operations.filter(o=>o.kind==='cutout'),la=cutouts.length?piece.lengthAxis:null;
  let lb=[null,null];
  if(la){const ls=polygon.map(p=>dot(p,la)),l0=Math.min(...ls),l1=Math.max(...ls);lb=sortedBreaks([l0,l1,...cutouts.flatMap(o=>[Math.max(l0,Math.min(l1,o.lengthStart)),Math.max(l0,Math.min(l1,o.lengthEnd))])],eps);}
  const cells=[];
  for(let wi=0;wi<wb.length-1;wi++)for(let li=0;li<lb.length-1;li++)for(let di=0;di<db.length-1;di++){
    const w0=wb[wi],w1=wb[wi+1],d0=db[di],d1=db[di+1],wm=(w0+w1)/2,dm=(d0+d1)/2,lm=la?(lb[li]+lb[li+1])/2:0;
    if(operations.some(o=>wm>o.start-eps&&wm<o.end+eps&&dm>o.depthStart&&dm<o.depthEnd&&(o.kind!=='cutout'||lm>o.lengthStart-eps&&lm<o.lengthEnd+eps)))continue;
    let faces=prism(polygon,extrusion,d0,d1,eps);
    faces=clip(faces,piece.widthAxis,w1,eps);faces=clip(faces,mul(piece.widthAxis,-1),-w0,eps);
    if(la){faces=clip(faces,la,lb[li+1],eps);faces=clip(faces,mul(la,-1),-lb[li],eps);}
    faces=clipAll(faces,planes,eps);
    if(faces.length&&polyhedronVolume(faces)>eps*eps*eps)cells.push(faces);
  }
  const mesh=meshCells(cells,eps),volumeIn3=signedMeshVolume(mesh.vertices,mesh.triangles);
  return {mesh,volumeIn3,baseVolumeIn3,rawExtrusionVolumeIn3:polyhedronVolume(prism(polygon,extrusion,0,1,eps))};
}
function assemblePart(piece,material,{mesh,volumeIn3,baseVolumeIn3,rawExtrusionVolumeIn3},operations,eps){
  const part={id:piece.id,pieceId:piece.pieceId??piece.id,application:piece.application,material,storyIndex:piece.storyIndex??null,floorNumber:piece.floorNumber??null,regionId:piece.regionId??null,strongAxis:piece.strongAxis??null,localBounds:piece.localBounds?{...piece.localBounds}:null,...mesh,volumeIn3,baseVolumeIn3,preMachiningVolumeIn3:baseVolumeIn3,rawExtrusionVolumeIn3,removedVolumeIn3:Math.max(0,baseVolumeIn3-volumeIn3),source:piece.source??piece.provenance??[],status:piece.status??'conceptual',operations:operations.map(o=>({...o})),toleranceIn:eps};
  for(const key of ['assemblyId','supportAssemblyId','supportedFloor','bayId','panelClearSpanIn','clearPanelSpanIn','panelCutLengthIn','requiredPanelLengthIn','panelStockLengthIn','bearingIds','endBearings','kind','sectionWidthIn','sectionDepthIn','lengthIn','grossVolumeIn3','beamClearSpansIn','footprint','bounds','structuralStatus'])if(piece[key]!==undefined)part[key]=structuredClone(piece[key]);
  for(const key of ['targetKind','ownerStoryIndex','surfaceId','baseDomainId','faceId','roofFaceId','roofSegmentIndex','segmentId','footprintPolygon','projectedLengthIn','profileLengthIn','segmentProjectedLengthIn','segmentProfileLengthIn','assemblyProjectedLengthIn','assemblyProfileLengthIn','beamSpansScope','beamProjectedClearSpansIn','projectedBeamClearSpansIn','profileBeamClearSpansIn','slopeBeamClearSpansIn','panelSurfaceLengthIn','projectedClearSpanIn','slopeClearSpanIn','roofProjectedClearSpanIn','roofSlopeClearSpanIn','projectedIntervalIn','slopeIntervalIn','supportCondition','fullySupported','missingBearing','unsupportedStrip','sectionDepthInterpretation','projectedVolumeIn3','shapeTrimVolumeIn3','columnId'])if(piece[key]!==undefined)part[key]=structuredClone(piece[key]);
  return part;
}

function participantIds(seam){
  return (seam.participants??[]).map(p=>typeof p==='string'?p:p.pieceId??p.panelId??p.id).filter(Boolean);
}

// Exact volume of an unmachined convex prism after world-plane clipping.
// Support geometry uses this before panelization and for physical intersections.
export function measurePrismVolume(piece){
  const {polygon,operations,planes,eps}=validateInput(piece);
  if(operations.length)throw Error(`${piece.id}: support prism volume does not accept machining operations`);
  return Math.max(0,polyhedronVolume(clipAll(prism(polygon,piece.extrusion,0,1,eps),planes,eps)));
}

/** reuseMoved: live previews only; see kernelKey. */
export function buildSolids(model,{reuseMoved=false}={}){
  if(!model||!Array.isArray(model.pieces))throw Error('Solid model requires pieces');
  const parts=[],outlines=[],warnings=[];let cltVolumeIn3=0,removedVolumeIn3=0,splineVolumeIn3=0,unknownSpline=false,glulamVolumeIn3=0,genericTimberVolumeIn3=0;
  const allIds=new Set();
  for(const piece of model.pieces){
    if(typeof piece.id!=='string'||!piece.id||allIds.has(piece.id))throw Error('Solid pieces require unique nonempty IDs');allIds.add(piece.id);
    const part=makePart(piece,'clt',{reuseMoved});if(!part){warnings.push(`${piece.id}: clipping leaves no physical volume`);continue;}
    parts.push(part);cltVolumeIn3+=part.volumeIn3;removedVolumeIn3+=part.removedVolumeIn3;
  }
  for(const member of model.supports?.members??[]){
    if(typeof member.id!=='string'||!member.id||allIds.has(member.id))throw Error('Support members require unique nonempty IDs');allIds.add(member.id);
    if(!['beam','column'].includes(member.application)||!['glulam','generic_timber'].includes(member.material))throw Error(`${member.id}: unsupported conceptual support member or material`);
    const part=makePart(member,member.material,{reuseMoved});
    if(!part)throw Error(`${member.id}: conceptual support member has no physical volume`);
    if(Number.isFinite(member.volumeIn3)&&Math.abs(member.volumeIn3-part.volumeIn3)>Math.max(1e-6,part.volumeIn3*1e-8))throw Error(`${member.id}: conceptual member volume differs from its closed solid`);
    if(Number.isFinite(member.grossVolumeIn3)&&member.grossVolumeIn3<part.volumeIn3-Math.max(1e-6,part.volumeIn3*1e-8))throw Error(`${member.id}: conceptual member gross volume is below its closed-solid volume`);
    part.grossVolumeIn3=member.grossVolumeIn3??part.volumeIn3;part.actualVolumeIn3=part.volumeIn3;part.shapeTrimVolumeIn3=Math.max(0,part.grossVolumeIn3-part.volumeIn3);part.structuralStatus='NOT_EVALUATED';part.structuralApproval=false;parts.push(part);
    if(member.material==='glulam')glulamVolumeIn3+=part.volumeIn3;else genericTimberVolumeIn3+=part.volumeIn3;
  }
  const splineIds=new Set();
  for(const seam of model.seams??[]){
    const spec=seam.splineSpec;if(!spec)continue;
    if(typeof spec.id!=='string'||!spec.id||splineIds.has(spec.id)||allIds.has(spec.id))throw Error('Spline specs require unique IDs');splineIds.add(spec.id);allIds.add(spec.id);
    const common={id:spec.id,pieceId:null,application:'spline',material:'plywood',jointId:spec.jointId??seam.id,participantIds:participantIds(seam),source:spec.source??seam.source??[],status:spec.status??'conceptual',thickness:spec.thickness??null,
      thicknessSource:spec.thicknessSource??{kind:spec.thickness==null?'unresolved':'nominal_assumption'},fit:seam.fit??null,
      residualDepthClearanceIn:spec.residualDepthClearanceIn??null,plywoodActualThicknessStatus:spec.plywoodActualThicknessStatus??'unverified',fabricationStatus:spec.fabricationStatus??'unresolved'};
    if(spec.thickness==null){
      if(!Array.isArray(spec.polygon)||spec.polygon.length<3||!spec.polygon.every(finiteVector))throw Error(`${spec.id}: unresolved spline needs a finite outline polygon`);
      unknownSpline=true;outlines.push({...common,status:'unresolved',polygon:clone(spec.polygon),points:[...clone(spec.polygon),[...spec.polygon[0]]],volumeIn3:null});
      warnings.push(`${spec.id}: plywood thickness unresolved; outline only, volume and sheet count unknown`);continue;
    }
    if(!Number.isFinite(spec.thickness)||spec.thickness<=0)throw Error(`${spec.id}: spline thickness must be a positive conceptual value`);
    const part=makePart({...spec,application:'spline',pieceId:spec.id,operations:spec.operations??[],clipPlanes:spec.clipPlanes??[]},'plywood',{reuseMoved});
    if(!part){warnings.push(`${spec.id}: spline clipping leaves no physical volume`);continue;}
    Object.assign(part,common,{pieceId:spec.id,status:'conceptual'});parts.push(part);splineVolumeIn3+=part.volumeIn3;
    if(spec.residualDepthClearanceIn===0)warnings.push(`${spec.id}: zero nominal plywood/recess depth clearance; actual thickness, grade and fabrication fit remain unresolved`);
  }
  const guards=model.guardOutlines??model.recess?.guardOutlines??[];
  for(const guard of guards){
    if(typeof guard.id!=='string'||!guard.id||allIds.has(guard.id))throw Error('Guard outlines require unique nonempty IDs');allIds.add(guard.id);
    if(!Array.isArray(guard.points)||guard.points.length<2||!guard.points.every(finiteVector))throw Error(`${guard.id}: guard needs a finite exposed-edge outline`);
    outlines.push({...guard,application:'guard',points:clone(guard.points),participantIds:[...(guard.participantIds??[])],outlineOnly:true,heightIn:null,volumeIn3:null,hardwareCount:null,status:'unresolved'});
    warnings.push(`${guard.id}: guard outline only; height, sections, attachment, hardware and engineering remain unresolved`);
  }
  const perPart=parts.map(p=>({id:p.id,pieceId:p.pieceId,application:p.application,material:p.material,volumeIn3:p.volumeIn3,baseVolumeIn3:p.baseVolumeIn3,preMachiningVolumeIn3:p.preMachiningVolumeIn3,rawExtrusionVolumeIn3:p.rawExtrusionVolumeIn3,removedVolumeIn3:p.removedVolumeIn3,vertexCount:p.vertices.length,triangleCount:p.triangles.length,faceCount:p.faces.length}));
  return {parts,outlines,totals:{cltVolumeIn3,removedVolumeIn3,splineVolumeIn3:unknownSpline?null:splineVolumeIn3,knownSplineVolumeIn3:splineVolumeIn3,splineSheetCount:null,balconyVolumeIn3:parts.filter(p=>p.application==='balcony').reduce((n,p)=>n+p.volumeIn3,0),guardVolumeIn3:guards.length?null:0,glulamVolumeIn3,genericTimberVolumeIn3,supportMemberVolumeIn3:glulamVolumeIn3+genericTimberVolumeIn3,grossMemberVolumeIn3:parts.filter(p=>['glulam','generic_timber'].includes(p.material)).reduce((n,p)=>n+p.grossVolumeIn3,0),memberShapeTrimVolumeIn3:parts.filter(p=>['glulam','generic_timber'].includes(p.material)).reduce((n,p)=>n+p.shapeTrimVolumeIn3,0),bearingWallCltVolumeIn3:parts.filter(p=>p.application==='bearing_wall').reduce((n,p)=>n+p.volumeIn3,0),perPart},warnings,geometryRevision:model.joint?.source?.geometryRevision??null,structuralStatus:'NOT_EVALUATED',structuralApproval:false};
}

export function validateSolid(part){
  const errors=[],vertices=part?.vertices,triangles=part?.triangles;
  if(!Array.isArray(vertices)||!vertices.length||!vertices.every(finiteVector))return {valid:false,closed:false,oriented:false,errors:['vertices must be finite and nonempty']};
  if(!Array.isArray(triangles)||!triangles.length)return {valid:false,closed:false,oriented:false,errors:['triangles must be nonempty']};
  const eps=part.toleranceIn??tolerance(vertices),edges=new Map(),used=new Set(),links=vertices.map(()=>new Map()),parents=vertices.map((_,i)=>i);let areaIn2=0;
  const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
  for(let ti=0;ti<triangles.length;ti++){
    const tri=triangles[ti];
    if(!Array.isArray(tri)||tri.length!==3||tri.some(i=>!Number.isInteger(i)||i<0||i>=vertices.length)||new Set(tri).size!==3){errors.push(`triangle ${ti} has invalid indices`);continue;}
    const [a,b,c]=tri,area=norm(cross(sub(vertices[b],vertices[a]),sub(vertices[c],vertices[a])))/2;
    if(area<=eps*eps)errors.push(`triangle ${ti} has zero area`);areaIn2+=area;
    parents[root(b)]=root(a);parents[root(c)]=root(a);
    for(let i=0;i<3;i++){
      const center=tri[i],u=tri[(i+1)%3],v=tri[(i+2)%3];
      if(!links[center].has(u))links[center].set(u,new Set());if(!links[center].has(v))links[center].set(v,new Set());
      links[center].get(u).add(v);links[center].get(v).add(u);
    }
    for(let i=0;i<3;i++){const u=tri[i],v=tri[(i+1)%3],key=u<v?`${u},${v}`:`${v},${u}`,edge=edges.get(key)??{count:0,balance:0};edge.count++;edge.balance+=u<v?1:-1;edges.set(key,edge);used.add(u);}
  }
  const boundaryEdgeCount=[...edges.values()].filter(e=>e.count===1).length,nonManifoldEdgeCount=[...edges.values()].filter(e=>e.count!==2).length,inconsistentEdgeCount=[...edges.values()].filter(e=>e.count===2&&e.balance!==0).length;
  if(nonManifoldEdgeCount)errors.push(`${nonManifoldEdgeCount} edges are not shared by exactly two triangles`);
  if(inconsistentEdgeCount)errors.push(`${inconsistentEdgeCount} edges have inconsistent winding`);
  if(used.size!==vertices.length)errors.push('solid contains unused vertices');
  let nonManifoldVertexCount=0;
  for(const link of links){
    if(!link.size)continue;
    const seen=new Set(),stack=[link.keys().next().value];
    while(stack.length){const i=stack.pop();if(seen.has(i))continue;seen.add(i);stack.push(...link.get(i));}
    if(seen.size!==link.size||[...link.values()].some(neighbors=>neighbors.size!==2))nonManifoldVertexCount++;
  }
  if(nonManifoldVertexCount)errors.push(`${nonManifoldVertexCount} vertices have disconnected or non-manifold triangle fans`);
  const validTriangles=triangles.every(t=>Array.isArray(t)&&t.length===3&&t.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length));
  const signedVolumeIn3=validTriangles?signedMeshVolume(vertices,triangles):NaN;
  if(!Number.isFinite(signedVolumeIn3)||signedVolumeIn3<=eps*eps*eps)errors.push('solid signed volume must be positive');
  if(Number.isFinite(part.volumeIn3)&&Math.abs(signedVolumeIn3-part.volumeIn3)>Math.max(eps*eps*eps,Math.abs(signedVolumeIn3)*1e-8))errors.push('reported volume differs from mesh volume');
  const componentVolumes=new Map();
  if(validTriangles){
    const origin=average(vertices);
    for(const [a,b,c] of triangles){const key=root(a),volume=dot(sub(vertices[a],origin),cross(sub(vertices[b],origin),sub(vertices[c],origin)))/6;componentVolumes.set(key,(componentVolumes.get(key)??0)+volume);}
  }
  const inwardComponentCount=[...componentVolumes.values()].filter(v=>v<=eps*eps*eps).length;
  if(inwardComponentCount)errors.push(`${inwardComponentCount} connected components have inward or zero-volume orientation`);
  return {valid:errors.length===0,closed:nonManifoldEdgeCount===0&&nonManifoldVertexCount===0,oriented:inconsistentEdgeCount===0&&inwardComponentCount===0&&signedVolumeIn3>0,errors,boundaryEdgeCount,nonManifoldEdgeCount,nonManifoldVertexCount,inconsistentEdgeCount,inwardComponentCount,componentCount:componentVolumes.size,vertexCount:vertices.length,triangleCount:triangles.length,edgeCount:edges.size,areaIn2,signedVolumeIn3};
}
