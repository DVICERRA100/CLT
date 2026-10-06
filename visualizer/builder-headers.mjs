// Headers over doors, windows and garage doors. A wall that is CLT or carries load gets a glulam header over each
// opening, sized by beam-sizing.mjs for the strip of floor and roof the wall carries; a stud partition gets framing
// (king and jack studs and a flat header, built in builder-build.mjs). These are conceptual, preliminary sizes from
// basic mechanics, not an engineered design: bearing, connections and the effect of the opening on the panel around it
// are the engineer's. Nothing here blocks an edit: an opening too wide for any header the wall above it leaves room
// for is narrowed (or lowered) by the smallest amount, and the receipt says so (fitOpenings).
import {sizeBeam,FLUSH_BEAM_WIDTHS_IN,GLULAM} from './beam-sizing.mjs';
import {areaLoads,loadsFor} from './builder-sizing.mjs';
import {openingWall,getFloor} from './builder-model.mjs';
import {DOOR_SHIPPING_BASE_IN} from './openings-cut.mjs';

const EPS=1e-6,T={TL300S:4.125,TL500S:6.875,TL700S:9.625};
export const HEADER_MIN_DEPTH_IN=9,HEADER_MAX_DEPTH_IN=24,HEADER_BEARING_IN=3,PARTITION_HEADER_DEPTH_IN=3.5,FRAMED_IN=3.5;
const wallAxisName=w=>Math.abs(w.a[1]-w.b[1])<EPS?'length':'width';
const openingAxisName=o=>o.axis==='x'?'length':'width';
const inch=v=>Math.round(v*1000)/1000;

/** What an opening sits in: 'clt', 'bearing_stud' (a stud wall that carries load), 'partition' (a stud wall that does not) or 'none' (a beam, not a wall). */
export function openingHost(project,level,o){
  const floor=getFloor(project,level),wall=openingWall(floor,o);if(!wall)return null;
  let c=wall.construction;
  if(c==='mixed'){const q=wall.a[0]!==wall.b[0]?0:1,t=(o.center[q]-wall.a[q])/(wall.b[q]-wall.a[q]),seg=wall.segments.find(s=>t>=s.t0-EPS&&t<=s.t1+EPS)??wall.segments[0];c=seg.construction;}
  const kind=wall.source==='exterior'||c==='clt'?'clt':c==='framed'?(wall.bearing==='candidate'?'bearing_stud':'partition'):'none';
  return {wall,construction:c,kind,exterior:wall.source==='exterior',thicknessIn:kind==='clt'?(T[project.shell.wallPly]??4.125):FRAMED_IN};
}
/** Headroom above an opening to the ceiling of its floor. */
export const headroomAbove=(project,level,o)=>(project.shell.storyHeights[level-1]??108)-(o.sill+o.height);

// The strip of floor and roof panels that bear on this wall: halfway to the next bearing line each side.
function tributaryFor(project,level,wall,supported,lo,hi){
  const s=project.shell,axisName=wallAxisName(wall),q=axisName==='length'?0:1,c=1-q,P=wall.a[c],lines=[];
  const floor=getFloor(project,level);
  for(const w of floor.walls){if(w===wall||w.open||wallAxisName(w)!==axisName||!(w.source==='exterior'||w.bearing==='candidate'))continue;
    if(Math.max(w.a[q],w.b[q])>lo+EPS&&Math.min(w.a[q],w.b[q])<hi-EPS)lines.push(w.a[c]);}
  for(const a of s.supportLayout.assemblies)if(a.supportedFloor===supported&&a.axis===axisName&&a.end>lo+EPS&&a.start<hi-EPS)lines.push(a.position);
  const below=lines.filter(v=>v<P-1),above=lines.filter(v=>v>P+1),b=below.length?Math.max(...below):null,a=above.length?Math.min(...above):null;
  let trib=b!==null&&a!==null?(a-b)/2:a!==null?(a-P)/2:b!==null?(P-b)/2:0;
  // A roof panel on an outside wall also carries its overhang.
  if(supported==='roof'&&wall.source==='exterior'&&(b===null||a===null))trib+=s.eaveOverhang??0;
  return Math.max(0,trib);
}
/** Which floors and roof the wall carries, as the panels run: a wall parallel to a panel's span carries none of it. */
export function carriedBy(project,level,wall){
  const s=project.shell,axisName=wallAxisName(wall),out=[],stories=s.storyHeights.length;
  if(!(wall.source==='exterior'||wall.bearing==='candidate'))return out;
  for(let k=level+1;k<=stories;k++)if(axisName!==s.floorAxis)out.push(k);
  if(s.roof==='hip'||axisName===s.ridge)out.push('roof');
  return out;
}
/** The line load on the wall over an opening, in lb/ft (the wall above it is added). */
export function headerLoad(project,level,o,host,loads=loadsFor(project)){
  const s=project.shell,carried=carriedBy(project,level,host.wall),lo=o.center[o.axis==='x'?0:1]-o.width/2,hi=lo+o.width;
  let total=0,live=0;const tribs=[];
  for(const sup of carried){const trib=tributaryFor(project,level,host.wall,sup,lo,hi),a=areaLoads(s,sup,loads);total+=a.totalPsf*trib/12;live+=a.livePsf*trib/12;tribs.push({supported:sup,tributaryIn:trib});}
  // The wall itself, from the top of the opening to the roof.
  const above=headroomAbove(project,level,o)+s.storyHeights.slice(level).reduce((n,h)=>n+h,0),t=T[s.wallPly]??4.125;
  total+=above/12*(t/12)*GLULAM.densityPcf;
  return {totalPlf:total,livePlf:live,kind:carried.some(v=>v!=='roof')||!carried.length?'floor':'roof',carries:carried,tributaries:tribs};
}
const widthsFor=host=>FLUSH_BEAM_WIDTHS_IN.filter(w=>w<=host.thicknessIn+EPS);
/** The lightest glulam header that carries the opening in the headroom above it, or {ok:false, reason}. */
export function sizeHeader(project,level,o,host,loads=loadsFor(project)){
  const room=headroomAbove(project,level,o),maxDepthIn=Math.min(HEADER_MAX_DEPTH_IN,room),load=headerLoad(project,level,o,host,loads);
  const base={openingId:o.id,level,wallId:host.wall.id,host:host.kind,carries:load.carries,tributaries:load.tributaries,totalPlf:load.totalPlf,livePlf:load.livePlf,loadKind:load.kind,spanIn:o.width,maxDepthIn,headroomIn:room};
  const widths=widthsFor(host);
  if(maxDepthIn<HEADER_MIN_DEPTH_IN-EPS)return {...base,ok:false,reason:'headroom'};
  const section=widths.length?sizeBeam({spanIn:o.width,totalPlf:load.totalPlf,livePlf:load.livePlf,kind:load.kind,maxDepthIn,widths}):null;
  if(!section)return {...base,ok:false,reason:'span'};
  return {...base,ok:true,widthIn:section.widthIn,depthIn:section.depthIn,checks:section.checks};
}
/** Every opening's header: {openingId, host, widthIn, depthIn, ok, ...}. Stud partitions get a flat framing header. */
export function planHeaders(project,loads=loadsFor(project)){
  const out=[];
  for(const floor of project.architecture.floors)for(const o of floor.openings??[]){
    const host=openingHost(project,floor.level,o);if(!host||host.kind==='none')continue;
    if(host.kind==='partition'){out.push({openingId:o.id,level:floor.level,wallId:host.wall.id,host:'partition',ok:true,framing:true,widthIn:FRAMED_IN,depthIn:PARTITION_HEADER_DEPTH_IN,spanIn:o.width,carries:[],totalPlf:0,livePlf:0,headroomIn:headroomAbove(project,floor.level,o)});continue;}
    out.push(sizeHeader(project,floor.level,o,host,loads));
  }
  return out;
}
/**
 * The widest opening (of its centre line, within its wall) whose header fits, or 0. Searches whole inches; the load
 * strip does not depend on the width.
 */
export function widestOpening(project,level,o,host,loads=loadsFor(project)){
  const wall=host.wall,q=o.axis==='x'?0:1,lo=Math.min(wall.a[q],wall.b[q]),hi=Math.max(wall.a[q],wall.b[q]);
  const fits=w=>sizeHeader(project,level,{...o,width:w},host,loads).ok;
  if(!fits(12))return 0;
  let a=12,b=Math.max(12,Math.min(o.width,hi-lo));
  if(fits(b))return b;
  while(b-a>1){const m=Math.floor((a+b)/2);if(fits(m))a=m;else b=m;}
  return a;
}
const feetInches=n=>{const f=Math.floor(n/12),i=Math.round(n-f*12);return i?`${f}′ ${i}″`:`${f}′`;};
const names={door:'door',double_door:'double door',garage_door:'garage door',window:'window'};
/**
 * Never block: an opening whose header cannot fit the wall above it is made the widest that does (keeping its centre
 * and its wall), or, when even a narrow one has no room above it, lowered. Returns {project, notes}; each note is one
 * line in house words for the edit's receipt (the edit's Undo covers it).
 */
export function fitOpenings(project,{loads=loadsFor(project)}={}){
  let next=null;const notes=[];
  for(const [fi,floor] of project.architecture.floors.entries())for(const [oi,o] of (floor.openings??[]).entries()){
    const host=openingHost(project,floor.level,o);if(!host||host.kind==='none'||host.kind==='partition')continue;
    if(sizeHeader(project,floor.level,o,host,loads).ok)continue;
    let fixed={...o};
    // Not enough wall above it: lower the top of the opening until a header has its minimum depth.
    const need=HEADER_MIN_DEPTH_IN;
    if(headroomAbove(project,floor.level,fixed)<need-EPS){const h=(project.shell.storyHeights[floor.level-1]??108)-fixed.sill-need;if(h>=24)fixed.height=Math.floor(h);}
    const width=widestOpening(project,floor.level,fixed,host,loads);
    if(width>=24&&width<fixed.width)fixed.width=width;
    else if(!sizeHeader(project,floor.level,fixed,host,loads).ok)continue;// nothing smaller helps; it is reported, not changed
    if(fixed.width===o.width&&fixed.height===o.height)continue;
    next??=structuredClone(project);Object.assign(next.architecture.floors[fi].openings[oi],{width:fixed.width,height:fixed.height});
    const what=names[o.kind]??'opening',parts=[];
    if(fixed.width<o.width)parts.push('is '+feetInches(fixed.width)+' wide now: a wider one would need a deeper beam over it than the wall above leaves room for');
    if(fixed.height<o.height)parts.push((parts.length?'and is ':'is ')+feetInches(fixed.height)+' tall now, to leave room for the beam over it');
    notes.push('The '+what+' '+parts.join(' '));
  }
  return {project:next??project,notes};
}
/** Panel cut-outs for every opening, and the header pocket over each one that gets a glulam header. World inches. */
export function openingCutouts(project,{stories,edges,thicknessIn,headers=planHeaders(project)}){
  const cuts=[],byOpening=new Map(headers.map(h=>[h.openingId,h]));
  for(const floor of project.architecture.floors){
    const st=stories[floor.level-1];if(!st)continue;
    for(const o of floor.openings??[]){
      const host=openingHost(project,floor.level,o);if(!host||host.kind==='none')continue;
      const q=o.axis==='x'?0:1,perp=1-q,line=host.wall.a[perp],lo=o.center[q]-o.width/2,hi=o.center[q]+o.width/2,z0=st.baseZ+o.sill,z1=z0+o.height;
      cuts.push({id:'cut-'+o.id,openingId:o.id,role:'opening',openingKind:o.kind,axis:q,line,lo,hi,z0,z1,plane:null,shippingBaseIn:o.kind==='door'||o.kind==='double_door'?DOOR_SHIPPING_BASE_IN:null});
      const h=byOpening.get(o.id);
      if(h?.ok&&!h.framing&&host.kind==='clt'){
        const g=headerGeometry(project,floor,o,host,h,{st,edges,thicknessIn});
        cuts.push({id:'pocket-'+o.id,openingId:o.id,role:'header',openingKind:o.kind,axis:q,line,lo:g.lo,hi:g.hi,z0:g.z0,z1:g.z1,plane:g.plane,shippingBaseIn:null});
      }
    }
  }
  return cuts;
}
/** Where a glulam header sits: over the opening, bearing a little each side, recessed into the wall's inside face. */
export function headerGeometry(project,floor,o,host,h,{st,edges,thicknessIn}){
  const q=o.axis==='x'?0:1,perp=1-q,line=host.wall.a[perp],t=host.thicknessIn??thicknessIn;
  // Bearing each side, held back where another opening is close.
  let bl=HEADER_BEARING_IN,br=HEADER_BEARING_IN;
  for(const p of floor.openings??[]){if(p.id===o.id||p.axis!==o.axis||Math.abs(p.center[perp]-o.center[perp])>1e-3)continue;
    const gapR=(p.center[q]-p.width/2)-(o.center[q]+o.width/2),gapL=(o.center[q]-o.width/2)-(p.center[q]+p.width/2);
    if(gapR>=-EPS&&gapR<2*HEADER_BEARING_IN)br=Math.min(br,Math.max(0,gapR/2-.25));
    if(gapL>=-EPS&&gapL<2*HEADER_BEARING_IN)bl=Math.min(bl,Math.max(0,gapL/2-.25));}
  const z0=st.baseZ+o.sill+o.height,lo=o.center[q]-o.width/2-bl,hi=o.center[q]+o.width/2+br;
  // Recessed into the inside face: an outside wall's inside is its inward side, an inside wall's is its far side.
  const edge=host.exterior?edges?.find(e=>e.id===host.wall.exteriorId):null,n=edge?Math.sign(edge.inwardNormal[perp])||1:1,w=Math.min(h.widthIn,t);
  const plane=host.exterior?(n>0?[line+t-w,line+t]:[line-t,line-t+w]):[line+t/2-w,line+t/2];
  return {lo,hi,z0,z1:z0+h.depthIn,plane,widthIn:w,depthIn:h.depthIn,bearingIn:[bl,br],axis:q,perp};
}
export const headerWords=(h)=>h.framing?'Flat framed header in the partition':'Glulam header '+inch(h.widthIn)+'″ × '+inch(h.depthIn)+'″ over a '+feetInches(h.spanIn)+' opening';
