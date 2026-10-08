// The owner's controls for a beam: how many posts it has (and the beam size that goes with them), whether it sits flush
// with the wall below or wider than it, and how its ends and posts connect. Sizes use the same loads and checks as the
// app's own supports (builder-sizing.mjs, beam-sizing.mjs): preliminary sizes with stated assumptions, not engineering.
import {lineLoads,supportPoints,maxDepthFor,loadsFor} from './builder-sizing.mjs';
import {sizeBeam,sizePost,beamChecks,postUtilization,GLULAM,BEAM_WIDTHS_IN,FLUSH_BEAM_WIDTHS_IN} from './beam-sizing.mjs';
import {builderSupportLevel,getFloor,applyBuilderCommand} from './builder-model.mjs';
import {stairGeometry,stairBeamConflict} from './builder-stairs.mjs';
import {createSupportContext} from './support-context.mjs';
import {lineCoverage,SUPPORT_LINE_TOLERANCE_IN} from './support-geometry.mjs';

const EPS=1e-6,T={TL300S:4.125,TL500S:6.875,TL700S:9.625},FRAMED_IN=3.5;
export const MAX_POSTS=4;
// Room an owner's beam leaves beside a stairwell for the app's beam along the stairwell's edge.
export const STAIRWELL_CLEAR_IN=12;
const along=a=>a.axis==='length'?0:1;

/** Walls on the beam's own floor that run under it, on its line. */
export function wallsUnderBeam(project,a,level=builderSupportLevel(project,a)){
  const q=along(a),c=1-q;
  return getFloor(project,level).walls.filter(w=>!w.open&&w.source!=='exterior'&&Math.abs(w.a[c]-w.b[c])<EPS&&Math.abs(w.a[c]-a.position)<EPS&&Math.max(w.a[q],w.b[q])>a.start+EPS&&Math.min(w.a[q],w.b[q])<a.end-EPS);
}
const wallThickness=(project,w)=>w.construction==='framed'?FRAMED_IN:T[project.shell.wallPly]??4.125;

/**
 * What one end of a beam rests on: 'outside' (an outside wall), 'clt' or 'framed' (an inside wall across it), 'wall_end'
 * (the end of a load-bearing wall carrying on along the beam's line), or null.
 */
export function beamEndRest(project,a,end,level=builderSupportLevel(project,a)){
  const q=along(a),c=1-q,at=end==='start'?a.start:a.end,t=T[project.shell.wallPly]??4.125;
  const ctx=createSupportContext(project.shell),domains=ctx.occupiedDomains.filter(d=>d.storyIndex===level-1);
  for(const d of domains){const lo=q===0?d.x0:d.y0,hi=q===0?d.x1:d.y1,pLo=c===0?d.x0:d.y0,pHi=c===0?d.x1:d.y1;
    if(a.position>=pLo-EPS&&a.position<=pHi+EPS&&(Math.abs(at-lo)<=t+1||Math.abs(at-hi)<=t+1))return 'outside';}
  const wall=getFloor(project,level).walls.find(w=>!w.open&&w.source!=='exterior'&&Math.abs(w.a[q]-w.b[q])<EPS&&Math.abs(w.a[q]-at)<=wallThickness(project,w)/2+1&&Math.min(w.a[c],w.b[c])<=a.position+EPS&&Math.max(w.a[c],w.b[c])>=a.position-EPS);
  return wall?(wall.construction==='framed'?'framed':'clt'):continuingWall(project,a,end,level)?'wall_end':null;
}
/** A load-bearing wall that carries on along the beam's own line from this end: the end rests on the wall's end. */
function continuingWall(project,a,end,level){
  const q=along(a),c=1-q,at=end==='start'?a.start:a.end;
  return getFloor(project,level).walls.find(w=>!w.open&&w.source!=='exterior'&&w.bearing==='candidate'&&Math.abs(w.a[c]-w.b[c])<EPS&&Math.abs(w.a[c]-a.position)<=LINE_IN&&
    (end==='start'?Math.abs(Math.max(w.a[q],w.b[q])-at)<=LINE_IN:Math.abs(Math.min(w.a[q],w.b[q])-at)<=LINE_IN))??null;
}
// Supports within this distance of one line, and gaps along it no longer than this, count as one line (support-geometry).
const LINE_IN=SUPPORT_LINE_TOLERANCE_IN;
/** [start,end] stretches along a line held by load-bearing walls and other supports on it, except the support `except`. */
function lineSupports(project,level,axis,position,except=null){
  const q=axis==='length'?0:1,c=1-q,s=project.shell,target=level<s.storyHeights.length?level+1:'roof';
  const walls=(getFloor(project,level)?.walls??[]).filter(w=>w.id!==except&&!w.open&&w.source!=='exterior'&&w.bearing==='candidate'&&Math.abs(w.a[c]-w.b[c])<EPS&&Math.abs(w.a[c]-position)<=LINE_IN).map(w=>[Math.min(w.a[q],w.b[q]),Math.max(w.a[q],w.b[q])]);
  const supports=s.supportLayout.assemblies.filter(x=>x.id!==except&&x.supportedFloor===target&&x.axis===axis&&Math.abs(x.position-position)<=LINE_IN).map(x=>[x.start,x.end]);
  return lineCoverage([...walls,...supports]);
}

/**
 * Every way to hold this beam up with 0..MAX_POSTS posts between the ends that rest on walls (an end with nothing under
 * it always gets a post). Each option: {posts, columns:[{at,width,depth}], beam:{material,width,depth}|null, ok, reason}.
 * fit 'flush' keeps the beam no wider than the wall it sits on; it only applies where a wall runs under the beam.
 */
function setup(project,id,loads,fit){
  const a=project.shell.supportLayout.assemblies.find(x=>x.id===id);if(!a||a.kind!=='beam_columns')return null;
  const level=builderSupportLevel(project,a),line=lineLoads(project,loads).get(a.id);if(!line)return null;
  const under=wallsUnderBeam(project,a,level),thickness=under.length?Math.min(...under.map(w=>wallThickness(project,w))):null;
  const chosenFit=fit??a.fit??'proud',flush=chosenFit==='flush'&&thickness!==null;
  const widths=flush?FLUSH_BEAM_WIDTHS_IN.filter(w=>w<=thickness+EPS):BEAM_WIDTHS_IN;
  return {a,level,line,thickness,fit:chosenFit,widths,maxDepthIn:maxDepthFor(project,a,level),height:project.shell.storyHeights[level-1]??108};
}
function sized(project,s,ats){
  const {a,line,widths,maxDepthIn,height}=s;
  const trial={...a,columns:ats.map((at,i)=>({id:'trial-'+i,at,material:'glulam',width:6.75,depth:6.75}))};
  const {points,spans}=supportPoints(project,trial),span=Math.max(0,...spans.map(x=>x.length));
  const section=widths.length?sizeBeam({spanIn:span,totalPlf:line.totalPlf,livePlf:line.livePlf,kind:line.kind,maxDepthIn,widths}):null;
  if(!section)return {posts:ats.length,columns:[],span,beam:null,ok:false,reason:widths.length?`A beam this long would need to be deeper than the room’s headroom allows (${Math.round(maxDepthIn)}″).`:'No standard beam is narrow enough to sit flush on this wall.'};
  const w=line.totalPlf+GLULAM.densityPcf*section.widthIn*section.depthIn/144;
  const columns=ats.map(at=>{const i=points.findIndex(v=>Math.abs(v-at)<1e-3),left=i>0?at-points[i-1]:0,right=i>=0&&i<points.length-1?points[i+1]-at:0;
    const p=sizePost({loadLb:w*(left+right)/2/12,heightIn:height,kind:line.kind});return {at,width:p?.widthIn??10.75,depth:p?.depthIn??10.75};});
  return {posts:ats.length,columns,span,beam:{material:'glulam',width:section.widthIn,depth:section.depthIn},ok:true,reason:''};
}
/** The beam and post sizes for posts at exactly these places along the beam. */
export function sizeForPosts(project,id,loads,ats,{fit}={}){
  const s=setup(project,id,loads,fit);if(!s)return null;
  return sized(project,s,[...ats].map(v=>Math.min(s.a.end,Math.max(s.a.start,v))).sort((x,y)=>x-y));
}
/**
 * Every way to hold this beam up with 0..MAX_POSTS posts between the ends that rest on walls (an end with nothing under
 * it always gets a post). Each option: {posts, columns:[{at,width,depth}], beam:{material,width,depth}|null, ok, reason}.
 * fit 'flush' keeps the beam no wider than the wall it sits on; it only applies where a wall runs under the beam.
 */
export function beamOptions(project,id,loads,{fit}={}){
  const s=setup(project,id,loads,fit);if(!s)return null;const {a,level}=s;
  const ends={start:beamEndRest(project,a,'start',level),end:beamEndRest(project,a,'end',level)};
  const fixed=[...(ends.start?[]:[a.start]),...(ends.end?[]:[a.end])],options=[];
  for(let n=0;n<=MAX_POSTS;n++){
    const inner=Array.from({length:n},(_,i)=>a.start+(a.end-a.start)*(i+1)/(n+1));
    const ats=[...new Set([...fixed,...inner].map(v=>Math.round(v*8)/8))].sort((x,y)=>x-y);
    if(!options.some(o=>o.posts===ats.length))options.push(sized(project,s,ats));
  }
  return {assembly:a,level,fit:s.fit,canFlush:s.thickness!==null,wallThicknessIn:s.thickness,ends,connector:a.connector??'hidden',options,
    current:options.find(o=>o.posts===a.columns.length)??null};
}

/** A fresh id for a support the owner keeps. */
export function freshSupportId(project){
  const used=new Set(project.shell.supportLayout.assemblies.map(a=>a.id));let i=1;while(used.has('support-'+i))i++;return 'support-'+i;
}

// Where an end of a beam can rest along its line on its floor: the inside faces of the outside walls (the ends of the
// occupied interior along the line) and the middle of every inside wall that crosses the line.
function bearings(project,a,level,kind){
  const q=along(a),c=1-q,out=[];
  if(kind==='outside'){
    const ctx=createSupportContext(project.shell),spans=ctx.occupiedDomains.filter(d=>d.storyIndex===level-1).filter(d=>{const lo=c===0?d.x0:d.y0,hi=c===0?d.x1:d.y1;return a.position>=lo-EPS&&a.position<=hi+EPS;})
      .map(d=>q===0?[d.x0,d.x1]:[d.y0,d.y1]).sort((x,y)=>x[0]-y[0]),merged=[];
    for(const [lo,hi] of spans){const last=merged.at(-1);if(last&&lo<=last[1]+1)last[1]=Math.max(last[1],hi);else merged.push([lo,hi]);}
    for(const [lo,hi] of merged)out.push(lo,hi);
  }else for(const w of getFloor(project,level).walls)if(!w.open&&w.source!=='exterior'&&Math.abs(w.a[q]-w.b[q])<EPS&&Math.min(w.a[c],w.b[c])<=a.position+EPS&&Math.max(w.a[c],w.b[c])>=a.position-EPS&&(kind==='any'||(w.construction==='framed'?'framed':'clt')===kind))out.push(w.a[q]);
  return out;
}
// The inside wall one end of a beam rests on, if any.
function restingWallId(project,a,end){
  const level=builderSupportLevel(project,a),q=along(a),c=1-q,at=end==='start'?a.start:a.end;
  return getFloor(project,level).walls.find(w=>!w.open&&w.source!=='exterior'&&Math.abs(w.a[q]-w.b[q])<EPS&&Math.abs(w.a[q]-at)<=wallThickness(project,w)/2+1&&Math.min(w.a[c],w.b[c])<=a.position+EPS&&Math.max(w.a[c],w.b[c])>=a.position-EPS)?.id??null;
}
const SNAP_IN=48;
/**
 * The owner's beams adapt to a change the way walls do. An end that rested on a wall before the change rests on that
 * kind of wall again (the nearest one along its line, within 4′); posts near an end stay beside it and every post stays
 * on the beam. Then the beam and its posts are checked for their new spans and loads: a size that still passes is kept,
 * one that fails is re-sized, and only when even the deepest beam the headroom allows cannot span are posts added.
 * Returns {project, notes} with notes in house words. It never refuses the change it follows.
 */
export function refitOwnerBeams(before,after){
  const owned=after.shell.supportLayout.assemblies.filter(a=>a.kind==='beam_columns'&&!a.id.startsWith('auto-'));
  if(!owned.length)return {project:after,notes:[]};
  const p=structuredClone(after),notes=[],loads=loadsFor(p);
  for(const {id} of owned){
    const a=p.shell.supportLayout.assemblies.find(x=>x.id===id);let level;try{level=builderSupportLevel(p,a);}catch{continue;}
    const prev=before?.shell?.supportLayout?.assemblies?.find(x=>x.id===id)??null,oldStart=a.start,oldEnd=a.end;
    for(const end of ['start','end']){
      let rested=null;try{rested=prev?beamEndRest(before,prev,end):beamEndRest(p,a,end,level);}catch{}
      if(!rested)continue;
      // An end on the end of a load-bearing wall that carries on along the beam's line stays on that wall's end.
      if(rested==='wall_end'){const was=continuingWall(before??p,prev??a,end,level),q=along(a),c=1-q,w=was&&getFloor(p,level).walls.find(x=>x.id===was.id&&!x.open&&x.bearing==='candidate'&&Math.abs(x.a[c]-x.b[c])<EPS&&Math.abs(x.a[c]-a.position)<=LINE_IN);
        const v=w&&(end==='start'?Math.max(w.a[q],w.b[q]):Math.min(w.a[q],w.b[q]));if(w&&(end==='start'?v<a.end-24:v>a.start+24))a[end]=v;continue;}
      // An end on an inside wall follows that wall, however far it moves, while it still crosses the beam's line.
      const wallId=rested!=='outside'&&prev?restingWallId(before,prev,end):null,q=along(a),c=1-q;
      const same=wallId&&getFloor(p,level).walls.find(w=>w.id===wallId&&!w.open&&Math.abs(w.a[q]-w.b[q])<EPS&&Math.min(w.a[c],w.b[c])<=a.position+EPS&&Math.max(w.a[c],w.b[c])>=a.position-EPS);
      if(same&&(end==='start'?same.a[q]<a.end-24:same.a[q]>a.start+24)){a[end]=same.a[q];continue;}
      const here=a[end],options=bearings(p,a,level,rested==='outside'?'outside':'any').filter(v=>end==='start'?v<a.end-24:v>a.start+24);
      const best=options.sort((x,y)=>Math.abs(x-here)-Math.abs(y-here))[0];
      if(best!==undefined&&Math.abs(best-here)<=SNAP_IN)a[end]=best;
    }
    // Posts beside an end stay beside it; every post stays on the beam.
    a.columns=a.columns.map(c=>{let at=c.at-oldStart<=24?a.start+(c.at-oldStart):oldEnd-c.at<=24?a.end-(oldEnd-c.at):c.at;const half=Math.max(c.width,c.depth)/2;at=Math.min(a.end-half,Math.max(a.start+half,at));return {...c,at};}).sort((x,y)=>x.at-y.at);
    const s=setup(p,id,loads,a.fit);if(!s)continue;
    const fits=(beam,span)=>s.widths.some(w=>Math.abs(w-beam.width)<1e-6)&&beam.depth<=s.maxDepthIn+EPS&&beamChecks({widthIn:beam.width,depthIn:beam.depth,spanIn:span,totalPlf:s.line.totalPlf,livePlf:s.line.livePlf,kind:s.line.kind}).ok;
    const spanOf=cols=>{const {spans}=supportPoints(p,{...a,columns:cols});return Math.max(0,...spans.map(x=>x.length));};
    let span=spanOf(a.columns),added=0;
    if(!fits(a.beam,span)){
      let r=sized(p,s,a.columns.map(c=>c.at));
      // Only when no beam within the headroom can span are posts added, each in the middle of the longest span.
      let ats=a.columns.map(c=>c.at);
      while(!r.ok&&added<MAX_POSTS){const trial={...a,columns:ats.map((at,i)=>({id:'t'+i,at,material:'glulam',width:6.75,depth:6.75}))},{spans}=supportPoints(p,trial),longest=spans.sort((x,y)=>y.length-x.length)[0];if(!longest)break;ats=[...ats,(longest.from+longest.to)/2].sort((x,y)=>x-y);added++;r=sized(p,s,ats);}
      if(r.ok){
        const grew=r.beam.depth>a.beam.depth+EPS;a.beam=r.beam;
        const used=new Set(a.columns.map(c=>c.id));let n=1;const fresh=()=>{while(used.has(`${id}-post-${n}`))n++;used.add(`${id}-post-${n}`);return `${id}-post-${n}`;};
        a.columns=r.columns.map(rc=>{const old=a.columns.find(c=>Math.abs(c.at-rc.at)<1e-6);return {id:old?.id??fresh(),at:rc.at,material:r.beam.material,width:rc.width,depth:rc.depth};});
        span=spanOf(a.columns);
        if(added)notes.push(`Added ${added===1?'a post':added+' posts'} under your beam so it can span the new length`);
        else if(grew)notes.push(`Your beam is now ${Math.round(a.beam.depth*10)/10}″ deep to span the new length`);
      }else notes.push('Your beam can’t span this far; add posts or a wall under it');
    }
    // Posts keep their size while it still carries the load; one that no longer does is re-sized.
    const {points}=supportPoints(p,a),w=s.line.totalPlf+GLULAM.densityPcf*a.beam.width*a.beam.depth/144;
    a.columns=a.columns.map(c=>{const i=points.findIndex(v=>Math.abs(v-c.at)<1e-3),left=i>0?c.at-points[i-1]:0,right=i>=0&&i<points.length-1?points[i+1]-c.at:0,loadLb=w*(left+right)/2/12;
      // A thin post inside a wall is braced by it, as the app's own sizing assumes.
      if(postUtilization({loadLb,heightIn:s.height,widthIn:c.width,depthIn:c.depth,kind:s.line.kind,braced:Math.min(c.width,c.depth)<5})<=1)return c;
      const q=sizePost({loadLb,heightIn:s.height,kind:s.line.kind});return q?{...c,width:q.widthIn,depth:q.depthIn}:c;});
  }
  return {project:p,notes};
}

/**
 * A beam turned into a wall: ordinary walls along the beam's line on the floor below, painted like any new inside wall.
 * The app then plans around them, and they carry what the beam carried. A wall cannot stand in a stair or under a
 * stairwell, so those stretches stay a beam (resting on the new walls), which keeps the stair's headroom. A line that
 * runs along a stair's side moves just clear of it. Returns {commands, acrossStair, walls} or {reason}.
 */
export function beamWallPlan(project,id){
  const a=project.shell.supportLayout.assemblies.find(x=>x.id===id);
  if(!a||a.kind!=='beam_columns')return {reason:'Only a beam can become a wall.'};
  if(a.id.startsWith('auto-porch-'))return {reason:'A porch beam stands outside the house, where a wall would close in the porch.'};
  if(a.id.startsWith('auto-ridge-'))return {reason:'The ridge beam holds the peak of the roof, so it stays a beam. A wall drawn under it carries it too.'};
  const level=builderSupportLevel(project,a),floor=getFloor(project,level),s=project.shell,q=along(a),c=1-q,t=T[s.wallPly]??4.125;
  const line=w=>Math.abs(w.a[c]-w.b[c])<EPS,span=w=>[Math.min(w.a[q],w.b[q]),Math.max(w.a[q],w.b[q])];
  // Stairs on this floor and stairwells cut into it from the stair below: [along0, along1, across0, across1].
  const rects=[...(floor.stairs??[]).flatMap(st=>stairGeometry(s,level,st).footprints),...(project.architecture.floors.find(f=>f.level===level-1)?.stairs??[]).flatMap(st=>stairGeometry(s,level-1,st).openings)]
    .map(r=>q===0?[r.x0,r.x1,r.y0,r.y1]:[r.y0,r.y1,r.x0,r.x1]).filter(r=>r[1]>a.start-EPS&&r[0]<a.end+EPS);
  // Along a stair's side, the wall's face stays clear of the treads.
  let v=a.position;
  for(const r of rects){if(Math.abs(v-r[2])<t/2+1)v=r[2]-t/2;else if(Math.abs(v-r[3])<t/2+1)v=r[3]+t/2;}
  const blocked=rects.filter(r=>v>r[2]+1&&v<r[3]-1).map(r=>[r[0],r[1]]);
  // The wall runs on to the walls the beam ends at, so it meets them.
  const across=floor.walls.filter(w=>!w.open&&!line(w)&&Math.min(w.a[c],w.b[c])<=v+EPS&&Math.max(w.a[c],w.b[c])>=v-EPS).map(w=>w.a[q]);
  const snap=(end,dir)=>{const near=across.filter(x=>(x-end)*dir>=-1&&Math.abs(x-end)<=t+8).sort((m,n)=>Math.abs(m-end)-Math.abs(n-end));return near[0]??end;};
  let u0=snap(a.start,-1),u1=snap(a.end,1);
  // A stairwell beam reaches wall to wall only to find support; as a wall it is the stair's own side wall, beside the
  // stair and its stairwell, so it does not close off the rooms the beam passed over.
  const stairId=/^auto-stair-(.+)-[a-z](?:-\d+)?$/.exec(a.id)?.[1],stair=stairId&&(floor.stairs??[]).find(st=>st.id===stairId);
  if(stair){const g=stairGeometry(s,level,stair),beside=[...g.footprints,...g.openings].map(r=>q===0?[r.x0,r.x1,r.y0,r.y1]:[r.y0,r.y1,r.x0,r.x1]).filter(r=>v>=r[2]-t-1&&v<=r[3]+t+1);
    if(beside.length){u0=Math.max(u0,Math.min(...beside.map(r=>r[0])));u1=Math.min(u1,Math.max(...beside.map(r=>r[1])));}}
  const collinear=floor.walls.filter(w=>line(w)&&Math.abs(w.a[c]-v)<EPS&&span(w)[1]>u0+EPS&&span(w)[0]<u1-EPS);
  const commands=[],cuts=[...blocked,...collinear.filter(w=>!w.open).map(span)];
  // An open edge on the line becomes a wall again.
  for(const w of collinear.filter(w=>w.open)){if(blocked.some(([b0,b1])=>span(w)[1]>b0&&span(w)[0]<b1))continue;commands.push({type:'setOpenBoundary',level,id:w.id,open:false});cuts.push(span(w));}
  const pieces=[];let cur=u0;
  for(const [b0,b1] of cuts.sort((m,n)=>m[0]-n[0])){if(b0>cur+EPS)pieces.push([cur,Math.min(b0,u1)]);cur=Math.max(cur,b1);}
  if(u1>cur+EPS)pieces.push([cur,u1]);
  const at=u=>{const p=[0,0];p[q]=u;p[c]=v;return p;};
  const added=pieces.filter(([p0,p1])=>p1-p0>=12);
  for(const [p0,p1] of added)commands.push({type:'addWall',level,a:at(p0),b:at(p1)});
  if(!commands.length)return {reason:blocked.length?'This beam runs across the stair, where a wall would block the way up, so it stays a beam.':'There is already a wall all along this beam.'};
  // The person's own beam gives way to the walls; one the app placed is re-planned with them.
  if(!a.id.startsWith('auto-'))commands.unshift({type:'removeSupport',level,id:a.id});
  const command={type:'batch',commands};
  try{applyBuilderCommand(project,command);}catch(error){return {reason:error instanceof Error?error.message:String(error)};}
  return {command,acrossStair:blocked.length>0,walls:added.length+commands.filter(x=>x.type==='setOpenBoundary').length};
}

/**
 * A beam the owner draws on a floor plan, from a to b, holding up the floor above (or the roof from the top floor).
 * The stroke says where the beam goes and which way it runs; the beam then runs the whole way across the floor along
 * that line, wall to wall, because panels only rest on a line that reaches across (supportCarries). It stops at a
 * stairwell rather than run through the opening above the stair, and at a load-bearing wall carrying on along its line
 * (the two reach across together). Returns {assembly, drawn:[start,end], reached}
 * without sizing; sizedDrawnBeam picks its posts and section.
 */
export function drawnBeam(project,level,a,b){
  const s=project.shell,q=Math.abs(b[0]-a[0])>=Math.abs(b[1]-a[1])?0:1,c=1-q,position=Math.round(a[c]*8)/8;
  const drawn=[Math.min(a[q],b[q]),Math.max(a[q],b[q])];
  const domain=createSupportContext(s).occupiedDomains.filter(d=>d.storyIndex===level-1).map(d=>q===0?[d.x0,d.x1,d.y0,d.y1]:[d.y0,d.y1,d.x0,d.x1])
    .filter(d=>position>d[2]+EPS&&position<d[3]-EPS&&Math.min(drawn[1],d[1])-Math.max(drawn[0],d[0])>-EPS).sort((m,n)=>(Math.min(drawn[1],n[1])-Math.max(drawn[0],n[0]))-(Math.min(drawn[1],m[1])-Math.max(drawn[0],m[0])))[0];
  if(!domain)return {reason:'Draw the beam inside the house.'};
  drawn[0]=Math.max(drawn[0],domain[0]);drawn[1]=Math.min(drawn[1],domain[1]);
  if(drawn[1]-drawn[0]<12)return {reason:'Drag along the line the beam should take.'};
  let start=domain[0],end=domain[1];
  const supportedFloor=level<s.storyHeights.length?level+1:'roof';
  // The stairwell in the floor above: a beam on its line stops short of it, on the side the beam was drawn, leaving a
  // foot for the beam that carries the stairwell's edge (withStairHeaders).
  if(supportedFloor!=='roof'){const mid=(drawn[0]+drawn[1])/2,clear=STAIRWELL_CLEAR_IN;
    for(const st of getFloor(project,level)?.stairs??[])for(const o of stairGeometry(s,level,st).openings){
      const [o0,o1]=q===0?[o.x0,o.x1]:[o.y0,o.y1],[k0,k1]=q===0?[o.y0,o.y1]:[o.x0,o.x1];
      if(position<=k0-clear+EPS||position>=k1+clear-EPS||o1+clear<=start+EPS||o0-clear>=end-EPS)continue;
      if(mid>o0-clear&&mid<o1+clear)return {reason:'A beam can’t run through the stairwell. Draw it beside the stair.'};
      if(mid<=o0-clear)end=Math.min(end,o0-clear);else start=Math.max(start,o1+clear);}}
  const stairStop=start>domain[0]+EPS||end<domain[1]-EPS;
  // Another of the owner's beams across the line: the run stops beside it (beams can't cross), leaving room for the post
  // its free end gets, unless the stroke itself crosses it, which is refused when the beam is added.
  let beamStop=false;
  for(const o of project.shell.supportLayout.assemblies){
    if(o.id.startsWith('auto-')||o.kind!=='beam_columns'||o.supportedFloor!==supportedFloor||(o.axis==='length'?0:1)===q||!(o.start<position-EPS&&o.end>position+EPS))continue;
    const w=(o.beam?.width??6)/2+6,f0=o.position-w,f1=o.position+w;
    if(f1<=drawn[0]+EPS&&f1>start+EPS){start=f1;beamStop=true;}else if(f0>=drawn[1]-EPS&&f0<end-EPS){end=f0;beamStop=true;}}
  // A load-bearing wall carrying on along the same line: the run stops at the wall's end and rests on it, since the beam
  // and the wall together reach across (supports on one line count together). A stroke drawn over the wall runs over it.
  let wallStop=false;
  if(supportedFloor!=='roof')for(const w of getFloor(project,level)?.walls??[]){
    if(w.open||w.source==='exterior'||w.bearing!=='candidate'||Math.abs(w.a[c]-w.b[c])>EPS||Math.abs(w.a[c]-position)>LINE_IN)continue;
    const w0=Math.min(w.a[q],w.b[q]),w1=Math.max(w.a[q],w.b[q]);
    if(w1<=drawn[0]+EPS&&w1>start+EPS){start=w1;wallStop=true;}else if(w0>=drawn[1]-EPS&&w0<end-EPS){end=w0;wallStop=true;}}
  if(end-start<24)return {reason:'There isn’t room for a beam there: draw it where it has at least 2′ to run.'};
  return {assembly:{id:freshSupportId(project),supportedFloor,axis:q===0?'length':'width',position,start,end,kind:'beam_columns',
    beam:{material:'glulam',width:5.125,depth:12},columns:[]},drawn,reached:start<drawn[0]-12||end>drawn[1]+12,stairStop,beamStop,wallStop};
}
/** What a drawn beam will do, in words for the drag preview and the receipt (see beamDirection). */
export function drawnBeamWords(project,drawn,{waiting=false}={}){
  const d=beamDirection(project,drawn.assembly);
  if(drawn.stairStop)return {ok:false,text:'stops at the stairwell, so the floor can’t rest on it'};
  if(drawn.beamStop)return {ok:false,text:'stops at your other beam, so the floor can’t rest on it'};
  if(d.what==='roof')return d.holds?{ok:true,text:'holds up the roof'}:{ok:false,text:'runs down the roof slope, so the roof can’t rest on it'};
  if(d.holds)return {ok:true,text:'holds up the floor above'};
  return {ok:true,turns:true,text:waiting?'Plan supports turns the floor panels to rest on it':'the app turns the floor panels to rest on it'};
}
/**
 * Whether a beam drawn this way holds up what is above it, before anything is planned: across the floor panels (or
 * along the ridge, for the roof) it does; along the floor panels it does once the app turns them, which planning does
 * for the owner's beams (the planner ranks plans that leave an owner's beam idle below ones that use it). The roof's
 * panels follow the roof the owner chose, so a beam across the ridge never holds the roof.
 */
export function beamDirection(project,assembly){
  const s=project.shell;
  if(assembly.supportedFloor==='roof')return {holds:assembly.axis===s.ridge,turns:false,what:'roof'};
  return {holds:assembly.axis!==s.floorAxis,turns:assembly.axis===s.floorAxis,what:'floor'};
}
/**
 * The drawn beam ready to add: the fewest posts that let a beam within the headroom span it (posts only where its ends
 * rest on nothing), and any beam of the app's own it would cross or overlap removed, since the owner's beam takes that
 * place. Returns {command, posts, ok, reason} or {reason}.
 */
export function sizedDrawnBeam(project,level,a,b){
  const drawn=drawnBeam(project,level,a,b);if(drawn.reason)return drawn;
  const as=drawn.assembly,rect=x=>{const w=(x.beam?.width??6)/2+3;return x.axis==='length'?[x.start,x.end,x.position-w,x.position+w]:[x.position-w,x.position+w,x.start,x.end];};
  const mine=rect(as),hit=r=>Math.min(mine[1],r[1])-Math.max(mine[0],r[0])>EPS&&Math.min(mine[3],r[3])-Math.max(mine[2],r[2])>EPS;
  const clear=project.shell.supportLayout.assemblies.filter(x=>x.id.startsWith('auto-')&&x.kind==='beam_columns'&&x.supportedFloor===as.supportedFloor&&hit(rect(x)));
  const commands=clear.map(x=>({type:'removeSupport',level:builderSupportLevel(project,x),id:x.id}));
  let trial;try{trial=commands.reduce((p,c)=>applyBuilderCommand(p,c),project);trial=applyBuilderCommand(trial,{type:'addSupport',level,assembly:as});}
  catch(error){const m=error instanceof Error?error.message:String(error);return {reason:/overlap in positive volume/.test(m)?'A beam can’t cross or overlap another of your beams. End it beside that beam, or move one of them.':m};}
  const opts=beamOptions(trial,as.id,loadsFor(trial));let pick=opts?.options.find(o=>o.ok)??null;
  // Posts never stand on a stair: move them clear and size the beam for where they end up.
  if(pick?.columns.length){const ats=postsClearOfStairs(trial,as,pick.columns.map(c=>c.at));if(ats.some((x,i)=>x!==pick.columns[i].at)){const moved=sizeForPosts(trial,as.id,loadsFor(trial),ats);if(moved?.ok)pick=moved;}}
  const assembly=pick?{...as,beam:{...pick.beam},columns:pick.columns.map((col,i)=>({id:as.id+'-'+(i+1),at:col.at,material:'glulam',width:col.width,depth:col.depth}))}:as;
  return {command:commands.length?{type:'batch',commands:[...commands,{type:'addSupport',level,assembly}]}:{type:'addSupport',level,assembly},
    id:as.id,posts:assembly.columns.length,ok:Boolean(pick),reason:pick?null:opts?.options[0]?.reason??null,replaced:clear.map(x=>x.id),drawn};
}

/** Whether a stairwell in the floor above lies on this line between start and end (a beam can't pass through it). */
export function stairwellOnLine(project,level,axis,position,start,end){
  if(level>=project.shell.storyHeights.length)return false;const q=axis==='length'?0:1;
  return (getFloor(project,level)?.stairs??[]).some(st=>stairGeometry(project.shell,level,st).openings.some(o=>{const [o0,o1]=q===0?[o.x0,o.x1]:[o.y0,o.y1],[k0,k1]=q===0?[o.y0,o.y1]:[o.x0,o.x1];
    return position>k0-STAIRWELL_CLEAR_IN+EPS&&position<k1+STAIRWELL_CLEAR_IN-EPS&&o1+STAIRWELL_CLEAR_IN>start+EPS&&o0-STAIRWELL_CLEAR_IN<end-EPS;}));
}
/**
 * The stretch a support line at `position` must cover on the floor below `level`'s ceiling to carry panel ends. Given
 * the beam's own {start,end} (and its id as `except`), the stretch stops where load-bearing walls or other supports on
 * the same line already carry on to the outside wall, since supports on one line count together.
 */
export function supportReach(project,level,axis,position,{start=null,end=null,except=null}={}){
  const q=axis==='length'?0:1;
  const d=createSupportContext(project.shell).occupiedDomains.filter(x=>x.storyIndex===level-1).map(x=>q===0?[x.x0,x.x1,x.y0,x.y1]:[x.y0,x.y1,x.x0,x.x1]).find(x=>position>x[2]+EPS&&position<x[3]-EPS);
  if(!d)return null;
  if(start===null||end===null||level>=project.shell.storyHeights.length)return [d[0],d[1]];
  const runs=lineSupports(project,level,axis,position,except),left=runs.find(([s])=>s<=d[0]+LINE_IN),right=runs.find(([,e])=>e>=d[1]-LINE_IN);
  return [left?Math.min(start,left[1]):d[0],right?Math.max(end,right[0]):d[1]];
}
/**
 * Whether a beam or wall actually carries panel ends overhead, and if not why, in words: panels rest only on a line
 * that runs across them and reaches across the whole floor (wall to wall).
 * For a wall pass {wall, level}; for a beam pass {assembly}. Returns {carries, why, reach}.
 */
export function supportCarries(project,built,{wall=null,level=null,assembly=null}){
  const lines=built?.model?.supports?.bearingLines??[],top=project.shell.storyHeights.length;
  let axis,position,lvl,start,end,target;
  if(assembly){axis=assembly.axis;position=assembly.position;lvl=builderSupportLevel(project,assembly);start=assembly.start;end=assembly.end;target=assembly.supportedFloor;
    if(lines.some(l=>l.eligibleForPanelBays&&(l.id==='bearing-'+assembly.id||l.id.startsWith('bearing-'+assembly.id+'-'))))return {carries:true,why:null,reach:null};}
  else{const q=Math.abs(wall.a[1]-wall.b[1])<1e-6?0:1;axis=q===0?'length':'width';position=wall.a[1-q];lvl=level;start=Math.min(wall.a[q],wall.b[q]);end=Math.max(wall.a[q],wall.b[q]);target=level<top?level+1:'roof';
    if(lines.some(l=>l.eligibleForPanelBays&&l.axis===axis&&l.supportedFloor===target&&Math.abs(l.position-position)<=6))return {carries:true,why:null,reach:null};}
  if(target==='roof')return {carries:false,why:'The roof panels above don’t rest on it.',reach:null};
  if(axis===project.shell.floorAxis)return {carries:false,why:'It runs the same way as the floor panels above, so they can’t rest on it.',reach:null};
  // What it still has to reach, counting load-bearing walls and supports that carry on along its line.
  const reach=supportReach(project,lvl,axis,position,{start,end,except:assembly?.id??wall?.id??null}),full=supportReach(project,lvl,axis,position),joined=reach&&full&&(reach[0]>full[0]+1||reach[1]<full[1]-1);
  if(reach&&(start>reach[0]+1||end<reach[1]-1))return {carries:false,why:joined?'It doesn’t meet the wall or beam that carries on along its line, so the panels above can’t rest on it yet.':'It doesn’t reach across the floor, so the panels above can’t rest on it yet.',reach};
  return {carries:false,why:wall&&wall.bearing!=='candidate'?'It’s an ordinary wall; panels rest on it only when it’s load-bearing.':'The panels above don’t rest on it yet.',reach};
}

/**
 * Post positions along a beam moved clear of any stair on the floor they stand on (to the nearer side, a post's width
 * clear), so a post never stands on the treads.
 */
export function postsClearOfStairs(project,assembly,ats,{post=6}={}){
  const level=builderSupportLevel(project,assembly),floor=getFloor(project,level),q=along(assembly),v=assembly.position;
  const rects=(floor.stairs??[]).flatMap(st=>stairGeometry(project.shell,level,st).footprints).map(r=>q===0?[r.x0,r.x1,r.y0,r.y1]:[r.y0,r.y1,r.x0,r.x1])
    .filter(r=>v>r[2]-post/2&&v<r[3]+post/2);
  return ats.map(at=>{const r=rects.find(r=>at>r[0]-post/2&&at<r[1]+post/2);if(!r)return at;
    const lo=r[0]-post/2-.5,hi=r[1]+post/2+.5,options=[lo,hi].filter(x=>x>=assembly.start-1e-6&&x<=assembly.end+1e-6);
    return options.sort((m,n)=>Math.abs(m-at)-Math.abs(n-at))[0]??at;});
}

// ---- Beams over a stair -------------------------------------------------------------------------------------------
const ftIn=v=>{const t=Math.round(v),f=Math.floor(t/12),i=t%12;return f?f+'′'+(i?' '+i+'″':''):i+'″';};
const planRect=a=>{const w=(a.beam?.width??6)/2;return a.axis==='length'?{x0:a.start,x1:a.end,y0:a.position-w,y1:a.position+w}:{x0:a.position-w,x1:a.position+w,y0:a.start,y1:a.end};};
const withAssembly=(project,a)=>{const p=structuredClone(project),list=p.shell.supportLayout.assemblies,i=list.findIndex(x=>x.id===a.id);if(i>=0)list[i]=structuredClone(a);else list.push(structuredClone(a));return p;};
/** The stair conflict a beam has where it is now (see stairBeamConflict), or null. The app's own stair headers frame the stairwell and are exempt. */
export function beamStairConflict(project,a,{edited=false}={}){
  if(!a||a.kind!=='beam_columns'||!edited&&a.id.startsWith('auto-stair-'))return null;
  let level;try{level=builderSupportLevel(project,a);}catch{return null;}
  const stairs=project.architecture.floors.find(f=>f.level===level)?.stairs??[];if(!stairs.length)return null;
  const c=stairBeamConflict(project.shell,level,stairs,planRect(a),a.beam?.depth??12);return c?{...c,level}:null;
}
// Posts kept off the treads and the section re-checked for where they end up; null when no beam within the headroom fits.
function settled(project,a,{choosePosts=false}={}){
  let p=withAssembly(project,a),next=structuredClone(a);const loads=loadsFor(p);
  if(choosePosts){const opts=beamOptions(p,a.id,loads),pick=opts?.options.find(o=>o.ok);if(!pick)return null;
    next={...next,beam:{...pick.beam},columns:pick.columns.map((c,i)=>({id:a.id+'-'+(i+1),at:c.at,material:'glulam',width:c.width,depth:c.depth}))};p=withAssembly(project,next);}
  if(next.columns.length){const ats=postsClearOfStairs(p,next,next.columns.map(c=>c.at));if(ats.some((x,i)=>Math.abs(x-next.columns[i].at)>1e-6)){const moved=sizeForPosts(p,a.id,loads,ats);if(!moved?.ok)return null;
    next={...next,beam:{...moved.beam},columns:moved.columns.map((c,i)=>({id:next.columns[i]?.id??a.id+'-'+(i+1),at:c.at,material:'glulam',width:c.width,depth:c.depth}))};}}
  return next;
}
/**
 * The one-step command that puts `fixed` in place of the beam `id` (or adds it, for a beam being drawn). A beam of the
 * app's own becomes the owner's under a fresh id, as any owner edit does; app beams it would overlap give way, as when
 * a beam is drawn (sizedDrawnBeam).
 */
function replaceCommand(project,level,id,fixed){
  const old=project.shell.supportLayout.assemblies.find(x=>x.id===id),keepId=old&&/^support-\d+$/.test(old.id)?old.id:null;
  const assembly={...structuredClone(fixed),id:keepId??freshSupportId(project)};
  assembly.columns=assembly.columns.map((c,i)=>({...c,id:assembly.id+'-'+(i+1)}));
  const r=planRect(assembly),grow=3,hit=x=>{const q=planRect(x);return Math.min(r.x1+grow,q.x1)-Math.max(r.x0-grow,q.x0)>EPS&&Math.min(r.y1+grow,q.y1)-Math.max(r.y0-grow,q.y0)>EPS;};
  const clear=project.shell.supportLayout.assemblies.filter(x=>x.id!==id&&x.id.startsWith('auto-')&&x.kind==='beam_columns'&&x.supportedFloor===assembly.supportedFloor&&hit(x));
  const commands=[...(old?[{type:'removeSupport',level,id}]:[]),...clear.map(x=>({type:'removeSupport',level:builderSupportLevel(project,x),id:x.id})),{type:'addSupport',level,assembly}];
  const command=commands.length===1?commands[0]:{type:'batch',commands};
  try{applyBuilderCommand(project,command);}catch{return null;}
  return {command,id:assembly.id};
}
/**
 * Whether beam `a` (as it would be after a draw, drag or reach) crosses a stairwell or hangs into a stair's headroom,
 * and the fixes: move it sideways just clear (onto the stairwell's edge when that is enough), or stop it before the
 * stair, each with posts off the treads and a section that still fits. `base` is the project the fix applies to (the
 * one before the refused edit); `id` the beam being edited there, if any. Returns null or
 * {kind, stairId, level, message, fixes:[{label, assembly, command, id}]}.
 */
export function beamStairCheck(project,a,{base=project,id=a?.id,edited=false}={}){
  const c=beamStairConflict(project,a,{edited});if(!c)return null;
  // Fixes are worked out on the house without the beam being edited, so it isn't counted twice; a fixed beam is the owner's.
  const room=id?{...base,shell:{...base.shell,supportLayout:{...base.shell.supportLayout,assemblies:base.shell.supportLayout.assemblies.filter(x=>x.id!==id)}}}:base;
  a={...a,id:id&&/^support-\d+$/.test(id)?id:freshSupportId(base)};
  const level=c.level,q=along(a),w=a.beam?.width??6,fixes=[];
  const message=c.kind==='stairwell'?'This beam would cross the stairwell, where the floor above is open and people climb through.':'This beam would hang into the stair’s headroom: the stair needs 6′ 8″ clear above every step.';
  // A dragged beam that also slid past a wall along its line is kept within the stretch it had before the drag.
  const orig=id?base.shell.supportLayout.assemblies.find(x=>x.id===id):null;
  const within=f=>{if(!orig)return null;const start=Math.max(f.start,orig.start),end=Math.min(f.end,orig.end);return end-start>=24?{...f,start,end,columns:f.columns.filter(col=>col.at>=start-1e-6&&col.at<=end+1e-6)}:null;};
  const add=(label,fixed)=>{for(const f of [fixed,fixed&&within(fixed)]){if(!f||beamStairConflict(withAssembly(room,f),f))continue;const r=replaceCommand(base,level,id,f);if(r){fixes.push({label,level,assembly:f,...r});return true;}}return false;};
  const across=r=>q===0?[r.y0,r.y1]:[r.x0,r.x1],spanAlong=r=>q===0?[r.x0,r.x1]:[r.y0,r.y1];
  // Sideways: past the stretch where the beam is in the way, re-checked at its new place (a deeper beam needs more room).
  const sideways=[];
  for(const side of [-1,1]){
    let pos=a.position,moved=null;
    for(let i=0;i<6;i++){const trial={...a,position:pos},k=beamStairConflict(withAssembly(room,trial),trial);if(!k){moved=trial;break;}
      const zone=[...k.openings,...k.steps].filter(r=>{const [s0,s1]=spanAlong(r);return s1>a.start+.5&&s0<a.end-.5;}).map(across);if(!zone.length)break;
      const k0=Math.min(...zone.map(z=>z[0])),k1=Math.max(...zone.map(z=>z[1]));pos=side<0?Math.min(pos,k0-w/2):Math.max(pos,k1+w/2);}
    if(!moved||Math.abs(moved.position-a.position)<.5)continue;
    const fixed=settled(room,{...moved,columns:moved.columns.map(col=>({...col}))});
    const atEdge=c.openings.some(o=>Math.abs((side<0?across(o)[0]:across(o)[1])-(moved.position-side*w/2))<.5);
    if(fixed)sideways.push({dist:Math.abs(moved.position-a.position),label:atEdge?'Move it to the stairwell’s edge':'Move it '+ftIn(Math.abs(moved.position-a.position))+' over, clear of the stair',fixed});
  }
  for(const s of sideways.sort((m,n)=>m.dist-n.dist))if(add(s.label,s.fixed))break;
  // Along its line: stop before the stair (its whole footprint, so the end post stands off the treads).
  const zone=c.footprints.filter(r=>{const [k0,k1]=across(r);return k1>a.position-w/2+.5&&k0<a.position+w/2-.5;}).map(spanAlong);
  if(zone.length){const z0=Math.min(...zone.map(z=>z[0])),z1=Math.max(...zone.map(z=>z[1])),runs=[[a.start,Math.min(a.end,z0)],[Math.max(a.start,z1),a.end]].filter(([s,e])=>e-s>=24).sort((m,n)=>(n[1]-n[0])-(m[1]-m[0]));
    for(const [start,end] of runs)if(add(c.kind==='stairwell'?'Stop it at the stairwell':'Stop it before the stair',settled(room,{...a,start,end,columns:[]},{choosePosts:true})))break;}
  return {kind:c.kind,stairId:c.stairId,level,message,fixes};
}
/**
 * A beam drawn along a stairwell is refused by drawnBeam ("Draw it beside the stair"). The one-click version: the same
 * stroke moved just clear of the stairwell on the nearer side, beyond the room the stair beam along that edge needs,
 * then drawn as usual. Returns {label, command, id} or null.
 */
export function drawnBeamStairFix(project,level,a,b){
  const q=Math.abs(b[0]-a[0])>=Math.abs(b[1]-a[1])?0:1,c=1-q,mid=(a[q]+b[q])/2,pos=a[c],options=[];
  for(const st of getFloor(project,level)?.stairs??[])for(const o of stairGeometry(project.shell,level,st).openings){
    const [o0,o1]=q===0?[o.x0,o.x1]:[o.y0,o.y1],[k0,k1]=q===0?[o.y0,o.y1]:[o.x0,o.x1];
    if(mid<o0-STAIRWELL_CLEAR_IN||mid>o1+STAIRWELL_CLEAR_IN||pos<=k0-STAIRWELL_CLEAR_IN||pos>=k1+STAIRWELL_CLEAR_IN)continue;
    options.push(k0-STAIRWELL_CLEAR_IN-1,k1+STAIRWELL_CLEAR_IN+1);}
  for(const v of options.sort((m,n)=>Math.abs(m-pos)-Math.abs(n-pos))){
    const shift=p=>{const r=[...p];r[c]=v;return r;},r=sizedDrawnBeam(project,level,shift(a),shift(b));
    if(!r.command||!r.ok)continue;const added=r.command.type==='batch'?r.command.commands.at(-1).assembly:r.command.assembly;
    if(beamStairConflict(withAssembly(project,added),added))continue;
    return {label:'Draw it beside the stairwell ('+ftIn(Math.abs(v-pos))+' over)',level,command:r.command,id:r.id};
  }
  return null;
}
