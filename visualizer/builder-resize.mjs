// Resizing the whole house: everything inside follows the envelope.
// Each axis gets a piecewise-linear map from the old extent to the new one.
// The front stays where the person put it: the band of rooms behind the last
// cross wall at the growing end takes the change, the way a house is extended.
// Shrinking past a 6′ band frees the next band forward too; only when no bands
// can absorb it does every interval stretch proportionally. Rooms the person
// locked (and porch depths) always keep their size, shared walls stay shared
// and nothing is left outside the shell. The app's own supports are dropped
// and re-solved by builder-autobuild. Only explicit locks can refuse a resize.
import {validateBuilderProject,attachOpenings,reshapeBuilderProject,refitStairs} from './builder-model.mjs';
import {footprintPreset,effectiveEnclosure,shellAtLevel} from './footprint.mjs';
import {outlineSetbacks,withOutlineSetbacks} from './porch-outlines.mjs';

const EPS=1e-6;
const clone=value=>structuredClone(value);
export const AUTO_SUPPORT_PREFIX='auto-';

function mergeIntervals(list){
 const sorted=list.filter(([a,b])=>b-a>EPS).sort((p,q)=>p[0]-q[0]),out=[];
 for(const [a,b] of sorted){const last=out.at(-1);if(last&&a<=last[1]+EPS)last[1]=Math.max(last[1],b);else out.push([a,b]);}
 return out;
}
/** Map [0,from] onto [0,to] keeping `rigid` intervals at their length. Throws when locks leave no room. */
export function axisMap(from,to,rigid=[],{label='size',minFree=12}={}){
 const fixed=mergeIntervals(rigid.map(([a,b])=>[Math.max(0,a),Math.min(from,b)]));
 const rigidLength=fixed.reduce((n,[a,b])=>n+b-a,0),free=from-rigidLength,freeTo=to-rigidLength;
 if(Math.abs(to-from)<EPS)return x=>x;
 if(free<EPS||freeTo<Math.min(minFree,free))throw Error('Locked rooms leave no space to change the '+label+'. Unlock a room (Keep size) or choose a larger '+label+'.');
 const k=freeTo/free;
 return x=>{let out=0,at=0;for(const [a,b] of fixed){if(x<=a){out+=(x-at)*k;return out;}out+=(a-at)*k;if(x<=b)return out+(x-a);out+=b-a;at=b;}return out+(x-at)*k;};
}
const extent=(poly,i)=>[Math.min(...poly.map(p=>p[i])),Math.max(...poly.map(p=>p[i]))];

/**
 * Return the project resized to `length` × `width` (inches) with rooms, walls, open
 * areas, columns, porches and retained supports following the new envelope.
 */
export const MIN_BAND_IN=72;
/**
 * Which part of [0, from] takes a resize to `to`: the band between the last interior cross wall and the growing end
 * ('high' = back / far side, 'low' = front / near side). Shrinking frees bands one at a time, passing over bands
 * shorter than 6′, until the freed bands average at least 6′ afterwards. Returns the intervals to hold rigid, or null
 * when no bands can absorb the change (the caller stretches everything).
 */
function anchoredRigid(project,i,from,to,rigid,end){
 if(Math.abs(to-from)<EPS)return [];
 const fixed=mergeIntervals(rigid.map(([a,b])=>[Math.max(0,a),Math.min(from,b)])),inFixed=(a,b)=>fixed.some(([x,y])=>a>=x-EPS&&b<=y+EPS);
 const cuts=new Set([0,from]);
 for(const f of project.architecture.floors)for(const w of f.walls)if(w.source!=='exterior'&&Math.abs(w.a[i]-w.b[i])<EPS&&w.a[i]>EPS&&w.a[i]<from-EPS)cuts.add(w.a[i]);
 for(const [a,b] of fixed)for(const v of [a,b])if(v>EPS&&v<from-EPS)cuts.add(v);
 const edges=[...cuts].sort((a,b)=>a-b),bands=edges.slice(1).map((b,k)=>[edges[k],b]).filter(([a,b])=>b-a>EPS&&!inFixed(a,b));
 if(end==='high')bands.reverse();
 const delta=to-from,free=[];
 for(const band of bands){
  if(delta<0&&band[1]-band[0]<MIN_BAND_IN&&free.length+1<bands.length)continue;
  free.push(band);const freeLength=free.reduce((n,[a,b])=>n+b-a,0);
  if(delta>0||freeLength+delta>=MIN_BAND_IN*free.length)return edges.slice(1).map((b,k)=>[edges[k],b]).filter(([a,b])=>!free.some(([x,y])=>Math.abs(x-a)<EPS&&Math.abs(y-b)<EPS));
 }
 return null;
}
/**
 * The per-axis maps a whole-house resize applies. Locked rooms and porch depths keep their size; the band at the
 * growing end (`grow`: 'high' by default, so the front stays put) takes the change; see anchoredRigid.
 */
export function resizeMaps(project,{length=project.shell.length,width=project.shell.width,grow='high'}={}){
 const s=project.shell,locked=project.architecture.floors.flatMap(f=>f.rooms.filter(room=>room.locked));
 const rigid=[[],[]];
 for(const room of locked)for(const i of [0,1])rigid[i].push(extent(room.polygon,i));
 // Porch depth is measured along the ridge from each end; keep it as designed.
 const u=s.ridge==='length'?0:1,uLength=u===0?s.length:s.width,t={TL300S:4.125,TL500S:6.875,TL700S:9.625}[s.wallPly]??4.125;
 if(s.recess.front)rigid[u].push([0,s.recess.front.depth+t]);
 if(s.recess.back)rigid[u].push([uLength-s.recess.back.depth-t,uLength]);
 const map=(i,from,to,label)=>{
  const held=anchoredRigid(project,i,from,to,rigid[i],grow);
  if(held)try{return axisMap(from,to,[...rigid[i],...held],{label});}catch{}
  return axisMap(from,to,rigid[i],{label});
 };
 return {mx:map(0,s.length,length,'length'),my:map(1,s.width,width,'width')};
}
/**
 * A map that keeps anything within 2′ of an outside wall at the same distance from that wall, and maps the rest as
 * given. Beam ends and posts seated against an outside wall stay seated when the house grows or shrinks.
 */
export function seatedMap(m,from,to){return v=>v>=from-24?to-(from-v):v<=24?v:m(v);}
/** A support line carried through a resize: its position, ends and posts follow the envelope. */
export function mapSupport(a,mx,my){
 const along=a.axis==='length'?mx:my,across=a.axis==='length'?my:mx,out={...clone(a),position:across(a.position),start:along(a.start),end:along(a.end)};
 // A post near an end keeps its distance to that end, so it stays beside the wall the end rests on.
 if(a.columns)out.columns=a.columns.map(c=>({...c,at:c.at-a.start<=24?out.start+(c.at-a.start):a.end-c.at<=24?out.end-(a.end-c.at):along(c.at)}));
 return out;
}
/**
 * Support lines carried through a resize, for the owner's beams and the live preview alike: ends and posts against an
 * outside wall stay against it, posts near an end stay beside it, and a roof beam on the ridge line follows the ridge,
 * which stays in the middle of the house.
 */
export function carrySupports(shell,{length,width},assemblies,{mx,my}){
 const ridgeAxis=shell.ridge==='length'?'length':'width',oldMid=(ridgeAxis==='length'?shell.width:shell.length)/2,newMid=(ridgeAxis==='length'?width:length)/2;
 return assemblies.map(a=>{const m=mapSupport(a,seatedMap(mx,shell.length,length),seatedMap(my,shell.width,width));
  if(shell.roof==='gable'&&a.supportedFloor==='roof'&&a.axis===ridgeAxis&&Math.abs(a.position-oldMid)<1)m.position=newMid;return m;});
}
export function resizeHouse(project,{length=project.shell.length,width=project.shell.width,grow='high'}={}){
 validateBuilderProject(project);
 const r=project.requirements;
 if(r.lockFootprint&&(Math.abs(length-project.shell.length)>EPS||Math.abs(width-project.shell.width)>EPS))throw Error('The footprint is locked in Construction details; unlock it to resize.');
 if(r.lockLength&&Math.abs(length-project.shell.length)>EPS)throw Error('The length is locked in Construction details; unlock it to change it.');
 if(r.lockWidth&&Math.abs(width-project.shell.width)>EPS)throw Error('The width is locked in Construction details; unlock it to change it.');
 const s=project.shell,{mx,my}=resizeMaps(project,{length,width,grow}),u=s.ridge==='length'?0:1;
 // Rounded to 1/1024 inch (exact in binary) so repeated rebuilds of the same house are identical.
 const tidy=v=>Math.round(v*1024)/1024,map=p=>[tidy(mx(p[0])),tidy(my(p[1])),...p.slice(2)];
 const next=clone(project),ns=next.shell;
 ns.length=length;ns.width=width;
 if(ns.footprint)ns.footprint.vertices=s.footprint.vertices.map(map);
 // Floors with their own outline follow the house the same way.
 for(const [i,f] of (ns.floorOutlines??[]).entries())f.vertices=s.floorOutlines[i].vertices.map(map);
 const v=1-u,mv=v===0?mx:my;
 for(const end of ['front','back'])if(ns.recess[end]?.segment){const seg=s.recess[end].segment,a=mv(seg.start),b=mv(seg.start+seg.width);ns.recess[end].segment={start:a,width:b-a};}
 const retained=s.supportLayout.assemblies.filter(a=>!a.id.startsWith(AUTO_SUPPORT_PREFIX));
 // The owner's beams follow the house; ends and posts against an outside wall stay against it.
 ns.supportLayout.assemblies=carrySupports(s,{length,width},retained,{mx,my});
 ns.supportLayout.keepOpenZones=s.supportLayout.keepOpenZones.map(z=>{const x0=mx(z.x),x1=mx(z.x+z.width),y0=my(z.y),y1=my(z.y+z.depth);return {...z,x:x0,y:y0,width:x1-x0,depth:y1-y0};});
 for(const f of next.architecture.floors){
  for(const room of f.rooms){room.polygon=room.polygon.map(map);room.minAreaFt2=0;}
  for(const z of f.zones)z.polygon=z.polygon.map(map);
  for(const c of f.columns)c.point=map(c.point);
  for(const w of f.walls){w.a=map(w.a);w.b=map(w.b);}
  for(const o of f.openings??[])o.center=map(o.center);
  for(const st of f.stairs??[])st.point=map(st.point);
 }
 return validateBuilderProject(attachOpenings(refitStairs(next)));
}

/**
 * Outside-wall drags on a plain rectangle resize the whole house (rooms follow).
 * Returns the resized project, or null when the edge is not an outer side of a
 * rectangular shell (shaped outlines and porch returns keep the edge-push path).
 */
export function resizeFromWallPush(project,{id,offsetIn}){
 const s=project.shell;if(s.footprint)return null;
 const near=(a,b)=>Math.abs(a-b)<1e-4,edge=enclosureEdgesOf(s).find(e=>e.id===id);if(!edge)return null;
 const horizontal=near(edge.start[1],edge.end[1]),at=horizontal?edge.start[1]:edge.start[0],extentMax=horizontal?s.width:s.length;
 if(!near(at,0)&&!near(at,extentMax))return null;
 // offsetIn pushes the wall inward (+) or outward (−); either outer side changes the size by the same amount.
 // The rooms beside the dragged wall take the change, so the wall follows the pointer and the far side stays.
 return resizeHouse(project,{...(horizontal?{width:s.width-offsetIn}:{length:s.length-offsetIn}),grow:near(at,0)?'low':'high'});
}
import {enclosureEdges as enclosureEdgesOf} from './footprint.mjs';

/**
 * Any change to the shell (porches, roof direction, shape): the interior follows instead of
 * blocking. Full-width porches move the rooms along the ridge so they keep their proportions;
 * anything that still falls outside the new outline is trimmed to it. Only rooms marked
 * "keep this size" can refuse. Returns {project, trimmed, removed} (room names).
 */
export function changeShell(project,shell){
 const s=project.shell,next=clone(shell);
 next.supportLayout.assemblies=next.supportLayout.assemblies.filter(a=>!a.id.startsWith(AUTO_SUPPORT_PREFIX));
 // Per floor: each floor's own porch ends (a setback that starts on a higher floor leaves the floors below it whole).
 const mapFor=level=>{
  if(!(s.ridge===next.ridge&&Math.abs(s.length-next.length)<EPS&&Math.abs(s.width-next.width)<EPS))return p=>p;
  const was=shellAtLevel(s,level),now=shellAtLevel(next,level);
  // The occupied interior along the ridge runs between the full-width porch facades.
  const u=next.ridge==='length'?0:1,U=u===0?next.length:next.width;
  const range=st=>[st.recess.front&&!st.recess.front.segment?st.recess.front.depth:0,U-(st.recess.back&&!st.recess.back.segment?st.recess.back.depth:0)];
  const [a0,b0]=range(was);let [a1,b1]=range(now);
  // A full-width porch made part-width keeps the rooms where they are: the half the house gets back is new space beside
  // them (reshapeBuilderProject gives it to one room), rather than every room stretching out and being cut around the
  // porch that is left.
  if(was.recess.front&&!was.recess.front.segment&&now.recess.front?.segment)a1=a0;
  if(was.recess.back&&!was.recess.back.segment&&now.recess.back?.segment)b1=b0;
  // A floor that gets its porch back (the setback now starts above it) keeps its rooms too; the room at that end grows
  // into the new space.
  if(was.recess.front&&!now.recess.front&&next.recess.front)a1=a0;
  if(was.recess.back&&!now.recess.back&&next.recess.back)b1=b0;
  if(Math.abs(a0-a1)<=EPS&&Math.abs(b0-b1)<=EPS)return p=>p;
  if(b1-a1<24)throw Error('The porches leave no room inside the house. Make them shallower.');
  const locked=project.architecture.floors.filter(f=>f.level===level).flatMap(f=>f.rooms.filter(r=>r.locked));
  const inner=axisMap(b0-a0,b1-a1,locked.map(r=>extent(r.polygon,u).map(x=>x-a0)),{label:'house'});
  const m=x=>x<=a0?a1+(x-a0):x>=b0?b1+(x-b0):a1+inner(x-a0);
  return p=>{const q=[...p];q[u]=m(p[u]);return q;};
 };
 const maps=new Map(project.architecture.floors.map(f=>[f.level,mapFor(f.level)]));
 return reshapeBuilderProject(project,next,{mapPointAt:level=>maps.get(level)??(p=>p)});
}
/** The project after a porch or other shell change, rooms refitted. */
export function refitForShell(project,shell){return changeShell(project,shell).project;}

/** L-shaped and stepped outlines that avoid the person's rooms: other corners/sides and smaller cut-outs are tried. */
export function shapeVariants(kind,L,W){
 const out=[],flip=(vs,fx,fy)=>{let v=vs.map(([x,y])=>[fx?L-x:x,fy?W-y:y]);if(fx!==fy)v=v.reverse();return v;};
 const base=kind==='l'?f=>[[0,0],[L,0],[L,(1-f)*W],[(1-f)*L,(1-f)*W],[(1-f)*L,W],[0,W]]:f=>[[0,0],[L,0],[L,.3*W],[(1-f)*L,.3*W],[(1-f)*L,.7*W],[L,.7*W],[L,W],[0,W]];
 for(const f of kind==='l'?[.4,.3,.2]:[.25,.15,.1])for(const [fx,fy] of [[false,false],[true,false],[false,true],[true,true]])out.push(flip(base(f),fx,fy));
 return out;
}

// Only the person's rooms count (a type, a name or a kept size); leftover spaces the walls make may be trimmed freely.
const personal=r=>Boolean(r.use||r.locked||!/^Room \d+$/.test(r.name));
const roomArea=r=>Math.abs(r.polygon.reduce((a,q,i)=>{const w=r.polygon[(i+1)%r.polygon.length];return a+q[0]*w[1]-w[0]*q[1];},0))/2;
// The person's rooms a change leaves with less than half their area: kept in name, but no longer the room they drew.
const crippled=(before,after)=>{const now=new Map(after.architecture.floors.flatMap(f=>f.rooms.map(r=>[f.level+':'+r.id,roomArea(r)])));return before.architecture.floors.reduce((n,f)=>n+f.rooms.filter(r=>personal(r)&&now.has(f.level+':'+r.id)&&now.get(f.level+':'+r.id)<roomArea(r)/2).length,0);};
const trimCost=(before,after)=>{const now=new Map(after.architecture.floors.flatMap(f=>f.rooms.map(r=>[f.level+':'+r.id,roomArea(r)])));return before.architecture.floors.reduce((n,f)=>n+f.rooms.filter(personal).reduce((k,r)=>k+Math.max(0,roomArea(r)-(now.get(f.level+':'+r.id)??0)),0),0);};
const polyArea=polygon=>roomArea({polygon});
const enclosedArea=shell=>{try{return polyArea(effectiveEnclosure(shell));}catch{return null;}};
/**
 * Switch the outline to a box, L or stepped shape. The cut-out is as big as the picture on the tile,
 * at whichever corner (or side) trims the least room area; rooms make room for it, and a smaller
 * cut-out is used only where the big one would remove a whole room or leave one with less than
 * half its area. A cut-out must take its bite
 * out of the house itself: one that lands mostly on a porch (already outside the walls) would leave
 * the outline looking unchanged, so it is used only when no other corner works.
 * Returns {project, trimmed, removed}.
 */
export function fitShape(project,kind){
 const base=clone(project.shell);base.supportLayout.assemblies=base.supportLayout.assemblies.filter(a=>!a.id.startsWith(AUTO_SUPPORT_PREFIX));
 // A box is the plain rectangular plan (no drawn outline), so going back to it after an L or step restores the house
 // exactly as it was built before: porch side walls, gable ends and panel layout included.
 const preset=footprintPreset(base,kind),candidates=kind==='rectangle'?[{...preset,footprint:null}]:shapeVariants(kind,base.length,base.width).map(v=>({...clone(preset),footprint:{...preset.footprint,vertices:v}}));
 // A balcony open to the sky (floor outlines written by the Porch step) is kept on the new shape.
 const sky=outlineSetbacks(base),keep=!sky.custom&&(sky.front||sky.back)?{front:sky.front,back:sky.back}:null;
 const withSky=shell=>{if(!keep)return shell;try{return withOutlineSetbacks(shell,keep);}catch{return shell;}};
 const before=enclosedArea({...base,footprint:null});
 const slight=shell=>{if(kind==='rectangle'||before===null)return false;const after=enclosedArea(shell),cut=base.length*base.width-polyArea(shell.footprint.vertices);return after===null||before-after<.6*cut;};
 let best=null,lastError=null;
 // Costs in order: a removed room, a room left with under half its area, a cut-out that misses the house, a door or
 // garage door with no wall left, a smaller cut-out (shapeVariants lists four corners per size, biggest first), a lost
 // window, then trimmed room area in square inches.
 for(const [i,shell] of candidates.entries()){
  let r;try{r=changeShell(project,withSky(shell));}catch(e){lastError=e;continue;}
  const lost=r.lostOpenings??{door:0,window:0,garage_door:0};
  const cost=r.removed.length*1e12+crippled(project,r.project)*1e11+(slight(shell)?1e10:0)+(lost.door+lost.garage_door)*5e8+Math.floor(i/4)*1e8+lost.window*1e7+trimCost(project,r.project);
  if(!best||cost<best.cost)best={...r,cost};
  if(cost<1e-6)break;
 }
 if(!best)throw lastError??Error('That shape does not fit this house.');
 const {cost,...result}=best;return result;
}
