// Independent mesh/contact checks: these do not call the production solid validator.
const EPS = 1e-6;
const sub = (a,b) => a.map((v,i) => v-b[i]);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot = (a,b) => a.reduce((n,v,i) => n+v*b[i],0);
const near = (a,b,tolerance=EPS) => Math.abs(a-b) <= tolerance;
const supportApplications = new Set(['bearing_wall','beam','column']);
export function meshBounds(part) {
  return {min:[0,1,2].map(i => Math.min(...part.vertices.map(p => p[i]))),max:[0,1,2].map(i => Math.max(...part.vertices.map(p => p[i])))};
}
export function independentMeshAudit(part) {
  const errors = [], edges = new Map(),parents=(part.vertices||[]).map((_,i)=>i);
  const root=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
  if (!Array.isArray(part.vertices) || !part.vertices.length || !part.vertices.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) return {id:part.id,valid:false,errors:['Nonfinite or missing vertices']};
  const reference = part.vertices[0]; let volume = 0;
  for (const triangle of part.triangles || []) {
    if (!Array.isArray(triangle) || triangle.length !== 3 || triangle.some(i => !Number.isInteger(i) || i < 0 || i >= part.vertices.length)) { errors.push('Invalid triangle indexes'); continue; }
    const [a,b,c] = triangle.map(i => part.vertices[i]);
    if (Math.hypot(...cross(sub(b,a),sub(c,a))) <= EPS * EPS) errors.push('Degenerate triangle');
    volume += dot(sub(a,reference),cross(sub(b,reference),sub(c,reference))) / 6;
    parents[root(triangle[1])]=root(triangle[0]);parents[root(triangle[2])]=root(triangle[0]);
    for (let i=0;i<3;i++) {
      const from = triangle[i], to = triangle[(i+1)%3], key = `${Math.min(from,to)}:${Math.max(from,to)}`;
      const edge = edges.get(key) || {count:0,direction:0}; edge.count++; edge.direction += from < to ? 1 : -1; edges.set(key,edge);
    }
  }
  const boundaryEdges = [...edges.values()].filter(edge => edge.count !== 2).length;
  const reversedEdges = [...edges.values()].filter(edge => edge.count === 2 && edge.direction !== 0).length;
  if (boundaryEdges) errors.push(`${boundaryEdges} edges are not paired`);
  if (reversedEdges) errors.push(`${reversedEdges} paired edges have inconsistent orientation`);
  const componentVolumes=new Map();
  for(const triangle of part.triangles||[]){if(!Array.isArray(triangle)||triangle.length!==3||triangle.some(i=>!Number.isInteger(i)||i<0||i>=part.vertices.length))continue;const [a,b,c]=triangle.map(i=>part.vertices[i]),key=root(triangle[0]);componentVolumes.set(key,(componentVolumes.get(key)||0)+dot(sub(a,reference),cross(sub(b,reference),sub(c,reference)))/6);}
  if ([...componentVolumes.values()].some(v=>!(v>EPS))) errors.push('Nonpositive outward component volume');
  if (!(volume > EPS)) errors.push('Nonpositive outward volume');
  if (!near(volume,part.volumeIn3,Math.max(EPS,Math.abs(volume)*1e-8))) errors.push('Mesh volume does not match stored quantity');
  return {id:part.id,valid:errors.length === 0,errors,volumeIn3:volume,componentVolumesIn3:[...componentVolumes.values()],boundaryEdges,reversedEdges,bounds:meshBounds(part)};
}
export function sectionBoundaryArea(part,planeX) {
  // Orient each triangle-plane segment with the outward surface normal, then
  // integrate its yz boundary. This is independent of the viewer cap tessellator.
  let integral = 0;
  for (const triangle of part.triangles) {
    const points = triangle.map(i => part.vertices[i]), normal = cross(sub(points[1],points[0]),sub(points[2],points[0]));
    const tangent = [0,-normal[2],normal[1]], intersections = [];
    for (let i=0;i<3;i++) {
      const a=points[i],b=points[(i+1)%3],da=a[0]-planeX,db=b[0]-planeX;
      if (da*db < 0) { const t=da/(da-db); intersections.push(a.map((v,j) => v+(b[j]-v)*t)); }
    }
    if (intersections.length !== 2) continue;
    if (dot(sub(intersections[1],intersections[0]),tangent) < 0) intersections.reverse();
    integral += (intersections[0][1]*intersections[1][2]-intersections[1][1]*intersections[0][2])/2;
  }
  return Math.abs(integral);
}
export function capTriangleArea(geometry) {
  const positions = geometry?.attributes.position; let area = 0;
  for (let i=0;positions && i<positions.count;i+=3) {
    const points = [0,1,2].map(j => [positions.getX(i+j),positions.getY(i+j),positions.getZ(i+j)]);
    area += Math.hypot(...cross(sub(points[1],points[0]),sub(points[2],points[0])))/2;
  }
  return area;
}
export const projectedArea = polygon => Math.abs(polygon.reduce((area,p,i)=>{const q=polygon[(i+1)%polygon.length];return area+p[0]*q[1]-q[0]*p[1];},0))/2;
export function intersectProjectedPolygons(subject,clip) {
  let result=subject.map(p=>[p[0],p[1]]);const signed=clip.reduce((area,p,i)=>{const q=clip[(i+1)%clip.length];return area+p[0]*q[1]-q[0]*p[1];},0),direction=signed>=0?1:-1;
  for(let i=0;i<clip.length&&result.length;i++) {
    const a=clip[i],b=clip[(i+1)%clip.length],side=p=>direction*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])),next=[];
    for(let j=0;j<result.length;j++){const p=result[j],q=result[(j+1)%result.length],dp=side(p),dq=side(q),insideP=dp>=-EPS,insideQ=dq>=-EPS;if(insideP)next.push(p);if(insideP!==insideQ){const t=dp/(dp-dq);next.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);}}
    result=next;
  }
  return result;
}
export function surfaceTriangles(part,upward=true) {
  return part.triangles.map(triangle=>{
    const points=triangle.map(i=>part.vertices[i]),normal=cross(sub(points[1],points[0]),sub(points[2],points[0]));
    return {points,normal,areaIn2:projectedArea(points),zAt:p=>points[0][2]-(normal[0]*(p[0]-points[0][0])+normal[1]*(p[1]-points[0][1]))/normal[2]};
  }).filter(face=>face.areaIn2>EPS*EPS&&(upward?face.normal[2]>EPS:face.normal[2]<-EPS));
}
export function coplanarContactArea(topPart,bottomPart) {
  let area=0;
  for(const top of surfaceTriangles(topPart))for(const bottom of surfaceTriangles(bottomPart,false)){
    const polygon=intersectProjectedPolygons(top.points,bottom.points),overlapArea=projectedArea(polygon);
    if(overlapArea>EPS*EPS&&polygon.every(p=>near(top.zAt(p),bottom.zAt(p))))area+=overlapArea;
  }
  return area;
}
export function independentOccupiedRectangles(state,thickness=4.125) {
  const alongX=state.ridge==='length',U=alongX?state.length:state.width,V=alongX?state.width:state.length,removals=[];
  for(const end of ['front','back']){const spec=state.recess?.[end];if(!spec)continue;const a=spec.segment?.start??0,b=spec.segment?spec.segment.start+spec.segment.width:V;removals.push({u0:end==='front'?thickness:U-spec.depth-thickness,u1:end==='front'?spec.depth+thickness:U-thickness,v0:Math.max(thickness,a),v1:Math.min(V-thickness,b)});}
  const us=[...new Set([thickness,U-thickness,...removals.flatMap(r=>[r.u0,r.u1])])].sort((a,b)=>a-b),vs=[...new Set([thickness,V-thickness,...removals.flatMap(r=>[r.v0,r.v1])])].sort((a,b)=>a-b),rectangles=[];
  for(let i=0;i<us.length-1;i++)for(let j=0;j<vs.length-1;j++){const [u0,u1]=[us[i],us[i+1]],[v0,v1]=[vs[j],vs[j+1]],u=(u0+u1)/2,v=(v0+v1)/2;if(u<thickness||u>U-thickness||v<thickness||v>V-thickness||removals.some(r=>u>r.u0-EPS&&u<r.u1+EPS&&v>r.v0-EPS&&v<r.v1+EPS))continue;rectangles.push([[u0,v0],[u1,v0],[u1,v1],[u0,v1]].map(p=>alongX?p:[p[1],p[0]]));}
  return rectangles;
}
export function unoccupiedProjectionArea(part,occupiedRectangles) {
  return surfaceTriangles(part).reduce((uncovered,face)=>uncovered+Math.max(0,face.areaIn2-occupiedRectangles.reduce((covered,rectangle)=>covered+projectedArea(intersectProjectedPolygons(face.points,rectangle)),0)),0);
}
const thicknessByLayup={TL300S:4.125,TL500S:6.875,TL700S:9.625};
export function independentRoofPlanes(state) {
  const alongX=state.ridge==='length',U=alongX?state.length:state.width,V=alongX?state.width:state.length,k=state.pitch/12,eaveZ=state.storyHeights.reduce((n,h)=>n+h,0)+(state.storyHeights.length-1)*thicknessByLayup[state.floorPly];
  const local=state.roof==='flat'?[[0,0,eaveZ]]:state.roof==='shed'?[[0,k,eaveZ]]:state.roof==='gable'?[[0,k,eaveZ],[0,-k,eaveZ+k*V]]:[[0,k,eaveZ],[0,-k,eaveZ+k*V],[k,0,eaveZ],[-k,0,eaveZ+k*U]];
  return local.map(([a,b,c])=>alongX?{a,b,c}:{a:b,b:a,c});
}
export const independentRoofHeight = (state,x,y) => Math.min(...independentRoofPlanes(state).map(p=>p.a*x+p.b*y+p.c));
export function roofSurfaceResidual(part,state,verticalOffset=0) {
  const planes=independentRoofPlanes(state);let maxResidual=0,sampleCount=0,transitionSamples=0;
  for(const face of surfaceTriangles(part)) {
    const points=[...face.points,face.points.reduce((sum,p)=>sum.map((v,i)=>v+p[i]/3),[0,0,0])];
    for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++)for(let edge=0;edge<3;edge++){
      const a=face.points[edge],b=face.points[(edge+1)%3],difference=p=>(planes[i].a-planes[j].a)*p[0]+(planes[i].b-planes[j].b)*p[1]+planes[i].c-planes[j].c,da=difference(a),db=difference(b);
      if(da*db<-EPS*EPS){const t=da/(da-db);points.push(a.map((v,k)=>v+(b[k]-v)*t));transitionSamples++;}
    }
    for(const point of points){maxResidual=Math.max(maxResidual,Math.abs(point[2]-(independentRoofHeight(state,point[0],point[1])-verticalOffset)));sampleCount++;}
  }
  return {maxResidual,sampleCount,transitionSamples};
}

function convexMeshPlanes(part) {
  const planes=[];
  for(const triangle of part.triangles){const points=triangle.map(i=>part.vertices[i]),raw=cross(sub(points[1],points[0]),sub(points[2],points[0])),length=Math.hypot(...raw);if(length<=EPS*EPS)continue;const normal=raw.map(v=>v/length),constant=dot(normal,points[0]);
    if(part.vertices.some(point=>dot(normal,point)>constant+EPS))return null;
    if(!planes.some(p=>Math.hypot(...sub(p.normal,normal))<EPS&&near(p.constant,constant)))planes.push({normal,constant});
  }
  return planes;
}
export function convexIntersectionVolume(a,b) {
  const ap=convexMeshPlanes(a),bp=convexMeshPlanes(b);if(!ap||!bp)return null;
  const planes=[];for(const plane of [...ap,...bp]){const same=planes.find(p=>Math.hypot(...sub(p.normal,plane.normal))<EPS);if(same)same.constant=Math.min(same.constant,plane.constant);else planes.push({...plane});}
  const vertices=[];
  for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++)for(let k=j+1;k<planes.length;k++){
    const [p,q,r]=[planes[i],planes[j],planes[k]],qr=cross(q.normal,r.normal),rp=cross(r.normal,p.normal),pq=cross(p.normal,q.normal),det=dot(p.normal,qr);if(Math.abs(det)<1e-10)continue;
    const point=[0,1,2].map(axis=>(p.constant*qr[axis]+q.constant*rp[axis]+r.constant*pq[axis])/det);
    if(planes.every(plane=>dot(plane.normal,point)<=plane.constant+EPS)&&!vertices.some(v=>Math.hypot(...sub(v,point))<EPS))vertices.push(point);
  }
  if(vertices.length<4)return 0;
  const center=[0,1,2].map(i=>vertices.reduce((n,p)=>n+p[i]/vertices.length,0));let volume=0;
  for(const plane of planes){const face=vertices.filter(p=>near(dot(plane.normal,p),plane.constant)),n=plane.normal;if(face.length<3)continue;const reference=Math.abs(n[0])<.8?[1,0,0]:[0,1,0],raw=cross(reference,n),u=raw.map(v=>v/Math.hypot(...raw)),v=cross(n,u),mid=[0,1,2].map(i=>face.reduce((sum,p)=>sum+p[i]/face.length,0));face.sort((a,b)=>Math.atan2(dot(sub(a,mid),v),dot(sub(a,mid),u))-Math.atan2(dot(sub(b,mid),v),dot(sub(b,mid),u)));
    for(let i=1;i<face.length-1;i++)volume+=dot(sub(face[0],center),cross(sub(face[i],center),sub(face[i+1],center)))/6;
  }
  return Math.max(0,volume);
}

const overlap = (a,b,axis) => Math.min(a.max[axis],b.max[axis])-Math.max(a.min[axis],b.min[axis]);
export function inspectSupportGeometry(model,solids) {
  const errors = [], supports = model.supports || {}, parts = solids.parts.filter(p => supportApplications.has(p.application));
  const meshAudits = parts.map(independentMeshAudit);
  for (const audit of meshAudits) for (const error of audit.errors) errors.push(`${audit.id}: ${error}`);
  let supportSlabContacts = 0, roofContacts = 0, roofContactSamples = 0, roofTransitionSamples = 0, postBeamContacts = 0, postBaseContacts = 0, bearingSeams = 0, bearingLines = 0, panelBays = 0, occupiedFootprints = 0;
  const floorParts = solids.parts.filter(p => p.application === 'floor'),roofParts=solids.parts.filter(p=>p.application==='roof'),occupied=independentOccupiedRectangles(model.state,model.t),occupiedArea=occupied.reduce((area,p)=>area+projectedArea(p),0);
  for(const floor of floorParts)if(unoccupiedProjectionArea(floor,occupied)>EPS)errors.push(`${floor.id}: floor fills removed or exterior plan area`);
  const actualFloorProjectionAreaIn2=floorParts.reduce((area,p)=>area+surfaceTriangles(p).reduce((n,f)=>n+f.areaIn2,0),0),expectedFloorProjectionAreaIn2=occupiedArea*(model.state.storyHeights.length-1);
  if(model.state.joint==='butt'&&!near(actualFloorProjectionAreaIn2,expectedFloorProjectionAreaIn2,Math.max(EPS,expectedFloorProjectionAreaIn2*1e-8)))errors.push('Actual floor projection duplicates or omits the occupied plan union');
  for (const part of parts) {
    const bounds=meshBounds(part),owner=part.ownerStoryIndex??part.storyIndex,story=model.stories?.[owner],isRoof=part.supportedFloor==='roof'||part.targetKind==='roof';
    if (!story) { errors.push(`${part.id}: no occupied owner story`); continue; }
    if (isRoof?owner!==model.state.storyHeights.length-1:part.supportedFloor!==owner+2) errors.push(`${part.id}: support target differs from occupied owner story`);
    const uncovered=unoccupiedProjectionArea(part,occupied);
    if(uncovered>EPS)errors.push(`${part.id}: support footprint leaves actual occupied plan union by ${uncovered} square inches`);else occupiedFootprints++;
    if (part.application === 'beam' || part.application === 'bearing_wall') {
      if(isRoof){
        const residual=roofSurfaceResidual(part,model.state);roofContactSamples+=residual.sampleCount;roofTransitionSamples+=residual.transitionSamples;
        if(residual.maxResidual>EPS)errors.push(`${part.id}: roof top misses actual minimum underside surface by ${residual.maxResidual}`);
        const contactArea=roofParts.reduce((area,roof)=>area+coplanarContactArea(part,roof),0),footprintArea=surfaceTriangles(part).reduce((area,face)=>area+face.areaIn2,0);
        if(contactArea<=EPS)errors.push(`${part.id}: no positive-area actual roof contact`);else roofContacts++;
        if(model.state.joint==='butt'&&!near(contactArea,footprintArea,Math.max(EPS,footprintArea*1e-7)))errors.push(`${part.id}: actual roof contact does not cover the entire top footprint`);
      }else{
        if (!near(bounds.max[2],story.clearTopZ)) errors.push(`${part.id}: top misses slab underside`);
        if (!floorParts.some(p=>p.storyIndex===owner&&coplanarContactArea(part,p)>EPS)) errors.push(`${part.id}: no positive-area slab contact`); else supportSlabContacts++;
      }
    }
    if (part.application === 'column') {
      if (!near(bounds.min[2],story.baseZ)) errors.push(`${part.id}: post base misses occupied story datum`); else postBaseContacts++;
      const assemblyId = part.supportAssemblyId || part.assemblyId,beams = parts.filter(p => p.application === 'beam' && (p.supportAssemblyId || p.assemblyId) === assemblyId);
      if(!beams.some(beam=>coplanarContactArea(part,beam)>EPS))errors.push(`${part.id}: post top misses its beam underside`);else postBeamContacts++;
      if(isRoof){const assembly=model.state.supportLayout.assemblies.find(a=>a.id===assemblyId),residual=roofSurfaceResidual(part,model.state,assembly.beam.depth);roofContactSamples+=residual.sampleCount;roofTransitionSamples+=residual.transitionSamples;if(residual.maxResidual>EPS)errors.push(`${part.id}: roof post top differs from clipped beam underside`);}
    }
    if (part.application === 'bearing_wall' && !near(bounds.min[2],story.baseZ)) errors.push(`${part.id}: bearing wall base misses occupied story datum`);
  }
  for (const line of supports.bearingLines || []) {
    const topParts = parts.filter(p => ['beam','bearing_wall'].includes(p.application) && (p.supportAssemblyId || p.assemblyId) === line.assemblyId);
    if (!topParts.length) { errors.push(`${line.id}: bearing line has no physical support top`); continue; }
    const bounds = meshBounds({vertices:topParts.flatMap(p=>p.vertices)}),perpendicular=line.axis==='length'?1:0,along=line.axis==='length'?0:1;
    if (!near((bounds.min[perpendicular]+bounds.max[perpendicular])/2,line.position) || !near(bounds.max[perpendicular]-bounds.min[perpendicular],line.bearingWidthIn) || line.start<bounds.min[along]-EPS || line.end>bounds.max[along]+EPS) errors.push(`${line.id}: modeled bearing differs from raw support solid`); else bearingLines++;
  }
  for (const bay of (supports.bays || []).filter(b=>b.targetKind!=='roof'&&b.supportedFloor!=='roof')) {
    const bearings=bay.endBearings || [],along=bay.axis==='length'?0:1,physical=floorParts.filter(p=>p.bayId===bay.id||!p.bayId&&p.regionId===bay.id);
    if (bearings.length!==2 || !physical.length) { errors.push(`${bay.id}: panel bay lacks end bearings or physical floor panels`); continue; }
    const bounds=meshBounds({vertices:physical.flatMap(p=>p.vertices)}),stockLength=bounds.max[along]-bounds.min[along],clearSpan=stockLength-bearings.reduce((n,b)=>n+(b.bearingWidthIn||0)/2,0);
    if (!near(bounds.min[along],bearings[0].position) || !near(bounds.max[along],bearings[1].position) || !near(stockLength,bay.panelStockLengthIn) || !near(clearSpan,bay.clearPanelSpanIn)) errors.push(`${bay.id}: panel end, stock length or clear bearing-face span differs from raw floor solid`); else panelBays++;
    for (const bearing of bearings.filter(b=>b.assemblyId)) {
      const line=(supports.bearingLines||[]).find(line=>line.assemblyId===bearing.assemblyId);
      if (!line || !line.eligibleForPanelBays || !near(line.position,bearing.position)) errors.push(`${bay.id}: panel end does not bear on a full transverse support`);
    }
  }
  for (const seam of model.seams || []) {
    if (!seam.bearingLineId && !seam.bearingId && !seam.supportAssemblyId && !['floor_bearing','supported_butt','bearing_butt','bearing_end_seam'].includes(seam.kind)) continue;
    const bearingId=seam.bearingLineId||seam.bearingId;
    const line = (supports.bearingLines || []).find(line => bearingId ? line.id===bearingId : line.assemblyId===(seam.supportAssemblyId||seam.assemblyId)&&(seam.points||[]).every(point=>point[line.axis==='length'?0:1]>=line.start-EPS&&point[line.axis==='length'?0:1]<=line.end+EPS));
    if (!line) { errors.push(`${seam.id}: bearing seam lacks modeled line`); continue; }
    const perpendicular = line.axis === 'length' ? 1 : 0, along = line.axis === 'length' ? 0 : 1;
    if (!(seam.points || []).length || !seam.points.every(point => near(point[perpendicular],line.position) && point[along]>=line.start-EPS && point[along]<=line.end+EPS)) errors.push(`${seam.id}: seam misses bearing centerline`); else bearingSeams++;
  }
  let checkedIntersections=0,nonconvexPairsSkipped=0,overlappingAABBContactPairs=0;
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){
    const a=parts[i],b=parts[j];if((a.ownerStoryIndex??a.storyIndex)!==(b.ownerStoryIndex??b.storyIndex))continue;
    const ab=meshBounds(a),bb=meshBounds(b);if(![0,1,2].every(axis=>overlap(ab,bb,axis)>EPS))continue;
    const volume=convexIntersectionVolume(a,b);if(volume===null){nonconvexPairsSkipped++;continue;}checkedIntersections++;
    if(volume>Math.max(EPS,Math.min(a.volumeIn3,b.volumeIn3)*1e-8))errors.push(`${a.id}/${b.id}: actual closed support solids overlap by ${volume} cubic inches`);else overlappingAABBContactPairs++;
  }
  let completeAssemblyFootprints=0;
  for(const assembly of model.state.supportLayout.assemblies){
    if(model.state.joint!=='butt'&&assembly.kind==='bearing_wall')continue;
    const topParts=parts.filter(p=>['beam','bearing_wall'].includes(p.application)&&(p.supportAssemblyId||p.assemblyId)===assembly.id),width=assembly.kind==='bearing_wall'?thicknessByLayup[assembly.layup]:assembly.beam.width,expected=(assembly.end-assembly.start)*width,actual=topParts.reduce((area,part)=>area+surfaceTriangles(part).reduce((n,f)=>n+f.areaIn2,0),0);
    if(!near(actual,expected,Math.max(EPS,expected*1e-7)))errors.push(`${assembly.id}: generated support top footprint duplicates or omits the chosen assembly interval`);else completeAssemblyFootprints++;
  }
  // Identically positioned assemblies in adjacent stories must line up in x/y;
  // their intervening slab thickness remains physical rather than a hidden gap.
  let alignedPairs = 0;
  const assemblies = model.state?.supportLayout?.assemblies || [];
  for (const lower of assemblies) for (const upper of assemblies) {
    if ((upper.supportedFloor==='roof'?model.state.storyHeights.length+1:upper.supportedFloor) !== (lower.supportedFloor==='roof'?model.state.storyHeights.length+1:lower.supportedFloor)+1 || upper.axis !== lower.axis || upper.kind !== lower.kind || !near(upper.position,lower.position) || !near(upper.start,lower.start) || !near(upper.end,lower.end)) continue;
    const lowerParts = parts.filter(p => (p.supportAssemblyId || p.assemblyId) === lower.id), upperParts = parts.filter(p => (p.supportAssemblyId || p.assemblyId) === upper.id);
    const a = lowerParts.flatMap(p=>p.vertices), b = upperParts.flatMap(p=>p.vertices);
    if (a.length && b.length) {
      const ab=meshBounds({vertices:a}),bb=meshBounds({vertices:b});
      const lowerTop=lowerParts.filter(p=>['beam','bearing_wall'].includes(p.application)).flatMap(p=>surfaceTriangles(p)),upperTop=upperParts.filter(p=>['beam','bearing_wall'].includes(p.application)).flatMap(p=>surfaceTriangles(p)),aArea=lowerTop.reduce((n,f)=>n+f.areaIn2,0),bArea=upperTop.reduce((n,f)=>n+f.areaIn2,0),shared=lowerTop.reduce((area,a)=>area+upperTop.reduce((n,b)=>n+projectedArea(intersectProjectedPolygons(a.points,b.points)),0),0),mustProveArea=model.state.joint==='butt'||lower.kind==='beam_columns';
      if (![0,1].every(i => near(ab.min[i],bb.min[i])&&near(ab.max[i],bb.max[i]))||mustProveArea&&(!near(shared,aArea,Math.max(EPS,aArea*1e-7))||!near(shared,bArea,Math.max(EPS,bArea*1e-7)))) errors.push(`${lower.id}/${upper.id}: repeated actual support footprints are not aligned`); else alignedPairs++;
    }
  }
  return {valid:errors.length===0,errors,supportPartCount:parts.length,meshAudits,supportSlabContacts,postBeamContacts,postBaseContacts,bearingSeams,bearingLines,panelBays,alignedPairs,checkedIntersections,nonconvexPairsSkipped,overlappingAABBContactPairs,completeAssemblyFootprints,occupiedFootprints,roofContacts,roofContactSamples,roofTransitionSamples,actualFloorProjectionAreaIn2,expectedFloorProjectionAreaIn2};
}
