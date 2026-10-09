// Sizes every app-placed beam and post from the loads it carries (beam-sizing.mjs does the mechanics).
// A beam carries the floor or roof halfway to the next support on each side, plus anything that stands on it from
// the level above; a post carries the beam on each side of it halfway to the next support, plus any post above it.
// These are preliminary design sizes with stated assumptions, not an engineered design.
import {beamChecks,sizeBeam,maxBeamSpan,sizePost,GLULAM} from './beam-sizing.mjs';
import {createSupportContext} from './support-context.mjs';
import {builderSupportLevel} from './builder-model.mjs';
import {stairShape} from './builder-stairs.mjs';
import {isOverhangBeam,overhangLineLoad,OVERHANG_BEAM_WIDTHS_IN,OVERHANG_POST_ALONG_IN} from './overhang-loads.mjs';

const T={TL300S:4.125,TL500S:6.875,TL700S:9.625},EPS=1e-6;
// Design loads (psf): Austin residential defaults unless the project sets its own.
export const defaultLoads=Object.freeze({livePsf:40,superimposedDeadPsf:20,snowPsf:30,roofDeadPsf:20});
export function loadsFor(project){
 const l=project.shell.supportLayout?.loads??{};
 return {livePsf:l.livePsf??defaultLoads.livePsf,superimposedDeadPsf:l.superimposedDeadPsf??defaultLoads.superimposedDeadPsf,snowPsf:l.snowPsf??defaultLoads.snowPsf,roofDeadPsf:defaultLoads.roofDeadPsf};
}

// Clear headroom kept under a beam in a room (7′), and the deepest beams allowed.
export const BEAM_HEADROOM_IN=84,MAX_BEAM_DEPTH_IN=24,MAX_RIDGE_DEPTH_IN=36;
const isAuto=a=>a.id.startsWith('auto-');
const kindOf=a=>a.id.startsWith('auto-ridge-')?'ridge':a.id.startsWith('auto-stair-')?'header':a.id.startsWith('auto-porch-')?'porch':'beam';

/** Floor or roof load per square foot of plan: {totalPsf, livePsf, kind}. CLT self-weight at the stated wood density. */
export function areaLoads(shell,supported,loads){
  const roof=supported==='roof',cos=roof&&shell.roof!=='flat'?12/Math.hypot(12,shell.pitch??0):1;
  const self=ply=>(T[ply]??6.875)/12*GLULAM.densityPcf;
  const live=roof?loads.snowPsf:loads.livePsf,dead=roof?(loads.roofDeadPsf+self(shell.roofPly))/cos:loads.superimposedDeadPsf+self(shell.floorPly);
  return {totalPsf:live+dead,livePsf:live,kind:roof?'roof':'floor'};
}
const along=a=>a.axis==='length'?0:1;
const covers=(a,lo,hi)=>a.start<hi-EPS&&a.end>lo+EPS;
/** Tributary width of a support line: halfway to the next support on each side (other lines, load-bearing walls, outside walls). */
export function tributaryIn(project,a,ctx=createSupportContext(project.shell)){
  const s=project.shell,q=along(a),c=1-q,t=T[s.wallPly]??4.125,level=safeLevel(project,a),list=s.supportLayout.assemblies;
  const others=list.filter(b=>b.id!==a.id&&b.supportedFloor===a.supportedFloor&&b.axis===a.axis&&covers(b,a.start,a.end)).map(b=>b.position);
  const walls=(project.architecture.floors.find(f=>f.level===level)?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&w.bearing==='candidate'&&Math.abs(w.a[c]-w.b[c])<EPS&&Math.max(w.a[q],w.b[q])>a.start+EPS&&Math.min(w.a[q],w.b[q])<a.end-EPS).map(w=>w.a[c]);
  const d=ctx.occupiedDomains.find(d=>d.storyIndex===level-1&&(c===0?d.x0<=a.position+EPS&&d.x1>=a.position-EPS:d.y0<=a.position+EPS&&d.y1>=a.position-EPS));
  // Under a compound roof (roof-wings.mjs) a roof line carries only its own wing's roof, out to that wing's walls.
  const mid=(a.start+a.end)/2,wing=a.supportedFloor==='roof'?ctx.compoundRoof?.summary.wings.find(w=>{const r=w.rect,x=q===0?mid:a.position,y=q===0?a.position:mid;return x>=r.x0&&x<=r.x1&&y>=r.y0&&y<=r.y1;}):null;
  const edges=wing?[(c===0?wing.rect.x0:wing.rect.y0)+t/2,(c===0?wing.rect.x1:wing.rect.y1)-t/2]:d?[(c===0?d.x0:d.y0)-t/2,(c===0?d.x1:d.y1)+t/2]:[];
  const all=[...others,...walls,...edges].filter(v=>Math.abs(v-a.position)>EPS);
  const below=all.filter(v=>v<a.position),above=all.filter(v=>v>a.position);
  const lo=below.length?Math.max(...below):a.position,hi=above.length?Math.min(...above):a.position;
  return Math.max(12,(hi-lo)/2);
}
function safeLevel(project,a){try{return builderSupportLevel(project,a);}catch{return 1;}}
/** Where a beam is held up: its posts, its ends where it rests on a wall, and any load-bearing wall running under it. */
export function supportPoints(project,a){
  const q=along(a),c=1-q,level=safeLevel(project,a);
  const under=(project.architecture.floors.find(f=>f.level===level)?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&w.bearing==='candidate'&&Math.abs(w.a[c]-w.b[c])<EPS&&Math.abs(w.a[c]-a.position)<EPS)
    .map(w=>[Math.max(a.start,Math.min(w.a[q],w.b[q])),Math.min(a.end,Math.max(w.a[q],w.b[q]))]).filter(([x,y])=>y-x>EPS).sort((m,n)=>m[0]-n[0]);
  const pts=[...a.columns.map(col=>col.at),...under.flat()];
  if(!a.columns.some(col=>Math.abs(col.at-a.start)<=12))pts.push(a.start);
  if(!a.columns.some(col=>Math.abs(col.at-a.end)<=12))pts.push(a.end);
  const sorted=[...new Set(pts.map(v=>Math.round(v*1000)/1000))].sort((m,n)=>m-n);
  const inWall=(x,y)=>under.some(([u0,u1])=>x>=u0-EPS&&y<=u1+EPS);
  const spans=sorted.slice(1).map((v,i)=>({from:sorted[i],to:v,length:v-sorted[i],carried:inWall(sorted[i],v)})).filter(sp=>!sp.carried);
  return {points:sorted,spans,under};
}
export function maxDepthFor(project,a,level){
  const k=kindOf(a);if(k==='ridge')return MAX_RIDGE_DEPTH_IN;
  const room=Math.max(9,Math.min(MAX_BEAM_DEPTH_IN,(project.shell.storyHeights[level-1]??108)-BEAM_HEADROOM_IN));
  return k==='header'?(headerBesideStair(project,a)?Math.max(12,room):12):room;
}
/**
 * A stair header is held to 12″ (the depth the stair's headroom is worked out for) only where the climb passes under
 * it. One that runs the same way as a straight flight sits beside the stairwell, alongside the climber rather than
 * overhead, so the room's own headroom applies. Turning stairs keep 12″ on every edge.
 */
function headerBesideStair(project,a){
  for(const f of project.architecture.floors)for(const st of f.stairs??[])if(a.id.startsWith('auto-stair-'+st.id+'-')){
    const shape=stairShape(project.shell,f.level,st);return (shape==='straight'||shape==='landing')&&(st.axis==='x')===(a.axis==='length');}
  return false;
}
/** Line loads (plf) on every support, including what stands on it from the level above, top level first. */
export function lineLoads(project,loads,ctx=createSupportContext(project.shell)){
  const s=project.shell,list=s.supportLayout.assemblies.filter(a=>a.kind==='beam_columns'),out=new Map();
  const order=[...list].sort((a,b)=>safeLevel(project,b)-safeLevel(project,a));
  for(const a of order){
    // A beam under an overhang's open edge carries its slab and the outside wall standing on it (overhang-loads.mjs).
    const overhang=isOverhangBeam(a)?overhangLineLoad(project,a,loads,ctx,areaLoads):null;
    if(overhang){out.set(a.id,overhang);continue;}
    const area=areaLoads(s,a.supportedFloor,loads),trib=tributaryIn(project,a,ctx),level=safeLevel(project,a);
    let total=area.totalPsf*trib/12,live=area.livePsf*trib/12;
    // A line above on the same position (its posts and beam) bears on this one.
    for(const b of list)if(b!==a&&safeLevel(project,b)===level+1&&b.axis===a.axis&&Math.abs(b.position-a.position)<EPS&&covers(b,a.start,a.end)){const u=out.get(b.id);if(u){total+=u.totalPlf;live+=u.livePlf;}}
    out.set(a.id,{totalPlf:total,livePlf:live,kind:area.kind,tributaryIn:trib,level});
  }
  return out;
}
/** Longest post spacing the deepest allowed beam allows under this load. */
export function postSpacingIn(project,a,load){
  const level=load.level??safeLevel(project,a);
  return maxBeamSpan({totalPlf:load.totalPlf,livePlf:load.livePlf,kind:load.kind,maxDepthIn:maxDepthFor(project,a,level)});
}
/**
 * Sizes every app-placed beam and post. Returns {project, report}: the project with sections set (positions unchanged,
 * end posts kept on the beam), and per support the span, loads, section, checks and post loads.
 */
export function sizeSupports(project,loads){
  const s=project.shell,ctx=createSupportContext(s),line=lineLoads(project,loads,ctx),report=[];
  const next=structuredClone(project),list=next.shell.supportLayout.assemblies;
  const postLoad=new Map();// key level:x:y → lb from the post above
  const order=[...list.filter(a=>a.kind==='beam_columns'&&isAuto(a))].sort((a,b)=>safeLevel(project,b)-safeLevel(project,a));
  for(const a of order){
    const load=line.get(a.id),level=load.level,{points,spans}=supportPoints(project,a),span=Math.max(0,...spans.map(sp=>sp.length));
    const maxDepthIn=maxDepthFor(project,a,level),kind=load.kind;
    const overhang=isOverhangBeam(a),widths=overhang?OVERHANG_BEAM_WIDTHS_IN:undefined;
    let section=span>0?sizeBeam({spanIn:span,totalPlf:load.totalPlf,livePlf:load.livePlf,kind,maxDepthIn,widths}):{widthIn:5.125,depthIn:9,checks:null};
    const ok=Boolean(section);if(!section){const b=overhang?OVERHANG_BEAM_WIDTHS_IN.at(-1):10.75,d=maxDepthIn;section={widthIn:b,depthIn:d,checks:beamChecks({widthIn:b,depthIn:d,spanIn:span,totalPlf:load.totalPlf,livePlf:load.livePlf,kind})};}
    a.beam={material:'glulam',width:section.widthIn,depth:section.depthIn};
    const self=GLULAM.densityPcf*section.widthIn*section.depthIn/144,w=load.totalPlf+self,height=s.storyHeights[level-1]??108,posts=[];
    for(const col of a.columns){
      const i=points.findIndex(v=>Math.abs(v-col.at)<1e-3),left=i>0?col.at-points[i-1]:0,right=i>=0&&i<points.length-1?points[i+1]-col.at:0;
      const pt=a.axis==='length'?[col.at,a.position]:[a.position,col.at],key=p=>p.map(v=>Math.round(v)).join(':');
      // A post under an overhang beam also takes any post standing on the wall above it (a ridge post, say).
      const above=overhang?[...postLoad].filter(([k])=>k.startsWith(level+1+':')).map(([k,lb])=>{const [,x,y]=k.split(':').map(Number);return {p:[x,y],lb};})
        .filter(({p})=>Math.abs(p[1-along(a)]-a.position)<=a.beam.width/2+(T[s.wallPly]??4.125)+2&&Math.abs(p[along(a)]-col.at)<=6).reduce((n,x)=>n+x.lb,0):(postLoad.get(level+1+':'+key(pt))??0);
      const loadLb=w*(left+right)/2/12+above;
      // A post inside a wall keeps the wall's thickness and grows the other way; others are square.
      const thin=Math.min(col.width,col.depth)<5;let size=null;
      // An overhang post stays inside the 6″ band along the overhang's face: 5⅛″ across it, longer along the beam.
      if(overhang){const b=OVERHANG_BEAM_WIDTHS_IN[0],d=OVERHANG_POST_ALONG_IN.find(d=>sizePost({loadLb,heightIn:height,kind,widthIn:b,depthIn:d}))??OVERHANG_POST_ALONG_IN.at(-1);
        const [cw,cd]=a.axis==='length'?[d,b]:[b,d];col.width=cw;col.depth=cd;col.at=Math.min(a.end-d/2,Math.max(a.start+d/2,col.at));
        postLoad.set(level+':'+key(pt),(postLoad.get(level+':'+key(pt))??0)+loadLb);posts.push({id:col.id,loadLb,heightIn:height,widthIn:cw,depthIn:cd});continue;}
      if(thin){const b=Math.min(col.width,col.depth);for(const d of [5.5,7.25,9.25,11.25,13.25,15.25]){const p=sizePost({loadLb,heightIn:height,kind,widthIn:b,depthIn:d,braced:true});if(p){size={b,d};break;}}}
      if(!size){const p=sizePost({loadLb,heightIn:height,kind});size=p?{b:p.widthIn,d:p.depthIn}:{b:10.75,d:10.75};}
      const [cw,cd]=thin?(col.width<col.depth?[size.b,size.d]:[size.d,size.b]):[size.b,size.d];
      col.width=cw;col.depth=cd;
      postLoad.set(level+':'+key(pt),(postLoad.get(level+':'+key(pt))??0)+loadLb);
      posts.push({id:col.id,loadLb,heightIn:height,widthIn:cw,depthIn:cd});
    }
    report.push({id:a.id,kind:kindOf(a),...(overhang?{overhang:true,wallPlf:load.wallPlf,carriedPlf:load.carriedPlf,carries:load.parts}:{}),level,supportedFloor:a.supportedFloor,spanIn:span,tributaryIn:load.tributaryIn,totalPlf:load.totalPlf,livePlf:load.livePlf,
      widthIn:section.widthIn,depthIn:section.depthIn,maxDepthIn,ok,checks:section.checks,posts,carriedByWallIn:spans.length?null:a.end-a.start});
  }
  return {project:next,report};
}
