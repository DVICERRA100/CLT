// Architectural intent → sourced CLT, actual generic framing and conceptual
// timber members. A geometric contact is never a capacity or load-path result.
import {buildWithWallDomains,cloneState} from './model.mjs';
import {buildSolids,measurePrismVolume} from './solid.mjs';
import {createSupportContext} from './support-context.mjs';
import {validateSupportLayout,lineCoverage,SUPPORT_LINE_TOLERANCE_IN} from './support-geometry.mjs';
import {enclosureEdges,occupiedRectangles,shellAtLevel} from './footprint.mjs';
import {validateBuilderProject,builderSupportLevel,openingWall} from './builder-model.mjs';
import {planHeaders,openingCutouts,headerGeometry,openingHost,HEADER_BEARING_IN} from './builder-headers.mjs';
import {stairGeometry} from './builder-stairs.mjs';
import {hipRoofFraming} from './hip-framing.mjs';
import {beamAlongEdge} from './builder-wall-beams.mjs';
const EPS=1e-7,copy=v=>structuredClone(v),sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);
export const builderConstructionAssumptions=Object.freeze({framingDepthIn:3.5,studWidthIn:1.5,studSpacingIn:16,plateHeightIn:1.5,partitionHeaderDepthIn:3.5,headerBearingIn:HEADER_BEARING_IN,beamWidthIn:6,beamDepthIn:12,postWidthIn:6,cltPierWidthIn:24});
const axisOf=w=>Math.abs(w.b[0]-w.a[0])>EPS?0:1;
const extent=(polygon,axis)=>[Math.min(...polygon.map(p=>p[axis])),Math.max(...polygon.map(p=>p[axis]))];
const length=w=>Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]);
function clip(poly,axis,value,sign=1){if(!poly?.length)return [];const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],da=(a[axis]-value)*sign,db=(b[axis]-value)*sign;if(da<=EPS)out.push([...a]);if(da< -EPS&&db>EPS||da>EPS&&db< -EPS){const f=da/(da-db);out.push(a.map((v,j)=>v+(b[j]-v)*f));}}return out.filter((p,i)=>!i||Math.hypot(...p.map((v,j)=>v-out[i-1][j]))>EPS);}
function strip(poly,axis,lo,hi){return clip(clip(poly,axis,hi),axis,lo,-1);}
function area(poly){if(poly.length<3)return 0;let v=[0,0,0];for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];v[0]+=p[1]*q[2]-p[2]*q[1];v[1]+=p[2]*q[0]-p[0]*q[2];v[2]+=p[0]*q[1]-p[1]*q[0];}return Math.hypot(...v)/2;}
function bounds(poly){return Object.fromEntries([0,1,2].flatMap((axis)=>{const [lo,hi]=extent(poly,axis);return [[`${'xyz'[axis]}0`,lo],[`${'xyz'[axis]}1`,hi]];}));}
const provenance={kind:'chosen_construction_assumptions',interpretation:'Generic framing and timber sections are editable concept assumptions; grade, procurement stock, hardware, connections and capacities are unknown',structuralStatus:'NOT_EVALUATED',structuralApproval:false};
function meta(w,level){return {architecturalId:w.id,architecturalIds:[w.id],architecturalKind:'wall',floorLevel:level,storyIndex:level-1,ownerStoryIndex:level-1,construction:w.construction,bearing:w.bearing,structuralStatus:'NOT_EVALUATED',structuralApproval:false};}
function spanMeta(w,level,lo,hi,axis){return {...meta(w,level),architecturalRanges:[{id:w.id,a:copy(w.a),b:copy(w.b),axis,lo,hi}]};}
function finding(id,title,message,objectIds=[],severity='unverified',sources=[]){return {id,severity,title,message,objectIds,provenance:sources,structuralStatus:'NOT_EVALUATED',structuralApproval:false};}
function intervals(w){return w.construction==='mixed'?w.segments.map((s,i)=>({...s,index:i})): [{t0:0,t1:1,construction:w.construction,index:0}];}
function physicalIntervals(w){const axis=axisOf(w);return intervals(w).map(s=>{const a=w.a[axis]+(w.b[axis]-w.a[axis])*s.t0,b=w.a[axis]+(w.b[axis]-w.a[axis])*s.t1;return {...s,lo:Math.min(a,b),hi:Math.max(a,b),axis};});}
function lineDomain(w,level,context,lo,hi,{position,normal,depth,top,base,role='wall'}={}){const st=context.stories[level-1],axis=axisOf(w),perp=1-axis,t=depth??context.t,n=normal??1,pos=position??w.a[perp]-t/2,z0=base??st.baseZ,z1=top??st.clearTopZ,at=(u,z)=>axis===0?[u,pos,z]:[pos,u,z],extrusion=axis===0?[0,n*t,0]:[n*t,0,0];return {...spanMeta(w,level,lo,hi,axis),polygon:[at(lo,z0),at(hi,z0),at(hi,z1),at(lo,z1)],application:w.bearing==='candidate'?'bearing_wall':'wall',layup:context.state.wallPly,thickness:t,widthAxis:axis===0?[1,0,0]:[0,1,0],lengthAxis:[0,0,1],strongAxis:'vertical',extrusion,clipPlanes:[],regionId:`builder-${w.id}-${role}-${lo}-${hi}`,source:{...provenance,kind:'catalog_clt_conceptual_architecture',interpretation:'Sourced CLT thickness and panel stock; architectural boundary and all contacts remain conceptual'}};}
function box(id,b,m){const polygon=[[b.x0,b.y0,b.z1],[b.x1,b.y0,b.z1],[b.x1,b.y1,b.z1],[b.x0,b.y1,b.z1]],piece={id,...m,polygon,extrusion:[0,0,b.z0-b.z1],thickness:b.z1-b.z0,widthAxis:[1,0,0],lengthAxis:[0,0,1],strongAxis:m.application==='column'?'vertical':'along_member',operations:[],clipPlanes:[],bounds:{...b},footprintPolygon:polygon.map(p=>p.slice(0,2)),source:copy(provenance),status:'conceptual',material:'generic_timber',kind:m.application,structuralStatus:'NOT_EVALUATED',structuralApproval:false};piece.volumeIn3=measurePrismVolume(piece);piece.grossVolumeIn3=piece.volumeIn3;return piece;}
function addAssembly(w,level,context,segment,members,domains,frameAreas,{position,normal=1,base,top,prefix='interior'}={}){const A=builderConstructionAssumptions,{axis,lo,hi,construction}=segment,st=context.stories[level-1],z0=base??st.baseZ,z1=top??st.clearTopZ,len=hi-lo,perp=1-axis;if(len<=EPS||z1-z0<=EPS)return;
  const key=`builder-${w.id}-${prefix}-${segment.index}-${lo}-${hi}`,metadata={...spanMeta(w,level,lo,hi,axis),construction,supportAssemblyId:key,assemblyId:key},bbox=(start,end,width,low,high)=>{const p=position??w.a[perp]-width/2,q=p+normal*width;return axis===0?{x0:start,x1:end,y0:Math.min(p,q),y1:Math.max(p,q),z0:low,z1:high}:{x0:Math.min(p,q),x1:Math.max(p,q),y0:start,y1:end,z0:low,z1:high};};
  const member=(suffix,start,end,width,low,high,application,memberRole)=>{if(end-start<=EPS||high-low<=EPS)return;const b=bbox(start,end,width,low,high);members.set(`${key}-${suffix}`,box(`${key}-${suffix}`,b,{...metadata,application,memberRole,sectionWidthIn:width,sectionDepthIn:application==='beam'?high-low:end-start,lengthIn:application==='column'?high-low:end-start}));};
  const clt=(start,end,high,role)=>{if(end-start<=EPS)return;domains.push(lineDomain(w,level,context,start,end,{position,normal,top:high,base:z0,role:`${prefix}-${segment.index}-${role}`}));};
  if(construction==='clt'){clt(lo,hi,z1,'clt');return;}
  if(construction==='framed'){
    const plate=Math.min(A.plateHeightIn,(z1-z0)/4),stud=Math.min(A.studWidthIn,len/2),depth=A.framingDepthIn,frames=segment.frames??[];
    const zp0=z0+plate,zp1=z1-plate;
    member('plate-top',lo,hi,depth,z1-plate,z1,'beam','plate');
    if(!frames.length){
      member('plate-bottom',lo,hi,depth,z0,z0+plate,'beam','plate');
      const starts=[lo];for(let s=lo+A.studSpacingIn;s<hi-stud-EPS;s+=A.studSpacingIn)starts.push(s);if(hi-stud>lo+stud+EPS)starts.push(hi-stud);
      starts.forEach((s,i)=>member(`stud-${i+1}`,s,Math.min(s+stud,hi),depth,z0+plate,z1-plate,'column','stud'));
    }else{
      // An opening in a stud wall: king and jack studs each side, a header over it, cripples above (and below a window),
      // and the bottom plate left out across a door. The framing is counted like any other framing.
      let cursor=lo,n=0;
      for(const f of frames)if(f.z0<=zp0+EPS){if(f.lo>cursor+EPS)member(`plate-bottom-${++n}`,cursor,f.lo,depth,z0,z0+plate,'beam','plate');cursor=Math.max(cursor,f.hi);}
      if(hi>cursor+EPS)member(n?`plate-bottom-${++n}`:'plate-bottom',cursor,hi,depth,z0,z0+plate,'beam','plate');
      const zones=frames.map(f=>[f.lo-2*stud,f.hi+2*stud]),starts=[lo];for(let s=lo+A.studSpacingIn;s<hi-stud-EPS;s+=A.studSpacingIn)starts.push(s);if(hi-stud>lo+stud+EPS)starts.push(hi-stud);
      let sn=0;
      for(const s of starts){const e=Math.min(s+stud,hi);
        if(zones.some(([a,b])=>e>a+EPS&&s<b-EPS)){
          // Inside an opening's width: short studs over the header and under a sill.
          const f=frames.find(f=>s>=f.lo-EPS&&e<=f.hi+EPS);if(!f)continue;const top=f.z1+f.headerDepthIn;
          if(zp1-top>1)member(`cripple-${++sn}`,s,e,depth,top,zp1,'column','stud');
          if(f.z0>zp0+1)member(`cripple-${++sn}`,s,e,depth,zp0,f.z0-f.sillIn,'column','stud');
          continue;}
        member(`stud-${++sn}`,s,e,depth,zp0,zp1,'column','stud');}
      frames.forEach((f,i)=>{const k=i+1,top=f.z1+f.headerDepthIn;
        for(const [suffix,a,b,low,high] of [[`king-a-${k}`,f.lo-2*stud,f.lo-stud,zp0,zp1],[`king-b-${k}`,f.hi+stud,f.hi+2*stud,zp0,zp1],[`jack-a-${k}`,f.lo-stud,f.lo,zp0,f.z1],[`jack-b-${k}`,f.hi,f.hi+stud,zp0,f.z1]])member(suffix,Math.max(lo,a),Math.min(hi,b),depth,low,high,'column','stud');
        if(f.z0>zp0+1)member(`sill-${k}`,f.lo,f.hi,depth,f.z0-f.sillIn,f.z0,'beam','plate');
        // The header: a glulam piece sized for the load when the wall carries one, otherwise a flat framing member.
        const key2=`${key}-header-${k}`;member(`header-${k}`,Math.max(lo,f.lo-stud),Math.min(hi,f.hi+stud),f.headerWidthIn??depth,f.z1,Math.min(top,zp1),'beam','header');
        const m=members.get(key2);if(m){m.headerOpeningId=f.id;m.headerKind=f.glulam?'glulam':'framing';m.openingKind=f.kind;if(f.glulam)m.material='glulam';}
      });
    }
    frameAreas.set(key,{architecturalId:w.id,level,lengthIn:len,areaIn2:len*(z1-z0)});return;
  }
  const beamDepth=Math.min(A.beamDepthIn,(z1-z0)/2),beamBottom=z1-beamDepth;
  member('beam',lo,hi,A.beamWidthIn,beamBottom,z1,'beam','beam');
  if(construction==='beam_posts'){
    const p=Math.min(A.postWidthIn,len/3);member('post-a',lo,lo+p,A.postWidthIn,z0,beamBottom,'column','post');member('post-b',hi-p,hi,A.postWidthIn,z0,beamBottom,'column','post');
  }else if(construction==='beam_clt'){
    const pier=Math.min(A.cltPierWidthIn,len/4);clt(lo,lo+pier,beamBottom,'pier-a');clt(hi-pier,hi,beamBottom,'pier-b');
  }else throw Error(`Wall ${w.id}: unsupported construction ${construction}`);
}

// Horizontal boundaries own L-corner material; a terminating T boundary stops at the continuing wall face (shared by the
// wall members and the beam assemblies derived from walls, so both end at the same place).
function wallDepthAt(context,w,at){const s=physicalIntervals(w).find(s=>at>=s.lo-EPS&&at<=s.hi+EPS);return s?.construction==='framed'?3.5:s?.construction==='clt'?context.t:6;}
function trimSegment(project,context,w,segment,floor){let {lo,hi,axis}=segment;const pos=w.a[1-axis],rects=occupiedRectangles(shellAtLevel(project.shell,floor.level),{wallInsetIn:context.t}),domain=rects.find(r=>pos>=(axis===0?r.y0:r.x0)-EPS&&pos<=(axis===0?r.y1:r.x1)+EPS&&lo<(axis===0?r.x1:r.y1)-EPS&&hi>(axis===0?r.x0:r.y0)+EPS);if(domain){lo=Math.max(lo,axis===0?domain.x0:domain.y0);hi=Math.min(hi,axis===0?domain.x1:domain.y1);}
    for(const other of floor.walls){if(other.id===w.id||other.source==='exterior'||axisOf(other)===axis)continue;const cross=other.a[axis],q0=Math.min(other.a[1-axis],other.b[1-axis]),q1=Math.max(other.a[1-axis],other.b[1-axis]);if(pos<q0-EPS||pos>q1+EPS)continue;const continuing=pos>q0+EPS&&pos<q1-EPS,owns=continuing||axis===1;if(!owns)continue;
      // An open edge has no wall in it, but a beam above it stands in for one: a wall that runs into it stops at the beam's face.
      const depth=other.open?beamAlongEdge(project,floor.level,other,pos)?.beam.width:wallDepthAt(context,other,pos);if(!depth)continue;const half=depth/2;if(Math.abs(lo-cross)<EPS)lo+=half;if(Math.abs(hi-cross)<EPS)hi-=half;}
    return {...segment,lo,hi};}
// The support assembly a run of load-bearing walls stands for: one representation (support-geometry assemblies) for
// every support line, whether the owner drew it as a wall or a beam. A stud or CLT wall is a bearing wall; a wall built
// as a beam on posts or on CLT ends is a beam, with its posts at the ends.
function wallLineAssembly(g,{id,supportedFloor,axisName,start,end,wallPly}){
  return {id,supportedFloor,kind:['clt','framed'].includes(g.construction)?'bearing_wall':'beam_columns',axis:axisName,position:g.position,start,end,...(g.construction==='clt'?{layup:wallPly}:g.construction==='framed'?{layup:'framed'}:{beam:{material:'generic_timber',width:6,depth:12},columns:g.construction==='beam_clt'?[]:[{id:`${id}-a`,at:start+3,material:'generic_timber',width:6,depth:6},{id:`${id}-b`,at:end-3,material:'generic_timber',width:6,depth:6}]})};
}
// Full transverse candidate boundaries are translated into the existing bay
// engine. Its geometric/section validation is retained; no capacity is added.
function deriveSupports(project,context,findings){const state=cloneState(project.shell),mapped=new Map(),bindings=new Map(),interiorAt=level=>occupiedRectangles(shellAtLevel(state,level),{wallInsetIn:context.t});
  for(const floor of project.architecture.floors){
    const eligible=floor.walls.filter(w=>w.source!=='exterior'&&!w.open&&w.bearing==='candidate'&&['clt','framed','beam_posts','beam_clt'].includes(w.construction)),groups=[],partial=[];
    for(const w of eligible){const axis=axisOf(w),lo=Math.min(w.a[axis],w.b[axis]),hi=Math.max(w.a[axis],w.b[axis]);let g=groups.find(g=>g.axis===axis&&Math.abs(g.position-w.a[1-axis])<EPS&&g.construction===w.construction&&lo<=g.hi+EPS&&hi>=g.lo-EPS);if(!g){g={axis,position:w.a[1-axis],construction:w.construction,lo,hi,walls:[]};groups.push(g);}g.lo=Math.min(g.lo,lo);g.hi=Math.max(g.hi,hi);g.walls.push(w);}
    // Coalesce a bridge inserted after two existing subgroups.
    for(let i=0;i<groups.length;i++)for(let j=groups.length-1;j>i;j--){const a=groups[i],b=groups[j];if(a.axis===b.axis&&Math.abs(a.position-b.position)<EPS&&a.construction===b.construction&&a.lo<=b.hi+EPS&&a.hi>=b.lo-EPS){a.lo=Math.min(a.lo,b.lo);a.hi=Math.max(a.hi,b.hi);a.walls.push(...b.walls);groups.splice(j,1);}}
    for(const g of groups){const roof=floor.level===state.storyHeights.length,axisName=g.axis===0?'length':'width',inside=r=>{const perpLo=g.axis===0?r.y0:r.x0,perpHi=g.axis===0?r.y1:r.x1;return g.position>perpLo+3+EPS&&g.position<perpHi-3-EPS;},domain=interiorAt(floor.level).find(r=>{const lo=g.axis===0?r.x0:r.y0,hi=g.axis===0?r.x1:r.y1;return g.lo<=lo+EPS&&g.hi>=hi-EPS&&inside(r);});
      // A floor wall that stops short may still meet other supports on its line; those are joined after the full lines.
      if(!domain&&!roof&&axisName!==state.floorAxis){const d=interiorAt(floor.level).find(r=>inside(r)&&g.hi>(g.axis===0?r.x0:r.y0)+EPS&&g.lo<(g.axis===0?r.x1:r.y1)-EPS);if(d)partial.push({g,d,axisName});}
      if(!domain||roof&&g.construction==='beam_clt')continue;
      if(!roof&&axisName===state.floorAxis)continue;
      if(roof&&!context.roofDomains.some(d=>Math.abs(d.lengthAxis[g.axis])<EPS))continue;
      const start=Math.max(g.lo,g.axis===0?domain.x0:domain.y0),end=Math.min(g.hi,g.axis===0?domain.x1:domain.y1),id=`architecture-${floor.level}-${g.walls.map(w=>w.id).sort().join('-')}`,supportedFloor=roof?'roof':floor.level+1;
      if(id.length>128)continue;
      const assembly=wallLineAssembly(g,{id,supportedFloor,axisName,start,end,wallPly:state.wallPly});
      const existing=state.supportLayout.assemblies.find(a=>a.kind===assembly.kind&&a.supportedFloor===supportedFloor&&a.axis===axisName&&Math.abs(a.position-g.position)<EPS&&Math.abs(a.start-start)<EPS&&Math.abs(a.end-end)<EPS);
      if(existing){bindings.set(existing.id,{floor,walls:g.walls});g.walls.forEach(w=>mapped.set(w.id,existing.id));continue;}
      const next=copy(state.supportLayout);next.assemblies.push(assembly);
      try{validateSupportLayout(next,state);state.supportLayout=next;bindings.set(id,{floor,walls:g.walls});g.walls.forEach(w=>mapped.set(w.id,id));}
      catch(error){findings.push(finding(`support-map-${id}`,'Candidate bearing transfer remains unresolved',`The complete line cannot enter panel-bay geometry: ${error.message}. The architectural assembly remains visible with no inferred span reduction.`,g.walls.map(w=>w.id)));}
    }
    joinPartialLines(floor,partial,state,findings,mapped,bindings);
    deriveWallBeams(project,context,floor,groups,state,mapped,bindings);
  }
  return {state,mapped,bindings};
}
/**
 * One path for beams: a load-bearing floor wall built as a beam (on posts, or on CLT ends) that no complete line took
 * becomes the same beam assembly the support engine builds for every other beam, so its members, quantities and support
 * line come from one place. It keeps exactly the size and ends its wall members always had: the beam ends where the wall
 * members would (trimSegment), 6″ wide and up to 12″ deep, with a post at each end up to 6″ along the line. Only single
 * walls on floors are taken this way: a roof beam follows the roof faces and split walls would join into one beam, both
 * of which change what was measured before. One the engine can't place (it would overlap a support) stays as it was.
 */
function deriveWallBeams(project,context,floor,groups,state,mapped,bindings){
  if(floor.level>=state.storyHeights.length)return;
  const A=builderConstructionAssumptions,st=context.stories[floor.level-1];
  for(const g of groups){if(!['beam_posts','beam_clt'].includes(g.construction)||g.walls.length!==1||mapped.has(g.walls[0].id))continue;
    const w=g.walls[0],{lo:start,hi:end}=trimSegment(project,context,w,{lo:g.lo,hi:g.hi,axis:g.axis,construction:g.construction,index:0},floor),len=end-start;
    if(len<=EPS||st.clearTopZ-st.baseZ<=EPS)continue;
    const id=`architecture-${floor.level}-${w.id}`,axisName=g.axis===0?'length':'width',p=Math.min(A.postWidthIn,len/3),post=(suffix,at)=>({id:`${id}-${suffix}`,at,material:'generic_timber',width:g.axis===0?p:A.postWidthIn,depth:g.axis===0?A.postWidthIn:p});
    const assembly={id,supportedFloor:floor.level+1,kind:'beam_columns',axis:axisName,position:g.position,start,end,beam:{material:'generic_timber',width:A.beamWidthIn,depth:Math.min(A.beamDepthIn,(st.clearTopZ-st.baseZ)/2)},
      columns:g.construction==='beam_posts'?[post('a',start+p/2),post('b',end-p/2)]:[]};
    if(id.length>128||state.supportLayout.assemblies.some(a=>a.id===id))continue;
    const next=copy(state.supportLayout);next.assemblies.push(assembly);
    try{validateSupportLayout(next,state);state.supportLayout=next;bindings.set(id,{floor,walls:[w]});mapped.set(w.id,id);}catch{}
  }
}
/**
 * Load-bearing walls that stop short of reaching across the floor still carry the panels above when other supports
 * continue their line wall to wall: a beam the owner drew that ends at the wall, or another wall built another way.
 * Each such wall joins the support layout as its own assembly on that line (support-geometry joins collinear members).
 * Nothing is mapped when the line still has a gap, or when the line already reaches across without it. A stud wall
 * running on under a beam is mapped only where the beam isn't (the beam rests on it there); a CLT wall or a beam wall
 * that would overlap a support already on the line stays as it is.
 */
function joinPartialLines(floor,partial,state,findings,mapped,bindings){
  const lines=[];
  const same=(r,s)=>['x0','x1','y0','y1'].every(k=>Math.abs(r[k]-s[k])<EPS);
  for(const p of partial){const l=lines.find(l=>same(l.d,p.d)&&l.g[0].axis===p.g.axis&&Math.abs(l.g[0].position-p.g.position)<=SUPPORT_LINE_TOLERANCE_IN+EPS);if(l)l.g.push(p.g);else lines.push({d:p.d,axisName:p.axisName,g:[p.g]});}
  for(const line of lines){
    const q=line.g[0].axis,lo=q===0?line.d.x0:line.d.y0,hi=q===0?line.d.x1:line.d.y1,position=line.g[0].position,supportedFloor=floor.level+1;
    const others=state.supportLayout.assemblies.filter(a=>a.supportedFloor===supportedFloor&&a.axis===line.axisName&&Math.abs(a.position-position)<=SUPPORT_LINE_TOLERANCE_IN+EPS&&a.end>lo+EPS&&a.start<hi-EPS).map(a=>[a.start,a.end]);
    const reaches=list=>lineCoverage(list).some(([s,e])=>s<=lo+EPS&&e>=hi-EPS);
    if(reaches(others))continue;
    const pieces=[];
    for(const g of [...line.g].sort((m,n)=>m.lo-n.lo)){let parts=[[Math.max(g.lo,lo),Math.min(g.hi,hi)]];
      for(const [s,e] of others)parts=parts.flatMap(([a,b])=>e<=a+EPS||s>=b-EPS?[[a,b]]:[[a,Math.min(b,s)],[Math.max(a,e),b]].filter(([x,y])=>y-x>SUPPORT_LINE_TOLERANCE_IN));
      const whole=parts.length===1&&Math.abs(parts[0][0]-Math.max(g.lo,lo))<EPS&&Math.abs(parts[0][1]-Math.min(g.hi,hi))<EPS;
      if(!parts.length||!whole&&g.construction!=='framed')continue;
      const base=`architecture-${floor.level}-${g.walls.map(w=>w.id).sort().join('-')}`;
      parts.forEach(([start,end],k)=>pieces.push({g,start,end,id:k?`${base}-part-${k+1}`:base}));}
    if(!pieces.length||pieces.some(p=>p.id.length>128)||!reaches([...others,...pieces.map(p=>[p.start,p.end])]))continue;
    const next=copy(state.supportLayout),bound=[];
    for(const p of pieces){const assembly=wallLineAssembly(p.g,{id:p.id,supportedFloor,axisName:line.axisName,start:p.start,end:p.end,wallPly:state.wallPly});
      const existing=state.supportLayout.assemblies.find(a=>a.kind===assembly.kind&&a.supportedFloor===supportedFloor&&a.axis===line.axisName&&Math.abs(a.position-p.g.position)<EPS&&Math.abs(a.start-p.start)<EPS&&Math.abs(a.end-p.end)<EPS);
      if(existing)bound.push({id:existing.id,g:p.g});else{next.assemblies.push(assembly);bound.push({id:p.id,g:p.g});}}
    try{validateSupportLayout(next,state);state.supportLayout=next;
      for(const {id,g} of bound){bindings.set(id,{floor,walls:g.walls});g.walls.forEach(w=>{if(!mapped.has(w.id))mapped.set(w.id,id);});}}
    catch(error){const ids=[...new Set(pieces.flatMap(p=>p.g.walls.map(w=>w.id)))];findings.push(finding(`support-map-${pieces[0].id}`,'Candidate bearing transfer remains unresolved',`The walls and supports on this line cannot enter panel-bay geometry together: ${error.message}. The architectural assemblies remain visible with no inferred span reduction.`,ids));}
  }
}

/**
 * preview: a live slider preview may hold the seam layout (seamModes) and reuse solids of pieces that only moved.
 * Builds that are kept never pass it, so they stay deterministic.
 */
export function buildBuilderProject(input,catalog,joints,{seamModes=null,preview=false}={}){validateBuilderProject(input);const project=copy(input),headers=planHeaders(project),headerById=new Map(headers.map(h=>[h.openingId,h])),findings=[],context={...createSupportContext(project.shell,{layupThickness:Object.fromEntries(catalog.map(p=>[p.layup,p.thickness_in]))}),state:project.shell},members=new Map(),additionalDomains=[],frameAreas=new Map(),edges=enclosureEdges(project.shell),derived=deriveSupports(project,context,findings),exteriorChanges=new Set(),retainedSupports=new Map(project.shell.supportLayout.assemblies.map(a=>[a.id,a]));
  // Horizontal boundaries own L-corner material; a terminating T boundary
  // stops at the continuing wall face. This is a conceptual butt interface,
  // without positive-volume purchases at ordinary perpendicular room corners.
  // The openings in a stud wall, as frames for addAssembly: where they are across the wall and how deep their header is.
  function framedFrames(w,level,lo,hi){
    const floor=project.architecture.floors[level-1],st=context.stories[level-1],q=axisOf(w);if(!floor||!st)return [];
    return (floor.openings??[]).filter(o=>openingWall(floor,o)?.id===w.id).map(o=>{
      const l=o.center[q]-o.width/2,h=o.center[q]+o.width/2;if(h<=lo+EPS||l>=hi-EPS)return null;
      const hd=headerById.get(o.id),glulam=Boolean(hd?.ok&&!hd.framing),z0=st.baseZ+o.sill;
      return {id:o.id,lo:l,hi:h,z0,z1:z0+o.height,kind:o.kind,glulam,headerDepthIn:glulam?hd.depthIn:builderConstructionAssumptions.partitionHeaderDepthIn,headerWidthIn:glulam?hd.widthIn:undefined,sillIn:builderConstructionAssumptions.plateHeightIn};
    }).filter(Boolean).sort((a,b)=>a.lo-b.lo);
  }
  function wallDepth(w,at){const s=physicalIntervals(w).find(s=>at>=s.lo-EPS&&at<=s.hi+EPS);return s?.construction==='framed'?3.5:s?.construction==='clt'?context.t:6;}
  const trimInterior=(w,segment,floor)=>trimSegment(project,context,w,segment,floor);
  for(const floor of project.architecture.floors){for(const w of floor.walls){if(w.source==='exterior'||w.open)continue;const mapped=derived.mapped.has(w.id);if(mapped&&!['beam_clt','framed'].includes(w.construction))continue;for(const raw of physicalIntervals(w)){const segment=trimInterior(w,raw,floor),oldKeys=new Set(members.keys());addAssembly(w,floor.level,context,raw.construction==='framed'?{...segment,frames:framedFrames(w,floor.level,segment.lo,segment.hi)}:segment,members,additionalDomains,frameAreas);if(mapped&&w.construction!=='framed')for(const key of members.keys())if(!oldKeys.has(key))members.delete(key);
      if(raw.construction==='framed'){for(const [key,value]of frameAreas)if(value.architecturalId===w.id&&key.includes(`-${segment.index}-${segment.lo}-${segment.hi}`)){value.lengthIn=raw.hi-raw.lo;value.areaIn2=value.lengthIn*context.stories[floor.level-1].clearHeight;}}
    }}
    for(const col of floor.columns){const st=context.stories[floor.level-1],b={x0:col.point[0]-col.width/2,x1:col.point[0]+col.width/2,y0:col.point[1]-col.depth/2,y1:col.point[1]+col.depth/2,z0:st.baseZ,z1:st.clearTopZ},id=`builder-column-${col.id}`;members.set(id,box(id,b,{architecturalId:col.id,architecturalIds:[col.id],architecturalKind:'column',floorLevel:floor.level,storyIndex:floor.level-1,ownerStoryIndex:floor.level-1,construction:'column',memberRole:'post',application:'column',columnId:col.id,supportAssemblyId:id,sectionWidthIn:col.width,sectionDepthIn:col.depth,lengthIn:st.clearHeight}));}
  }
  function transform(d){const floor=project.architecture.floors[d.storyIndex??0];if(!floor)return [d];const axis=Math.abs(d.widthAxis[0])>.5?0:1,perp=1-axis,pos=d.polygon[0][perp],[lo,hi]=extent(d.polygon,axis),possible=floor.walls.filter(w=>w.source==='exterior'&&axisOf(w)===axis&&Math.abs(w.a[perp]-pos)<EPS&&Math.max(w.a[axis],w.b[axis])>lo+EPS&&Math.min(w.a[axis],w.b[axis])<hi-EPS);
    if(!possible.length)return [d];const center=(lo+hi)/2,main=possible.find(w=>center>=Math.min(w.a[axis],w.b[axis])-EPS&&center<=Math.max(w.a[axis],w.b[axis])+EPS)??possible[0],edge=edges.find(e=>e.id===main.exteriorId),metadata={...meta(main,floor.level),architecturalIds:possible.map(w=>w.id),architecturalRanges:possible.map(w=>({id:w.id,a:copy(w.a),b:copy(w.b),axis,lo:Math.min(w.a[axis],w.b[axis]),hi:Math.max(w.a[axis],w.b[axis])})),exteriorSegmentId:main.exteriorId,...(edge?{exteriorSegmentStart:edge.start,exteriorSegmentEnd:edge.end,exteriorSegmentInwardNormal:edge.inwardNormal,editableFootprintWallId:edge.editableFootprintWallId}: {})};
    if(d.application==='gable'||possible.every(w=>w.construction==='clt'))return [{...d,...metadata,construction:'clt'}];
    const ranges=possible.flatMap(w=>physicalIntervals(w).map(s=>({...s,w}))),cuts=[lo,hi,...ranges.flatMap(r=>[Math.max(lo,r.lo),Math.min(hi,r.hi)])].filter(v=>v>=lo-EPS&&v<=hi+EPS).sort((a,b)=>a-b).filter((v,i,a)=>!i||Math.abs(v-a[i-1])>EPS),out=[],st=context.stories[floor.level-1];
    for(let i=0;i<cuts.length-1;i++){const start=cuts[i],end=cuts[i+1],r=ranges.find(r=>(start+end)/2>r.lo-EPS&&(start+end)/2<r.hi+EPS),polygon=strip(d.polygon,axis,start,end),rawDomain=strip(d.rawDomain??d.polygon,axis,start,end),suffix=`${d.regionId}-architecture-${i}`;if(area(polygon)<=EPS)continue;
      const mm=r?spanMeta(r.w,floor.level,start,end,axis):metadata;
      if(!r||r.construction==='clt'){out.push({...d,...mm,polygon,rawDomain,regionId:suffix,construction:'clt'});continue;}
      exteriorChanges.add(r.w.id);const normal=Math.sign(d.extrusion[perp]);addAssembly(r.w,floor.level,context,{...r,lo:start,hi:end,frames:r.construction==='framed'?framedFrames(r.w,floor.level,start,end):[]},members,out,frameAreas,{position:pos,normal,base:st.baseZ,top:st.wallTopZ,prefix:suffix});
      // Existing custom walls and recess returns may contain roof infill in the
      // same domain. Keep their real above-wall prism, with its original clips.
      const upper=clip(rawDomain,2,st.wallTopZ,-1);if(area(upper)>EPS)out.push({...d,...mm,polygon:upper,rawDomain:upper,application:'gable',regionId:`${suffix}-retained-infill`,construction:'clt'});
    }return out;
  }
  // Each stair cuts its stairwell out of the floor above (owned by the story below that slab).
  const floorOpenings=project.architecture.floors.flatMap(f=>(f.stairs??[]).flatMap(st=>stairGeometry(project.shell,f.level,st).openings.map(r=>({...r,storyIndex:f.level-1,stairId:st.id}))));
  // Doors, windows and garage doors are machined out of their wall panels (openings-cut.mjs); a CLT wall also gets a glulam
  // header in a pocket over each opening, which is counted with the timber.
  const cutouts=openingCutouts(project,{stories:context.stories,edges,thicknessIn:context.t,headers});
  for(const floor of project.architecture.floors)for(const o of floor.openings??[]){
    const h=headerById.get(o.id),host=h?.ok&&!h.framing?openingHost(project,floor.level,o):null;if(host?.kind!=='clt')continue;
    const g=headerGeometry(project,floor,o,host,h,{st:context.stories[floor.level-1],edges,thicknessIn:context.t}),q=g.axis,id=`builder-header-${o.id}`,[p0,p1]=g.plane;
    const b=q===0?{x0:g.lo,x1:g.hi,y0:p0,y1:p1,z0:g.z0,z1:g.z1}:{x0:p0,x1:p1,y0:g.lo,y1:g.hi,z0:g.z0,z1:g.z1},w=host.wall;
    const m=box(id,b,{...meta(w,floor.level),construction:'clt',application:'beam',memberRole:'header',supportAssemblyId:id,assemblyId:id,sectionWidthIn:g.widthIn,sectionDepthIn:g.depthIn,lengthIn:g.hi-g.lo});
    m.material='glulam';m.headerOpeningId=o.id;m.headerKind='glulam';m.openingKind=o.kind;members.set(id,m);
  }
  const model=buildWithWallDomains(derived.state,catalog,joints,{transform,additionalDomains,floorOpenings,seamModes,cutouts});
  for(const [id,binding] of derived.bindings){if(retainedSupports.has(id))continue;const {floor,walls}=binding,axis=axisOf(walls[0]),ranges=walls.map(w=>({id:w.id,a:copy(w.a),b:copy(w.b),axis,lo:Math.min(w.a[axis],w.b[axis]),hi:Math.max(w.a[axis],w.b[axis])}));for(const p of [...model.pieces,...model.supports.members,...model.regions])if(p.supportAssemblyId===id||p.assemblyId===id){const [lo,hi]=extent(p.polygon,axis),middle=(lo+hi)/2,w=walls.find(w=>middle>=Math.min(w.a[axis],w.b[axis])-EPS&&middle<=Math.max(w.a[axis],w.b[axis])+EPS)??walls[0];Object.assign(p,meta(w,floor.level),{architecturalIds:walls.map(w=>w.id),architecturalRanges:ranges,...(['beam','column'].includes(p.application)?{memberRole:p.application==='beam'?'beam':'post'}:{})});}}
  // Retained members remain selectable by their source assembly, even when an
  // architectural candidate reuses its bearing line. This adds display metadata
  // without changing source geometry, member identities or purchase quantities.
  for(const p of [...model.pieces,...model.supports.members,...model.regions]){const a=retainedSupports.get(p.supportAssemblyId??p.assemblyId);if(a)Object.assign(p,{supportAssemblyId:a.id,assemblyId:a.id,floorLevel:builderSupportLevel(project,a),...(['beam','column'].includes(p.application)?{memberRole:p.application==='beam'?'beam':'post'}:{})});}
  model.supports.members.push(...members.values());model.supports.active=model.supports.active||members.size>0||additionalDomains.length>0;
  // A hip roof's panels end at its hips and ridge, so the beams under those lines and the posts where they meet are
  // added as conceptual members (hip-framing.mjs). They do not change panel bays or the panel takeoff.
  const hip=hipRoofFraming(project,context);if(hip.active){model.supports.members.push(...hip.members);model.supports.active=true;}
  model.builder={version:1,headers,assumptions:copy(builderConstructionAssumptions),derivedSupportIds:[...derived.bindings.keys()],exteriorChangedIds:[...exteriorChanges],loadChainComplete:false};
  if(exteriorChanges.size){model.joint.excludedJoints.push('architectural assembly transitions and retained CLT roof-infill horizontal interfaces');model.review.push('Changed exterior boundaries retain CLT roof infill. Assembly transitions, infill transfer, weather enclosure and connections are unresolved; no engineered opening is inferred.');}
  const solids=buildSolids(model,{reuseMoved:preview}),byId=new Map([...model.pieces,...model.supports.members].map(p=>[p.id,p]));for(const part of solids.parts){const p=byId.get(part.pieceId??part.id)??(part.participantIds?.map(id=>byId.get(id)).filter(Boolean)[0]);if(p)for(const key of ['architecturalId','architecturalIds','architecturalRanges','architecturalKind','floorLevel','storyIndex','ownerStoryIndex','supportAssemblyId','assemblyId','supportedFloor','columnId','construction','bearing','memberRole','headerKind','headerOpeningId','openingKind','exteriorSegmentId','exteriorSegmentStart','exteriorSegmentEnd','exteriorSegmentInwardNormal','editableFootprintWallId','hipRole','roofWingId'])if(p[key]!==undefined)part[key]=copy(p[key]);}
  model.totals.physicalCltVolumeIn3=solids.totals.cltVolumeIn3;model.totals.removedVolumeIn3=solids.totals.removedVolumeIn3;
  const frameParts=solids.parts.filter(p=>['stud','plate'].includes(p.memberRole)||p.memberRole==='header'&&p.headerKind==='framing'),headerParts=solids.parts.filter(p=>p.memberRole==='header'),timberParts=solids.parts.filter(p=>['glulam','generic_timber'].includes(p.material)&&!['stud','plate','header'].includes(p.memberRole)),framing={partitionAreaFt2:sum([...frameAreas.values()],f=>f.areaIn2)/144,wallLengthFt:sum([...frameAreas.values()],f=>f.lengthIn)/12,studCount:frameParts.filter(p=>p.memberRole==='stud').length,plateCount:frameParts.filter(p=>p.memberRole==='plate').length,memberCount:frameParts.length,volumeIn3:sum(frameParts,p=>p.volumeIn3),stockCount:null,source:copy(provenance)},timber={beamCount:timberParts.filter(p=>p.application==='beam').length,postCount:timberParts.filter(p=>p.application==='column').length,memberCount:timberParts.length,volumeIn3:sum(timberParts,p=>p.volumeIn3),beamVolumeIn3:sum(timberParts.filter(p=>p.application==='beam'),p=>p.volumeIn3),postVolumeIn3:sum(timberParts.filter(p=>p.application==='column'),p=>p.volumeIn3),hipFraming:hip.summary?copy(hip.summary):null,stockCount:null,source:copy(provenance)},clt={installedFt2:model.totals.installedFt2,purchasedFt2:model.totals.purchasedFt2,stockCount:model.totals.stockCount,partialStockCount:model.totals.partialStockCount,pieceCount:model.pieces.length,cutCount:sum(model.stocks,s=>s.cuts),physicalVolumeIn3:solids.totals.cltVolumeIn3,takeoffComplete:model.takeoffComplete,unassignedPieceIds:[...model.bad],source:{kind:'catalog_stock',catalogVersion:model.catalogVersion,provenance:catalog.flatMap(p=>p.provenance??[])}};
  const stairs=project.architecture.floors.flatMap(f=>(f.stairs??[]).map(st=>{const g=stairGeometry(project.shell,f.level,st);return {id:st.id,fromLevel:f.level,toLevel:f.level+1,risers:g.risers,riserIn:g.riserIn,treads:g.treads,treadIn:g.treadIn,landing:g.landing,shape:g.shape,landingAt:g.landingAt,runIn:g.runIn,widthIn:g.widthIn,openingLengthIn:g.openingLengthIn,
    footprintIn:[g.footprint.x1-g.footprint.x0,g.footprint.y1-g.footprint.y0],openingIn:[g.opening.x1-g.opening.x0,g.opening.y1-g.opening.y0],openingAreaFt2:g.openings.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0)/144};}));
  // Doors, windows and garage doors: machined out of the panels, framed in stud walls, headed in CLT and bearing walls.
  const openingList=project.architecture.floors.flatMap(f=>(f.openings??[]).map(o=>({id:o.id,level:f.level,kind:o.kind,style:o.style??null,widthIn:o.width,heightIn:o.height,sillIn:o.sill}))),
    openings={count:openingList.length,list:openingList,panelCutCount:model.cutouts.length,cutoutFt2:model.totals.cutoutFt2??0,offcutFt2:model.totals.cutoutOffcutFt2??0,reusableOffcutFt2:model.totals.cutoutReusableFt2??0,cutPieceIds:[...new Set(model.cutouts.map(c=>c.pieceId))],
      headerCount:headerParts.length,glulamHeaderCount:headerParts.filter(p=>p.headerKind==='glulam').length,framingHeaderCount:headerParts.filter(p=>p.headerKind==='framing').length,glulamHeaderVolumeIn3:sum(headerParts.filter(p=>p.headerKind==='glulam'),p=>p.volumeIn3),
      headers:headers.map(h=>({...h,checks:undefined})),status:'conceptual',structuralStatus:'NOT_EVALUATED',structuralApproval:false};
  const quantities={clt,framing,timber,stairs,openings,framedPartitionAreaFt2:framing.partitionAreaFt2,timberVolumeIn3:timber.volumeIn3,beamCount:timber.beamCount,postCount:timber.postCount,totals:{...model.totals,framedPartitionAreaFt2:framing.partitionAreaFt2,framingVolumeIn3:framing.volumeIn3,timberVolumeIn3:timber.volumeIn3,beamCount:timber.beamCount,postCount:timber.postCount},structuralStatus:'NOT_EVALUATED',structuralApproval:false};
  const relationships=[];for(const floor of project.architecture.floors){for(const w of floor.walls){const own=solids.parts.filter(p=>p.architecturalIds?.includes(w.id)),assemblyId=derived.mapped.get(w.id),lines=model.supports.bearingLines.filter(l=>l.assemblyId===assemblyId),bays=model.supports.bays.filter(b=>JSON.stringify(b.bearingIds??b.endBearings??[]).includes(assemblyId??'__never__')),bearing=w.bearing==='candidate',carries=Boolean(assemblyId)&&(!lines.length||lines.some(l=>l.eligibleForPanelBays)),boundary={id:`relationship-${w.id}`,architecturalId:w.id,objectIds:[w.id],kind:'wall',level:floor.level,construction:w.construction,bearing:w.bearing,memberIds:own.map(p=>p.id),derivedAssemblyId:assemblyId??null,panelBayIds:bays.map(b=>b.id),bearingLineIds:lines.map(l=>l.id),eligibleForPanelBays:lines.some(l=>l.eligibleForPanelBays),supportedFloor:floor.level<project.shell.storyHeights.length?floor.level+1:'roof',loadChainComplete:false,structuralStatus:'NOT_EVALUATED',structuralApproval:false,contactStatus:carries?'geometric_bearing_line_only':w.source==='exterior'?'shell_boundary_conceptual_contact':bearing?'partial_or_unmapped_transfer_unresolved':'nonbearing_partition'};relationships.push(boundary);
      if(bearing&&w.source!=='exterior')findings.push(finding(`bearing-${w.id}`,carries?'Candidate bearing line affects panel bays':'Candidate support needs a transfer strategy',carries?'The full line participates in geometric panel bays with real end seams. Beam/post sections, bearing lengths, loads, joints, alignment below and foundations have not been evaluated.':'This boundary is real construction geometry but has no complete applicable transverse bearing line; panel spans are unchanged and load transfer remains unresolved.',[w.id],'unverified'));
      if(exteriorChanges.has(w.id))findings.push(finding(`exterior-${w.id}`,'Exterior assembly and roof infill need design','The selected boundary replaces the shell wall below its story datum. Existing CLT roof infill remains; its support, new assembly interfaces, weather enclosure, and any opening design are unresolved.',[w.id]));
    }
    for(const col of floor.columns)relationships.push({id:`relationship-${col.id}`,architecturalId:col.id,objectIds:[col.id],kind:'column',level:floor.level,memberIds:solids.parts.filter(p=>p.architecturalId===col.id).map(p=>p.id),contactStatus:'column_transfer_unresolved',loadChainComplete:false,structuralStatus:'NOT_EVALUATED',structuralApproval:false});
    for(const room of floor.rooms)relationships.push({id:`relationship-${room.id}`,architecturalId:room.id,kind:'room',level:floor.level,wallIds:floor.walls.filter(w=>w.roomIds.includes(room.id)).map(w=>w.id),materialQuantityMode:'boundary_assemblies_only'});
    for(const zone of floor.zones)relationships.push({id:`relationship-${zone.id}`,architecturalId:zone.id,kind:'zone',level:floor.level,materialQuantityMode:'constraint_outline_only',structuralStatus:'NOT_EVALUATED'});
  }
  for(const a of retainedSupports.values()){const level=builderSupportLevel(project,a),own=solids.parts.filter(p=>p.supportAssemblyId===a.id),lines=model.supports.bearingLines.filter(l=>l.assemblyId===a.id),bays=model.supports.bays.filter(b=>(b.endBearings??[]).some(e=>e.assemblyId===a.id||e.assemblyIds?.includes(a.id))),loadPath=model.supports.loadPath.assemblies.find(p=>p.assemblyId===a.id),flags=model.supports.loadPath.flags.filter(f=>f.assemblyId===a.id);
    relationships.push({id:`relationship-${a.id}`,supportAssemblyId:a.id,assemblyId:a.id,objectIds:[a.id],kind:'support',supportKind:a.kind,level,supportedFloor:a.supportedFloor,targetKind:a.supportedFloor==='roof'?'roof':'floor',memberIds:own.map(p=>p.id),panelBayIds:bays.map(b=>b.id),bearingLineIds:lines.map(l=>l.id),eligibleForPanelBays:lines.some(l=>l.eligibleForPanelBays),loadPath:copy(loadPath??null),loadChainComplete:false,structuralStatus:'NOT_EVALUATED',structuralApproval:false,contactStatus:lines.length?'geometric_bearing_line_only':'support_transfer_unresolved'});
    findings.push(finding(`retained-support-${a.id}`,'Retained support needs engineering review',`This retained ${a.kind==='bearing_wall'?'CLT bearing wall':'beam and post assembly'} on Floor ${level} supports ${a.supportedFloor==='roof'?'the roof':`Floor ${a.supportedFloor}`} using its exact saved geometry. ${flags.length?flags.map(f=>f.message).join(' '):'Geometric contact does not establish a complete load path.'} Member capacity, bearing, connections, loads, transfer and foundations remain unresolved.`,[a.id]));
  }
  if(openingList.length)findings.push(finding('builder-openings','Openings are cut and headed conceptually',`${openingList.length} door, window and garage-door opening${openingList.length===1?'':'s'} ${openingList.length===1?'is':'are'} machined out of the wall panels, framed in stud walls and given a header. Header sizes are preliminary (basic mechanics, the strip of floor and roof the wall carries). The panel around each opening, the bearing and the connections are not checked; Sterling coordinates openings in shop drawings, and cutting wall panels is not covered by ESR-5053.`,[],'unverified'));
  for(const h of headers)if(!h.ok)findings.push(finding(`header-${h.openingId}`,'An opening is wider than a header can span here',`No header fits over this opening in the ${Math.round(h.headroomIn)}″ left above it${h.reason==='span'?' for the load the wall carries':''}. Make the opening narrower or lower, or give the wall above it more room.`,[h.openingId,h.wallId],'required'));
  findings.push(finding('builder-engineering','Structural design is not evaluated','Stock fit and geometric contacts do not establish structural capacity. Loads, member grade, bearing, fastening, foundation design and a complete load path remain unresolved.',[], 'unverified'));
  if(frameParts.length)findings.push(finding('builder-framing','Framing quantities use chosen generic sections','Studs and plates are modeled at 16-inch nominal spacing with 1.5 × 3.5-inch sections and single top/bottom plates. Partition area is gross; sheathing, blocking, fabrication waste, hardware and stock purchases are not counted. Openings are framed with king and jack studs and a header. Framing is not catalog CLT.',[...new Set(frameParts.map(p=>p.architecturalId))],'unverified',[copy(provenance)]));
  if(model.bad.length)findings.push(finding('builder-stock','Some CLT pieces do not fit sourced stock',`${model.bad.length} CLT pieces exceed available stock. Complete purchase, waste and utilization metrics are withheld.`,model.bad,'required',clt.source.provenance));
  for(const conflict of model.supports.conflicts??[])findings.push(finding(`legacy-${conflict.id}`,'Existing support constraint conflict',conflict.message,[conflict.assemblyId,conflict.zoneId].filter(Boolean),'required'));
  return {project,model,solids,quantities,findings,relationships};
}
