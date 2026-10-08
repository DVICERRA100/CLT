// One stored form for beams. A beam is always a beam_columns assembly in shell.supportLayout, whether the app placed it
// or the owner did; a wall is only a wall (studs or CLT, from its look) or an open edge. Documents saved before this could
// also keep a beam as a wall construction: 'beam_posts' (a beam on a post at each end), 'beam_clt' (a beam on short CLT
// ends), 'mixed' (a wall built in pieces, some of them beams) and an outside wall replaced by a beam. migrateWallBeams
// converts those once, when a document is read (parseBuilderProject), into open edges with the same beams as assemblies.
//
// The rules below are the old build's own, frozen here so that a converted house builds the same beams it always did:
// a load-bearing wall the old build already turned into a support line keeps exactly that assembly (deriveSupports'
// full lines, joined partial lines and single floor walls); every other beam wall gets the beam and posts the old wall
// members had (6″ wide, up to 12″ deep, ending where the old members ended, a post up to 6″ long at each end).
// Nothing here is a capacity or load-path result.
import {cloneState} from './model.mjs';
import {createSupportContext} from './support-context.mjs';
import {validateSupportLayout,lineCoverage,SUPPORT_LINE_TOLERANCE_IN} from './support-geometry.mjs';
import {occupiedRectangles,shellAtLevel} from './footprint.mjs';

const EPS=1e-7,copy=v=>structuredClone(v);
/** The wall constructions that stored a beam. They are read (and converted) but never written. */
export const LEGACY_BEAM_CONSTRUCTIONS=Object.freeze(['beam_posts','beam_clt','mixed']);
// The old build's generic beam-wall members.
const BEAM_WIDTH_IN=6,BEAM_DEPTH_IN=12,POST_IN=6,FRAMED_IN=3.5;
/** The id a converted beam keeps: the wall it was built from. */
export const wallBeamId=wallId=>'wallbeam-'+wallId;
const isBeamWall=w=>LEGACY_BEAM_CONSTRUCTIONS.includes(w.construction);
export function hasWallBeams(project){return Boolean(project?.architecture?.floors?.some(f=>f.walls?.some(isBeamWall)));}

const axisOf=w=>Math.abs(w.b[0]-w.a[0])>EPS?0:1;
/**
 * The beam that runs along an open edge of floor `level` and over the point `at` on it (or anywhere along it when `at`
 * is left out), if there is one: a beam of that floor's plan (holding up the floor above, or the roof on the top floor).
 * An open edge with a beam over it reads as "Open, beam above", and a wall that runs into it stops at the beam's face.
 */
export function beamAlongEdge(project,level,edge,at=null){
  const q=axisOf(edge),axisName=q===0?'length':'width',position=edge.a[1-q],lo=Math.min(edge.a[q],edge.b[q]),hi=Math.max(edge.a[q],edge.b[q]),stories=project.shell.storyHeights.length,supported=level<stories?level+1:'roof';
  return project.shell.supportLayout.assemblies.find(a=>a.kind==='beam_columns'&&a.supportedFloor===supported&&a.axis===axisName&&Math.abs(a.position-position)<EPS&&(at===null?a.start<hi-EPS&&a.end>lo+EPS:a.start<=at+EPS&&a.end>=at-EPS))??null;
}
const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
function intervals(w){return w.construction==='mixed'?w.segments.map((s,i)=>({...s,index:i})):[{t0:0,t1:1,construction:w.construction,index:0}];}
function physicalIntervals(w){const axis=axisOf(w);return intervals(w).map(s=>{const a=w.a[axis]+(w.b[axis]-w.a[axis])*s.t0,b=w.a[axis]+(w.b[axis]-w.a[axis])*s.t1;return {...s,lo:Math.min(a,b),hi:Math.max(a,b),axis};});}
function wallDepthAt(context,w,at){const s=physicalIntervals(w).find(s=>at>=s.lo-EPS&&at<=s.hi+EPS);return s?.construction==='framed'?FRAMED_IN:s?.construction==='clt'?context.t:BEAM_WIDTH_IN;}
// Where the old wall members ended: inside the occupied interior, and at the face of a wall it tees into.
function trimSegment(project,context,w,segment,floor){let {lo,hi,axis}=segment;const pos=w.a[1-axis],rects=occupiedRectangles(shellAtLevel(project.shell,floor.level),{wallInsetIn:context.t}),domain=rects.find(r=>pos>=(axis===0?r.y0:r.x0)-EPS&&pos<=(axis===0?r.y1:r.x1)+EPS&&lo<(axis===0?r.x1:r.y1)-EPS&&hi>(axis===0?r.x0:r.y0)+EPS);if(domain){lo=Math.max(lo,axis===0?domain.x0:domain.y0);hi=Math.min(hi,axis===0?domain.x1:domain.y1);}
  for(const other of floor.walls){if(other.id===w.id||other.source==='exterior'||other.open||axisOf(other)===axis)continue;const cross=other.a[axis],q0=Math.min(other.a[1-axis],other.b[1-axis]),q1=Math.max(other.a[1-axis],other.b[1-axis]);if(pos<q0-EPS||pos>q1+EPS)continue;const continuing=pos>q0+EPS&&pos<q1-EPS,owns=continuing||axis===1;if(!owns)continue;const half=wallDepthAt(context,other,pos)/2;if(Math.abs(lo-cross)<EPS)lo+=half;if(Math.abs(hi-cross)<EPS)hi-=half;}
  return {...segment,lo,hi};}
function wallLineAssembly(g,{id,supportedFloor,axisName,start,end,wallPly}){
  return {id,supportedFloor,kind:['clt','framed'].includes(g.construction)?'bearing_wall':'beam_columns',axis:axisName,position:g.position,start,end,...(g.construction==='clt'?{layup:wallPly}:g.construction==='framed'?{layup:'framed'}:{beam:{material:'generic_timber',width:6,depth:12},columns:g.construction==='beam_clt'?[]:[{id:`${id}-a`,at:start+3,material:'generic_timber',width:6,depth:6},{id:`${id}-b`,at:end-3,material:'generic_timber',width:6,depth:6}]})};
}
/** The support lines the old build derived from load-bearing walls, beam walls included (its deriveSupports). */
function legacySupports(project,context){const state=cloneState(project.shell),mapped=new Map(),bindings=new Map(),interiorAt=level=>occupiedRectangles(shellAtLevel(state,level),{wallInsetIn:context.t});
  for(const floor of project.architecture.floors){
    const eligible=floor.walls.filter(w=>w.source!=='exterior'&&!w.open&&w.bearing==='candidate'&&['clt','framed','beam_posts','beam_clt'].includes(w.construction)),groups=[],partial=[];
    for(const w of eligible){const axis=axisOf(w),lo=Math.min(w.a[axis],w.b[axis]),hi=Math.max(w.a[axis],w.b[axis]);let g=groups.find(g=>g.axis===axis&&Math.abs(g.position-w.a[1-axis])<EPS&&g.construction===w.construction&&lo<=g.hi+EPS&&hi>=g.lo-EPS);if(!g){g={axis,position:w.a[1-axis],construction:w.construction,lo,hi,walls:[]};groups.push(g);}g.lo=Math.min(g.lo,lo);g.hi=Math.max(g.hi,hi);g.walls.push(w);}
    for(let i=0;i<groups.length;i++)for(let j=groups.length-1;j>i;j--){const a=groups[i],b=groups[j];if(a.axis===b.axis&&Math.abs(a.position-b.position)<EPS&&a.construction===b.construction&&a.lo<=b.hi+EPS&&a.hi>=b.lo-EPS){a.lo=Math.min(a.lo,b.lo);a.hi=Math.max(a.hi,b.hi);a.walls.push(...b.walls);groups.splice(j,1);}}
    for(const g of groups){const roof=floor.level===state.storyHeights.length,axisName=g.axis===0?'length':'width',inside=r=>{const perpLo=g.axis===0?r.y0:r.x0,perpHi=g.axis===0?r.y1:r.x1;return g.position>perpLo+3+EPS&&g.position<perpHi-3-EPS;},domain=interiorAt(floor.level).find(r=>{const lo=g.axis===0?r.x0:r.y0,hi=g.axis===0?r.x1:r.y1;return g.lo<=lo+EPS&&g.hi>=hi-EPS&&inside(r);});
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
      try{validateSupportLayout(next,state);state.supportLayout=next;bindings.set(id,{floor,walls:g.walls});g.walls.forEach(w=>mapped.set(w.id,id));}catch{}
    }
    legacyPartialLines(floor,partial,state,mapped,bindings);
    legacySingleBeams(project,context,floor,groups,state,mapped,bindings);
  }
  return {state,mapped,bindings};
}
function legacyPartialLines(floor,partial,state,mapped,bindings){
  const lines=[],same=(r,s)=>['x0','x1','y0','y1'].every(k=>Math.abs(r[k]-s[k])<EPS);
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
      for(const {id,g} of bound){bindings.set(id,{floor,walls:g.walls});g.walls.forEach(w=>{if(!mapped.has(w.id))mapped.set(w.id,id);});}}catch{}
  }
}
function legacySingleBeams(project,context,floor,groups,state,mapped,bindings){
  if(floor.level>=state.storyHeights.length)return;
  const st=context.stories[floor.level-1];
  for(const g of groups){if(!['beam_posts','beam_clt'].includes(g.construction)||g.walls.length!==1||mapped.has(g.walls[0].id))continue;
    const w=g.walls[0],{lo:start,hi:end}=trimSegment(project,context,w,{lo:g.lo,hi:g.hi,axis:g.axis,construction:g.construction,index:0},floor),len=end-start;
    if(len<=EPS||st.clearTopZ-st.baseZ<=EPS)continue;
    const id=`architecture-${floor.level}-${w.id}`,assembly={id,supportedFloor:floor.level+1,kind:'beam_columns',axis:g.axis===0?'length':'width',position:g.position,start,end,beam:beamSection(st),columns:g.construction==='beam_posts'?endPosts(id,g.axis,start,end):[]};
    if(id.length>128||state.supportLayout.assemblies.some(a=>a.id===id))continue;
    const next=copy(state.supportLayout);next.assemblies.push(assembly);
    try{validateSupportLayout(next,state);state.supportLayout=next;bindings.set(id,{floor,walls:[w]});mapped.set(w.id,id);}catch{}
  }
}
const beamSection=st=>({material:'generic_timber',width:BEAM_WIDTH_IN,depth:Math.min(BEAM_DEPTH_IN,(st.clearTopZ-st.baseZ)/2)});
// The old end posts: up to 6″ along the line (a third of a short beam), 6″ across it, flush with each end.
function endPosts(id,axis,start,end){const p=Math.min(POST_IN,(end-start)/3),post=(suffix,at)=>({id:`${id}-${suffix}`,at,material:'generic_timber',width:axis===0?p:POST_IN,depth:axis===0?POST_IN:p});return [post('a',start+p/2),post('b',end-p/2)];}
const renamed=(a,id)=>({...copy(a),id,...(a.columns?{columns:a.columns.map((c,i)=>({...c,id:`${id}-${a.columns.length===2?'ab'[i]:i+1}`}))}:{})});

function hostsOpening(w,o){if(w.open||(axisOf(w)===0?'x':'y')!==o.axis)return false;const along=o.axis==='x'?0:1,across=1-along,lo=Math.min(w.a[along],w.b[along]),hi=Math.max(w.a[along],w.b[along]);return Math.abs(w.a[across]-o.center[across])<1e-3&&o.center[along]-o.width/2>=lo-1e-3&&o.center[along]+o.width/2<=hi+1e-3;}
function openEdge(w){Object.assign(w,{open:true,construction:'framed',bearing:'nonbearing',segments:[],locked:false});delete w.support;}

/**
 * Convert every wall stored as a beam into open edges and beam assemblies (pure; the input is not changed). Returns the
 * converted project and plain-language notes; a project with no beam walls is returned as it is.
 *  - An inside wall built as a beam (on posts or on CLT ends) becomes an open edge, and its beam a beam_columns assembly
 *    `wallbeam-<wall id>` the owner keeps: the old build's own support line when it made one, otherwise a beam with the
 *    old members' ends, section and posts. A beam on CLT ends has no posts; its short CLT ends are not kept (there is
 *    no such construction any more), so its ends rest on the walls it meets.
 *  - A wall built in pieces (mixed) is split where its pieces meet (split lineage, like splitWall): stud and CLT pieces
 *    stay walls as they were built, not load-bearing (the old build never made a mixed wall a support line), and each
 *    beam piece becomes an open edge with its beam.
 *  - An outside wall replaced by a beam goes back to the CLT outside wall: an outside wall cannot be open.
 *  - A door or window in a wall that becomes an open edge goes, as when the owner opens a wall.
 *  - A beam that cannot stand where the old one was (it would overlap another support or leave the occupied interior)
 *    is not added; its wall stays a wall, built as its look.
 * Rooms are unchanged: an open edge still divides its rooms.
 */
export function migrateWallBeams(input,{note=true}={}){
  if(!hasWallBeams(input))return {project:input,notes:[],kept:0};
  const original=input,project=copy(input),context=createSupportContext(original.shell),legacy=legacySupports(original,context),stories=original.shell.storyHeights.length;
  const stored=new Set(original.shell.supportLayout.assemblies.map(a=>a.id)),added=new Map(),plans=[],counts={beams:0,split:0,outside:0,openings:0,kept:0,ends:0};
  let nextId=project.architecture.nextId;
  for(const [index,floor] of project.architecture.floors.entries()){
    const before=original.architecture.floors[index],st=context.stories[floor.level-1],walls=[];
    for(const w of floor.walls){
      const old=before.walls.find(x=>x.id===w.id);
      if(!isBeamWall(w)){walls.push(w);continue;}
      if(w.source==='exterior'){Object.assign(w,{construction:'clt',segments:[]});counts.outside++;walls.push(w);continue;}
      if(w.open){Object.assign(w,{construction:'framed',segments:[]});walls.push(w);continue;}
      if(w.construction!=='mixed'){
        if(w.construction==='beam_clt')counts.ends++;
        const mappedId=legacy.mapped.get(w.id);
        if(mappedId&&stored.has(mappedId)){plans.push({floor,walls:[w],assembly:null});walls.push(w);continue;}
        if(mappedId){const binding=legacy.bindings.get(mappedId),first=binding.walls.map(x=>x.id).sort()[0];
          if(!added.has(mappedId)){const a=legacy.state.supportLayout.assemblies.find(a=>a.id===mappedId),plan={floor,walls:[],assembly:renamed(a,wallBeamId(first))};added.set(mappedId,plan);plans.push(plan);}
          added.get(mappedId).walls.push(w);walls.push(w);continue;}
        const axis=axisOf(old),seg=trimSegment(original,context,old,{lo:Math.min(old.a[axis],old.b[axis]),hi:Math.max(old.a[axis],old.b[axis]),axis,construction:old.construction,index:0},before);
        plans.push({floor,walls:[w],assembly:beamFor(w,seg,axis,st,floor.level<stories?floor.level+1:'roof',old.construction)});walls.push(w);continue;}
      // A wall built in pieces: split it where they meet.
      counts.split++;const axis=axisOf(old),pieces=physicalIntervals(old);
      pieces.forEach((s,k)=>{
        const piece=k?{...copy(w),id:`wall-${nextId++}`,lineage:{parentId:w.id,t0:s.t0,t1:s.t1}}:w;
        Object.assign(piece,{a:lerp(old.a,old.b,s.t0),b:lerp(old.a,old.b,s.t1),construction:s.construction,segments:[]});
        if(!s.construction.startsWith('beam_')){piece.bearing='nonbearing';delete piece.support;walls.push(piece);return;}
        if(s.construction==='beam_clt')counts.ends++;
        const seg=trimSegment(original,context,old,s,before);
        plans.push({floor,walls:[piece],assembly:beamFor(piece,seg,axis,st,floor.level<stories?floor.level+1:'roof',s.construction)});walls.push(piece);
      });
    }
    floor.walls=walls;
  }
  project.architecture.nextId=nextId;
  // Add each beam where the old one stood; a beam that cannot stand there leaves its wall a wall.
  let layout=copy(project.shell.supportLayout);
  for(const plan of plans){
    if(plan.assembly){const next=copy(layout);next.assemblies.push(plan.assembly);try{validateSupportLayout(next,project.shell);layout=next;}catch{
      for(const w of plan.walls){Object.assign(w,{construction:w.finish==='wood'?'clt':'framed',bearing:'nonbearing',segments:[]});counts.kept++;}continue;}}
    for(const w of plan.walls){openEdge(w);counts.beams++;}
  }
  project.shell.supportLayout=layout;
  // Doors and windows go from walls that are now open edges.
  for(const floor of project.architecture.floors)if(floor.openings){const kept=floor.openings.filter(o=>floor.walls.some(w=>hostsOpening(w,o)));counts.openings+=floor.openings.length-kept.length;floor.openings=kept;}
  const notes=[];
  if(counts.beams)notes.push(`${counts.beams} wall${counts.beams===1?' was':'s were'} stored as a beam; ${counts.beams===1?'it is':'they are'} now an open edge with the same beam and posts as a beam you can select and change.`);
  if(counts.split)notes.push(`${counts.split} wall${counts.split===1?' built in pieces was':'s built in pieces were'} split where the pieces meet; the beam pieces are open edges with beams.`);
  if(counts.ends)notes.push(`${counts.ends} beam${counts.ends===1?'':'s'} on short CLT ends now rest${counts.ends===1?'s':''} on the walls at ${counts.ends===1?'its':'their'} ends; the short CLT ends are no longer a construction.`);
  if(counts.outside)notes.push(`${counts.outside} outside wall${counts.outside===1?'':'s'} replaced by a beam ${counts.outside===1?'is':'are'} a CLT outside wall again; an outside wall cannot be left open.`);
  if(counts.kept)notes.push(`${counts.kept} beam${counts.kept===1?'':'s'} could not stand where ${counts.kept===1?'it':'they'} stood (another support or the outside of the house is in the way); ${counts.kept===1?'its wall stays a wall':'their walls stay walls'}.`);
  if(counts.openings)notes.push(`${counts.openings} door${counts.openings===1?' or window':'s or windows'} in a wall that became an open edge ${counts.openings===1?'was':'were'} removed.`);
  if(note&&notes.length)project.migrationNotes=[...(project.migrationNotes??[]),...notes];
  return {project,notes,kept:counts.kept};
}
function beamFor(w,seg,axis,st,supportedFloor,construction){
  const start=seg.lo,end=seg.hi;if(end-start<=EPS||st.clearTopZ-st.baseZ<=EPS)return null;
  const id=wallBeamId(w.id);
  return {id,supportedFloor,kind:'beam_columns',axis:axis===0?'length':'width',position:w.a[1-axis],start,end,beam:beamSection(st),columns:construction==='beam_posts'?endPosts(id,axis,start,end):[]};
}

/**
 * Open a line of walls with a beam on posts above them, as one choice: the walls become open edges and one beam takes
 * their place (the beam, ends and posts the old "beam + posts" wall construction made; the owner's beam, `wallbeam-<id>`).
 * Throws when a wall is open or locked already, or when the beam cannot stand there.
 */
export function openWithBeam(project,level,wallIds){
  const raw=copy(project),floor=raw.architecture.floors.find(f=>f.level===level);if(!floor)throw Error(`Floor ${level} does not exist`);
  for(const id of wallIds){const w=floor.walls.find(w=>w.id===id);if(!w)throw Error('Selected wall no longer exists');if(w.source==='exterior')throw Error('Outside walls cannot be opened');if(w.open)throw Error('This boundary is open already');if(w.locked)throw Error('Wall is locked; unlock it before editing');
    Object.assign(w,{construction:'beam_posts',bearing:'candidate',segments:[]});delete w.support;}
  const r=migrateWallBeams(raw,{note:false});if(r.kept)throw Error('A beam cannot stand there');return r.project;
}
