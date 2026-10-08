// What a beam under an overhanging floor carries (the beams withSetbackSupports puts under each open edge of an overhang,
// floor-outlines.mjs overhangs). Inches and pounds; plan dimensions. Like the app's other beams this is a preliminary,
// stated tributary load for sizeBeam, not an engineered design:
//  - the overhanging floor's own slab: halfway to the next support inside when the floor panels span onto the beam,
//    plus the strip out to the slab edge; a 12″ strip when the panels run alongside it;
//  - the outside wall of each floor standing on the beam's line (CLT at its own weight), and what that wall holds up:
//    the next floor's slab the same way, or on the top floor the roof (an eave wall: the eave plus halfway to the ridge
//    or the next roof support; a gable-end wall: the rake plus a 12″ strip). A post standing on the wall above (a ridge
//    post) gets a post of its own under it on the beam (builder-autobuild.mjs withOverhangPosts), so it adds no load
//    along the beam.
// A tie beam carried down under a floor that reaches past two floors (id …-down-N) carries only the posts above, which
// stand directly on its own posts.
import {shellAtLevel,enclosureEdges} from './footprint.mjs';
import {GLULAM,sizeBeam} from './beam-sizing.mjs';
import {OVERHANG_BEAM_IN} from './floor-outlines.mjs';
export const OVERHANG_PREFIX='auto-setback-overhang-';
// The beam sits in a 6″ band inside the overhang's outer face, so it is the narrowest standard glulam (5⅛″) and gets
// deeper, or more posts, instead of wider. Its posts are 5⅛″ across the band and as long along the beam as they need.
export const OVERHANG_BEAM_WIDTHS_IN=[5.125];
export const OVERHANG_POST_ALONG_IN=[5.125,6.75,8.75,10.75];
export const isOverhangBeam=a=>typeof a?.id==='string'&&a.id.startsWith(OVERHANG_PREFIX);
export const isOverhangTie=a=>isOverhangBeam(a)&&/-down-\d+$/.test(a.id);
const T={TL300S:4.125,TL500S:6.875,TL700S:9.625},EPS=1e-6;
/** The overhang edge a beam was placed under: {a, b, inward} from support context overhangGeometry, or null. */
export function overhangEdgeOf(ctx,a){
  const m=/^auto-setback-overhang-f(\d+)-(\d+)/.exec(a.id);if(!m)return null;
  return ctx.overhangGeometry?.find(o=>o.floorNumber===Number(m[1]))?.edges[Number(m[2])-1]??null;
}
/** Longest span a 5⅛″ overhang beam no deeper than maxDepthIn carries under this load (0 if none). */
export function overhangSpanLimitIn({totalPlf,livePlf,kind='floor',maxDepthIn}){
  const fits=L=>Boolean(sizeBeam({spanIn:L,totalPlf,livePlf,kind,maxDepthIn,widths:OVERHANG_BEAM_WIDTHS_IN}));
  let lo=12,hi=1200;if(!fits(lo))return 0;
  while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(fits(mid))lo=mid;else hi=mid;}
  return lo;
}
const overlaps=(a0,a1,b0,b1)=>Math.min(a1,b1)-Math.max(a0,b0)>1;
/**
 * Line load on an overhang beam: {totalPlf, livePlf, kind:'floor', tributaryIn (its own slab), wallPlf, carriedPlf,
 * level, parts:[words]}. `areaLoads(shell, supported, loads)` is builder-sizing's floor/roof load per square foot.
 */
export function overhangLineLoad(project,a,loads,ctx,areaLoads){
  const s=project.shell,level=a.supportedFloor-1,n=s.storyHeights.length;
  if(isOverhangTie(a))return {totalPlf:0,livePlf:0,kind:'floor',tributaryIn:0,wallPlf:0,carriedPlf:0,level,parts:['the posts above, which stand on its own posts']};
  const e=overhangEdgeOf(ctx,a);if(!e)return null;
  const q=a.axis==='length'?0:1,c=1-q,t=T[s.wallPly]??4.125,ft=T[s.floorPly]??6.875,inward=Math.sign(e.inward[c])||1,face=e.a[c];
  const list=s.supportLayout.assemblies;
  // Where something holds the floor (or roof) up along lines parallel to the beam, within its run.
  const supportsOf=(supported,floorLevel)=>[
    ...list.filter(b=>b.id!==a.id&&b.kind==='beam_columns'&&b.supportedFloor===supported&&b.axis===a.axis&&overlaps(a.start,a.end,b.start,b.end)).map(b=>b.position),
    ...(supported==='roof'?[]:(project.architecture.floors.find(f=>f.level===floorLevel)?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&w.bearing==='candidate'&&Math.abs(w.a[c]-w.b[c])<EPS&&
      overlaps(a.start,a.end,Math.min(w.a[q],w.b[q]),Math.max(w.a[q],w.b[q]))).map(w=>w.a[c])),
    ...enclosureEdges(shellAtLevel(s,floorLevel)).filter(g=>g.axis===a.axis&&overlaps(a.start,a.end,Math.min(g.start[q],g.end[q]),Math.max(g.start[q],g.end[q]))).map(g=>g.position+g.inwardNormal[c]*t/2)];
  const gap=(from,dir,values)=>{const d=values.map(v=>(v-from)*dir).filter(v=>v>1);return d.length?Math.min(...d):0;};
  const floorLoad=areaLoads(s,2,loads),roofLoad=areaLoads(s,'roof',loads),across=a.axis!==s.floorAxis;
  // The overhanging floor's slab: panels spanning onto the beam bring half their span; panels alongside it a strip.
  const slab=a.supportedFloor;
  const tributaryIn=across?gap(a.position,inward,supportsOf(slab,level))/2+OVERHANG_BEAM_IN/2:12;
  let total=floorLoad.totalPsf*tributaryIn/12,live=floorLoad.livePsf*tributaryIn/12,wallPlf=0,carried=0;const parts=['floor '+slab+' over the overhang'];
  // The outside wall standing on this line on each floor up, and what it holds up.
  const wallLine=face+inward*t/2;
  for(let j=slab;j<=n;j++){
    const wall=enclosureEdges(shellAtLevel(s,j)).find(g=>g.axis===a.axis&&Math.abs(g.position-face)<=1&&overlaps(a.start,a.end,Math.min(g.start[q],g.end[q]),Math.max(g.start[q],g.end[q])));
    if(!wall)break;
    const h=s.storyHeights[j-1]+(j<n?ft:0),self=GLULAM.densityPcf*(t/12)*(h/12);wallPlf+=self;total+=self;parts.push('the floor '+j+' wall');
    if(j===n){
      // The roof: an eave wall carries the eave and halfway to the next roof support; a gable-end wall only its rake.
      const eaveWall=Boolean(ctx.compoundRoof)||s.roof==='hip'||a.axis===(s.ridge==='width'?'width':'length');
      const trib=eaveWall?(s.eaveOverhang??0)+gap(wallLine,inward,supportsOf('roof',n))/2:(s.rakeOverhang??0)+12;
      carried+=roofLoad.totalPsf*trib/12;total+=roofLoad.totalPsf*trib/12;live+=roofLoad.livePsf*trib/12;parts.push('the roof');
    }else{
      // The next floor's slab on this wall, from both sides where it reaches past it.
      const values=supportsOf(j+1,j),trib=across?(gap(wallLine,inward,values)+gap(wallLine,-inward,values))/2:12;
      carried+=floorLoad.totalPsf*trib/12;total+=floorLoad.totalPsf*trib/12;live+=floorLoad.livePsf*trib/12;parts.push('floor '+(j+1));
    }
  }
  return {totalPlf:total,livePlf:live,kind:'floor',tributaryIn,wallPlf,carriedPlf:carried,level,parts};
}
