import {createViewer,viewerPieceVisible,viewerOwnerFloorNumber} from './viewer.mjs';
import {applyBuilderCommand,getFloor,getFloorSupports,builderSupportLevel,snapBuilderPoint,wallFinish,placeOpening,openingDefaults,openingWall} from './builder-model.mjs';
import {enclosureEdges,pushEnclosureWall,effectiveEnclosure,shellAtLevel,pushFloorOutlineWall} from './footprint.mjs';
import {formatArchitectural,formatFeetInches} from './units.mjs';
import {conciseBuilderFeedback} from './builder-feedback.mjs';
import {ShapeUtils,Vector2} from './vendor/three.module.js';

const SVG='http://www.w3.org/2000/svg';
import {resizeFromWallPush} from './builder-resize.mjs';
import {stairGeometry,stairBoxes,fitStairNear,stairAt} from './builder-stairs.mjs';
import {drawnBeam,drawnBeamWords,supportCarries,sizedDrawnBeam,beamStairCheck,drawnBeamStairFix} from './builder-beams.mjs';
import {openingStyle} from './opening-styles.mjs';
import {styled3D,styledPlan} from './builder-opening-draw.mjs';
import {lookDisplayParts} from './builder-look-parts.mjs';
import {lookOf} from './builder-look.mjs';
import {roofWingAt,roofWingOutline} from './builder-roof-wings-ui.mjs';
const COLORS={stair:'#8a5a2b',beam:'#5d4a8a',wall:'#28776f',exterior:'#826941',room:'#609480',column:'#754f91',zone:'#b17429',selected:'#e1743f',invalid:'#bb4545'};
// Builder view colours walls by how they are built; the homeowner view never shows construction.
const CONSTRUCTION_COLORS={framed:'#6f9a63',clt:'#9a6b3d'};
const CONSTRUCTION_NAMES={framed:'Stud wall',clt:'CLT wall'};
const clone=value=>structuredClone(value);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const round=n=>Math.round(n*10000)/10000;
export function builderRectangle(a,b){return [[Math.min(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.min(a[1],b[1])],[Math.max(a[0],b[0]),Math.max(a[1],b[1])],[Math.min(a[0],b[0]),Math.max(a[1],b[1])]];}
export function builderPointInPolygon(point,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
export function builderSegmentDistance(point,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],denom=dx*dx+dy*dy,t=denom?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/denom)):0;return {distance:distance(point,[a[0]+t*dx,a[1]+t*dy]),t};}
export function builderPolygonArea(polygon){return Math.abs(polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-a[1]*b[0];},0))/2;}
/** The nearest point of the house outline to p, or p itself when it is inside. */
export function builderInsideHouse(project,p,level=null){
  const outline=effectiveEnclosure(shellAtLevel(project.shell,level));if(builderPointInPolygon(p,outline))return [...p];
  let best=null;
  for(let i=0;i<outline.length;i++){const a=outline[i],b=outline[(i+1)%outline.length],d=[b[0]-a[0],b[1]-a[1]],len2=d[0]*d[0]+d[1]*d[1]||1;
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/len2)),q=[a[0]+d[0]*t,a[1]+d[1]*t],dist=Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(!best||dist<best.dist)best={q,dist};}
  return best.q;
}
/**
 * Where a new wall, box, open area or beam point lands. A point outside the house comes back onto its outside wall
 * (anything drawn belongs inside). Then it snaps onto a wall it is near (any wall line, not just wall ends, within
 * options.wallTolerance), or failing that to the enabled grid, without letting the grid push it outside again.
 */
export function builderCanvasSnapPoint(project,level,input,options={}){
  const inside=builderInsideHouse(project,input,level);
  const result=snapBuilderPoint(project,level,inside,options);if(options.enabled===false||options.altKey){result.point=inside;return result;}
  const grid=options.grid??12,tol=Math.max(options.tolerance??6,options.wallTolerance??0),floor=getFloor(project,level);
  for(let q=0;q<2;q++){const axis=q===0?'x':'y';
    // A wall running across this axis: its line, when the point is beside the wall (or just past its end).
    const lines=floor.walls.filter(w=>Math.abs(w.a[q]-w.b[q])<1e-6&&inside[1-q]>=Math.min(w.a[1-q],w.b[1-q])-tol&&inside[1-q]<=Math.max(w.a[1-q],w.b[1-q])+tol)
      .map(w=>({value:w.a[q],id:w.id,d:Math.abs(w.a[q]-inside[q])})).filter(c=>c.d<=tol).sort((a,b)=>a.d-b.d);
    const guide=result.guides.find(g=>g.axis===axis);
    // A wall beats the grid; a wall end or column lined up exactly beats a farther wall.
    if(lines.length&&(!guide||guide.kind==='grid'||guide.kind==='panel'||lines[0].d<Math.abs(guide.value-inside[q])-1e-6)){result.point[q]=lines[0].value;result.guides=result.guides.filter(g=>g.axis!==axis);result.guides.push({axis,value:lines[0].value,kind:'wall',objectId:lines[0].id});continue;}
    if(!guide){result.point[q]=Math.round(inside[q]/grid)*grid;result.guides.push({axis,value:result.point[q],kind:'grid',objectId:null});}
  }
  // The grid may step past the outside wall; the wall wins.
  const back=builderInsideHouse(project,result.point,level);
  if(back[0]!==result.point[0]||back[1]!==result.point[1]){result.point=back;result.guides=result.guides.filter(g=>g.kind!=='grid');}
  return result;
}

export function builderInspectionOptions(inspection,level,lowerContext=false){
  if(!['floor','house'].includes(inspection))throw Error('Choose floor or house inspection.');
  return inspection==='house'?{floorMode:'all',floorLevel:null,lowerContext,roofVisible:true}:{floorMode:'builder',floorLevel:level,lowerContext,roofVisible:false};
}
export function builderPhysicalSelection(project,physical,activeLevel=1){
  if(!physical?.id)return null;
  if(physical.architecturalId)for(const floor of project.architecture.floors){
    if((floor.stairs??[]).some(o=>o.id===physical.architecturalId))return {kind:'stair',id:physical.architecturalId,level:floor.level};
    const object=[...floor.walls,...floor.columns,...floor.rooms,...floor.zones].find(o=>o.id===physical.architecturalId);
    if(object)return {kind:object.source==='exterior'?'exterior':physical.architecturalKind??(object.a?'wall':object.point?'column':floor.zones.includes(object)?'zone':'room'),id:object.id,level:floor.level};
  }
  const support=project.shell.supportLayout?.assemblies?.find(a=>a.id===(physical.supportAssemblyId??physical.assemblyId));
  if(support)return {kind:'support',id:support.id,level:builderSupportLevel(project,support)};
  const ownerLevel=physical.floorLevel??viewerOwnerFloorNumber(physical)??(['roof','gable'].includes(physical.application)?project.architecture.floors.length:activeLevel);
  return {kind:'part',id:physical.id,level:Math.max(1,Math.min(project.architecture.floors.length,ownerLevel))};
}
const itemIds=item=>[item.id,item.pieceId,item.architecturalId,item.supportAssemblyId,item.assemblyId,...(item.architecturalIds??[])].filter(Boolean);
const participantIds=item=>(item.participantIds??item.participants??[]).map(p=>typeof p==='string'?p:p.pieceId??p.panelId??p.id).filter(Boolean);
// Homeowners see walls the way they will look. A stud wall is one solid wall faced with 1/2 in drywall on both sides,
// not its studs and plates; a painted CLT inside wall shows as painted; a painted outside wall gets a drywall layer on
// its inside face. Builders see the construction. The parts list still counts every stud and plate.
const DRYWALL_IN=.5;
const prismFaces=n=>[[...Array(n).keys()].reverse(),[...Array(n).keys()].map(i=>i+n),...[...Array(n).keys()].map(i=>[i,(i+1)%n,(i+1)%n+n,i+n])];
// A flat polygon cut to lo <= coordinate k <= hi.
function clipBetween(poly,k,lo,hi){
  const clip=(pts,keep,at)=>{const out=[];for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[(i+1)%pts.length],pin=keep(p[k]),qin=keep(q[k]);if(pin)out.push(p);if(pin!==qin){const t=(at-p[k])/(q[k]-p[k]);out.push(p.map((v,j)=>v+(q[j]-v)*t));}}return out;};
  return clip(clip(poly,v=>v>=lo-1e-6,lo),v=>v<=hi+1e-6,hi);
}
function prismPart(base,offset,metadata){
  // Wind the base so its normal points along the offset; then every face below points outward.
  const normal=base.reduce((n,p,i)=>{const q=base[(i+1)%base.length];return [n[0]+(p[1]-q[1])*(p[2]+q[2]),n[1]+(p[2]-q[2])*(p[0]+q[0]),n[2]+(p[0]-q[0])*(p[1]+q[1])];},[0,0,0]);
  if(normal[0]*offset[0]+normal[1]*offset[1]+normal[2]*offset[2]<0)base=[...base].reverse();
  const n=base.length,vertices=[...base,...base.map(p=>p.map((v,k)=>v+offset[k]))],faces=prismFaces(n);
  return {...metadata,vertices,faces,triangles:faces.flatMap(f=>f.slice(1,-1).map((_,i)=>[f[0],f[i+1],f[i+2]]))};
}
// Where a wall's openings are along it and in height (z relative to the wall's base), for cutting the drywall round them.
function holesIn(project,wall){
  if(!project||!wall)return [];const q=Math.abs(wall.a[1]-wall.b[1])<1e-6?0:1,out=[];
  for(const f of project.architecture.floors)for(const o of f.openings??[])if(openingWall(f,o)?.id===wall.id)out.push({lo:o.center[q]-o.width/2,hi:o.center[q]+o.width/2,z0:o.sill,z1:o.sill+o.height});
  return out.sort((a,b)=>a.lo-b.lo);
}
// A flat face (along × height) with holes in it, as rectangles: full-height strips between holes, and the bit above and below each.
function rectsAround(a0,a1,zLo,zHi,holes){
  const out=[];let cursor=a0;
  for(const h of holes){const lo=Math.max(a0,h.lo),hi=Math.min(a1,h.hi);if(hi<=lo+1e-6)continue;
    if(lo>cursor+1e-6)out.push([cursor,lo,zLo,zHi]);
    if(zHi>zLo+h.z1+1e-6)out.push([lo,hi,zLo+h.z1,zHi]);
    if(h.z0>1e-6)out.push([lo,hi,zLo,Math.min(zHi,zLo+h.z0)]);
    cursor=Math.max(cursor,hi);}
  if(a1>cursor+1e-6)out.push([cursor,a1,zLo,zHi]);
  return out;
}
export function drywallDisplayParts(solids,{project=null,pieces=[]}={}){
  const walls=new Map((project?.architecture?.floors??[]).flatMap(f=>f.walls.map(w=>[w.id,w])));
  const pieceById=new Map(pieces.map(p=>[p.id,p]));
  const groups=new Map(),parts=[];
  for(const part of solids?.parts??[]){
    if(part.memberRole==='stud'||part.memberRole==='plate'||part.memberRole==='header'&&part.construction==='framed'){const key=part.supportAssemblyId??part.assemblyId??part.id;(groups.get(key)??groups.set(key,[]).get(key)).push(part);continue;}
    const owners=['wall','gable'].includes(part.application)?(part.architecturalIds?.length?part.architecturalIds:[part.architecturalId]).map(id=>walls.get(id)).filter(Boolean):[];
    if(!owners.length){parts.push(part);continue;}
    const along=w=>Math.abs(w.a[1]-w.b[1])<1e-6?0:1,range=w=>[Math.min(w.a[along(w)],w.b[along(w)]),Math.max(w.a[along(w)],w.b[along(w)])];
    if(owners[0].source!=='exterior'){
      // An inside wall line can hold several walls; the one around the panel's middle decides its paint.
      const k=along(owners[0]),xs=part.vertices.map(v=>v[k]),mid=(Math.min(...xs)+Math.max(...xs))/2,owner=owners.find(w=>{const [lo,hi]=range(w);return mid>=lo-1e-6&&mid<=hi+1e-6;})??owners[0];
      parts.push(wallFinish(owner)==='painted'?{...part,finish:'painted'}:part);continue;
    }
    // An outside wall: its panels run the whole side while the wall is split per room, so each painted stretch gets
    // its own drywall layer on the inside face, cut to that stretch and to the panel's outline (it follows the roof).
    parts.push(part);
    const painted=owners.filter(w=>wallFinish(w)==='painted'),piece=painted.length?pieceById.get(part.pieceId??part.id):null;
    if(!piece?.polygon||!piece.extrusion)continue;
    const len=Math.hypot(...piece.extrusion),unit=piece.extrusion.map(v=>v/len),inner=piece.polygon.map(p=>p.map((v,k)=>v+piece.extrusion[k]));
    const {vertices:_v,faces:_f,triangles:_t,volumeIn3:_vol,id:_id,pieceId:_p,architecturalId:_a,...metadata}=part;
    for(const w of painted){
      const [lo,hi]=range(w),k=along(w),cut=clipBetween(inner,k,lo,hi);if(cut.length<3)continue;
      // Doors, windows and garage doors are open through the drywall too: it is cut into strips round each one.
      const holes=holesIn(project,w),base=Math.min(...inner.map(p=>p[2])),polys=[];
      if(!holes.length)polys.push(cut);
      else{let cursor=lo;const band=(a,b)=>clipBetween(cut,k,a,b);
        for(const h of holes){if(h.lo>cursor+1e-6)polys.push(band(cursor,h.lo));const col=band(h.lo,h.hi);polys.push(clipBetween(col,2,base+h.z1,Infinity));if(h.z0>1e-6)polys.push(clipBetween(col,2,-Infinity,base+h.z0));cursor=Math.max(cursor,h.hi);}
        polys.push(band(cursor,hi));}
      polys.filter(q=>q.length>=3).forEach((q,i)=>{const id=part.id+'-drywall-'+w.id+(i?'-'+(i+1):'');parts.push(prismPart(q,unit.map(v=>v*DRYWALL_IN),{...metadata,architecturalId:w.id,id,pieceId:id,material:'drywall',memberRole:'drywall',displayOnly:true,volumeIn3:0}));});
    }
  }
  for(const [key,members] of groups){
    const pts=members.flatMap(m=>m.vertices),lo=[0,1,2].map(i=>Math.min(...pts.map(p=>p[i]))),hi=[0,1,2].map(i=>Math.max(...pts.map(p=>p[i])));
    const thin=hi[0]-lo[0]<=hi[1]-lo[1]?0:1;lo[thin]-=DRYWALL_IN;hi[thin]+=DRYWALL_IN;
    const {vertices:_v,faces:_f,triangles:_t,volumeIn3:_vol,memberRole:_r,id:_id,pieceId:_p,...metadata}=members[0];
    // The wall's openings are open through the drywall: one slab becomes strips round each door and window.
    const along=thin===0?1:0,holes=holesIn(project,walls.get(metadata.architecturalId)),rects=holes.length?rectsAround(lo[along],hi[along],lo[2],hi[2],holes):[[lo[along],hi[along],lo[2],hi[2]]];
    rects.forEach(([l0,l1,zz0,zz1],i)=>{
      const a=[lo[0],hi[0]],b=[lo[1],hi[1]];if(along===0){a[0]=l0;a[1]=l1;}else{b[0]=l0;b[1]=l1;}
      const [x0,x1]=a,[y0,y1]=b,vertices=[[x0,y0,zz0],[x1,y0,zz0],[x1,y1,zz0],[x0,y1,zz0],[x0,y0,zz1],[x1,y0,zz1],[x1,y1,zz1],[x0,y1,zz1]];
      const faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]],triangles=faces.flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]]);
      const id=key+'-drywall'+(i?'-'+(i+1):'');
      parts.push({...metadata,id,pieceId:id,application:'partition',material:'drywall',memberRole:'drywall',displayOnly:true,vertices,faces,triangles,volumeIn3:(x1-x0)*(y1-y0)*(zz1-zz0)});});
  }
  return {...solids,parts};
}
// Exposed hangers, when the owner picks them for a beam: a steel saddle at each end that rests on a wall and side plates
// at each post. Hidden connectors show nothing. Display only; the part and its capacity come from the engineer.
const steelBox=(x0,x1,y0,y1,z0,z1,meta)=>{const vertices=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],faces=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];
  return {...meta,material:'steel',memberRole:'connector',displayOnly:true,vertices,faces,triangles:faces.flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]]),volumeIn3:0};};
export function connectorDisplayParts(solids,project){
  const assemblies=(project?.shell?.supportLayout?.assemblies??[]).filter(a=>a.kind==='beam_columns'&&a.connector==='hanger');
  if(!assemblies.length)return solids;const parts=[...solids.parts];
  for(const a of assemblies){
    const beams=solids.parts.filter(x=>x.application==='beam'&&(x.supportAssemblyId===a.id||x.assemblyId===a.id));if(!beams.length)continue;
    const pts=beams.flatMap(b=>b.vertices),zLo=Math.min(...pts.map(v=>v[2])),zHi=Math.max(...pts.map(v=>v[2])),depth=zHi-zLo,half=a.beam.width/2+.25;
    // Hangers carry the beam's own metadata, so they show and hide with it on every floor view.
    const {vertices:_v,faces:_f,triangles:_t,volumeIn3:_vol,id:_id,pieceId:_p,...beamMeta}=beams[0];
    const box=(u0,u1,z0,z1,key)=>{const meta={...beamMeta,id:a.id+'-hanger-'+key,pieceId:a.id+'-hanger-'+key};
      return a.axis==='length'?steelBox(u0,u1,a.position-half,a.position+half,z0,z1,meta):steelBox(a.position-half,a.position+half,u0,u1,z0,z1,meta);};
    const posts=a.columns.map(c=>c.at),near=at=>posts.some(p=>Math.abs(p-at)<=12);
    if(!near(a.start))parts.push(box(a.start,a.start+3,zLo-.25,zLo+depth*.6,'start'));
    if(!near(a.end))parts.push(box(a.end-3,a.end,zLo-.25,zLo+depth*.6,'end'));
    for(const c of a.columns){const w=Math.max(c.width,c.depth)/2+.5;parts.push(box(c.at-w,c.at+w,zLo-4,zLo+3,c.id));}
  }
  return {...solids,parts};
}
function physicalParts(built,id){return (built?.solids?.parts??[]).filter(p=>itemIds(p).includes(id));}
function geometryPoints(item){return item?.vertices??item?.points??item?.polygon??item?.footprintPolygon??[];}
function centerPoints(points){return [0,1,2].map(i=>(Math.min(...points.map(p=>p[i]??0))+Math.max(...points.map(p=>p[i]??0)))/2);}
function objectLocation(project,built,id){
  for(const floor of project.architecture.floors){
    const z=built?.model?.stories?.[floor.level-1]?.wallTopZ??project.shell.storyHeights.slice(0,floor.level).reduce((a,b)=>a+b,0),base=built?.model?.stories?.[floor.level-1]?.baseZ??project.shell.storyHeights.slice(0,floor.level-1).reduce((a,b)=>a+b,0);
    const stair=(floor.stairs??[]).find(o=>o.id===id);
    if(stair){const r=stairGeometry(project.shell,floor.level,stair).footprint,points=[[r.x0,r.y0,base+.7],[r.x1,r.y0,base+.7],[r.x1,r.y1,base+.7],[r.x0,r.y1,base+.7]];
      return {objectId:id,selection:{kind:'stair',id,level:floor.level},point:centerPoints(points),points,objectLabel:'Stair'};}
    const object=[...floor.walls,...floor.columns,...floor.rooms,...floor.zones,...(floor.openings??[])].find(o=>o.id===id);
    if(object){
      const kind=object.source==='exterior'?'exterior':floor.walls.includes(object)?'wall':floor.columns.includes(object)?'column':floor.zones.includes(object)?'zone':floor.openings?.includes(object)?'opening':'room';
      const points=object.center?[[...object.center,base+.7]]:object.a?[[...object.a,z],[...object.b,z]]:object.point?[[...object.point,z]]:object.polygon.map(p=>[...p,base+.7]);
      return {objectId:id,selection:{kind,id,level:floor.level},point:centerPoints(points),points,objectLabel:object.name??`${kind==='exterior'?'Exterior wall':kind==='zone'?'Keep-open zone':kind[0].toUpperCase()+kind.slice(1)} ${id}`};
    }
  }
  const support=project.shell.supportLayout?.assemblies?.find(a=>a.id===id),parts=physicalParts(built,id);
  let item=parts[0]??(built?.solids?.outlines??[]).find(p=>p.id===id)??(built?.model?.seams??[]).find(p=>p.id===id),points=parts.flatMap(geometryPoints);
  if(!points.length)points=geometryPoints(item);
  if(!points.length&&support){
    const owner=builderSupportLevel(project,support),z=built?.model?.stories?.[owner-1]?.wallTopZ??project.shell.storyHeights.slice(0,owner).reduce((a,b)=>a+b,0);
    points=support.axis==='length'?[[support.start,support.position,z],[support.end,support.position,z]]:[[support.position,support.start,z],[support.position,support.end,z]];
  }
  if(!points.length)return null;
  if(!item&&support)item={id,application:'support',supportAssemblyId:id};
  if(!item)return null;
  const physical={...item,id,supportAssemblyId:support?.id??item.supportAssemblyId};
  if(item.application===undefined&&built?.model?.seams?.some(s=>s.id===id)){physical.application='joint';const owner=built.model.pieces?.find(p=>participantIds(item).includes(p.id));physical.floorLevel=owner?.floorLevel??viewerOwnerFloorNumber(owner)??(owner?.application==='roof'?project.architecture.floors.length:null);}
  return {objectId:id,selection:builderPhysicalSelection(project,physical),point:centerPoints(points),points,objectLabel:`${support?'Support assembly':physical.application==='joint'?'Joint':(physical.application??'Physical part').replaceAll('_',' ')} ${id}`};
}
export function builderFindingIsSpatial(finding,built={}){
  if(!finding||finding.scope==='global'||finding.spatial===false)return false;
  if(['builder-engineering','builder-framing'].includes(finding.id)||String(finding.id??'').startsWith('builder-engineering-floor-'))return false;
  // A complete modeled bearing line is context for global engineering review.
  // An actual partial transfer or required geometric conflict remains local.
  if(finding.severity!=='required'&&String(finding.id??'').startsWith('bearing-')&&finding.objectIds?.length&&finding.objectIds.every(id=>built.relationships?.some(r=>r.architecturalId===id&&r.contactStatus==='geometric_bearing_line_only')))return false;
  return true;
}
export function builderSpatialTargets(project,built,findings,{affectedIds=[]}={}){
  const targets=new Map(),affected=new Set(affectedIds);
  for(const finding of findings??[]){
    if(!builderFindingIsSpatial(finding,built))continue;
    for(const id of finding.objectIds??[]){
    if(typeof id!=='string')continue;
    const target=objectLocation(project,built,id);if(!target)continue;
    if(!targets.has(id))targets.set(id,{...target,label:finding.title??'Unresolved construction concern',severity:finding.severity??'unverified',findingIds:[],affected:affected.has(id)});
    const current=targets.get(id);if(!current.findingIds.includes(finding.id))current.findingIds.push(finding.id);if(finding.severity==='required')current.severity='required';
    }
  }
  return [...targets.values()];
}
export function builderGhostParts(baseline,candidate,{changedIds=[],options={}}={}){
  const ids=new Set(changedIds),original=new Map((baseline?.solids?.parts??[]).map(p=>[p.pieceId??p.id,p])),owners=new Map((candidate?.model?.pieces??[]).map(p=>[p.id,p]));
  return (candidate?.solids?.parts??[]).filter(part=>viewerPieceVisible(owners.get(part.pieceId??part.id)??part,options)&&(ids.size?itemIds(part).some(id=>ids.has(id)):JSON.stringify(part.vertices)!==JSON.stringify(original.get(part.pieceId??part.id)?.vertices)));
}
export function builderGhostAnnotations(baseline,candidate,options={}){
  return builderGhostParts(baseline,candidate,options).map(part=>({...part,color:'#76ae9a',opacity:.12,depthTest:false,edgeColor:'#2f8069',edgeOpacity:.9,pickable:true,proposal:true}));
}
export function builderProposalTargets(project,baseline,candidate,options={}){
  if(!candidate)return [];
  const groups=new Map();
  for(const part of builderGhostParts(baseline,candidate,options)){
    const id=part.architecturalId,target=id&&objectLocation(project,baseline,id);
    if(!target||!['wall','exterior'].includes(target.selection.kind))continue;
    if(!groups.has(id))groups.set(id,{...target,parts:[]});groups.get(id).parts.push(part);
  }
  return [...groups.values()].sort((a,b)=>a.objectId.localeCompare(b.objectId)).flatMap(target=>{
    const points=target.parts.flatMap(geometryPoints).filter(p=>p.length>=3&&p.every(Number.isFinite));if(!points.length)return [];
    const min=[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))),max=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))),point=[(min[0]+max[0])/2,(min[1]+max[1])/2,max[2]],axis=max[0]-min[0]>=max[1]-min[1]?0:1,a=[...point],b=[...point];a[axis]=min[axis];b[axis]=max[axis];
    const {parts,...location}=target;
    return [{...location,point,points:[a,b],partIds:[...new Set(parts.map(p=>p.pieceId??p.id))],label:'Proposed'}];
  });
}
export function builderProposalLabelRect({viewport,anchor,obstacles=[]}){
  const width=Math.min(74,viewport.width),height=Math.min(22,viewport.height),clamp=(x,y)=>({left:Math.max(viewport.left,Math.min(viewport.left+viewport.width-width,x-width/2)),top:Math.max(viewport.top,Math.min(viewport.top+viewport.height-height,y-height/2)),width,height}),candidates=[[0,-44],[70,0],[0,44],[-70,0],[70,-44],[-70,-44],[70,44],[-70,44]].map(([x,y])=>clamp(anchor[0]+x,anchor[1]+y));
  return candidates.find(rect=>obstacles.every(o=>rect.left+rect.width+4<=o.left||rect.left>=o.left+o.width+4||rect.top+rect.height+4<=o.top||rect.top>=o.top+o.height+4))??candidates[0];
}

// Connected screen-space overlaps share one control, while every underlying
// object, finding and exact physical location remains in the group. A selected
// target keeps its own control so its concern and drag handle stay reachable.
export function builderGroupFindingMarkers(markers,{viewport,selectedId=null,handles=[],radius=18,gap=4}={}){
  const bounds={left:viewport?.left??0,top:viewport?.top??0,width:Math.max(1,viewport?.width??1),height:Math.max(1,viewport?.height??1)},r=Math.min(radius,bounds.width/2,bounds.height/2),ordered=[...markers].sort((a,b)=>a.objectId<b.objectId?-1:a.objectId>b.objectId?1:0),remaining=new Set(ordered),groups=[];
  const clampPoint=point=>[Math.max(bounds.left+r,Math.min(bounds.left+bounds.width-r,point[0])),Math.max(bounds.top+r,Math.min(bounds.top+bounds.height-r,point[1]))];
  for(const first of ordered){
    if(!remaining.has(first))continue;remaining.delete(first);const members=[first];
    if(first.objectId!==selectedId)for(let i=0;i<members.length;i++)for(const next of ordered)if(remaining.has(next)&&next.objectId!==selectedId&&distance(members[i].screen,next.screen)<r*2+gap){remaining.delete(next);members.push(next);}
    members.sort((a,b)=>a.objectId<b.objectId?-1:a.objectId>b.objectId?1:0);
    groups.push({id:members.map(m=>m.objectId).join('|'),count:members.length,markers:members,findingIds:[...new Set(members.flatMap(m=>m.findingIds??[]))].sort(),severity:members.some(m=>m.severity==='required')?'required':'unverified',selected:members.some(m=>m.objectId===selectedId),screen:members.reduce((sum,m)=>sum.map((v,i)=>v+m.screen[i]/members.length),[0,0]),radius:r});
  }
  groups.sort((a,b)=>Number(b.selected)-Number(a.selected)||Number(b.severity==='required')-Number(a.severity==='required')||(a.id<b.id?-1:a.id>b.id?1:0));
  const placed=[];
  for(const group of groups){
    const fits=point=>placed.every(other=>distance(point,other.screen)>=r+other.radius+gap)&&handles.every(handle=>distance(point,handle.screen)>=r+(handle.radius??20)+gap);
    const preferred=clampPoint(group.screen);let screen=fits(preferred)?preferred:null;
    if(!screen){
      const candidates=[];
      for(let step=r*2+gap;step<=Math.max(bounds.width,bounds.height)*1.5;step+=r*2+gap)for(const [dx,dy]of [[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1]])candidates.push(clampPoint([preferred[0]+dx*step,preferred[1]+dy*step]));
      for(let y=bounds.top+r;y<=bounds.top+bounds.height-r;y+=r*2+gap)for(let x=bounds.left+r;x<=bounds.left+bounds.width-r;x+=r*2+gap)candidates.push([x,y]);
      screen=candidates.find(fits);
    }
    if(screen){placed.push({...group,screen});continue;}
    // A very small region cannot hold arbitrarily many independent controls.
    // Combine residual groups rather than losing any concern or overlapping.
    const recipient=[...placed].filter(g=>!g.selected).sort((a,b)=>distance(preferred,a.screen)-distance(preferred,b.screen)||a.id.localeCompare(b.id))[0];
    if(recipient){recipient.markers=[...recipient.markers,...group.markers].sort((a,b)=>a.objectId<b.objectId?-1:1);recipient.id=recipient.markers.map(m=>m.objectId).join('|');recipient.count=recipient.markers.length;recipient.findingIds=[...new Set([...recipient.findingIds,...group.findingIds])].sort();if(group.severity==='required')recipient.severity='required';}
    else placed.push({...group,screen:preferred});
  }
  return placed;
}
export function builderFindingPopoverRect({viewport,anchor,width=300,height=240}){
  const margin=Math.min(6,viewport.width/4,viewport.height/4),w=Math.max(1,Math.min(width,viewport.width-margin*2)),h=Math.max(1,Math.min(height,viewport.height-margin*2)),left=Math.max(viewport.left+margin,Math.min(viewport.left+viewport.width-margin-w,anchor[0]-w/2)),below=anchor[1]+28,above=anchor[1]-h-28;
  return {left,top:below+h<=viewport.top+viewport.height-margin?below:above>=viewport.top+margin?above:viewport.top+margin,width:w,height:h};
}

// Commands are generated in world inches, never from a camera or CSS coordinate.
// Orthogonal architecture stays orthogonal during both free and snapped gestures.
export function builderGestureCommand(project,level,gesture,point){
  const p=point.map(round),a=gesture.start.map(round);
  if(gesture.kind==='room'||gesture.kind==='zone')return {type:gesture.kind==='room'?'addRoom':'addZone',level,a:[...a],b:p};
  if(gesture.kind==='wall'){
    const b=Math.abs(p[0]-a[0])>=Math.abs(p[1]-a[1])?[p[0],a[1]]:[a[0],p[1]];
    return {type:'addWall',level,a:[...a],b};
  }
  if(gesture.kind==='column')return {type:'addColumn',level,point:p};
  // A beam is drawn like a wall, straight along its main direction; it holds up the floor or roof just above. The
  // command carries the stroke as drawn; the beam runs wall to wall from it when it is added (drawnBeam).
  if(gesture.kind==='beam'){
    const b=Math.abs(p[0]-a[0])>=Math.abs(p[1]-a[1])?[p[0],a[1]]:[a[0],p[1]],drawn=drawnBeam(project,level,a,b);
    // Drawn along a stairwell it is refused; the refusal carries the one-click version beside the stairwell.
    if(drawn.reason){const fix=/stairwell/.test(drawn.reason)?drawnBeamStairFix(project,level,a,b):null,e=Error(fix?'Can’t run through the stairwell · let go to '+fix.label.replace(/^./,c=>c.toLowerCase()):drawn.reason);if(fix)e.stairFix={...fix,message:drawn.reason};throw e;}
    return {type:'addSupport',level,assembly:{...drawn.assembly,start:drawn.drawn[0],end:drawn.drawn[1]}};
  }
  const object=gesture.object;
  if(gesture.kind==='moveSupport')return {type:'moveSupport',level,id:object.id,delta:p.map((v,i)=>round(v-a[i]))};
  if(gesture.kind==='moveOpening')return {type:'moveOpening',level,id:object.id,point:p.map((v,i)=>round(v-a[i]+object.center[i]))};
  if(gesture.kind==='moveColumn')return {type:'moveColumn',level,id:object.id,point:p.map((v,i)=>round(v-a[i]+object.point[i]))};
  // A dragged stair settles in the nearest spot where it fits, so the drag never ends on a refusal.
  if(gesture.kind==='moveStair'){const want={...object,point:p.map((v,i)=>round(v-a[i]+object.point[i]))},fit=fitStairNear(project,level,want,{radius:48});return {type:'setStair',level,id:object.id,patch:{point:(fit??want).point}};}
  if(gesture.kind==='stretchWall'){
    const fixed=object[gesture.end==='a'?'b':'a'],horizontal=Math.abs(object.a[0]-object.b[0])>=Math.abs(object.a[1]-object.b[1]);
    return {type:'stretchWall',level,id:object.id,end:gesture.end,point:horizontal?[p[0],fixed[1]]:[fixed[0],p[1]]};
  }
  if(gesture.kind==='moveWall'||gesture.kind==='moveExterior'){
    const horizontal=Math.abs(object.a[0]-object.b[0])>=Math.abs(object.a[1]-object.b[1]);
    const delta=horizontal?[0,round(p[1]-a[1])]:[round(p[0]-a[0]),0];
    if(gesture.kind==='moveExterior'){
      // On an upper floor the drag shapes that floor alone (its own outline); on the ground floor, the house.
      const upper=level>1,edge=enclosureEdges(upper?shellAtLevel(project.shell,level):project.shell).find(e=>e.id===(object.exteriorId??object.id));
      if(!edge)throw Error('This exterior boundary no longer exists. Select it again.');
      return {type:'moveExterior',id:edge.id,offsetIn:round(delta[0]*edge.inwardNormal[0]+delta[1]*edge.inwardNormal[1]),...(upper?{level}:{})};
    }
    return {type:'moveWall',level,id:object.id,delta};
  }
  return null;
}

/**
 * A beam drawn, dragged or re-set over a stair: whether it would cross the stairwell or hang into the stair's headroom
 * (beamStairCheck), checked on the beam as it will actually be added (wall to wall, sized). Null when it is clear.
 */
export function beamStairPreview(project,command){
  const targets=command?.type==='batch'?command.commands:[command],c=targets.find(x=>['addSupport','moveSupport','setSupport'].includes(x?.type));if(!c)return null;
  if(!(getFloor(project,c.level)?.stairs??[]).length)return null;
  if(c.type==='addSupport'){const x=c.assembly,al=x.axis==='length'?0:1,pt=u=>{const q=[0,0];q[al]=u;q[1-al]=x.position;return q;},r=sizedDrawnBeam(project,c.level,pt(x.start),pt(x.end));if(!r.command)return null;
    const trial=applyBuilderCommand(project,r.command),added=trial.shell.supportLayout.assemblies.find(a=>a.id===r.id);return added?beamStairCheck(trial,added,{base:project,id:null}):null;}
  // The beam where the edit would put it, without the support checks, so a beam over the stairwell is explained in house
  // words rather than as a support the floor above can't carry.
  const old=project.shell.supportLayout.assemblies.find(a=>a.id===c.id);if(!old||old.kind!=='beam_columns')return null;
  const along=old.axis==='length'?0:1,moved=c.type==='moveSupport'?{...old,position:old.position+c.delta[1-along],start:old.start+c.delta[along],end:old.end+c.delta[along],columns:old.columns.map(col=>({...col,at:col.at+c.delta[along]}))}:{...old,...c.patch,beam:{...old.beam,...c.patch?.beam}};
  const next={...project,shell:{...project.shell,supportLayout:{...project.shell.supportLayout,assemblies:project.shell.supportLayout.assemblies.map(a=>a.id===c.id?moved:a)}}};
  return beamStairCheck(next,moved,{base:project,id:c.id,edited:true});
}
export function builderPreviewCommand(project,command){
  try{
    if(!command)return {valid:false,message:'Drag to define the geometry.'};
    const original=project;
    // A beam never crosses a stairwell or hangs into a stair's headroom; the fix rides along to the release.
    let stair=null;try{stair=beamStairPreview(original,command);}catch{}
    if(stair){const fix=stair.fixes[0]??null,short=stair.kind==='stairwell'?'Can’t cross the stairwell':'Too low over the stair (6′ 8″ headroom)';
      return {valid:false,message:fix?short+' · let go to '+fix.label.replace(/^./,c=>c.toLowerCase()):stair.message,stairFix:fix&&{...fix,message:stair.message},stairFixes:stair.fixes};}
    // Supports the app added itself give way to design edits (the app re-solves them), so they never block a drawing.
    const auto=project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-'));
    if(auto.length&&command.type!=='moveColumn'&&command.type!=='moveSupport')project=applyBuilderCommand(project,{type:'setShell',shell:{...structuredClone(project.shell),supportLayout:{...structuredClone(project.shell.supportLayout),assemblies:project.shell.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'))}}});
    if(command.type==='moveExterior'&&command.level>1)applyBuilderCommand(project,{type:'setShell',shell:pushFloorOutlineWall(project.shell,command.level,command.id,command.offsetIn)});
    else if(command.type==='moveExterior'){if(!resizeFromWallPush(project,command))applyBuilderCommand(project,{type:'setShell',shell:pushEnclosureWall(project.shell,command.id,command.offsetIn)});}
    else applyBuilderCommand(project,command);
    return {valid:true,message:''};
  }catch(error){return {valid:false,message:error.message};}
}

function polygonAnnotation(points,z,color,opacity=.10){
  const triangles=ShapeUtils.triangulateShape(points.map(p=>new Vector2(...p)),[]);
  return {vertices:points.map(p=>[...p,z]),triangles,color,opacity,depthTest:false};
}
const dimension=n=>formatFeetInches(n);

export async function createBuilderCanvas(canvas,{onSelect,onFinding,onCommand,onPreview,onError,onViewChange,onRoofWing}={}){
  // The roof wing the Roof step is shaping (builder-roof-wings-ui.mjs): outlined, and a click on the house picks a wing.
  let roofWingId=null;function setRoofWing(id){if(roofWingId===(id??null))return;roofWingId=id??null;scheduleOverlay();}
  if(!canvas?.parentElement)throw Error('Builder canvas needs a mounted canvas element.');
  let viewer=null,project=null,built=null,level=1,lowerContext=false,inspection='floor',tool='select',selection=null,panelsAbove=true,panelSpanLimit=null;
  let snap={enabled:true,grid:12},gesture=null,preview=null,comparison=null,comparisonActive=false,suggestion=null,changedIds=[],suggestionChangedIds=[],findings=[],affectedIds=[],frame=0,disposed=false,firstProject=true;
  let screenObjects=[],screenHandles=[],screenFindings=[],screenFindingGroups=[],screenProposalTargets=[],proposalTargets=[],openFindingGroup=null,findingPopover=null,popoverContentKey='',ghostPartIds=[],hoverGuides=[],hoverPoint=null,lastViewKey='';
  const cleanup=[],parent=canvas.parentElement;
  if(getComputedStyle(parent).position==='static')parent.style.position='relative';
  const overlay=document.createElementNS(SVG,'svg');overlay.classList.add('builder-canvas-overlay');
  Object.assign(overlay.style,{position:'absolute',pointerEvents:'none',overflow:'hidden',zIndex:'2'});overlay.setAttribute('aria-hidden','true');parent.append(overlay);
  const findingLayer=document.createElement('div');findingLayer.className='builder-finding-markers';Object.assign(findingLayer.style,{position:'absolute',pointerEvents:'none',overflow:'hidden',zIndex:'3'});parent.append(findingLayer);const findingButtons=new Map(),proposalLabels=new Map();
  const listen=(target,type,handler,options)=>{target.addEventListener(type,handler,options);cleanup.push(()=>target.removeEventListener(type,handler,options));};
  function closeFindingPopover({restoreFocus=false}={}){
    const key=openFindingGroup;openFindingGroup=null;findingPopover?.remove();findingPopover=null;popoverContentKey='';
    findingButtons.get(key)?.setAttribute('aria-expanded','false');if(restoreFocus)findingButtons.get(key)?.focus({preventScroll:true});
  }
  function renderFindingPopover(viewport,canvasRect){
    if(!openFindingGroup)return;
    const group=screenFindingGroups.find(g=>g.id===openFindingGroup);if(!group){closeFindingPopover();return;}
    if(!findingPopover){findingPopover=document.createElement('div');findingPopover.className='builder-finding-popover';findingPopover.id='builder-finding-locations';findingPopover.setAttribute('role','dialog');findingPopover.setAttribute('aria-modal','false');findingPopover.tabIndex=-1;Object.assign(findingPopover.style,{position:'absolute',pointerEvents:'auto',zIndex:'5',display:'flex',flexDirection:'column',boxSizing:'border-box',border:'1px solid #b99357',borderRadius:'10px',background:'#fffdf4',color:'#294139',boxShadow:'0 4px 18px #0003',overflow:'hidden',font:'12px system-ui'});findingLayer.append(findingPopover);}
    findingPopover.setAttribute('aria-label',`${group.count} affected concern locations`);
    const contentKey=JSON.stringify(group.markers.map(m=>[m.objectId,m.label,m.findingIds]));
    if(contentKey!==popoverContentKey){
      findingPopover.replaceChildren();popoverContentKey=contentKey;
      const header=document.createElement('div');Object.assign(header.style,{display:'flex',alignItems:'center',justifyContent:'space-between',paddingLeft:'10px',flex:'0 0 44px'});
      const title=document.createElement('strong');title.textContent=`${group.count} affected locations`;header.append(title);
      const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close concern locations');Object.assign(close.style,{width:'44px',height:'44px',padding:'0',border:'0',background:'transparent',fontSize:'22px',color:'inherit',cursor:'pointer',flexShrink:'0'});close.addEventListener('click',()=>closeFindingPopover({restoreFocus:true}));header.append(close);findingPopover.append(header);
      const list=document.createElement('div');list.setAttribute('role','group');list.setAttribute('aria-label','Choose an affected object');Object.assign(list.style,{overflowY:'auto',overscrollBehavior:'contain',minHeight:'0',flex:'1',padding:'0 6px 6px'});
      for(const target of group.markers){
        const item=document.createElement('button');item.type='button';item.dataset.objectId=target.objectId;item.dataset.findingIds=target.findingIds.join(' ');item.setAttribute('aria-label',target.name);Object.assign(item.style,{display:'block',width:'100%',minHeight:'48px',padding:'7px 8px',textAlign:'left',border:'1px solid #e2dfd0',borderRadius:'5px',marginBottom:'4px',background:'#fff',color:'inherit',cursor:'pointer',lineHeight:'1.3'});
        const location=document.createElement('strong');location.textContent=`${target.objectLabel} · Floor ${target.selection.level}`;location.style.display='block';item.append(location);const concern=document.createElement('span');concern.textContent=target.findingIds.length>1?`${target.label} · ${target.findingIds.length} concerns`:target.label;Object.assign(concern.style,{display:'block',fontSize:'11px',marginTop:'3px',color:'#765720'});item.append(concern);
        item.addEventListener('click',()=>{closeFindingPopover();focusFinding(target);});list.append(item);
      }
      findingPopover.append(list);
    }
    const placement=builderFindingPopoverRect({viewport,anchor:[group.screen[0]-canvasRect.left,group.screen[1]-canvasRect.top],height:44+group.count*64+6});
    Object.assign(findingPopover.style,{left:`${placement.left}px`,top:`${placement.top}px`,width:`${placement.width}px`,height:`${placement.height}px`});
  }
  function showFindingGroup(id){
    if(openFindingGroup===id){closeFindingPopover({restoreFocus:true});return;}
    closeFindingPopover();openFindingGroup=id;drawOverlay();findingPopover?.querySelector('button[data-object-id]')?.focus({preventScroll:true});
  }
  listen(document,'pointerdown',event=>{if(openFindingGroup&&!findingPopover?.contains(event.target)&&![...findingButtons.values()].some(button=>button.contains(event.target)))closeFindingPopover();},{capture:true});
  listen(document,'keydown',event=>{if(openFindingGroup&&event.key==='Escape'){closeFindingPopover({restoreFocus:true});event.preventDefault();event.stopImmediatePropagation();}},{capture:true});
  const scheduleOverlay=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(()=>{frame=0;drawOverlay();});};
  const floor=()=>project?getFloor(project,level):null;
  const baseZ=(atLevel=level)=>built?.model?.stories?.[atLevel-1]?.baseZ??project?.shell?.storyHeights?.slice(0,atLevel-1).reduce((a,b)=>a+b,0)??0;
  // A floor view cuts just under that floor's ceiling: its walls show at full height, the floor or roof above is gone.
  const cutZ=(atLevel=level)=>(built?.model?.stories?.[atLevel-1]?.clearTopZ??baseZ(atLevel)+(project?.shell?.storyHeights?.[atLevel-1]??108))-.05;
  const wallZ=()=>{const top=built?.model?.stories?.[level-1]?.wallTopZ??baseZ()+(project?.shell?.storyHeights?.[level-1]??108);return inspection==='floor'?Math.min(top,planCutZ()):top;};
  const planeZ=()=>baseZ()+.6;
  const planCutZ=()=>cutZ();
  let audience='home',peekTimer=0,peekLevel=null,cutaway=null,noticeIds=new Map(),emphasisIds=[];
  const displayOptions=()=>({seams:audience==='builder',splines:audience==='builder',showProblems:audience==='builder'});
  // In 3D a floor chip cuts the house open at that floor, like the plan cut, with the floors below kept.
  const viewOptions=()=>inspection==='house'&&cutaway&&project?.architecture.floors.some(f=>f.level===cutaway)?{floorMode:'builder',floorLevel:cutaway,lowerContext:true,roofVisible:false,planCut:cutZ(cutaway),...displayOptions()}:({...builderInspectionOptions(inspection,level,lowerContext),planCut:inspection==='floor'?planCutZ():null,planBeams:inspection!=='floor',...displayOptions()});
  function worldToScreen(point,atLevel=level){return viewer?.projectPoint([point[0],point[1],point[2]??baseZ(atLevel)+.6]).slice(0,2)??null;}
  function screenToWorld(clientX,clientY,atLevel=level){return viewer?.pointOnPlane(clientX,clientY,baseZ(atLevel)+.6)?.slice(0,2)??null;}
  // What a support is for, in house words: never its internal identity.
  const supportWords=a=>{const what=a.id.startsWith('auto-ridge-')?'Ridge beam':a.id.startsWith('auto-stair-')?'Stair opening beam':a.id.startsWith('auto-porch-')?'Porch posts':a.kind==='bearing_wall'?'Load-bearing wall':(a.columns?.length?'Beam and posts':'Beam');return what+(a.kind==='beam_columns'&&a.supportedFloor!=='roof'&&!a.id.startsWith('auto-stair-')&&!carriesNow(a)?' · not holding anything up yet':' · holds up '+(a.supportedFloor==='roof'?'the roof':'floor '+a.supportedFloor));};
  const atHeight=(point,z)=>viewer.projectPoint([point[0],point[1],z]).slice(0,2);
  const findObject=(id,atLevel=selection?.level??level)=>{const f=project&&getFloor(project,atLevel);return f&&[...f.walls,...f.rooms,...f.columns,...f.zones,...(f.openings??[]),...(f.stairs??[]),...getFloorSupports(project,atLevel)].find(o=>o.id===id);};
  const selectionFor=(kind,object)=>({kind:kind==='wall'&&object.source==='exterior'?'exterior':kind,id:object.id,level});
  function emitPreview(next){preview=next;onPreview?.(next);rebuildAnnotations();scheduleOverlay();}
  function error(error){onError?.(error instanceof Error?error:new Error(String(error)));}
  function stopEvent(event){event.preventDefault();event.stopImmediatePropagation();}
  function snapped(point,event,anchor=null){
    const view=viewer.captureDisplayState(),inchesPerPixel=view.frustumHeight/view.zoom/Math.max(canvas.clientHeight,1),tolerance=Math.max(2,Math.min(8,inchesPerPixel*8));
    // New placement always reaches the enabled grid. Existing-object gestures
    // retain their source-relative alignment and translation snap behavior.
    // A wall within 14 px pulls a new point onto its line, at any zoom.
    const place=!gesture||['room','zone','wall','column','beam'].includes(gesture.kind),snapPoint=place?builderCanvasSnapPoint:snapBuilderPoint;
    const result=snapPoint(project,gesture?.level??level,point,{...snap,altKey:Boolean(event.altKey),tolerance,wallTolerance:Math.min(24,inchesPerPixel*14)});
    if(anchor&&snap.enabled&&!event.altKey){for(let i=0;i<2;i++)if(Math.abs(result.point[i]-anchor[i])<=tolerance)result.point[i]=anchor[i];}
    return result;
  }
  // Doors and windows: a leaf or glass panel through the wall, plus plan symbols on the edited floor.
  const OPENING_TOOLS=['door','double_door','garage_door','window'];
  // The opening the door, window or garage tool would place, shown live under the pointer (placeOpening in builder-model).
  let ghostOpening=null,ghostKey='';
  function openingItems(){
    if(!project)return [];
    // In 3D a cutaway shows only the floors up to the cut, and cuts that floor's openings at plan height.
    // A short peek at one floor (after the app adds a support there) cuts the openings the same way as the house.
    const cutAt=peekLevel??cutaway;
    const items=[],levels=inspection==='house'?project.architecture.floors.map(f=>f.level).filter(l=>!cutAt||l<=cutAt):[level];
    const box=(x0,x1,y0,y1,z0,z1)=>({vertices:[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],triangles:[[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]]});
    // Doors take the owner's colour in the homeowner's 3D house; plans and builder view keep the plain brown.
    const styled=audience==='home'&&inspection==='house',doorHex=styled?parseInt(lookOf(project).door.slice(1),16):0x8b5e3c,frameHex=styled?parseInt(lookOf(project).windowFrame.slice(1),16):null,glass=styled;
    const t={TL300S:4.125,TL500S:6.875,TL700S:9.625}[project.shell.wallPly]??4.125,outline=effectiveEnclosure(project.shell),mid=[0,1].map(i=>(Math.min(...outline.map(p=>p[i]))+Math.max(...outline.map(p=>p[i])))/2);
    for(const lv of levels){
      const f=getFloor(project,lv),base=baseZ(lv),cut=inspection==='floor'||cutAt===lv?cutZ(lv):Infinity;
      // Stairs: one solid block per step, from the floor to the step's top, cut at the plan height on a floor view.
      const dragged=preview?.kind==='moveStair'&&preview.command?.id;
      for(const st of f.stairs??[]){
        const shown=dragged===st.id?{...st,point:preview.command.patch.point}:st,selected=selection?.id===st.id;
        for(const b of stairBoxes(project.shell,lv,shown,base)){const z1=Math.min(b.z1,cut);if(z1<=b.z0+.1)continue;
          items.push({...box(b.x0,b.x1,b.y0,b.y1,b.z0,z1),color:selected||dragged===st.id?0xe1a37f:0xc9a77a,opacity:dragged===st.id?.6:1,edgeColor:selected?0xe1743f:0x7a5a36,edgeOpacity:.9,id:st.id,architecturalId:st.id,pickable:true});}
      }
      const ghost=lv===level&&ghostOpening?.place&&!gesture?{id:'ghost-opening',kind:ghostOpening.kind,center:ghostOpening.place.center,axis:ghostOpening.place.axis,width:ghostOpening.place.width,height:openingDefaults[ghostOpening.kind].height,sill:openingDefaults[ghostOpening.kind].sill,hinge:ghostOpening.place.hinge,swing:ghostOpening.place.swing,ghost:ghostOpening.place.ok?'ok':'bad'}:null;
      for(const original of [...(f.openings??[]),...(ghost?[ghost]:[])]){
        const o=preview?.kind==='moveOpening'&&preview.opening?.id===original.id?preview.opening:original;
        const along=o.axis==='x'?0:1,across=1-along,wall=f.walls.find(w=>(Math.abs(w.a[1]-w.b[1])<1e-6?'x':'y')===o.axis&&Math.abs(w.a[across]-o.center[across])<1e-3);
        const thick=wall?.source==='exterior'?t:wall?.construction==='framed'?3.5:wall?.construction==='clt'?t:6;
        const inward=wall?.source==='exterior'?Math.sign(mid[across]-o.center[across])||1:0,leaf=wall?.source==='exterior'?doorHex:0x8b5e3c;
        const a0=wall?.source==='exterior'?Math.min(o.center[across],o.center[across]+inward*thick):o.center[across]-thick/2,a1=wall?.source==='exterior'?Math.max(o.center[across],o.center[across]+inward*thick):o.center[across]+thick/2;
        const z0=base+o.sill,z1=Math.min(base+o.sill+o.height,cut),lo=o.center[along]-o.width/2,hi=o.center[along]+o.width/2,selected=selection?.id===o.id||o.ghost==='ok';
        // The preview reads as a preview: translucent, and red where it does not fit.
        if(o.ghost){if(z1>z0)items.push({...(along===0?box(lo,hi,a0-.8,a1+.8,z0,z1):box(a0-.8,a1+.8,lo,hi,z0,z1)),color:o.ghost==='ok'?0x3d8b9d:0xc0563f,opacity:.35,edgeColor:o.ghost==='ok'?0x2c6f7e:0xa13d2a,edgeOpacity:1});if(inspection!=='floor'||o.ghost!=='ok')continue;}
        const rect=(l,h)=>{const r=along===0?box(l,h,a0-.6,a1+.6,z0,z1):box(a0-.6,a1+.6,l,h,z0,z1);return r;};
        // On the plan the wall is open where the opening is: a gap in the wall, with the symbol drawn over it.
        if(inspection==='floor'&&!o.ghost){const g0=base+.8,pts=along===0?[[lo,a0-.4],[hi,a0-.4],[hi,a1+.4],[lo,a1+.4]]:[[a0-.4,lo],[a1+.4,lo],[a1+.4,hi],[a0-.4,hi]];items.push({vertices:pts.map(([x,y])=>[x,y,g0]),triangles:[[0,1,2],[0,2,3]],color:0xecebe3,opacity:1,depthTest:false});}
        // A style other than the app's original look (single, double, fixed, sectional) is drawn by builder-opening-draw.mjs.
        const style=openingStyle(o),styled=!['single','double','fixed','sectional'].includes(style);
        if(z1>z0){
          if(styled)items.push(...styled3D(o,style,{along,lo,hi,a0,a1,z0,z1,selected,colors:glass?{door:doorHex,frame:frameHex}:null}));
          else if(o.kind==='window')items.push({...rect(lo,hi),color:glass?0x6b93ab:0x9fcbe0,opacity:glass?.9:.6,edgeColor:selected?0xe1743f:0xf6f2e6,edgeOpacity:1});
          else if(o.kind==='garage_door'){
            // A sectional garage door: painted panels with a joint line every section, on both faces.
            items.push({...rect(lo,hi),color:leaf===0x8b5e3c?0xe4e0d6:leaf,opacity:1,edgeColor:selected?0xe1743f:0x8d8678,edgeOpacity:1});
            const sections=Math.max(3,Math.round(o.height/21));
            // Joints are thin grooves standing just proud of each face, so they draw over the door panel.
            for(let i=1;i<sections;i++){const z=z0+(o.height*i)/sections;if(z+.4>=z1)break;for(const [p0,p1] of [[a0-.9,a0-.6],[a1+.6,a1+.9]]){const g=along===0?box(lo+1,hi-1,p0,p1,z-.4,z+.4):box(p0,p1,lo+1,hi-1,z-.4,z+.4);items.push({...g,color:selected?0xe1743f:0x9d968a,opacity:1});}}
          }
          else if(o.kind==='double_door'){items.push({...rect(lo,o.center[along]-.5),color:leaf,opacity:.95,edgeColor:selected?0xe1743f:0x5a3b22,edgeOpacity:1});items.push({...rect(o.center[along]+.5,hi),color:leaf,opacity:.95,edgeColor:selected?0xe1743f:0x5a3b22,edgeOpacity:1});}
          else items.push({...rect(lo,hi),color:leaf,opacity:.95,edgeColor:selected?0xe1743f:0x5a3b22,edgeOpacity:1});
        }
        if(inspection!=='floor')continue;
        // Plan symbols at floor level: swing arcs for doors, glazing lines for windows.
        const P=(u,v)=>{const q=[0,0,base+.9];q[along]=u;q[across]=v;return q;},color=selected?COLORS.selected:o.kind==='window'?'#3d87a6':'#7a4f2c';
        if(o.kind==='garage_door'){const v=(a0+a1)/2;items.push({points:[P(lo,v),P(hi,v)],color,opacity:.95,depthTest:false});const d=(a1-a0)/2+o.height*.12*(wall?.source==='exterior'?inward:1);items.push({points:[P(lo,v+d),P(hi,v+d)],color,opacity:.5,depthTest:false});continue;}
        if(styled){const sd=wall?.source==='exterior'?(o.swing==='in'?inward:-inward):(o.swing==='in'?1:-1);items.push(...styledPlan(o,style,{along,lo,hi,a0,a1,base,color,side:sd,face:sd>0?a1:a0,P}));continue;}
        if(o.kind==='window'){for(const f2 of [.25,.5,.75]){const v=a0+(a1-a0)*f2;items.push({points:[P(lo,v),P(hi,v)],color,opacity:.95,depthTest:false});}continue;}
        const side=wall?.source==='exterior'?(o.swing==='in'?inward:-inward):(o.swing==='in'?1:-1),face=side>0?a1:a0;
        const arcs=o.kind==='double_door'?[[lo,1,o.width/2],[hi,-1,o.width/2]]:[[o.hinge==='left'?lo:hi,o.hinge==='left'?1:-1,o.width]];
        for(const [hinge,dir,r] of arcs){const pts=[];for(let i=0;i<=16;i++){const th=i/16*Math.PI/2;pts.push(P(hinge+dir*r*Math.cos(th),face+side*r*Math.sin(th)));}items.push({points:pts,color,opacity:.9,depthTest:false});items.push({points:[P(hinge,face),P(hinge,face+side*r)],color,opacity:.95,depthTest:false});}
      }
    }
    return items;
  }
  function annotationsForProject(){
    if(!project)return [];
    if(inspection==='house')return openingItems();
    const f=floor(),items=openingItems();
    for(const room of f.rooms)items.push(polygonAnnotation(room.polygon,planeZ(),COLORS.room,selection?.id===room.id ? .18:.06));
    for(const zone of f.zones)items.push(polygonAnnotation(zone.polygon,planeZ()+.1,COLORS.zone,.16));
    if(snap.enabled){
      const boundary=effectiveEnclosure(shellAtLevel(project.shell,level)),xs=boundary.map(p=>p[0]),ys=boundary.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),grid=Math.max(1,snap.grid);
      // Draw the actual editable-floor grid; cap density for large plans.
      const step=grid*Math.max(1,Math.ceil(Math.max(maxX-minX,maxY-minY)/grid/64));
      for(let x=Math.ceil(minX/step)*step;x<=maxX;x+=step)items.push({points:[[x,minY,planeZ()],[x,maxY,planeZ()]],color:'#7b998d',opacity:.12,depthTest:false});
      for(let y=Math.ceil(minY/step)*step;y<=maxY;y+=step)items.push({points:[[minX,y,planeZ()],[maxX,y,planeZ()]],color:'#7b998d',opacity:.12,depthTest:false});
    }
    return items;
  }
  function rebuildAnnotations(){
    if(!viewer||!project)return;
    const items=annotationsForProject();
    if(preview?.points?.length){
      const color=preview.valid?COLORS.selected:COLORS.invalid;
      if(preview.points.length>2)items.push(polygonAnnotation(preview.points,planeZ()+.5,color,.22));
      if(preview.points.length===2){const [a,b]=preview.points;
        items.push({vertices:[[...a,planeZ()],[...b,planeZ()],[...b,wallZ()],[...a,wallZ()]],triangles:[[0,1,2],[0,2,3]],color,opacity:.20,depthTest:false});}
    }
    if(preview?.parts)for(const part of preview.parts)items.push({...part,color:preview.valid?COLORS.selected:COLORS.invalid,opacity:.35,depthTest:false});
    const ghost=comparisonActive?comparison:suggestion,ghostIds=comparisonActive?changedIds:suggestionChangedIds;
    ghostPartIds=[];proposalTargets=builderProposalTargets(project,built,ghost,{changedIds:ghostIds,options:builderInspectionOptions(inspection,level,lowerContext)});
    if(ghost){
      for(const part of builderGhostAnnotations(built,ghost,{changedIds:ghostIds,options:builderInspectionOptions(inspection,level,lowerContext)})){
        items.push(part);
        ghostPartIds.push(part.pieceId??part.id);
      }
    }
    for(const target of builderSpatialTargets(project,built,findings,{affectedIds})){
      if(inspection==='floor'&&target.selection.level!==level&&!(lowerContext&&target.selection.level<level))continue;
      // Failing panels are already filled red; an outline drawn through the model on top only adds noise.
      if(target.selection.kind==='part'||built.model.bad?.includes(target.objectId))continue;
      if(target.points.length>=2)items.push({points:target.points,closed:target.selection.kind==='room'||target.selection.kind==='zone',color:target.severity==='required'?COLORS.invalid:'#b17429',opacity:.85,depthTest:false});
    }
    viewer.setAnnotations(items);
  }
  function svg(tag,attrs={},text=null){const n=document.createElementNS(SVG,tag);for(const [key,value]of Object.entries(attrs))n.setAttribute(key,String(value));if(text!==null)n.textContent=text;overlay.append(n);return n;}
  function drawOverlay(){
    if(!viewer||!project||disposed)return;
    const rect=canvas.getBoundingClientRect(),host=parent.getBoundingClientRect();
    const position={left:`${rect.left-host.left}px`,top:`${rect.top-host.top}px`,width:`${rect.width}px`,height:`${rect.height}px`};Object.assign(overlay.style,position);Object.assign(findingLayer.style,position);
    overlay.setAttribute('viewBox',`0 0 ${Math.max(1,rect.width)} ${Math.max(1,rect.height)}`);overlay.replaceChildren();screenObjects=[];screenHandles=[];screenFindings=[];screenFindingGroups=[];screenProposalTargets=[];
    const local=p=>[p[0]-rect.left,p[1]-rect.top];
    const path=(points,attrs={},closed=false)=>svg(closed?'polygon':'polyline',{points:points.map(p=>local(p).join(',')).join(' '),fill:'none','stroke-linejoin':'round','stroke-linecap':'round',...attrs});
    if(roofWingId&&built){const o=roofWingOutline(built,project.shell,roofWingId);if(inspection==='house')for(const poly of o.pieces)path(poly.map(p=>viewer.projectPoint(p).slice(0,2)),{stroke:'#e1743f','stroke-width':1.6,'stroke-opacity':.85},true);else if(o.rect)path(o.rect.map(p=>worldToScreen(p)),{stroke:'#e1743f','stroke-width':2.5,'stroke-dasharray':'8 5'},true);}
    // Labels read at 12 px. A state icon (lock, issue) is drawn, not typed, so it reads the same everywhere.
    function label(point,text,color='#345248',background='#fffff4',{icon=null,attrs={}}={}){
      const pad=icon?18:0,p=local(point),width=Math.min(rect.width-16,Math.max(54,text.length*7+16+pad)),x=Math.max(8,Math.min(rect.width-width-8,p[0]-width/2)),y=Math.max(8,Math.min(rect.height-31,p[1]-14));
      svg('rect',{x,y,width,height:25,rx:6,fill:background,stroke:icon==='issue'?'#b5741c':color,'stroke-opacity':icon==='issue'?.9:.2,...attrs});
      if(icon==='lock')lockGlyph(x+13,y+12.5,'#7a4f2a');
      if(icon==='issue')issueGlyph(x+13,y+12.5);
      svg('text',{x:x+pad/2+width/2,y:y+17,'text-anchor':'middle','font-size':12,'font-family':'system-ui,sans-serif','font-weight':600,fill:color},text);
    }
    function lockGlyph(cx,cy,color){svg('path',{d:`M${cx-4} ${cy-1}h8v6h-8zM${cx-2.5} ${cy-1}v-2.2a2.5 2.5 0 0 1 5 0v2.2`,fill:'none',stroke:color,'stroke-width':1.5,'stroke-linejoin':'round'});}
    function issueGlyph(cx,cy){svg('path',{d:`M${cx} ${cy-6}l6 11h-12z`,fill:'#f2b84b',stroke:'#8a5a12','stroke-width':1.1,'stroke-linejoin':'round'});svg('path',{d:`M${cx} ${cy-2.2}v3.6M${cx} ${cy+3}v.4`,stroke:'#5b3a08','stroke-width':1.4,'stroke-linecap':'round'});}
    const f=inspection==='floor'?floor():{walls:[],columns:[],rooms:[],zones:[]};
    for(const [kind,objects]of [['room',f.rooms],['zone',f.zones]])for(const object of objects){
      const points=object.polygon.map(p=>atHeight(p,planeZ())),selected=selection?.id===object.id;
      path(points,{stroke:selected?COLORS.selected:COLORS[kind],'stroke-width':selected?3:1.2,'stroke-opacity':selected?.95:.65,'stroke-dasharray':kind==='zone'?'7 5':'none',fill:selected?COLORS.selected:'none','fill-opacity':.05},true);
      const center=object.polygon.reduce((s,p)=>[s[0]+p[0]/object.polygon.length,s[1]+p[1]/object.polygon.length],[0,0]);
      const screen=atHeight(center,planeZ());
      const issue=noticeIds.get(object.id),emphasis=emphasisIds.includes(object.id);
      if(emphasis)path(points,{stroke:'#d9822b','stroke-width':4,fill:'#f2b84b','fill-opacity':.14,class:'builder-emphasis'},true);
      label(screen,`${object.name|| (kind==='room'?'Room':'Keep open')} · ${Math.round(builderPolygonArea(object.polygon)/144)} ft²`,COLORS[kind],issue?'#fff6e2':'#fffff4',{icon:issue?'issue':object.locked?'lock':null,attrs:issue?{'data-issue':object.id}:object.locked?{'data-room-lock':object.id}:{}});
      screenObjects.push({kind,id:object.id,level,points,center:screen});
    }
    // Panels overhead: every panel of the floor (or roof) just above, outlined, with its two ends drawn solid, because
    // each end must land on a wall or beam. A floor panel longer than any published Sterling panel can span at these
    // loads is red, with its span, so it is clear where another support is needed.
    // While a beam is being drawn or is selected, arrows show which way those panels run: a beam across them holds
    // them up, one along them does not (until the app turns them).
    const beamContext=tool==='beam'||selection?.kind==='support';
    if(inspection==='floor'&&(panelsAbove||beamContext)&&built?.model){
      const top=level>=project.architecture.floors.length,above=built.model.pieces.filter(x=>top?x.application==='roof':x.application==='floor'&&(x.supportedFloor??x.storyIndex+2)===level+1);
      for(const x of above){
        const pts=x.polygon.map(v=>[v[0],v[1]]),l=[x.lengthAxis[0],x.lengthAxis[1]],n=Math.hypot(...l)||1,t=v=>(v[0]*l[0]+v[1]*l[1])/n;
        const ts=pts.map(t),t0=Math.min(...ts),t1=Math.max(...ts),span=x.panelClearSpanIn??(t1-t0),long=!top&&Number.isFinite(span)&&Number.isFinite(panelSpanLimit)&&span>panelSpanLimit+.5;
        if(beamContext){const mid=pts.reduce((m,v)=>[m[0]+v[0]/pts.length,m[1]+v[1]/pts.length],[0,0]),u=[l[0]/n,l[1]/n],half=Math.min((t1-t0)*.3,42);
          const a=local(atHeight([mid[0]-u[0]*half,mid[1]-u[1]*half],planeZ())),b=local(atHeight([mid[0]+u[0]*half,mid[1]+u[1]*half],planeZ())),ang=Math.atan2(b[1]-a[1],b[0]-a[0]);
          const head=(tip,dir)=>[[tip[0]-dir*8*Math.cos(ang+.5),tip[1]-dir*8*Math.sin(ang+.5)],tip,[tip[0]-dir*8*Math.cos(ang-.5),tip[1]-dir*8*Math.sin(ang-.5)]];
          const color=long?'#c0392b':'#4f6b5d';svg('path',{d:'M'+a.join(' ')+'L'+b.join(' ')+'M'+head(b,1).map(q=>q.join(' ')).join('L')+'M'+head(a,-1).map(q=>q.join(' ')).join('L'),stroke:color,'stroke-width':1.6,'stroke-opacity':.75,fill:'none','stroke-linecap':'round','class':'panel-direction'});}
        if(!panelsAbove)continue;
        path(pts.map(P=>atHeight(P,planeZ())),{stroke:long?'#c0392b':'#6f7f75','stroke-width':long?2:1,'stroke-opacity':long?.9:.5,'stroke-dasharray':long?'none':'3 3',fill:long?'#c0392b':'none','fill-opacity':long?.06:0},true);
        for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length],end=[t0,t1].find(e=>Math.abs(t(a)-e)<.5&&Math.abs(t(b)-e)<.5);
          if(end!==undefined)path([atHeight(a,planeZ()),atHeight(b,planeZ())],{stroke:long?'#c0392b':'#2f3d35','stroke-width':2.4,'stroke-opacity':.85});}
        if(long){const mid=pts.reduce((m,v)=>[m[0]+v[0]/pts.length,m[1]+v[1]/pts.length],[0,0]);label(atHeight(mid,planeZ()),dimension(span)+' span · max '+dimension(panelSpanLimit),'#a12f22','#fff5f2');}
      }
    }
    // Stairs in plan: treads and an UP arrow on the floor they start from, the dashed stairwell and DN upstairs.
    const stairsHere=inspection==='floor'?[...(f.stairs??[]).map(st=>({st,lv:level,up:true})),...(project.architecture.floors.find(x=>x.level===level-1)?.stairs??[]).map(st=>({st,lv:level-1,up:false}))]:[];
    for(const {st,lv,up} of stairsHere){
      const shown=preview?.kind==='moveStair'&&preview.command?.id===st.id?{...st,point:preview.command.patch.point}:st;
      let g;try{g=stairGeometry(project.shell,lv,shown);}catch{continue;}
      const selected=selection?.id===st.id,color=selected?COLORS.selected:COLORS.stair,P=q=>atHeight(q,planeZ());
      const box=r=>[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]].map(P),pieces=(up?g.footprints:g.openings).map(box);
      for(const corners of pieces)path(corners,{stroke:color,'stroke-width':selected?3:1.6,'stroke-dasharray':up?'none':'6 4',fill:color,'fill-opacity':selected?.1:.04},true);
      if(up)for(const step of g.steps)path(box(step),{stroke:color,'stroke-width':step.landing?1.2:1,'stroke-opacity':step.landing?.5:.75},true);
      // The arrow follows the walking line, round the turn: up from the bottom step, down from the top over the stairwell.
      const total=g.path.slice(1).reduce((n,q,i)=>n+Math.hypot(q[0]-g.path[i][0],q[1]-g.path[i][1]),0);
      const along=(from,to)=>{const out=[];let walked=0;for(let i=1;i<g.path.length;i++){const p0=g.path[i-1],p1=g.path[i],len=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]);
        const at=d=>[p0[0]+(p1[0]-p0[0])*(d-walked)/len,p0[1]+(p1[1]-p0[1])*(d-walked)/len];
        if(len>1e-6&&walked+len>=from&&walked<=to){if(!out.length)out.push(at(Math.max(from,walked)));if(to<=walked+len){out.push(at(to));break;}out.push(p1);}walked+=len;}return out;};
      const line=(up?along(6,total-6):along(Math.max(6,total-g.openingLengthIn+6),total-6).reverse()).map(P);
      if(line.length>1){path(line,{stroke:color,'stroke-width':1.6});
        const tip=line.at(-1),tail=line.at(-2),ang=Math.atan2(tip[1]-tail[1],tip[0]-tail[0]),head=k=>[tip[0]-10*Math.cos(ang+k),tip[1]-10*Math.sin(ang+k)];path([head(.45),tip,head(-.45)],{stroke:color,'stroke-width':1.6});}
      const centre=line.length?line[Math.floor((line.length-1)/2)].map((v,i)=>(v+line[Math.ceil((line.length-1)/2)][i])/2):pieces[0][0];
      label(centre,up?'Up':'Down',color,'#fffff4',{icon:up&&noticeIds.has(st.id)?'issue':null});
      for(const corners of pieces)screenObjects.push({kind:'stair',id:st.id,level:lv,points:corners,center:centre});
      if(selected&&up)screenHandles.push({kind:'stair',id:st.id,level:lv,screen:centre,world:[...shown.point,planeZ()],radius:22});
    }
    for(const o of f.openings??[]){
      const along=o.axis==='x'?0:1,across=1-along,corner=(u,v)=>{const q=[0,0];q[along]=u;q[across]=v;return atHeight(q,planeZ());};
      const pts=[corner(o.center[along]-o.width/2,o.center[across]-8),corner(o.center[along]+o.width/2,o.center[across]-8),corner(o.center[along]+o.width/2,o.center[across]+8),corner(o.center[along]-o.width/2,o.center[across]+8)];
      screenObjects.push({kind:'opening',id:o.id,level,points:pts,center:atHeight(o.center,planeZ())});
    }
    for(const wall of f.walls){
      const selected=selection?.id===wall.id,kind=wall.source==='exterior'?'exterior':'wall',a=atHeight(wall.a,wallZ()),b=atHeight(wall.b,wallZ()),bottom=[atHeight(wall.a,planeZ()),atHeight(wall.b,planeZ())],highlight=(comparisonActive?changedIds:suggestionChangedIds).includes(wall.id);
      const color=selected?COLORS.selected:highlight?'#2f8069':audience==='builder'&&kind==='wall'?CONSTRUCTION_COLORS[wall.construction]??COLORS[kind]:COLORS[kind];
      // An open edge between rooms is a dashed line on the floor: there is no wall to draw.
      if(wall.open)path(bottom,{stroke:color,'stroke-width':selected?3:1.4,'stroke-opacity':selected?1:.55,'stroke-dasharray':'6 5'});
      else path([a,b],{stroke:color,'stroke-width':selected?4:kind==='wall'?2:1.25,'stroke-opacity':selected?1:.6});
      if(selected){
        path([a,b,bottom[1],bottom[0]],{stroke:color,'stroke-width':1,fill:color,'fill-opacity':.08},true);
        label([(a[0]+b[0])/2,(a[1]+b[1])/2-18],audience==='builder'?`${dimension(distance(wall.a,wall.b))} · ${CONSTRUCTION_NAMES[wall.construction]??wall.construction}`:dimension(distance(wall.a,wall.b)),color);
        if(kind!=='exterior')for(const [end,p]of [['a',a],['b',b]]){
          const l=local(p);svg('circle',{cx:l[0],cy:l[1],r:9,fill:'#fff9ed',stroke:color,'stroke-width':3});
          screenHandles.push({kind:'endpoint',id:wall.id,end,level,screen:p,world:[...wall[end],wallZ()],radius:18});
        }
        const center=[(a[0]+b[0])/2,(a[1]+b[1])/2],l=local(center);
        svg('rect',{x:l[0]-6,y:l[1]-6,width:12,height:12,rx:3,fill:color,stroke:'#fff8eb','stroke-width':2});
        screenHandles.push({kind:'body',id:wall.id,level,screen:center,world:[(wall.a[0]+wall.b[0])/2,(wall.a[1]+wall.b[1])/2,wallZ()],radius:16});
      }
      screenObjects.push({kind,id:wall.id,level,a,b,bottom,center:[(a[0]+b[0])/2,(a[1]+b[1])/2]});
      // Builder overrides are always visible: a lock badge sits on every wall a builder set by hand.
      // A pinned wall shows its padlock to everyone: it explains why the wall won't move or delete.
      if(emphasisIds.includes(wall.id))path([a,b],{stroke:'#d9822b','stroke-width':7,'stroke-opacity':.8,class:'builder-emphasis'});
      if(wall.locked&&!selected){const m=local([(a[0]+b[0])/2,(a[1]+b[1])/2]);svg('circle',{cx:m[0],cy:m[1],r:10,fill:'#fff9ed',stroke:'#7a4f2a','stroke-width':1.5,'data-lock':wall.id});lockGlyph(m[0],m[1]-.5,'#7a4f2a');}
    }
    if(audience==='builder'&&inspection==='floor'&&f.walls.some(w=>w.source!=='exterior')){
      // The wall-type key sits at the top left, clear of the view bar, the tools and the receipts.
      const used=[...new Set(f.walls.filter(w=>w.source!=='exterior').map(w=>w.construction))],x=24,y=30;
      svg('rect',{x:x-6,y:y-16,width:150,height:used.length*18+12,rx:7,fill:'#fffdf6','fill-opacity':.94,stroke:'#cfd7ca'});
      used.forEach((c,i)=>{svg('line',{x1:x,y1:y+i*18-4,x2:x+18,y2:y+i*18-4,stroke:CONSTRUCTION_COLORS[c]??COLORS.wall,'stroke-width':3});svg('text',{x:x+26,y:y+i*18,'font-size':12,'font-family':'system-ui,sans-serif',fill:'#26342d'},CONSTRUCTION_NAMES[c]??c);});
    }
    for(const column of f.columns){
      const selected=selection?.id===column.id,screen=atHeight(column.point,wallZ()),p=local(screen),color=selected?COLORS.selected:COLORS.column;
      svg('circle',{cx:p[0],cy:p[1],r:selected?9:5,fill:color,stroke:'#fff9ed','stroke-width':2});
      if(selected){label([screen[0],screen[1]-25],`Column · ${dimension(column.width)} × ${dimension(column.depth)}`,color);screenHandles.push({kind:'column',id:column.id,level,screen,world:[...column.point,wallZ()],radius:20});}
      screenObjects.push({kind:'column',id:column.id,level,center:screen,point:screen});
    }
    for(const support of inspection==='house'?project.shell.supportLayout.assemblies:getFloorSupports(project,level)){
      const target=objectLocation(project,built,support.id);if(!target)continue;
      const screen=viewer.projectPoint(target.point).slice(0,2),object={kind:'support',id:support.id,level:target.selection.level,center:screen,points:target.points.map(p=>viewer.projectPoint(p).slice(0,2))};screenObjects.push(object);
      // Overhead beams in plan, as architects draw them: dashed edges and centre line, posts as solid dots.
      if(inspection==='floor'&&support.kind==='beam_columns'){
        // A beam the panels overhead don't rest on (it stops short, or runs the same way as them) is drawn faded. The
        // app's stair headers stop at the stairwell on purpose: they carry the cut panel ends there. The app's beams under
        // an upper floor's outside wall (a step back or an overhang) carry that wall.
        const idle=support.supportedFloor!=='roof'&&!support.id.startsWith('auto-stair-')&&!support.id.startsWith('auto-setback-')&&!carriesNow(support);
        const color=selection?.id===support.id?COLORS.selected:idle?'#9a93ad':COLORS.beam,w=support.beam.width/2,along=support.axis==='length'?0:1;
        const at=(u,v)=>{const q=[0,0];q[along]=u;q[1-along]=support.position+v;return atHeight(q,planeZ());};
        for(const v of [-w,w])path([at(support.start,v),at(support.end,v)],{stroke:color,'stroke-width':1.6,'stroke-dasharray':'7 4'});
        path([at(support.start,-w),at(support.start,w)],{stroke:color,'stroke-width':1.6});path([at(support.end,-w),at(support.end,w)],{stroke:color,'stroke-width':1.6});
        for(const c of support.columns??[]){const p=local(at(c.at,0));svg('circle',{cx:p[0],cy:p[1],r:5,fill:color,stroke:'#fff9ed','stroke-width':1.5});}
        object.line=[at(support.start,0),at(support.end,0)];
        if(idle&&selection?.id!==support.id)label(at((support.start+support.end)/2,0),'Not carrying yet','#6b6480','#f6f4fa');
      }
      if(selection?.id===support.id){const p=local(screen);svg('circle',{cx:p[0],cy:p[1],r:9,fill:COLORS.selected,stroke:'#fff9ed','stroke-width':2});label([screen[0],screen[1]-28],supportWords(support),COLORS.selected);screenHandles.push({kind:'support',id:support.id,level:target.selection.level,screen,world:target.point,radius:20});}
    }
    drawRoofFraming(local,path);
    const markerRadius=rect.width>=760?12:18;
    for(const target of builderSpatialTargets(project,built,findings,{affectedIds})){
      if(inspection==='floor'&&target.selection.level!==level&&!(lowerContext&&target.selection.level<level))continue;
      const projected=viewer.projectPoint(target.point),anchorScreen=projected.slice(0,2),anchor=local(anchorScreen);if(projected[2]<-1||projected[2]>1||anchor[0]<0||anchor[0]>rect.width||anchor[1]<0||anchor[1]>rect.height)continue;
      // Keep concern controls clear of the object's drag handle. The short
      // leader always terminates at the actual projected geometry location.
      const p=[Math.max(markerRadius,Math.min(rect.width-markerRadius,anchor[0]+30)),Math.max(markerRadius,Math.min(rect.height-markerRadius,anchor[1]-30))],screen=[p[0]+rect.left,p[1]+rect.top];
      const name=`Review ${target.label} · ${target.objectLabel} · Floor ${target.selection.level}`;
      screenFindings.push({...target,screen,anchorScreen,name,radius:markerRadius});
    }
    const measured=viewer.captureDisplayState().usableViewport,usableLeft=Math.max(0,Math.min(rect.width-1,measured?.left??0)),usableTop=Math.max(0,Math.min(rect.height-1,measured?.top??0)),usable={left:usableLeft,top:usableTop,width:Math.max(1,Math.min(rect.width-usableLeft,measured?.width??rect.width)),height:Math.max(1,Math.min(rect.height-usableTop,measured?.height??rect.height))};
    screenFindingGroups=builderGroupFindingMarkers(screenFindings,{viewport:{...usable,left:usable.left+rect.left,top:usable.top+rect.top},selectedId:selection?.id,handles:screenHandles,radius:markerRadius});
    const liveMarkers=new Set();
    for(const group of screenFindingGroups){
      liveMarkers.add(group.id);const target=group.markers[0],p=local(group.screen),anchor=group.markers.reduce((sum,m)=>sum.map((v,i)=>v+m.anchorScreen[i]/group.count),[0,0]);
      path([anchor,group.screen],{stroke:group.severity==='required'?COLORS.invalid:'#a96d19','stroke-width':1.5,'stroke-opacity':.8});
      let button=findingButtons.get(group.id);
      if(!button){button=document.createElement('button');button.type='button';Object.assign(button.style,{position:'absolute',pointerEvents:'auto',borderRadius:'50%',border:'1px solid #fff8e8',boxSizing:'border-box',color:'#fff',boxShadow:'0 1px 3px #0002',padding:'0',cursor:'pointer'});button.addEventListener('pointerdown',event=>event.stopPropagation());button.addEventListener('click',()=>{if(button._group.count>1)showFindingGroup(button._group.id);else focusFinding(button._group.markers[0]);});findingButtons.set(group.id,button);findingLayer.append(button);}
      button._group=group;button.className=`builder-finding-marker${group.count>1?' builder-finding-group':''}`;button.textContent=group.count>1?String(group.count):group.severity==='required'?'!':'?';
      const name=group.count>1?`Review ${group.count} affected locations · ${group.findingIds.length} unresolved ${group.findingIds.length===1?'concern':'concerns'} · choose an object`:target.name;button.setAttribute('aria-label',name);button.title=name;button.dataset.count=String(group.count);button.dataset.objectIds=JSON.stringify(group.markers.map(m=>m.objectId));button.dataset.findingIds=group.findingIds.join(' ');
      if(group.count===1){button.dataset.objectId=target.objectId;button.removeAttribute('aria-haspopup');button.removeAttribute('aria-controls');button.removeAttribute('aria-expanded');}
      else{delete button.dataset.objectId;button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','builder-finding-locations');button.setAttribute('aria-expanded',String(group.id===openFindingGroup));}
      Object.assign(button.style,{background:group.severity==='required'?COLORS.invalid:'#a38448',font:`600 ${group.radius<=12?13:17}px system-ui`,width:`${group.radius*2}px`,height:`${group.radius*2}px`,left:`${p[0]-group.radius}px`,top:`${p[1]-group.radius}px`});
    }
    for(const [id,button]of findingButtons)if(!liveMarkers.has(id)){button.remove();findingButtons.delete(id);}
    const proposalObstacles=[...overlay.querySelectorAll('rect')].map(n=>({left:Number(n.getAttribute('x')),top:Number(n.getAttribute('y')),width:Number(n.getAttribute('width')),height:Number(n.getAttribute('height'))}));
    for(const control of [...screenHandles,...screenFindingGroups]){const p=local(control.screen),radius=control.radius??18;proposalObstacles.push({left:p[0]-radius,top:p[1]-radius,width:radius*2,height:radius*2});}
    const liveProposals=new Set();
    // A whole-house change touches every object; labelling each one buries the model, so large proposals keep outlines only.
    const labelProposals=proposalTargets.length<=3;
    for(const target of proposalTargets){
      if(!labelProposals){path(target.points.map(p=>viewer.projectPoint(p).slice(0,2)),{stroke:'#197b9e','stroke-width':2,'stroke-dasharray':'6 4','stroke-opacity':.9});continue;}
      const projected=viewer.projectPoint(target.point),anchorScreen=projected.slice(0,2),anchor=local(anchorScreen);if(projected[2]<-1||projected[2]>1||anchor[0]<0||anchor[0]>rect.width||anchor[1]<0||anchor[1]>rect.height)continue;
      const placement=builderProposalLabelRect({viewport:usable,anchor,obstacles:proposalObstacles}),center=[placement.left+placement.width/2+rect.left,placement.top+placement.height/2+rect.top];proposalObstacles.push(placement);
      path(target.points.map(p=>viewer.projectPoint(p).slice(0,2)),{stroke:'#197b9e','stroke-width':2,'stroke-dasharray':'6 4','stroke-opacity':.9});path([anchorScreen,center],{stroke:'#197b9e','stroke-width':1,'stroke-dasharray':'3 3','stroke-opacity':.8});
      let label=proposalLabels.get(target.objectId);if(!label){label=document.createElement('button');label.type='button';label.className='builder-proposal-label';label.textContent='Proposed';Object.assign(label.style,{position:'absolute',pointerEvents:'auto',display:'flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box',padding:'0',border:'1px solid #197b9e',borderRadius:'5px',background:'#f2fbfd',color:'#15617c',font:'650 11px system-ui',boxShadow:'0 1px 2px #0001',cursor:'pointer'});label.addEventListener('pointerdown',event=>event.stopPropagation());label.addEventListener('click',()=>choose(label._target.selection));proposalLabels.set(target.objectId,label);findingLayer.append(label);}
      label._target=target;label.dataset.objectId=target.objectId;label.dataset.partIds=JSON.stringify(target.partIds);label.dataset.level=String(target.selection.level);label.setAttribute('aria-label',`Select proposed construction · ${target.objectLabel} · Floor ${target.selection.level}`);Object.assign(label.style,{left:`${placement.left}px`,top:`${placement.top}px`,width:`${placement.width}px`,height:`${placement.height}px`});liveProposals.add(target.objectId);screenProposalTargets.push({...target,anchorScreen,labelRect:placement});
    }
    for(const [id,label]of proposalLabels)if(!liveProposals.has(id)){label.remove();proposalLabels.delete(id);}
    renderFindingPopover(usable,rect);
    // Placing or dragging an opening: the gap to each end of the wall and the opening's width, or why it does not fit.
    const placing=gesture?.kind==='moveOpening'?{place:preview?.place,point:preview?.pointer}:OPENING_TOOLS.includes(tool)?ghostOpening:null;
    if(placing){
      const z=planeZ()+1,place=placing.place;
      if(!place&&placing.point)label(atHeight(placing.point,z),'Point at a wall','#5a6b62','#fffff4');
      // The reason sits beside the wall, on the pointer's side, so it does not cover what is already there.
      else if(place&&!place.ok){const ac=place.axis==='x'?1:0,q=[...place.center];q[ac]+=placing.point?(Math.sign(placing.point[ac]-q[ac])||1)*40:40;label(atHeight(q,z),place.reason,COLORS.invalid,'#fff0ef');}
      else if(place?.ok){
        const al=place.axis==='x'?0:1,ac=1-al,line=place.center[ac],off=placing.point?Math.sign(placing.point[ac]-line)||1:1,lo=place.center[al]-place.width/2,hi=place.center[al]+place.width/2;
        const at=(u,d=0)=>{const q=[0,0];q[al]=u;q[ac]=line+off*d;return atHeight(q,z);};
        const dim=(a,b,text,color)=>{if(b-a<1)return;path([at(a,16),at(b,16)],{stroke:color,'stroke-width':1.5});path([at(a,10),at(a,22)],{stroke:color,'stroke-width':1.5});path([at(b,10),at(b,22)],{stroke:color,'stroke-width':1.5});label(at((a+b)/2,30),text,color,'#ffffff');};
        if(place.gaps){dim(lo-place.gaps[0],lo,dimension(place.gaps[0]),'#5a6b62');dim(hi,hi+place.gaps[1],dimension(place.gaps[1]),'#5a6b62');}
        dim(lo,hi,dimension(place.width),'#2c6f7e');
      }
    }
    const guides=preview?.guides??hoverGuides,anchor=preview?.snapPoint??hoverPoint;
    if(anchor&&guides.length){
      const point=atHeight(anchor,planeZ()),p=local(point);
      svg('circle',{cx:p[0],cy:p[1],r:5,fill:'#ffffff',stroke:'#3d8b9d','stroke-width':2});
      for(const guide of guides){
        const axis=guide.axis==='x'||guide.axis===0?0:guide.axis==='y'||guide.axis===1?1:null;
        if(axis===null)continue;
        const val=guide.value??guide.coordinate??anchor[axis],points=axis===0?[[val,0],[val,project.shell.width]]:[[0,val],[project.shell.length,val]];
        path(points.map(p=>atHeight(p,planeZ())),{stroke:'#3d8b9d','stroke-width':1,'stroke-dasharray':'3 5','stroke-opacity':.8});
      }
    }
    if(preview?.points?.length){
      const color=preview.valid?(preview.tone==='idle'?'#7d7396':COLORS.selected):COLORS.invalid,points=preview.points.map(p=>atHeight(p,planeZ()+1));
      path(points,{stroke:color,'stroke-width':3,'stroke-dasharray':preview.valid?'none':'7 4',fill:points.length>2?color:'none','fill-opacity':.1},points.length>2);
      const center=points.reduce((s,p)=>[s[0]+p[0]/points.length,s[1]+p[1]/points.length],[0,0]);
      const rawText=preview.message||preview.dimensions?.text||'',text=preview.valid===false?conciseBuilderFeedback(rawText,project):rawText;if(text)label([center[0],center[1]+28],text,color,preview.valid?'#fff7e9':'#fff0ef');
      if(points.length===4&&preview.dimensions){
        label([(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2-15],dimension(preview.dimensions.width),color);
        label([(points[1][0]+points[2][0])/2+30,(points[1][1]+points[2][1])/2],dimension(preview.dimensions.depth),color);
      }
    }
  }
  function setSelection(next){selection=next?clone(next):null;updateViewerSelection();rebuildAnnotations();scheduleOverlay();}
  function updateViewerSelection(){
    if(!viewer||!built)return;
    const object=selection?findObject(selection.id):null;
    const pieces=selection?[...built.model.pieces,...(built.model.supports?.members??[])].filter(p=>p.architecturalId===selection.id):[];
    viewer.setOptions({selectedId:selection?.kind==='part'?selection.id:pieces[0]?.id??null,selectedSupportAssemblyId:selection?.kind==='support'?selection.id:pieces.find(p=>p.supportAssemblyId)?.supportAssemblyId??null,selectedExteriorSegmentId:object?.source==='exterior'?object.exteriorId:null});
  }
  function choose(next){setSelection(next);onSelect?.(next?clone(next):null);}
  // The roof's own framing (hip-framing.mjs: hip, valley and ridge beams, posts where roof lines meet) on the top floor's
  // plan, drawn like the other overhead beams (dashed, with posts as solid dots) and picked by its line or dot.
  function drawRoofFraming(local,path){
    if(inspection!=='floor'||!built||!project||level!==project.architecture.floors.length)return;
    const z=planeZ(),at=p=>atHeight(p,z);
    for(const m of built.model.supports?.members??[]){
      if(!m.hipRole||m.floorLevel!==level)continue;const selected=selection?.id===m.id,color=selected?COLORS.selected:COLORS.beam;
      if(m.application==='column'){const c=at([(m.bounds.x0+m.bounds.x1)/2,(m.bounds.y0+m.bounds.y1)/2]),p=local(c);
        svg('circle',{cx:p[0],cy:p[1],r:selected?8:5,fill:color,stroke:'#fff9ed','stroke-width':1.5,'data-roof-framing':m.id});
        screenObjects.push({kind:'part',roofFraming:'post',id:m.id,level,center:c,point:c});continue;}
      const f=(m.footprintPolygon??[]).map(at);if(f.length!==4)continue;
      for(const [a,b] of [[f[0],f[1]],[f[3],f[2]]])path([a,b],{stroke:color,'stroke-width':selected?2.4:1.6,'stroke-dasharray':'7 4','data-roof-framing':m.id});
      for(const [a,b] of [[f[0],f[3]],[f[1],f[2]]])path([a,b],{stroke:color,'stroke-width':1.6});
      const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2],line=[mid(f[0],f[3]),mid(f[1],f[2])];
      screenObjects.push({kind:'part',roofFraming:'beam',id:m.id,level,line,center:mid(...line),points:f});
    }
  }
  function pickAt(clientX,clientY){
    if(!project)return null;drawOverlay();const point=[clientX,clientY],f=floor();
    const marker=screenFindingGroups.find(m=>distance(point,m.screen)<=m.radius);if(marker)return marker.count>1?{kind:'findingGroup',id:marker.id,level,marker:true}:{...marker.markers[0].selection,marker:marker.markers[0]};
    const handle=screenHandles.find(h=>distance(point,h.screen)<=h.radius);if(handle)return {...selection,handle};
    // On a floor plan a post where roof lines meet (a small dot, often at a wall beside a door) is picked first when the
    // pointer is right on it; then a door or window before anything behind it.
    const roofPost=inspection==='floor'?screenObjects.filter(o=>o.roofFraming==='post').map(o=>({...o,distance:distance(point,o.center)})).sort((a,b)=>a.distance-b.distance)[0]:null;
    if(roofPost?.distance<=9)return {kind:'part',id:roofPost.id,level:roofPost.level};
    if(inspection==='floor'){const opening=screenObjects.filter(o=>o.kind==='opening').find(o=>builderPointInPolygon(point,o.points)||distance(point,o.center)<=12);if(opening)return {kind:'opening',id:opening.id,level};}
    const physical=viewer.pickDetailsAt(clientX,clientY),physicalSelection=builderPhysicalSelection(project,physical,level);
    if(physicalSelection?.kind==='support'||physicalSelection?.kind==='column')return physicalSelection;
    const proposed=viewer.pickAnnotationDetailsAt(clientX,clientY),proposedSelection=builderPhysicalSelection(project,proposed,level);
    if(proposedSelection&&objectLocation(project,built,proposedSelection.id))return proposedSelection;
    if(inspection==='house')return physicalSelection;
    const column=screenObjects.filter(o=>o.kind==='column').find(o=>distance(point,o.center)<=16);if(column)return {kind:'column',id:column.id,level};
    const opening=screenObjects.filter(o=>o.kind==='opening').find(o=>builderPointInPolygon(point,o.points)||distance(point,o.center)<=12);if(opening)return {kind:'opening',id:opening.id,level};
    const stair=screenObjects.filter(o=>o.kind==='stair').find(o=>builderPointInPolygon(point,o.points));if(stair)return {kind:'stair',id:stair.id,level:stair.level};
    const near=screenObjects.filter(o=>o.kind==='wall'||o.kind==='exterior').map(o=>({...o,distance:builderSegmentDistance(point,o.a,o.b).distance})).sort((a,b)=>a.distance-b.distance)[0];
    // A dashed beam is picked by its line; a wall right under the pointer wins a tie.
    const beam=screenObjects.filter(o=>o.kind==='support'&&o.line).map(o=>({...o,distance:builderSegmentDistance(point,o.line[0],o.line[1]).distance})).sort((a,b)=>a.distance-b.distance)[0];
    if(beam?.distance<=8&&!(near?.distance<=beam.distance))return {kind:'support',id:beam.id,level:beam.level};
    const roofBeam=screenObjects.filter(o=>o.roofFraming==='beam').map(o=>({...o,distance:builderSegmentDistance(point,o.line[0],o.line[1]).distance})).sort((a,b)=>a.distance-b.distance)[0];
    if(roofBeam?.distance<=8&&!(near?.distance<=roofBeam.distance))return {kind:'part',id:roofBeam.id,level:roofBeam.level};
    if(near?.distance<=10)return {kind:near.kind,id:near.id,level};
    if(physical?.architecturalId&&physicalSelection)return physicalSelection;
    if(physical?.exteriorSegmentId){const wall=f.walls.find(w=>w.exteriorId===physical.exteriorSegmentId);if(wall)return selectionFor('wall',wall);}
    const world=screenToWorld(clientX,clientY);if(!world)return null;
    for(const [kind,objects]of [['zone',f.zones],['room',f.rooms]]){const object=objects.find(o=>builderPointInPolygon(world,o.polygon));if(object)return selectionFor(kind,object);}
    return physicalSelection;
  }
  function start(event){
    if(!viewer||!project||event.button!==0||tool==='orbit'||tool==='pan'||event.ctrlKey||event.metaKey)return;
    if(gesture){stopEvent(event);return;}
    canvas.focus({preventScroll:true});
    if(roofWingId&&tool==='select'){const id=roofWingAt(built,project.shell,{physical:viewer.pickDetailsAt(event.clientX,event.clientY),point:screenToWorld(event.clientX,event.clientY)});if(id){stopEvent(event);onRoofWing?.(id);return;}}
    const picked=tool==='select'?pickAt(event.clientX,event.clientY):null;
    if(OPENING_TOOLS.includes(tool)){
      const p=screenToWorld(event.clientX,event.clientY);let place=null;try{place=p?placeOpening(project,level,tool,p):null;}catch{}
      if(place?.ok){onCommand?.({type:'addOpening',level,kind:tool,point:p,hinge:place.hinge,swing:place.swing});ghostKey='';}
      else{ghostOpening={kind:tool,place,point:p,flash:true};scheduleOverlay();}
      stopEvent(event);return;
    }
    // The stair tool places a stair where you click; it then can be dragged, turned and reshaped from its card.
    if(tool==='stair'){const p=screenToWorld(event.clientX,event.clientY);if(p){const st=stairAt(project,level,p);if(st.reason)error(new Error(st.reason));else onCommand?.({type:'addStair',level,...st});}stopEvent(event);return;}
    let kind=tool,object=null,end=null,z=planeZ(),startPoint;
    if(tool==='select'){
      if(picked?.kind==='findingGroup'){showFindingGroup(picked.id);stopEvent(event);return;}
      choose(picked?{kind:picked.kind,id:picked.id,level:picked.level}:null);
      if(!picked){stopEvent(event);return;}
      if(picked.marker){focusFinding(picked.marker);stopEvent(event);return;}
      if(picked.kind==='room'||picked.kind==='zone'||picked.kind==='part'){stopEvent(event);return;}
      object=clone(findObject(picked.id,picked.level));
      kind=picked.kind==='support'?'moveSupport':picked.kind==='stair'?'moveStair':picked.kind==='opening'?'moveOpening':picked.kind==='column'?'moveColumn':picked.kind==='exterior'?'moveExterior':picked.handle?.kind==='endpoint'?'stretchWall':'moveWall';
      end=picked.handle?.end;
      z=kind==='moveStair'||kind==='moveOpening'?baseZ(picked.level)+.6:picked.handle?.world?.[2]??(kind==='moveSupport'?objectLocation(project,built,picked.id)?.point[2]:null)??built.model.stories?.[picked.level-1]?.wallTopZ??wallZ();
    }
    startPoint=viewer.pointOnPlane(event.clientX,event.clientY,z)?.slice(0,2);
    if(!startPoint){emitPreview({kind,valid:false,message:'Choose Top or an angled view to draw and drag on this floor.',points:[],dimensions:{}});stopEvent(event);return;}
    if(['room','wall','column','zone','beam'].includes(kind)){const result=snapped(startPoint,event);startPoint=result.point;}
    gesture={kind,object,end,z,level:picked?.level??level,start:startPoint,pointerId:event.pointerId,startScreen:[event.clientX,event.clientY],moved:false,command:null};
    viewer.setNavigationEnabled(false);canvas.setPointerCapture(event.pointerId);stopEvent(event);
    if(kind==='column')updateGesture(event);else emitPreview(null);
  }
  function commandPreview(command,result){
    const g=gesture;let points=[],dimensions={};
    if(['room','zone'].includes(g.kind)){points=builderRectangle(command.a,command.b);const width=Math.abs(command.a[0]-command.b[0]),depth=Math.abs(command.a[1]-command.b[1]);dimensions={width,depth,areaFt2:width*depth/144,text:`${(width*depth/144).toFixed(1)} ft²`};}
    else if(g.kind==='wall'){points=[command.a,command.b];dimensions={length:distance(...points),text:dimension(distance(...points))};}
    else if(g.kind==='beam'){
      // The beam as it will be added: wall to wall along the stroke, with what it will hold up in words.
      const x=command.assembly,al=x.axis==='length'?0:1,pt=u=>{const q=[0,0];q[al]=u;q[1-al]=x.position;return q;},d=drawnBeam(project,g.level,pt(x.start),pt(x.end));
      const run=d.assembly??x,words=d.assembly?drawnBeamWords(project,d):{ok:true,text:''};points=[pt(run.start),pt(run.end)];
      dimensions={length:run.end-run.start,text:'Beam · '+dimension(run.end-run.start)+(words.text?' · '+words.text:'')};
      return {kind:g.kind,...result,tone:words.ok?null:'idle',command:clone(command),points,dimensions};
    }
    else if(g.kind==='moveOpening'){
      // The opening where it would land: on its wall, or the wall it was dragged to.
      let o=null;try{o=getFloor(applyBuilderCommand(project,command),g.level).openings.find(x=>x.id===command.id);}catch{}
      let place=null;try{place=placeOpening(project,g.level,g.object.kind,command.point,{width:g.object.width,ignoreId:g.object.id});}catch{}
      if(o){const al=o.axis==='x'?0:1,ac=1-al,pt=(u,v)=>{const q=[0,0];q[al]=u;q[ac]=v;return q;};points=[pt(o.center[al]-o.width/2,o.center[ac]-8),pt(o.center[al]+o.width/2,o.center[ac]-8),pt(o.center[al]+o.width/2,o.center[ac]+8),pt(o.center[al]-o.width/2,o.center[ac]+8)];}
      return {kind:g.kind,...result,valid:Boolean(place?.ok),message:place?(place.ok?'':place.reason):'Drag it onto a wall',command:clone(command),points:[],dimensions:{},opening:o,place,pointer:command.point};
    }
    else if(g.kind==='moveStair'){const r=stairGeometry(project.shell,g.level,{...g.object,point:command.patch.point}).footprint;points=builderRectangle([r.x0,r.y0],[r.x1,r.y1]);dimensions={text:'Move stair'};}
    else if(g.kind==='column'||g.kind==='moveColumn'){const p=command.point,w=g.object?.width??6,d=g.object?.depth??6;points=builderRectangle([p[0]-w/2,p[1]-d/2],[p[0]+w/2,p[1]+d/2]);dimensions={width:w,depth:d,text:`${dimension(p[0])}, ${dimension(p[1])}`};}
    else if(g.kind==='moveSupport'){
      const along=g.object.axis==='length',a=along?[g.object.start,g.object.position]:[g.object.position,g.object.start],b=along?[g.object.end,g.object.position]:[g.object.position,g.object.end];
      points=[a,b].map(p=>p.map((v,i)=>v+command.delta[i]));dimensions={text:`Move ${dimension(command.delta[0])} in x · ${dimension(command.delta[1])} in y`};
      return {kind:g.kind,...result,command:clone(command),points,dimensions,parts:physicalParts(built,g.object.id).map(p=>({...p,vertices:p.vertices.map(v=>[v[0]+command.delta[0],v[1]+command.delta[1],v[2]])}))};
    }
    else{
      let a=[...g.object.a],b=[...g.object.b];
      if(g.kind==='stretchWall'){if(g.end==='a')a=command.point;else b=command.point;}
      else{
        let delta=command.delta;
        if(g.kind==='moveExterior'){const e=enclosureEdges(command.level>1?shellAtLevel(project.shell,command.level):project.shell).find(e=>e.id===command.id);delta=e.inwardNormal.map(v=>v*command.offsetIn);}
        a=a.map((v,i)=>v+delta[i]);b=b.map((v,i)=>v+delta[i]);
      }
      points=[a,b];dimensions={length:distance(a,b),text:g.kind==='stretchWall'?dimension(distance(a,b)):`Move ${dimension(command.offsetIn??Math.hypot(...command.delta))}`};
    }
    return {kind:g.kind,...result,command:clone(command),points,dimensions};
  }
  function updateGesture(event){
    if(!gesture||event.pointerId!==gesture.pointerId)return;
    const g=gesture,p=viewer.pointOnPlane(event.clientX,event.clientY,g.z)?.slice(0,2);if(!p)return;
    g.moved||=distance([event.clientX,event.clientY],g.startScreen)>4;
    // For translations snap the object anchor, so grabbing midway between grid
    // lines does not introduce an arbitrary offset in a moved wall or column.
    const anchor=g.kind==='moveOpening'?g.object.center:g.kind==='moveColumn'||g.kind==='moveStair'?g.object.point:g.kind==='moveSupport'?(g.object.axis==='length'?[g.object.start,g.object.position]:[g.object.position,g.object.start]):['moveWall','moveExterior'].includes(g.kind)?g.object.a:null;
    const translated=anchor?p.map((v,i)=>v-g.start[i]+anchor[i]):p;
    // An opening follows the pointer to the inch; placeOpening snaps it to the middle of its wall.
    const result=g.kind==='moveOpening'?{point:translated.map(v=>Math.round(v)),guides:[]}:snapped(translated,event,['room','zone','wall','beam'].includes(g.kind)?g.start:null);
    const endpoint=anchor?result.point.map((v,i)=>v+g.start[i]-anchor[i]):result.point;
    try{
      const command=builderGestureCommand(project,g.level,g,endpoint);g.command=command;
      emitPreview({...commandPreview(command,builderPreviewCommand(project,command)),guides:result.guides??[],snapPoint:result.point,altOverride:Boolean(event.altKey)});
    }catch(e){emitPreview({kind:g.kind,valid:false,message:e.message,stairFix:e.stairFix??null,points:[],dimensions:{}});}
    stopEvent(event);
  }
  function move(event){
    if(gesture){updateGesture(event);return;}
    if(viewer&&project&&OPENING_TOOLS.includes(tool)){
      const p=screenToWorld(event.clientX,event.clientY);
      let place=null;try{place=p?placeOpening(project,level,tool,p):null;}catch{}
      const key=JSON.stringify([tool,place?.ok,place?.center,place?.hinge,place?.swing,place?.reason]);
      ghostOpening={kind:tool,place,point:p};if(key!==ghostKey){ghostKey=key;rebuildAnnotations();}scheduleOverlay();return;
    }
    if(!viewer||!project||!['room','wall','zone','column','beam'].includes(tool))return;
    const p=screenToWorld(event.clientX,event.clientY);if(!p)return;
    const result=snapped(p,event);hoverPoint=result.point;hoverGuides=result.guides??[];scheduleOverlay();
  }
  function cancel(){
    if(!gesture){emitPreview(null);return;}
    const id=gesture.pointerId;gesture=null;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);viewer.setNavigationEnabled(true);emitPreview(null);
  }
  function finish(event){
    if(!gesture||event.pointerId!==gesture.pointerId)return;
    updateGesture(event);const g=gesture,p=preview;
    gesture=null;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);viewer.setNavigationEnabled(true);stopEvent(event);
    if(!g.moved&&g.kind!=='column'){emitPreview(null);return;}
    // A door dropped where it does not fit goes back to where it was; the reason was shown while dragging.
    if(!p?.valid){if(g.kind==='moveOpening'){emitPreview(null);rebuildAnnotations();scheduleOverlay();return;}if(p?.message)error(new Error(p.message));return;}
    try{
      const result=onCommand?.(clone(g.command));
      if(result&&typeof result.then==='function')result.then(value=>{if(value!==false)emitPreview(null);}).catch(error);
      else if(result!==false)emitPreview(null);
    }catch(e){error(e);emitPreview({...p,valid:false,message:e.message});}
  }
  function keydown(event){
    if(event.key==='Escape'){const drawing=Boolean(gesture||preview);cancel();if(drawing)stopEvent(event);return;}
    if(event.key==='Home'){setPreset('iso');stopEvent(event);return;}
    if(event.key.toLowerCase()==='t'&&!event.ctrlKey&&!event.metaKey){setPreset('top');stopEvent(event);return;}
    if((event.key==='Delete'||event.key==='Backspace')&&selection&&!['exterior','part'].includes(selection.kind)){
      try{onCommand?.({type:selection.kind==='support'?'removeSupport':'remove',level:selection.level,id:selection.id});}catch(e){error(e);}stopEvent(event);
    }
  }
  // Register before OrbitControls and the legacy viewer's capture listeners.
  listen(canvas,'pointerdown',start,{capture:true});listen(canvas,'pointermove',move,{capture:true});listen(canvas,'pointerup',finish,{capture:true});
  listen(canvas,'pointercancel',event=>{if(gesture){cancel();stopEvent(event);}},{capture:true});
  listen(canvas,'lostpointercapture',()=>{if(gesture)cancel();});listen(canvas,'keydown',keydown,{capture:true});
  listen(canvas,'pointerleave',()=>{if(!gesture){hoverPoint=null;hoverGuides=[];if(ghostOpening){ghostOpening=null;ghostKey='';rebuildAnnotations();}scheduleOverlay();}});
  function columnDropPreview(event){
    const point=screenToWorld(event.clientX,event.clientY);if(!point)return {kind:'column',valid:false,message:'Choose Top or an angled view to place a column.',points:[],dimensions:{}};
    const result=snapped(point,event),command=builderGestureCommand(project,level,{kind:'column',start:result.point},result.point),check=builderPreviewCommand(project,command);
    return {kind:'column',...check,command,points:builderRectangle(command.point.map(v=>v-3),command.point.map(v=>v+3)),dimensions:{width:6,depth:6,text:'Column · 6 in × 6 in'},guides:result.guides??[],snapPoint:command.point,altOverride:Boolean(event.altKey)};
  }
  listen(canvas,'dragover',event=>{
    if(project&&event.dataTransfer?.types.includes('application/x-sterling-tool')){event.preventDefault();const next=columnDropPreview(event);event.dataTransfer.dropEffect='copy';emitPreview(next);}
  });
  listen(canvas,'dragleave',()=>{if(!gesture)emitPreview(null);});
  listen(canvas,'drop',event=>{
    let kind=event.dataTransfer?.getData('application/x-sterling-tool')||event.dataTransfer?.getData('text/plain');
    try{if(kind?.startsWith('{'))kind=JSON.parse(kind).kind;}catch{return;}
    if(kind!=='column'||!project)return;event.preventDefault();
    const next=columnDropPreview(event);emitPreview(next);
    if(!next.valid){error(new Error(next.message));return;}
    try{const result=onCommand?.(clone(next.command));if(result&&typeof result.then==='function')result.then(value=>{if(value!==false)emitPreview(null);}).catch(error);else if(result!==false)emitPreview(null);}catch(e){emitPreview({...next,valid:false,message:e.message});error(e);}
  });
  viewer=await createViewer(canvas,{onError:error,onViewChange:()=>{scheduleOverlay();if(viewer){const state=viewer.captureDisplayState(),key=JSON.stringify([state.camera,state.zoom,state.preset]);if(key!==lastViewKey){lastViewKey=key;onViewChange?.({preset:state.preset,zoom:state.zoom,camera:state.camera,level});}}}});
  canvas.setAttribute('aria-label','House builder canvas. Click to select; drag walls to move them. Middle-drag pans, Shift and middle-drag orbits, the wheel zooms, and a double middle-click fits. Escape cancels; T gives Top.');
  // The owner's exterior look is drawn over the homeowner's house, never over builder view's true construction, and a
  // problem drawing it never costs the house its walls.
  function exteriorLook(solids){if(audience==='builder')return solids;try{return lookDisplayParts(solids,{project,built});}catch{return solids;}}
  function setProject(nextProject,nextBuilt){
    if(gesture)cancel();
    closeFindingPopover();
    const state=!firstProject?viewer.captureDisplayState():null;
    project=nextProject;built=nextBuilt;level=Math.min(Math.max(1,level),project.architecture.floors.length);
    // One display update for the model, view options and selection together.
    viewer.batch(()=>{
      viewer.setDisplayModel(built.model,exteriorLook(connectorDisplayParts(audience==='builder'?built.solids:drywallDisplayParts(built.solids,{project,pieces:built.model.pieces}),project)),{viewState:state});
      viewer.setOptions(viewOptions());
      if(firstProject){viewer.setPreset('iso',{direction:[-1.2,-1.5,2]});firstProject=false;}
      if(selection&&!objectLocation(project,built,selection.id))selection=null;
      updateViewerSelection();
    });
    rebuildAnnotations();scheduleOverlay();
  }
  function setFloor(nextLevel,{lowerContext:context=lowerContext}={}){
    if(!Number.isInteger(nextLevel)||nextLevel<1||project&&!project.architecture.floors.some(f=>f.level===nextLevel))throw Error('Choose an occupied floor in this house.');
    closeFindingPopover();cancel();level=nextLevel;lowerContext=Boolean(context);selection=null;
    viewer.setOptions(viewOptions());updateViewerSelection();rebuildAnnotations();scheduleOverlay();
  }
  function setInspection(next){
    builderInspectionOptions(next,level,lowerContext);closeFindingPopover();cancel();inspection=next;
    viewer.setOptions(viewOptions(),{fit:false});
    if(selection&&inspection==='floor'&&selection.level!==level)selection=null;
    updateViewerSelection();rebuildAnnotations();scheduleOverlay();
  }
  // Orbit and pan make a plain left-drag move the camera; right-drag always does the other one.
  function setTool(next){if(!['select','room','wall','beam','stair','column','zone','orbit','pan','door','double_door','garage_door','window'].includes(next))throw Error('Unknown builder tool.');cancel();ghostOpening=null;ghostKey='';tool=next;viewer.setMode(next==='pan'?'pan':next==='orbit'?'orbit':'select');canvas.style.cursor=next==='select'?'default':next==='orbit'||next==='pan'?'grab':'crosshair';scheduleOverlay();}
  function setSnap(next){snap={...snap,...next};if(!Number.isFinite(snap.grid)||snap.grid<=0)throw Error('Snap grid must be a positive number of inches.');rebuildAnnotations();scheduleOverlay();}
  function setPreset(name){cancel();viewer.setPreset(name,name==='iso'?{direction:[-1.2,-1.5,2]}:{});scheduleOverlay();}
  function setComparison(next,{changedIds:ids=[],active=next!==null}={}){comparison=next;comparisonActive=Boolean(active);changedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  function setSuggestion(next,{changedIds:ids=[]}={}){suggestion=next;suggestionChangedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  function setFindings(next,{affectedIds:ids=[]}={}){findings=clone(Array.isArray(next)?next:[]);affectedIds=[...ids];rebuildAnnotations();scheduleOverlay();}
  // Design notices are badges on their objects; emphasis pulses the objects that hold an edit back.
  function setNotices(list=[]){noticeIds=new Map();for(const n of list)for(const id of n.objectIds??[])if(!noticeIds.has(id))noticeIds.set(id,n.id);scheduleOverlay();}
  function setEmphasis(ids=[]){emphasisIds=[...ids];scheduleOverlay();}
  function setCutaway(next){cutaway=Number.isInteger(next)?next:null;if(viewer&&project)viewer.setOptions(viewOptions(),{fit:false});rebuildAnnotations();scheduleOverlay();}
  // Frame a side of the house: the front gable end, or a corner that shows eaves and a gable together.
  function frameSide(view){if(!project)return;const front=project.shell.ridge==='width'?[0,-1]:[-1,0];const dir=view==='front'?[front[0]*1.5+(front[0]?0:-.85),front[1]*1.5+(front[1]?0:-.85),.65]:[front[0]*1.4+(front[0]?0:-1.1),front[1]*1.4+(front[1]?0:-1.1),.9];cancel();viewer.setPreset('iso',{direction:dir});scheduleOverlay();}
  function setUsableViewport(rect,options={}){viewer.setUsableViewport(rect,options);scheduleOverlay();}
  function focusSelection(next=selection){
    if(!next||!project)return false;
    const target=objectLocation(project,built,next.id);if(!target)return false;
    if(target.selection.level!==level)setFloor(target.selection.level);
    choose(target.selection);viewer.focusPoint(target.point);scheduleOverlay();return true;
  }
  function focusFinding(target){
    if(!target?.selection||!focusSelection(target.selection))return false;
    try{onFinding?.(clone({objectId:target.objectId,findingIds:[...target.findingIds],selection}));}catch(e){error(e);}
    return true;
  }
  function getSelectionDetails(next=selection){
    if(!next||!built)return null;
    const parts=physicalParts(built,next.id),part=parts[0]??null,piece=built.model.pieces.find(p=>p.id===next.id||p.id===part?.pieceId)??built.model.supports?.members?.find(p=>p.id===next.id||p.id===part?.pieceId)??null,outline=built.solids.outlines?.find(o=>o.id===next.id)??null,seam=built.model.seams?.find(s=>s.id===next.id)??null;
    const ids=new Set([next.id,...parts.flatMap(p=>[p.id,p.pieceId].filter(Boolean)),...(seam?participantIds(seam):[])]),seams=(built.model.seams??[]).filter(s=>s.id===next.id||participantIds(s).some(id=>ids.has(id))),connections=(built.model.connections??[]).filter(c=>itemIds(c).some(id=>ids.has(id))||participantIds(c).some(id=>ids.has(id)));
    return clone({selection:next,part,piece,parts,outline,seam,seams,connections});
  }
  function fit(){viewer.fit();scheduleOverlay();}
  function setAudience(next){if(!['home','builder'].includes(next))throw Error('Choose the home or builder audience.');const changed=next!==audience;audience=next;if(changed&&project&&built)setProject(project,built);else viewer.setOptions(viewOptions(),{fit:false});rebuildAnnotations();scheduleOverlay();}
  // A brief look inside: cut the house open at a floor and highlight new supports, then return.
  function peek(atLevel,ids=[],ms=1900){
    if(!project||inspection!=='house'||!project.architecture.floors.some(f=>f.level===atLevel))return false;
    clearTimeout(peekTimer);
    const cut=cutZ(atLevel);
    peekLevel=atLevel;viewer.setOptions({floorMode:'builder',floorLevel:atLevel,roofVisible:false,planCut:cut,highlightedSupportAssemblyIds:ids},{fit:false});rebuildAnnotations();scheduleOverlay();
    peekTimer=setTimeout(()=>{if(disposed)return;peekLevel=null;viewer.setOptions({...viewOptions(),highlightedSupportAssemblyIds:[]},{fit:false});rebuildAnnotations();scheduleOverlay();},ms);
    return true;
  }
  const captureView=()=>viewer.captureDisplayState();
  function restoreView(state){if(state)viewer.restoreDisplayState({...state,options:viewer.captureDisplayState().options});scheduleOverlay();}
  // Still images for the design package: the whole house from a preset, or one floor in plan.
  function captureImage({preset='iso',floorLevel=null,width=1200,height=800,type='image/png',quality}={}){
    const saved=viewer.captureDisplayState();
    try{
      const options=floorLevel?{...builderInspectionOptions('floor',floorLevel,false),planCut:cutZ(floorLevel),...displayOptions(),selectedId:null}:{...builderInspectionOptions('house',level,false),planCut:null,...displayOptions(),selectedId:null};
      viewer.setOptions(options,{fit:false});viewer.setPreset(floorLevel?'top':preset,preset==='iso'&&!floorLevel?{direction:[-1.2,-1.5,2]}:{});
      // The picture is framed for its own size, not for the part of the screen the panels leave free.
      return viewer.capture({width,height,fit:true,type,quality});
    }finally{viewer.restoreDisplayState(saved);scheduleOverlay();}
  }
  function getState(){drawOverlay();return {...viewer.getState(),level,lowerContext,inspection,tool,selection:clone(selection),snap:{...snap},preview:clone(preview),gesture:gesture?{kind:gesture.kind,moved:gesture.moved,command:clone(gesture.command)}:null,architecturalObjects:clone(screenObjects),handles:clone(screenHandles),findings:clone(screenFindings),findingMarkers:clone(screenFindings),findingGroups:clone(screenFindingGroups),findingPopover:openFindingGroup?{groupId:openFindingGroup}:null,proposedTargets:clone(screenProposalTargets),ghostPartIds:[...ghostPartIds],suggestion:suggestion?{changedIds:[...suggestionChangedIds],ghost:!comparisonActive,proposed:true}:null,comparison:comparisonActive?{changedIds:[...changedIds],ghost:Boolean(comparison)}:null,editingPlaneZ:planeZ()};}
  function dispose(){disposed=true;if(frame)cancelAnimationFrame(frame);cleanup.forEach(fn=>fn());overlay.remove();findingLayer.remove();viewer.dispose();}
  let carryCache={built:null,map:new Map()};
  function carriesNow(a){if(carryCache.built!==built)carryCache={built,map:new Map()};const key=JSON.stringify([a.id,a.position,a.start,a.end]);
    if(!carryCache.map.has(key)){let v=true;try{v=supportCarries(project,built,{assembly:a}).carries;}catch{}carryCache.map.set(key,v);}return carryCache.map.get(key);}
  function setPanelsAbove(show,{limitIn=panelSpanLimit}={}){panelsAbove=Boolean(show);panelSpanLimit=limitIn;scheduleOverlay();}
  return {setRoofWing,setPanelsAbove,setNotices,setEmphasis,setCutaway,frameSide,setAudience,peek,captureView,restoreView,captureImage,setProject,setFloor,setInspection,setTool,setSelection,setSnap,setPreset,setComparison,setSuggestion,setFindings,setUsableViewport,focusSelection,getSelectionDetails,getState,fit,dispose,worldToScreen,screenToWorld,pickAt,zoom:factor=>viewer.zoom(factor)};
}
