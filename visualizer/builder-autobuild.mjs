// Automatic construction: the person designs the house (size, shape, floors,
// roof, overhangs, rooms, open areas); this module chooses how it is built.
// It picks panel layups from Sterling's published span tables, panel
// directions that fit catalog stock, and adds supports (load-bearing room walls
// or beams with posts) when a span is too long. It never moves rooms, walls or
// the shell, and it never places supports in areas the user marked open.
// Published span cells are preliminary selection guidance only; no capacity,
// connection or approval result is produced (structuralApproval stays false).
import {applyBuilderCommand,builderSignature,validateBuilderProject,builderSupportLevel,OPEN_ROOM_USES,bearingConstruction} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {PANEL_LENGTH_TOLERANCE_IN} from './model.mjs';
import {recommendSupports} from './support-recommendations.mjs';
import {WEAK_AXIS_OVERHANG_IN,isPorchSupport,lineCoverage,SUPPORT_LINE_TOLERANCE_IN} from './support-geometry.mjs';
import {recessCutRectangles,effectiveEnclosure as enclosureOf} from './footprint.mjs';
import {createSupportContext} from './support-context.mjs';
import {OVERHANG_BEAM_IN} from './floor-outlines.mjs';
import {stairGeometry,stairShape,HEADER_DEPTH_IN} from './builder-stairs.mjs';
import {lineLoads,postSpacingIn,sizeSupports,supportPoints,defaultLoads,loadsFor,maxDepthFor} from './builder-sizing.mjs';
import {OVERHANG_PREFIX,overhangSpanLimitIn} from './overhang-loads.mjs';
export {defaultLoads,loadsFor};
import {resizeHouse} from './builder-resize.mjs';
import {applySliderPatch,withSupportsFrom,sliderSpec,designShell,shellValue} from './builder-sliders.mjs';
import {roofWingLayout,roofWingSettings} from './roof-wings.mjs';
import {sweepSlider,roundSlider} from './builder-guidance.mjs';
import {refitOwnerBeams,postsClearOfStairs,MAX_POSTS} from './builder-beams.mjs';
import {polygonRectangles,resizeFootprint,effectiveEnclosure,occupiedRectangles,shellAtLevel,hasFloorOutlines,footprintWallStrips,porchSideStrips} from './footprint.mjs';
import {wingRidgeBeams,wingPorchSupports,wingDecisions} from './roof-wing-supports.mjs';

export const AUTO_SUPPORT_PREFIX='auto-';
export const LAYUPS=['TL300S','TL500S','TL700S'];
export const layupLabels={TL300S:'3-ply CLT (4⅛″)',TL500S:'5-ply CLT (6⅞″)',TL700S:'7-ply CLT (9⅝″)'};
// Residential defaults when the design has no stated loads. Each is the lowest
// published table at or above the stated value; Austin ground snow is far below
// the lowest 30 psf roof table, so that table is used conservatively.
const clone=value=>structuredClone(value);

const atLeast=(values,v)=>[...values].sort((a,b)=>a-b).find(x=>x>=v-1e-9)??null;

/** Thinnest layup whose published cell is compliant for a span, or null with the reason. */
export function chooseLayup(spanIn,kind,loads,spanTables){
 const tables=spanTables.tables.filter(t=>t.load_kind===(kind==='floor'?'floor_live':'roof_snow'));
 const loadPsf=atLeast(tables.map(t=>t.load_psf),kind==='floor'?loads.livePsf:loads.snowPsf);
 const table=tables.find(t=>t.load_psf===loadPsf);
 if(!table)return {layup:null,reason:'No published '+kind+' table covers the stated load'};
 const column=atLeast(table.span_columns_in,spanIn),dead=atLeast(table.dead_loads_psf,kind==='floor'?loads.superimposedDeadPsf:loads.roofDeadPsf);
 if(column===null)return {layup:null,reason:'Span exceeds the longest published span ('+Math.max(...table.span_columns_in)+' in)'};
 if(dead===null)return {layup:null,reason:'No published dead-load row covers the stated load'};
 for(const layup of LAYUPS){
  const record=spanTables.records.find(r=>r.table_id===table.id&&r.layup===layup&&r.span_in===column&&r.superimposed_dead_load_psf===dead);
  if(record?.status==='compliant')return {layup,tableId:table.id,spanColumnIn:column,deadPsf:dead,loadPsf,recordId:record.id};
 }
 return {layup:null,reason:'No layup is published as compliant at this span and load'};
}

/**
 * Longest span each panel use must cover, measured between supports as the span tables define it.
 * Roof overhangs past the outside walls are cantilevers, not span (Sterling's design manual limits
 * them separately: about 5′ in the strong direction, 3′ in the weak direction).
 */
const WALL_T={TL300S:4.125,TL500S:6.875,TL700S:9.625};
// Sterling: span "refers to the distance between supports rather than the entire panel length" (Spec Guide p14),
// and its grid examples run panels from support line to support line (Design Manual pp16-17). The app reads span
// as centreline to centreline: between beam centres, and to the middle of a wall the panel bears on.
export function spansOf(built,project){
 const t=WALL_T[project?.shell?.wallPly]??4.125;
 const floorSpan=p=>{
  if(Number.isFinite(p.panelClearSpanIn)&&Number.isFinite(p.projectedIntervalIn))return p.projectedIntervalIn;
  // Floors sit between the walls, so each wall edge adds half a wall to reach its centreline.
  const wallEdges=Array.isArray(p.endBearings)?p.endBearings.filter(b=>!b.assemblyId).length:2;
  return p.cutLength+wallEdges*t/2;
 };
 const outline=project?effectiveEnclosure(project.shell):null;
 const roofSpan=p=>{
  if(Number.isFinite(p.panelClearSpanIn))return Number.isFinite(p.projectedIntervalIn)&&p.projectedClearSpanIn>0?p.projectedIntervalIn*p.panelClearSpanIn/p.projectedClearSpanIn:p.panelClearSpanIn;
  const axis=p.lengthAxis,horizontal=Math.hypot(axis?.[0]??0,axis?.[1]??0);
  if(!outline||!p.polygon?.length||!(horizontal>1e-6))return p.cutLength;
  const h=[axis[0]/horizontal,axis[1]/horizontal],along=q=>q[0]*h[0]+q[1]*h[1];
  const piece=p.polygon.map(along),walls=outline.map(along);
  const inside=Math.min(Math.max(...piece),Math.max(...walls))-Math.max(Math.min(...piece),Math.min(...walls));
  return inside>0?inside/horizontal:p.cutLength;
 };
 const pieces=app=>built.model.pieces.filter(p=>p.application===app);
 const max=(list,f)=>Math.max(0,...list.map(f).filter(Number.isFinite));
 return {floor:max([...pieces('floor'),...pieces('balcony')],floorSpan),roof:max(pieces('roof'),roofSpan),hasFloor:pieces('floor').length>0,hasRoof:pieces('roof').length>0};
}

function isAutoSupport(a){return a.id.startsWith(AUTO_SUPPORT_PREFIX);}
/** The design with every unlocked construction choice reset, so solving is repeatable. */
export function designOnly(project,locks={}){
 let p=clone(project);
 p.shell.supportLayout.assemblies=p.shell.supportLayout.assemblies.filter(a=>!isAutoSupport(a));
 if(!locks.wallPly)p.shell.wallPly='TL300S';
 for(const f of p.architecture.floors)for(const w of f.walls){
  if(w.locked||w.source==='exterior')continue;
  // The owner's finish holds: a wood wall stays exposed CLT; anything else is studs. A wall the owner says holds up
  // the floor above stays load-bearing, built as its look.
  if(w.support){w.construction=bearingConstruction(w);w.bearing='candidate';w.segments=[];continue;}
  w.construction=w.finish==='wood'?'clt':'framed';w.bearing='nonbearing';w.segments=[];
 }
 return p;
}
const PORCH_PREFIX=AUTO_SUPPORT_PREFIX+'porch-';
// An open porch (no balcony above) whose roof reaches further past the house wall than a panel may overhang
// sideways (Sterling Design Manual p.35, about 3 ft) needs posts at the porch edge and beams under the roof.
function porchesNeedingSupport(s){
 const t=WALL_T[s.wallPly]??4.125;
 return recessCutRectangles(s).filter(r=>!r.spec.balconyFloor&&r.spec.depth+(s.rakeOverhang??0)>WEAK_AXIS_OVERHANG_IN+t+1e-6);
}
/**
 * Porch posts and beams: along each roof bearing line that crosses an open porch (both eaves, the ridge of a
 * gable, and any interior roof beam line), a beam from the porch edge to the house wall with a post at each end.
 * Replaces earlier porch supports, so it can be re-applied after every construction choice.
 */
export function withPorchSupports(project){
 const s=project.shell,uAxis=s.ridge==='width'?'width':'length',U=uAxis==='length'?s.length:s.width,V=uAxis==='length'?s.width:s.length,t=WALL_T[s.wallPly]??4.125;
 const kept=s.supportLayout.assemblies.filter(a=>!a.id.startsWith(PORCH_PREFIX)),porches=porchesNeedingSupport(s);
 // Under a compound roof the porch beams follow the wing roof over each porch (roof-wing-supports.mjs).
 const wings=wingPorchSupports(s,PORCH_PREFIX);if(wings){if(!wings.length&&kept.length===s.supportLayout.assemblies.length)return project;return applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...wings]}}});}
 if(!porches.length&&kept.length===s.supportLayout.assemblies.length)return project;
 const beam={material:'glulam',width:6,depth:12},post=6,added=[];
 const interior=kept.filter(a=>a.supportedFloor==='roof'&&a.kind==='beam_columns'&&a.axis===uAxis).map(a=>a.position);
 for(const r of porches){
  const v0=r.spec.segment?r.spec.segment.start:0,v1=r.spec.segment?r.spec.segment.start+r.spec.segment.width:V;
  const lines=new Set();
  if(v0<=1e-6)lines.add(beam.width/2);
  if(v1>=V-1e-6)lines.add(V-beam.width/2);
  if(s.roof==='gable'&&v0<V/2&&v1>V/2)lines.add(V/2);
  for(const v of interior)if(v>v0+beam.width&&v<v1-beam.width)lines.add(v);
  const [start,end]=r.end==='front'?[0,r.spec.depth+t/2]:[U-r.spec.depth-t/2,U];
  for(const v of [...lines].sort((a,b)=>a-b)){
   const id=PORCH_PREFIX+r.end+'-'+Math.round(v);
   added.push({id,supportedFloor:'roof',axis:uAxis,position:v,start,end,kind:'beam_columns',beam:{...beam},
    // The house end rests on the load-bearing CLT outside wall; a post there would stand in front of the door.
    columns:[{id:id+'-edge',at:r.end==='front'?start+post/2:end-post/2,material:'glulam',width:post,depth:post}]});
  }
 }
 return applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...added]}}});
}
const RIDGE_PREFIX=AUTO_SUPPORT_PREFIX+'ridge-';
/**
 * The ridge of a gable roof is where its panels' spans end, so something must hold it up: a ridge beam along
 * the ridge line, over the occupied top story, with a post at each end standing at the gable wall. Porch ridge
 * posts continue it over open porches (withPorchSupports). Sizes are placeholders; whether a long ridge beam
 * needs posts along the way is left to design and reported with its span.
 */
export function withRidgeBeam(project){
 const s=project.shell,kept=s.supportLayout.assemblies.filter(a=>!a.id.startsWith(RIDGE_PREFIX));
 // A compound roof gets a ridge beam under every gable wing's ridge (roof-wing-supports.mjs).
 const wings=wingRidgeBeams(s,RIDGE_PREFIX);if(wings)return !wings.length&&kept.length===s.supportLayout.assemblies.length?project:applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...wings]}}});
 if(s.roof!=='gable'){return kept.length===s.supportLayout.assemblies.length?project:applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:kept}}});}
 const uAxis=s.ridge==='width'?'width':'length',u=uAxis==='length'?'x':'y',v=u==='x'?'y':'x',V=uAxis==='length'?s.width:s.length,at=V/2,top=s.storyHeights.length-1;
 const rects=createSupportContext(s).occupiedDomains.filter(d=>d.storyIndex===top&&d[v+'0']<at-3&&d[v+'1']>at+3).map(d=>[d[u+'0'],d[u+'1']]).sort((a,b)=>a[0]-b[0]),runs=[];
 for(const [a,b] of rects){const last=runs.at(-1);if(last&&a<=last[1]+1e-6)last[1]=Math.max(last[1],b);else runs.push([a,b]);}
 const beam={material:'glulam',width:6,depth:12},post=6,added=runs.filter(([a,b])=>b-a>2*post).map(([a,b],i)=>{const id=RIDGE_PREFIX+(i+1);
  return {id,supportedFloor:'roof',axis:uAxis,position:at,start:a,end:b,kind:'beam_columns',beam:{...beam},columns:[{id:id+'-a',at:a+post/2,material:'glulam',width:post,depth:post},{id:id+'-b',at:b-post/2,material:'glulam',width:post,depth:post}]};});
 return applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...added]}}});
}
const STAIR_PREFIX=AUTO_SUPPORT_PREFIX+'stair-',HEADER_REACH_IN=12,SETBACK_PREFIX=AUTO_SUPPORT_PREFIX+'setback-';
/**
 * A floor that steps back over an enclosed floor (recess startFloor) stands its new end wall on the slab above the
 * rooms below, so a beam runs under that wall on the floor below, side wall to side wall, with posts only where a
 * part-width setback ends in a room. The owner's walls under that line carry it instead and become load-bearing.
 */
export function withSetbackSupports(project){
 const s=project.shell,kept=s.supportLayout.assemblies.filter(a=>!a.id.startsWith(SETBACK_PREFIX)),outlines=hasFloorOutlines(s);
 const ends=outlines?[]:['front','back'].filter(e=>(s.recess?.[e]?.startFloor??1)>1);
 if(!ends.length&&!outlines&&kept.length===s.supportLayout.assemblies.length)return project;
 const ridgeX=s.ridge!=='width',U=ridgeX?s.length:s.width,V=ridgeX?s.width:s.length,t=WALL_T[s.wallPly]??4.125;
 const beam={material:'glulam',width:6,depth:12},post=6,added=[],bearingWalls=[];
 // A beam on floor `below` under the line at `position` (coordinate h; it runs along the other axis) between a and b. The
 // line runs inside the floor below, wall to wall; a drawn outline (L, step) can break it into several runs. An end that
 // stops short of a wall below (a part-width setback ending over a room) gets a post. The owner's walls under the whole
 // run carry it instead and become load-bearing.
 function lineBeams(below,supportedFloor,position,h,a,b,idBase){
  const floor=project.architecture.floors.find(f=>f.level===below);if(!floor)return;
  const axis=h===0?'width':'length',[p0,p1,q0,q1]=h===0?['x0','x1','y0','y1']:['y0','y1','x0','x1'],runs=[];
  for(const r of occupiedRectangles(shellAtLevel(s,below),{wallInsetIn:t}).filter(r=>r[p0]<position-1e-6&&r[p1]>position+1e-6).map(r=>[r[q0],r[q1]]).sort((x,y)=>x[0]-y[0])){const last=runs.at(-1);if(last&&r[0]<=last[1]+1e-6)last[1]=Math.max(last[1],r[1]);else runs.push([...r]);}
  runs.forEach(([lo,hi],k)=>{
   const start=Math.max(lo,a),stop=Math.min(hi,b);if(stop-start<=post)return;
   const under=floor.walls.filter(w=>w.source!=='exterior'&&!w.open&&Math.abs(w.a[h]-w.b[h])<1e-6&&Math.abs(w.a[h]-position)<=HEADER_REACH_IN&&Math.max(w.a[1-h],w.b[1-h])>start&&Math.min(w.a[1-h],w.b[1-h])<stop);
   // The owner's beams on that line count with the walls (supports on one line count together).
   const owned=kept.filter(x=>!isAutoSupport(x)&&x.kind==='beam_columns'&&x.supportedFloor===supportedFloor&&x.axis===axis&&Math.abs(x.position-position)<=SUPPORT_LINE_TOLERANCE_IN).map(x=>[x.start,x.end]);
   const cover=[...under.map(w=>[Math.min(w.a[1-h],w.b[1-h]),Math.max(w.a[1-h],w.b[1-h])]),...owned].sort((x,y)=>x[0]-y[0]);let reach=start;for(const [x,y] of cover)if(x<=reach+1e-6)reach=Math.max(reach,y);
   if(reach>=stop-1e-6){for(const w of under)bearingWalls.push({level:below,id:w.id});return;}
   const id=idBase+(k?'-'+(k+1):''),columns=[];
   if(start>lo+1e-6)columns.push({id:id+'-1',at:start+post/2,material:'glulam',width:post,depth:post});
   if(stop<hi-1e-6)columns.push({id:id+'-2',at:stop-post/2,material:'glulam',width:post,depth:post});
   added.push({id,supportedFloor,axis,position,start,end:stop,kind:'beam_columns',beam:{...beam},columns});
  });
 }
 for(const end of ends){
  const spec=s.recess[end];
  lineBeams(spec.startFloor-1,spec.startFloor,end==='front'?spec.depth+t/2:U-spec.depth-t/2,ridgeX?0:1,spec.segment?spec.segment.start:0,spec.segment?spec.segment.start+spec.segment.width:V,SETBACK_PREFIX+end);
 }
 if(outlines)for(let level=2;level<=s.storyHeights.length;level++){
  // Every outside wall of a floor with its own outline that stands over the rooms below (not on a wall below) gets a beam
  // under it on the floor below, the same way.
  const here=shellAtLevel(s,level),strips=[...footprintWallStrips(here,{wallInsetIn:t}),...porchSideStrips(here,{wallInsetIn:t})];
  for(const r of strips){const h=r.edge.axis==='length'?1:0,position=h===1?(r.y0+r.y1)/2:(r.x0+r.x1)/2,[a,b]=h===1?[r.x0,r.x1]:[r.y0,r.y1];
   lineBeams(level-1,level,position,h,a,b,SETBACK_PREFIX+'f'+level+'-'+r.stripId);}
  // An overhang: a beam under each of its open edges, inside it, and a post at each outer corner down to the ground.
  const o=createSupportContext(s).overhangGeometry.find(x=>x.floorNumber===level);if(!o)continue;const corners=new Set();
  // The first beam at a corner runs to it and takes its post; the next one stops against that beam's side.
  o.edges.forEach((e,k)=>{const h=Math.abs(e.a[1]-e.b[1])<1e-6?1:0,position=e.a[h]+e.inward[h]*OVERHANG_BEAM_IN/2;let [lo,hi]=[Math.min(e.a[1-h],e.b[1-h]),Math.max(e.a[1-h],e.b[1-h])];
   const id=SETBACK_PREFIX+'overhang-f'+level+'-'+(k+1),columns=[],ends=[[e.a,e.post[0]],[e.b,e.post[1]]].map(([p,needs])=>({p,needs,low:Math.abs(p[1-h]-lo)<1e-6,taken:corners.has(p.join(','))}));
   for(const x of ends)if(x.needs&&x.taken){if(x.low)lo+=OVERHANG_BEAM_IN;else hi-=OVERHANG_BEAM_IN;}
   for(const x of ends){if(!x.needs||x.taken)continue;corners.add(x.p.join(','));columns.push({id:id+'-'+(columns.length+1),at:x.low?lo+post/2:hi-post/2,material:'glulam',width:post,depth:post});}
   added.push({id,supportedFloor:level,axis:h===0?'width':'length',position,start:lo,end:hi,kind:'beam_columns',beam:{...beam},columns:columns.sort((x,y)=>x.at-y.at)});});
 }
 let next=applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...added]}}});
 for(const {level,id} of bearingWalls){const w=next.architecture.floors.find(f=>f.level===level).walls.find(w=>w.id===id);
  if(w.bearing!=='candidate')next=applyBuilderCommand(next,{type:'setWall',level,id,patch:{...(w.locked?{}:{construction:bearingConstruction(w)}),bearing:'candidate',segments:[]}});}
 return next;
}
/**
 * Posts along the beams under an overhang, once every other support is placed (so it is re-run before every sizing):
 *  - under every post standing on the wall above the beam (a ridge post at a gable wall), so its load goes straight
 *    down instead of into the middle of the beam;
 *  - along the run wherever no beam within the headroom (5⅛″ wide, up to the deepest the storey allows) can span the
 *    load it carries (overhang-loads.mjs), evenly spaced and kept clear of the doors in the wall beside it and of open
 *    areas;
 *  - down to the ground under a floor that reaches past the floors below it: on each storey with open air under the
 *    beam a tie beam on the same line carries its posts on posts of their own (…-down-N).
 * Starts from the beam's own corner posts each time, so the result depends only on the house.
 */
export function withOverhangPosts(project){
 const s=project.shell,list=s.supportLayout.assemblies,isOverhang=a=>a.id.startsWith(OVERHANG_PREFIX),tie=a=>isOverhang(a)&&/-down-\d+$/.test(a.id);
 if(!list.some(isOverhang))return project;
 const t=WALL_T[s.wallPly]??4.125,base=list.filter(a=>!tie(a)).map(a=>isOverhang(a)?{...clone(a),columns:a.columns.filter(c=>!/-(carry|span)-\d+$/.test(c.id))}:a);
 const level=a=>a.supportedFloor-1,q=a=>a.axis==='length'?0:1,post=(a,id,at)=>({id,at:Math.min(a.end-POST/2,Math.max(a.start+POST/2,at)),material:'glulam',width:POST,depth:POST});
 const beams=base.filter(isOverhang);
 // Posts standing on the wall above, carried down onto the beam.
 for(const a of beams){let n=0;const h=q(a);
  for(const b of base)if(b!==a&&b.kind==='beam_columns'){let lb;try{lb=builderSupportLevel(project,b);}catch{continue;}if(lb!==level(a)+1)continue;
   for(const c of b.columns){const p=pointOf(b,c);if(Math.abs(p[1-h]-a.position)>a.beam.width/2+t+2||p[h]<a.start-1e-6||p[h]>a.end+1e-6||a.columns.some(x=>Math.abs(x.at-p[h])<12))continue;
    a.columns.push(post(a,a.id+'-carry-'+(++n),p[h]));}}
  a.columns.sort((m,k)=>m.at-k.at);
 }
 let p=applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:base}}});
 // Along the run: as far apart as the deepest beam the headroom allows can span.
 const loads=lineLoads(p,loadsFor(p)),next=clone(p.shell.supportLayout.assemblies);
 for(const a of next.filter(isOverhang)){const load=loads.get(a.id);if(!load)continue;const h=q(a),lv=level(a);
  const spacing=overhangSpanLimitIn({...load,maxDepthIn:maxDepthFor(p,a,lv)});if(!(spacing>2*POST))continue;
  const floor=p.architecture.floors.find(f=>f.level===lv),reach=Math.max(a.end-a.start,s.length,s.width);
  // Keep a walkway clear in front of each door in the wall beside the beam, and out of the owner's open areas.
  const blocked=[...(floor?.openings??[]).filter(o=>o.kind!=='window'&&(o.axis==='x')===(h===0)&&Math.abs(o.center[1-h]-a.position)<reach).map(o=>[o.center[h]-o.width/2-18,o.center[h]+o.width/2+18]),
   ...(floor?.zones??[]).flatMap(z=>polygonRectangles(z.polygon)).filter(r=>h===0?a.position>r.y0&&a.position<r.y1:a.position>r.x0&&a.position<r.x1).map(r=>h===0?[r.x0,r.x1]:[r.y0,r.y1])];
  let n=0;
  for(const sp of supportPoints(p,a).spans.filter(sp=>sp.length>spacing))for(const at of spacedClear(sp.from,sp.to,spacing,blocked))a.columns.push(post(a,a.id+'-span-'+(++n),at));
  a.columns.sort((m,k)=>m.at-k.at);
 }
 // Down to the ground through open air, a storey at a time.
 const ties=[];
 for(const a of next.filter(isOverhang))for(let lv=level(a)-1,cols=a.columns;lv>=1&&cols.length;lv--){
  const inside=effectiveEnclosure(shellAtLevel(p.shell,lv));if(cols.some(c=>pointInsideRing(pointOf(a,c),inside)))break;
  ties.push({...clone(a),id:a.id+'-down-'+lv,supportedFloor:lv+1,columns:cols.map(c=>({...clone(c),id:c.id+'-down-'+lv}))});
 }
 return applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),supportLayout:{...clone(p.shell.supportLayout),assemblies:[...next,...ties]}}});
}
// Posts between from and to, no further apart than spacing: evenly spaced, each one in a blocked stretch moved to its
// nearer clear edge; one more post at a time until every gap is within reach (evenly spaced if none works).
function spacedClear(from,to,spacing,blocked){
 const min=POST,len=to-from;
 for(let n=Math.ceil(len/spacing);n<=Math.ceil(len/spacing)+4;n++){
  const ats=[];let ok=true;
  for(let i=1;i<n;i++){let at=from+len*i/n;const zone=blocked.find(([a,b])=>at>a&&at<b);
   if(zone)at=[zone[0],zone[1]].filter(v=>v>from+min&&v<to-min).sort((m,k)=>Math.abs(m-at)-Math.abs(k-at))[0]??at;ats.push(at);}
  ats.sort((m,k)=>m-k);const pts=[from,...ats,to];
  for(let i=1;i<pts.length;i++)if(pts[i]-pts[i-1]>spacing+1e-6||pts[i]-pts[i-1]<min)ok=false;
  if(ok)return ats;
 }
 const n=Math.ceil(len/spacing);return Array.from({length:n-1},(_,i)=>from+len*(i+1)/n);
}
const pointInsideRing=(p,poly)=>{let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};
const fixedSupport=a=>a.id.startsWith(RIDGE_PREFIX)||a.id.startsWith(PORCH_PREFIX)||a.id.startsWith(STAIR_PREFIX)||a.id.startsWith(SETBACK_PREFIX);
function withoutFixedSupports(p){const list=p.shell.supportLayout.assemblies,kept=list.filter(a=>!fixedSupport(a));return kept.length===list.length?p:applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),supportLayout:{...clone(p.shell.supportLayout),assemblies:kept}}});}
/**
 * Where a stairwell's edges cross the floor panels' span: for each line, the stretches of it that have the stairwell on
 * one side only, and which side. A straight stair has two, one at each end; a turning stair's L has more, and the line
 * between two of its pieces is not an edge at all.
 */
export function stairwellEdges(openings,h){
 const r=1-h,lo=o=>h===0?[o.x0,o.x1]:[o.y0,o.y1],run=o=>h===0?[o.y0,o.y1]:[o.x0,o.x1],out=[];
 for(const at of [...new Set(openings.flatMap(lo))].sort((x,y)=>x-y)){
  const cuts=[...new Set(openings.flatMap(run))].sort((x,y)=>x-y);let open=null;
  for(let i=1;i<cuts.length;i++){
   const v=(cuts[i-1]+cuts[i])/2,has=test=>openings.some(o=>{const [p0,p1]=lo(o),[q0,q1]=run(o);return q0<v&&v<q1&&test(p0,p1);});
   const below=has((p0,p1)=>p0<at-1e-6&&p1>=at-1e-6),above=has((p0,p1)=>p0<=at+1e-6&&p1>at+1e-6),side=below===above?0:above?1:-1;
   if(side&&open?.side===side&&Math.abs(open.b1-cuts[i-1])<1e-6)open.b1=cuts[i];
   else if(side){open={at,side,b0:cuts[i-1],b1:cuts[i]};out.push(open);}
  }
 }
 return out;
}
/**
 * A stairwell cuts the floor panels that span across it. Header beams along the stairwell edges that cross the panels'
 * span carry the cut ends, running to the nearest wall below on each side with a post at each end. They follow the
 * floor panel direction, so they are re-placed for every panel direction tried. At the inside corner of a turning
 * stair a header would run on across the stairwell; it moves to sit beside the stairwell instead and stops at it, on a
 * post in the corner beside the stair, so nothing crosses the stair's headroom.
 */
export function withStairHeaders(project){
 const s=project.shell,kept=s.supportLayout.assemblies.filter(a=>!a.id.startsWith(STAIR_PREFIX)),added=[];
 const stairs=project.architecture.floors.flatMap(f=>(f.stairs??[]).map(st=>({f,st})));
 if(!stairs.length&&kept.length===s.supportLayout.assemblies.length)return project;
 const ctx=stairs.length?createSupportContext(s):null,beam={material:'glulam',width:6,depth:HEADER_DEPTH_IN},post=6,bearingWalls=[];
 for(const {f,st} of stairs){
  const openings=stairGeometry(s,f.level,st).openings,spanX=s.floorAxis==='length',axis=spanX?'width':'length',lower=f,h=spanX?0:1;
  const domains=ctx.floorDomains.filter(d=>d.storyIndex===f.level-1).map(d=>{const xs=d.polygon.map(p=>p[0]),ys=d.polygon.map(p=>p[1]);return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};});
  const edges=stairwellEdges(openings,h),names=edges.length===2?['a','b']:edges.map((_,i)=>String.fromCharCode(97+i));
  // Along a straight flight the header is sized for the room's headroom, not the stair's (builder-sizing.mjs), so it
  // sits beside the stairwell rather than over the treads.
  const shape=stairShape(s,f.level,st),beside=(shape==='straight'||shape==='landing')&&(st.axis==='x')===(axis==='length');
  // Where a header line at `pos` runs into the stairwell beyond its own edge: the nearest stretch below and above.
  const blocked=(pos,b0,b1)=>{let down=-Infinity,up=Infinity;for(const o of openings){const [p0,p1]=h===0?[o.x0,o.x1]:[o.y0,o.y1],[q0,q1]=h===0?[o.y0,o.y1]:[o.x0,o.x1];
   if(pos<p0-1e-6||pos>p1+1e-6)continue;if(q1<=b0+1e-6&&q0<b0-1e-6)down=Math.max(down,q1);if(q0>=b1-1e-6&&q1>b1+1e-6)up=Math.min(up,q0);}return {down,up};};
  edges.forEach((e,i)=>{
   let at=e.at,stop=blocked(at,e.b0,e.b1);
   if(beside||stop.down>-Infinity||stop.up<Infinity){at=e.at-e.side*beam.width/2;stop=blocked(at,e.b0,e.b1);}
   const [o0,o1]=[e.b0,e.b1];
   const d=domains.find(d=>spanX?at>d.x0+post&&at<d.x1-post&&o0<d.y1&&o1>d.y0:at>d.y0+post&&at<d.y1-post&&o0<d.x1&&o1>d.x0);
   if(!d)return;// The stairwell edge sits on a wall, which carries the cut panel ends.
   // Run from the opening to the nearest wall below on each side (or the floor's edge), posts at both ends.
   const [lo,hi]=spanX?[d.y0,d.y1]:[d.x0,d.x1];
   // Walls below that cross the header line: along y (spanX) they run in x, and the reverse.
   const cross=(lower?.walls??[]).filter(w=>!w.open&&Math.abs(w.a[1-h]-w.b[1-h])<1e-6&&Math.min(w.a[h],w.b[h])<at&&Math.max(w.a[h],w.b[h])>at),lines=cross.map(w=>w.a[1-h]);
   // The owner's beams on this floor: one crossing the header's line stops it at its face (beams can't cross); one
   // running along the line within reach carries that stretch of the cut edge, like a wall there.
   const owned=kept.filter(a=>!isAutoSupport(a)&&a.kind==='beam_columns'&&a.supportedFloor===f.level+1);
   const across=owned.filter(a=>a.axis!==axis&&a.start<at-1e-6&&a.end>at+1e-6),faces=across.flatMap(a=>[a.position-(a.beam?.width??6)/2,a.position+(a.beam?.width??6)/2]);
   const start=Math.max(lo,stop.down,...lines.filter(v=>v<=o0+1e-6),...faces.filter(v=>v<=o0+1e-6)),end=Math.min(hi,stop.up,...lines.filter(v=>v>=o1-1e-6),...faces.filter(v=>v>=o1-1e-6)),id=STAIR_PREFIX+st.id+'-'+names[i];
   // A wall or support line just beside this edge already carries the cut panel ends (a short overhang): the person's
   // walls there become load-bearing, and the header only spans what they leave, usually just across the stair.
   const carried=v=>Math.abs(v-at)<=HEADER_REACH_IN;
   const under=(lower?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&(!w.locked||w.bearing==='candidate')&&Math.abs(w.a[h]-w.b[h])<1e-6&&carried(w.a[h])&&Math.max(w.a[1-h],w.b[1-h])>start+1e-6&&Math.min(w.a[1-h],w.b[1-h])<end-1e-6);
   const wallCover=under.map(w=>[Math.min(w.a[1-h],w.b[1-h]),Math.max(w.a[1-h],w.b[1-h])]);
   const cover=[...wallCover,...owned.filter(a=>a.axis===axis&&carried(a.position)&&a.end>start+1e-6&&a.start<end-1e-6).map(a=>[a.start,a.end])].sort((a,b)=>a[0]-b[0]);
   if(kept.some(a=>a.supportedFloor===f.level+1&&a.axis===axis&&carried(a.position)&&a.start<=start+1e-6&&a.end>=end-1e-6))return;
   // Only the stairwell's own edge needs carrying; a header bridges each stretch of it the walls leave, from the
   // nearest wall end (or the original end) on each side.
   const gaps=[];let cur=o0;for(const [a,b] of cover){if(a>cur+1e-6&&cur<o1)gaps.push([cur,Math.min(a,o1)]);cur=Math.max(cur,b);}if(o1>cur+1e-6)gaps.push([cur,o1]);
   for(const g of gaps){g[0]=Math.max(start,...cover.filter(([,b])=>b<=g[0]+1e-6).map(([,b])=>b));g[1]=Math.min(end,...cover.filter(([a])=>a>=g[1]-1e-6).map(([a])=>a));}
   for(const w of under)bearingWalls.push({level:f.level,id:w.id});
   // A post at an interior wall stands in the wall line, out of the room and the stair; one at the stairwell stands just
   // short of it; an end that rests on one of the person's walls needs none.
   const onWall=v=>wallCover.some(([a,b])=>v>=a-1e-6&&v<=b+1e-6);
   const postAt=(v,dir)=>v===stop[dir]?v-(dir==='up'?1:-1)*post/2:dir==='down'?(v>lo+1e-6?v:v+post/2):(v<hi-1e-6?v:v-post/2);
   // A sliver the walls leave is a short overhang off their ends, not a beam.
   gaps.filter(([g0,g1],k)=>g1-g0>post&&!(k&&Math.abs(gaps[k-1][1]-g1)<1e-6)).forEach(([g0,g1],k)=>{const gid=id+(k?'-'+(k+1):''),columns=[];
    if(!onWall(g0))columns.push({id:gid+'-1',at:postAt(g0,'down'),material:'glulam',width:post,depth:post});
    if(!onWall(g1))columns.push({id:gid+'-2',at:postAt(g1,'up'),material:'glulam',width:post,depth:post});
    added.push({id:gid,supportedFloor:f.level+1,axis,position:at,start:g0,end:g1,kind:'beam_columns',beam:{...beam},columns});});
  });
 }
 let next=applyBuilderCommand(project,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...kept,...added]}}});
 for(const {level,id} of bearingWalls){const w=next.architecture.floors.find(f=>f.level===level).walls.find(w=>w.id===id);
  if(w.bearing!=='candidate')next=applyBuilderCommand(next,{type:'setWall',level,id,patch:{...(w.locked?{}:{construction:bearingConstruction(w)}),bearing:'candidate',segments:[]}});}
 return next;
}
// A beam the owner kept (moved, resized or changed) stands for the app's own on that line: the app drops any support it
// placed on the same floor, axis and line, so there is never a second beam beside the owner's.
export function withoutDuplicatesOfOwned(project){
 const list=project.shell.supportLayout.assemblies,owned=list.filter(a=>!a.id.startsWith(AUTO_SUPPORT_PREFIX)&&a.kind==='beam_columns');
 if(!owned.length)return project;
 const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start);
 const duplicate=a=>a.id.startsWith(AUTO_SUPPORT_PREFIX)&&owned.some(o=>o.supportedFloor===a.supportedFloor&&o.axis===a.axis&&Math.abs(o.position-a.position)<=6&&overlap(o,a)>.5*Math.min(o.end-o.start,a.end-a.start));
 const kept=list.filter(a=>!duplicate(a));
 return kept.length===list.length?project:applyBuilderCommand(project,{type:'setShell',shell:{...clone(project.shell),supportLayout:{...clone(project.shell.supportLayout),assemblies:kept}}});
}
/**
 * A ground-floor beam the app placed that no section within its headroom can carry gets a post at the middle of its
 * longest span (clear of any stair), until it fits or has MAX_POSTS more. Upper floors are left alone, since a post there
 * needs something under it; evaluate reports those beams instead. Returns the project and the last sizing report.
 */
function withPostsWhereOverLimit(project){
 let p=project,report=[];
 for(let i=0;i<=MAX_POSTS;i++){
  try{({report}=sizeSupports(p,loadsFor(p)));}catch{return {project:p,report:[]};}
  const over=report.filter(x=>!x.ok&&x.level===1&&x.spanIn>0);if(!over.length||i===MAX_POSTS)break;
  const list=clone(p.shell.supportLayout.assemblies);let added=false;
  for(const x of over){
   const a=list.find(b=>b.id===x.id),longest=[...supportPoints(p,a).spans].sort((m,n)=>n.length-m.length)[0];if(!longest)continue;
   const [at]=postsClearOfStairs(p,a,[(longest.from+longest.to)/2]);
   if(at<=longest.from+6||at>=longest.to-6||a.columns.some(c=>Math.abs(c.at-at)<12))continue;
   let n=a.columns.length+1;while(a.columns.some(c=>c.id===a.id+'-mid-'+n))n++;
   a.columns=[...a.columns,{id:a.id+'-mid-'+n,at,material:'glulam',width:6,depth:6}].sort((m,k)=>m.at-k.at);added=true;
  }
  if(!added)break;
  p=applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),supportLayout:{...clone(p.shell.supportLayout),assemblies:list}}});
 }
 return {project:p,report};
}
function evaluate(project,catalog,joints,spanTables,locks){
 // The ridge beam, porch posts and stair headers follow from the design; if one cannot be placed it is reported.
 let porchProblem=false,ridgeProblem=false,stairProblem=false;
 try{project=withStairHeaders(project);}catch{stairProblem=true;}
 try{project=withSetbackSupports(project);}catch{}
 try{project=withRidgeBeam(project);}catch{ridgeProblem=project.shell.roof==='gable';}
 try{project=withPorchSupports(project);}catch{porchProblem=porchesNeedingSupport(project.shell).length>0;}
 project=withoutDuplicatesOfOwned(project);
 // Choose layups from spans, rebuild if that changes geometry, and repeat once more if needed. Beams and posts are
 // sized for the loads they carry before every build.
 let sizing=[];
 const sized=q=>{try{q=withOverhangPosts(q);}catch{}const healed=withPostsWhereOverLimit(q);q=healed.project;sizing=healed.report;try{const {project:r}=sizeSupports(q,loadsFor(q));return applyBuilderCommand(q,{type:'setShell',shell:r.shell});}catch{return q;}};
 let p=sized(project),built=buildBuilderProject(p,catalog,joints),choice={};
 for(let i=0;i<3;i++){
  const spans=spansOf(built,p),loads=loadsFor(p);
  choice={floor:spans.hasFloor?chooseLayup(spans.floor,'floor',loads,spanTables):null,roof:spans.hasRoof?chooseLayup(spans.roof,'roof',loads,spanTables):null,spans};
  const next=clone(p.shell);
  if(!locks.floorPly&&choice.floor?.layup)next.floorPly=choice.floor.layup;
  if(!locks.roofPly&&choice.roof?.layup)next.roofPly=choice.roof.layup;
  if(next.floorPly===p.shell.floorPly&&next.roofPly===p.shell.roofPly)break;
  p=sized(applyBuilderCommand(p,{type:'setShell',shell:next}));built=buildBuilderProject(p,catalog,joints);
 }
 const q=built.quantities.clt,conflicts=built.model.supports?.conflicts??[];
 const problems=[];
 if(!q.takeoffComplete)problems.push({kind:'stock',count:q.unassignedPieceIds.length,ids:[...q.unassignedPieceIds]});
 if(choice.floor&&!choice.floor.layup)problems.push({kind:'floor',reason:choice.floor.reason,spanIn:choice.spans.floor});
 if(choice.roof&&!choice.roof.layup)problems.push({kind:'roof',reason:choice.roof.reason,spanIn:choice.spans.roof});
 if(conflicts.length)problems.push({kind:'conflict',count:conflicts.length});
 if(porchProblem)problems.push({kind:'porch'});
 if(ridgeProblem)problems.push({kind:'ridge'});
 if(stairProblem)problems.push({kind:'stair'});
 // A beam that even the deepest section its headroom allows cannot carry is never passed off as built.
 const over=sizing.filter(x=>!x.ok);if(over.length)problems.push({kind:'beam',count:over.length,ids:over.map(x=>x.id)});
 const floating=unsupportedTransfers(p);if(floating.length)problems.push({kind:'transfer',count:floating.length,ids:floating});
 return {project:p,built,choice,buildable:problems.length===0,problems,stockCount:q.takeoffComplete?q.stockCount:Infinity,
  unassigned:q.unassignedPieceIds.length,posts:built.quantities.timber.postCount,exposed:exposedPosts(p),cltWalls:countBearingWalls(p),ignored:ignoredSupportWalls(p,built),
  // New overhead beams count against a plan: a wall the person already drew should carry load first.
  beams:p.shell.supportLayout.assemblies.filter(a=>isAutoSupport(a)&&!fixedSupport(a)&&a.kind==='beam_columns').length};
}
/**
 * Walls the owner says hold up the floor above that the plan does not use as a support line: no line that panels rest
 * on runs along them (the panels run the same way as the wall, or the wall's line was not carried through). Beams the
 * owner drew or kept count the same way: a plan that leaves one holding nothing ranks below one that turns the panels to
 * rest on it.
 */
export function ignoredSupportWalls(p,built){
 const lines=built?.model?.supports?.bearingLines??[];let n=0;
 for(const f of p.architecture.floors)for(const w of f.walls){if(!w.support||w.open)continue;
  const q=Math.abs(w.a[1]-w.b[1])<1e-6?0:1,axis=q===0?'length':'width',target=f.level<p.shell.storyHeights.length?f.level+1:'roof';
  if(!lines.some(l=>l.eligibleForPanelBays&&l.axis===axis&&l.supportedFloor===target&&Math.abs(l.position-w.a[1-q])<=6))n++;}
 for(const a of p.shell.supportLayout.assemblies)if(!isAutoSupport(a)&&a.kind==='beam_columns'&&a.supportedFloor!=='roof'&&
  !lines.some(l=>l.eligibleForPanelBays&&(l.id==='bearing-'+a.id||l.id.startsWith('bearing-'+a.id+'-'))))n++;
 return n;
}
function countBearingWalls(p){return p.architecture.floors.reduce((n,f)=>n+f.walls.filter(w=>w.source!=='exterior'&&w.bearing==='candidate').length,0)+p.shell.supportLayout.assemblies.filter(a=>a.kind==='bearing_wall').length;}
const ownerIndex=(a,s)=>a.supportedFloor==='roof'?(isPorchSupport(a,s)?0:s.storyHeights.length-1):a.supportedFloor-2;
const pointOf=(a,c)=>a.axis==='length'?[c.at,a.position]:[a.position,c.at];
const segDist=(p,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)):0;return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);};
const onSegment=(pt,a,b,tol=4)=>segDist(pt,a,b)<=tol;
const lineOf=a=>a.axis==='length'?[[a.start,a.position],[a.end,a.position]]:[[a.position,a.start],[a.position,a.end]];
const samples=(a,b,step=24)=>{const n=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/step));return Array.from({length:n+1},(_,i)=>[a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n]);};
/**
 * Posts and load-bearing walls above the ground floor must land on something: an outside wall, a load-bearing
 * room wall, or a post, beam or bearing wall directly below. Sterling's span tables are uniform-load tables, so a
 * post standing on a floor panel is outside them, and ESR-5053 §5.4–5.6 requires designed load paths.
 * Returns the ids of supports and walls that would stand on a floor with nothing below.
 */
export function unsupportedTransfers(p){
 const s=p.shell,t=WALL_T[s.wallPly]??4.125,list=s.supportLayout.assemblies,out=[];
 // The outside walls of the floor the support stands on (each floor has its own outline).
 const outlines=new Map(),outlineAt=level=>{if(!outlines.has(level))outlines.set(level,enclosureOf(shellAtLevel(s,level)));return outlines.get(level);};
 const nearShell=(pt,level)=>{const shell=outlineAt(level);return shell.some((a,i)=>segDist(pt,a,shell[(i+1)%shell.length])<=t+4);};
 // A post at its own floor's outside wall is held by that wall, which stands on the wall below or on what the planner
 // put under it (withSetbackSupports: a beam or load-bearing walls under a stepped-back wall, beams under an overhang).
 const supportedAt=(pt,idx)=>nearShell(pt,idx)||nearShell(pt,idx+1)||
  (p.architecture.floors.find(f=>f.level===idx)?.walls??[]).some(w=>w.source!=='exterior'&&w.bearing==='candidate'&&onSegment(pt,w.a,w.b))||
  list.some(a=>ownerIndex(a,s)===idx-1&&(a.kind==='beam_columns'?a.columns.some(c=>Math.hypot(...pointOf(a,c).map((v,i)=>v-pt[i]))<=1)||onSegment(pt,...lineOf(a)):onSegment(pt,...lineOf(a))));
 for(const a of list){const idx=ownerIndex(a,s);if(idx<=0)continue;
  const pts=a.kind==='beam_columns'?a.columns.map(c=>pointOf(a,c)):samples(...lineOf(a));
  if(pts.some(pt=>!supportedAt(pt,idx)))out.push(a.id);}
 for(const f of p.architecture.floors){if(f.level<2)continue;
  for(const w of f.walls)if(w.source!=='exterior'&&w.bearing==='candidate'&&samples(w.a,w.b).some(pt=>!supportedAt(pt,f.level-1)))out.push(w.id);}
 return out;
}
/** The same supports with a matching beam and posts stacked directly under every upper-floor support that lacks one. */
function stackedSupports(p){
 const s=p.shell,list=s.supportLayout.assemblies,floating=new Set(unsupportedTransfers(p)),added=[];
 for(const a of list){
  const idx=ownerIndex(a,s);if(idx<=0||!floating.has(a.id)||a.kind!=='beam_columns')continue;
  const id=a.id+'-below';if(list.some(b=>b.id===id))continue;
  // Nothing to stack on where the floor below does not reach (under an overhang); that stays a question for the owner.
  const inside=occupiedRectangles(shellAtLevel(s,idx),{wallInsetIn:WALL_T[s.wallPly]??4.125});
  if(samples(...lineOf(a)).some(pt=>!inside.some(r=>pt[0]>=r.x0-1e-6&&pt[0]<=r.x1+1e-6&&pt[1]>=r.y0-1e-6&&pt[1]<=r.y1+1e-6)))continue;
  added.push({...clone(a),id,supportedFloor:idx+1,columns:a.columns.map(c=>({...clone(c),id:c.id+'-below'}))});
 }
 if(!added.length)return null;
 return applyBuilderCommand(p,{type:'setShell',shell:{...clone(s),supportLayout:{...clone(s.supportLayout),assemblies:[...list,...added]}}});
}
// Posts that stand out in a room rather than inside a wall or against the shell. Ridge and porch posts are fixed by
// the design and do not count.
function exposedPosts(p){
 let n=0;
 for(const a of p.shell.supportLayout.assemblies){
  if(a.kind!=='beam_columns'||fixedSupport(a))continue;let level;try{level=builderSupportLevel(p,a);}catch{continue;}
  const walls=(p.architecture.floors.find(f=>f.level===level)?.walls??[]).filter(w=>!w.open);
  for(const c of a.columns??[]){
   const pt=a.axis==='length'?[c.at,a.position]:[a.position,c.at];
   const inWall=walls.some(w=>{const q=Math.abs(w.a[1]-w.b[1])<1e-6?0:1,lo=Math.min(w.a[q],w.b[q])-3,hi=Math.max(w.a[q],w.b[q])+3;return Math.abs(pt[1-q]-w.a[1-q])<=4&&pt[q]>=lo&&pt[q]<=hi;});
   const shell=enclosureOf(p.shell),t=WALL_T[p.shell.wallPly]??4.125,againstShell=shell.some((a,i)=>segDist(pt,a,shell[(i+1)%shell.length])<=t+4);
   if(!inWall&&!againstShell)n++;
  }
 }
 return n;
}
// Prefer buildable; then fewer posts standing out in rooms, fewer posts and new load-bearing walls (less intrusion); then fewer panels.
const better=(a,b)=>!b||(a.buildable!==b.buildable?a.buildable:a.buildable?((a.ignored??0)-(b.ignored??0)||(a.exposed??0)-(b.exposed??0)||a.posts-b.posts||(a.beams??0)-(b.beams??0)||a.cltWalls-b.cltWalls||a.stockCount-b.stockCount||b.built.model.totals.utilization-a.built.model.totals.utilization)<0:(a.unassigned-b.unassigned||a.problems.length-b.problems.length)<0);

function zonesAsKeepOpen(project){
 // Present the user's open areas to the support planner so it never puts a post or wall there.
 // Living rooms, kitchens, dining rooms and garages count as open too; their outlines are inset
 // six inches so a post may still sit inside the wall around them.
 const zones=project.architecture.floors.flatMap(f=>f.zones.flatMap((z,i)=>polygonRectangles(z.polygon).map((r,j)=>({id:`open-${z.id}-${j}`,story:f.level,x:r.x0,y:r.y0,width:r.x1-r.x0,depth:r.y1-r.y0,minHeadroomIn:null}))));
 const rooms=project.architecture.floors.flatMap(f=>f.rooms.filter(r=>OPEN_ROOM_USES.includes(r.use)).flatMap(room=>polygonRectangles(room.polygon).map((r,j)=>({id:`open-${room.id}-${j}`,story:f.level,x:r.x0+6,y:r.y0+6,width:r.x1-r.x0-12,depth:r.y1-r.y0-12,minHeadroomIn:null}))).filter(z=>z.width>12&&z.depth>12));
 return [...zones,...rooms];
}
/**
 * Wall-first support lines. Panels need a support line at least every so often across their span; the person's
 * own walls are the best place for one (made load-bearing, nothing new in the room), then a line under a support
 * above (so loads stack), and only then a new beam with posts. Lines are chosen per floor and the roof, top down,
 * so every line above continues to the ground. Returns candidate houses, one per allowable span to try.
 */
const LINE_PREFIX=AUTO_SUPPORT_PREFIX+'line-',POST_SPACING_IN=120,POST=6;
function maxSpanFor(kind,layup,loads,spanTables){
 const tables=spanTables.tables.filter(t=>t.load_kind===(kind==='floor'?'floor_live':'roof_snow')),loadPsf=atLeast(tables.map(t=>t.load_psf),kind==='floor'?loads.livePsf:loads.snowPsf),table=tables.find(t=>t.load_psf===loadPsf);
 if(!table)return null;const dead=atLeast(table.dead_loads_psf,kind==='floor'?loads.superimposedDeadPsf:loads.roofDeadPsf);if(dead===null)return null;
 const ok=table.span_columns_in.filter(span=>spanTables.records.some(r=>r.table_id===table.id&&r.layup===layup&&r.span_in===span&&r.superimposed_dead_load_psf===dead&&r.status==='compliant'));
 return ok.length?Math.max(...ok):null;
}
/** The longest span any Sterling layup is published as compliant for at these loads, or null. */
export function longestPublishedSpanIn(kind,loads,spanTables){const all=LAYUPS.map(l=>maxSpanFor(kind,l,loads,spanTables)).filter(Number.isFinite);return all.length?Math.max(...all):null;}
// Interior wall runs on one floor: collinear, touching walls merged, keyed by direction and line position.
function wallRuns(floor){
 const runs=[];
 for(const w of floor?.walls??[]){if(w.source==='exterior'||w.locked||w.open)continue;const q=Math.abs(w.a[1]-w.b[1])<1e-6?0:1,lo=Math.min(w.a[q],w.b[q]),hi=Math.max(w.a[q],w.b[q]),at=w.a[1-q];
  const r=runs.find(r=>r.q===q&&Math.abs(r.at-at)<1e-6&&lo<=r.hi+1e-6&&hi>=r.lo-1e-6);if(r){r.lo=Math.min(r.lo,lo);r.hi=Math.max(r.hi,hi);r.walls.push(w);}else runs.push({q,at,lo,hi,walls:[w]});}
 for(let i=0;i<runs.length;i++)for(let j=runs.length-1;j>i;j--){const a=runs[i],b=runs[j];if(a.q===b.q&&Math.abs(a.at-b.at)<1e-6&&a.lo<=b.hi+1e-6&&a.hi>=b.lo-1e-6){a.lo=Math.min(a.lo,b.lo);a.hi=Math.max(a.hi,b.hi);a.walls.push(...b.walls);runs.splice(j,1);}}
 return runs;
}
/**
 * Where a beam line needs posts. The beam rests on the outside walls at its ends and on the person's walls wherever
 * one runs under it (those walls become load-bearing), so posts go only in the open stretches between: inside a
 * crossing wall where one is close enough (sized to that wall so it stays hidden), otherwise evenly spaced, never
 * in an open room. Returns [{at, inWallIn}] where inWallIn is the thickness of the wall a post stands in.
 */
function postsUnder(start,end,covered,crossing,blocked,spacing=POST_SPACING_IN){
 const merged=[];for(const [a,b] of covered.map(([a,b])=>[Math.max(a,start),Math.min(b,end)]).filter(([a,b])=>b-a>1e-6).sort((m,n)=>m[0]-n[0])){const last=merged.at(-1);if(last&&a<=last[1]+1e-6)last[1]=Math.max(last[1],b);else merged.push([a,b]);}
 const open=[];let cur=start;for(const [a,b] of merged){if(a>cur+1e-6)open.push([cur,a]);cur=Math.max(cur,b);}if(end>cur+1e-6)open.push([cur,end]);
 const inBlocked=v=>blocked.some(([a,b])=>v>a&&v<b),out=[];
 for(const [s,e] of open){let at=s;
  while(e-at>spacing+1e-6){
   const options=crossing.filter(c=>c.at>at+POST&&c.at<=at+spacing&&c.at<e-POST&&!inBlocked(c.at));
   const pick=options.length?options.reduce((m,c)=>c.at>m.at?c:m):null;
   let next=pick?pick.at:at+(e-at)/Math.ceil((e-at)/spacing);
   const zone=!pick&&blocked.find(([a,b])=>next>a&&next<b);if(zone)next=zone[1];
   if(next>=e-POST)break;out.push({at:next,inWallIn:pick?.thickness??null});at=next;
  }
 }
 return out;
}
/**
 * Lines for several levels at once (bottom up), sharing positions. At each position the plan decides how many levels
 * the line rises: a line present on a level is present on every level below it, so its load reaches the ground.
 * cost(v,k) is the price of a line at v on level k (Infinity where it may not go); free(v) marks a line that exists
 * on the top level only and at no cost (a ridge beam). Every level's gaps stay within max[k] and at least MIN_GAP.
 */
const MIN_GAP_IN=12;
function jointLines(v0,v1,max,positions,cost,free){
 const n=max.length,nodes=[{at:v0,masks:[{m:(1<<n)-1,c:0}]}];
 for(const v of positions){const masks=[];
  for(let h=1;h<=n;h++){let c=0;for(let k=0;k<h;k++)c+=cost(v,k);if(Number.isFinite(c))masks.push({m:(1<<h)-1,c});}
  if(free(v))masks.push({m:1<<(n-1),c:0});
  if(masks.length)nodes.push({at:v,masks});}
 nodes.push({at:v1,masks:[{m:(1<<n)-1,c:0}]});
 let layer=new Map([[Array(n).fill(0).join(','),{cost:0,sq:0,prev:null,node:0,m:(1<<n)-1}]]);
 for(let j=1;j<nodes.length;j++){
  const next=new Map(),at=nodes[j].at;
  for(const [key,st] of layer){
   const last=key.split(',').map(Number);
   // Drop states where some level can no longer reach its next line in time.
   if(last.some((li,k)=>at-nodes[li].at>max[k]+1e-6&&!nodes[j].masks.some(x=>x.m>>k&1)))continue;
   // Option: no line here.
   const keep=(k2,val)=>{const o=next.get(k2);if(!o||val.cost<o.cost-1e-9||Math.abs(val.cost-o.cost)<1e-9&&val.sq<o.sq)next.set(k2,val);};
   if(j<nodes.length-1&&last.every((li,k)=>at-nodes[li].at<=max[k]+1e-6))keep(key,st);
   for(const {m,c} of nodes[j].masks){
    let ok=true,sq=st.sq;const nl=[...last];
    for(let k=0;k<n;k++)if(m>>k&1){const gap=at-nodes[last[k]].at;if(gap>max[k]+1e-6||gap<MIN_GAP_IN-1e-6&&last[k]!==0&&j<nodes.length-1){ok=false;break;}sq+=gap*gap;nl[k]=j;}
    if(!ok)continue;keep(nl.join(','),{cost:st.cost+c,sq,prev:st,node:j,m});
   }
  }
  layer=next;if(!layer.size)return null;
 }
 const end=[...layer.values()].filter(st=>st.node===nodes.length-1).sort((a,b)=>a.cost-b.cost||a.sq-b.sq)[0];if(!end)return null;
 const out=[];for(let st=end.prev;st&&st.node>0;st=st.prev)if(st.node!==end.node)out.push({at:nodes[st.node].at,m:st.m});
 return out;
}
// The owner's beams on a floor line and the walls continuing it ([lo,hi] stretches): together they may already reach
// across the floor (supports on one line count together), so the line needs no beam of the app's own.
function ownerLineCarries(owned,target,axis,v,u0,u1,walls){
 const own=owned.filter(a=>a.supportedFloor===target&&a.axis===axis&&Math.abs(a.position-v)<=SUPPORT_LINE_TOLERANCE_IN&&a.end>u0&&a.start<u1);
 return own.length>0&&lineCoverage([...own.map(a=>[a.start,a.end]),...walls]).some(([s,e])=>s<=u0+SUPPORT_LINE_TOLERANCE_IN&&e>=u1-SUPPORT_LINE_TOLERANCE_IN);
}
export function wallFirstPlans(design,targets,spanTables,catalog){
 const s=design.shell,stories=s.storyHeights.length,loads=loadsFor(design),ctx=createSupportContext(s),t=WALL_T[s.wallPly]??4.125;
 const floorAxisLines=s.floorAxis==='length'?'width':'length',roofLen=ctx.roofDomains[0]?.lengthAxis,roofAxisLines=!roofLen?null:Math.abs(roofLen[0])>Math.abs(roofLen[1])?'width':'length';
 if(s.roof==='hip')targets=targets.filter(x=>x!=='roof');
 // Roof panels run past the wall to the eave, so a roof bay is also limited by the longest stock panel.
 const stock=Math.max(...catalog.map(c=>c.length_in))-PANEL_LENGTH_TOLERANCE_IN;
 const open=zonesAsKeepOpen(design),plans=[],seen=new Set(),floorOf=level=>design.architecture.floors.find(f=>f.level===level);
 const owned=s.supportLayout.assemblies.filter(a=>!isAutoSupport(a)&&a.kind==='beam_columns'&&a.supportedFloor!=='roof');
 // Each level carries one target: the floor above it, or the roof from the top floor.
 const levels=targets.map(target=>{const roof=target==='roof',level=roof?stories:target-1,axis=roof?roofAxisLines:floorAxisLines;return {target,roof,level,axis};}).filter(l=>l.axis).sort((a,b)=>a.level-b.level);
 const domainKey=level=>JSON.stringify(ctx.occupiedDomains.filter(d=>d.storyIndex===level-1).map(d=>[d.x0,d.x1,d.y0,d.y1]));
 // Consecutive levels whose lines run the same way over the same rooms are planned together.
 const groups=[];for(const l of levels){const g=groups.at(-1);if(g&&g.at(-1).axis===l.axis&&g.at(-1).level===l.level-1&&domainKey(g.at(-1).level)===domainKey(l.level))g.push(l);else groups.push([l]);}
 for(const layup of LAYUPS){
  const floorMax=maxSpanFor('floor',layup,loads,spanTables),roofMax=Math.min(maxSpanFor('roof',layup,loads,spanTables)??0,stock)*(ctx.cos??1)-(s.eaveOverhang??0)-t;
  const lines=new Map();let failed=false;
  for(const g of groups){
   const q=g[0].axis==='length'?0:1,c=1-q,max=g.map(l=>l.roof?roofMax:floorMax);if(max.some(m=>!(m>0))){failed=true;break;}
   const info=g.map(l=>{const floor=floorOf(l.level);return {...l,floor,runs:wallRuns(floor).filter(r=>r.q===q),stairs:[...(floor?.stairs??[]).flatMap(st=>stairGeometry(s,l.level,st).footprints),...(floorOf(l.level-1)?.stairs??[]).flatMap(st=>stairGeometry(s,l.level-1,st).openings)],zones:open.filter(z=>z.story===l.level)};});
   // Ridge beams are free lines on the roof level: the middle of a plain gable, or each gable wing's own ridge (roof-wings.mjs).
   const ridges=!g.at(-1).roof?[]:ctx.compoundRoof?ctx.compoundRoof.summary.wings.filter(w=>w.roof==='gable'&&w.ridgeLine&&(w.ridgeLine.axis==='width')===(c===0)).map(w=>w.ridgeLine.position):s.roof==='gable'?[(c===0?s.length:s.width)/2]:[];
   // The band along an overhang's open edge holds that edge's own beam (withSetbackSupports), not a line.
   for(const d of ctx.occupiedDomains.filter(d=>d.storyIndex===g[0].level-1&&!d.overhangEdge&&!d.openBelow)){
    const u0=q===0?d.x0:d.y0,u1=q===0?d.x1:d.y1,v0=(c===0?d.x0:d.y0)-t/2,v1=(c===0?d.x1:d.y1)+t/2,full=r=>r.lo<=u0+1e-6&&r.hi>=u1-1e-6;
    // Under a compound roof a slope can run out over an open porch to the porch beam at its edge, so its bays start there.
    const reach=[v0,v1];if(ctx.compoundRoof&&g.at(-1).roof)for(const r of recessCutRectangles(s).filter(r=>!r.spec.balconyFloor&&(q===0?r.x1>u0&&r.x0<u1:r.y1>u0&&r.y0<u1))){const [a,b]=c===0?[r.x0,r.x1]:[r.y0,r.y1];if(Math.abs(b+t/2-v0)<1)reach[0]=a+3;if(Math.abs(a-t/2-v1)<1)reach[1]=b-3;}
    const cost=(v,k)=>{const L=info[k];
     if(L.stairs.some(r=>v>(c===0?r.x0:r.y0)+1e-6&&v<(c===0?r.x1:r.y1)-1e-6&&(q===0?r.x1:r.y1)>u0&&(q===0?r.x0:r.y0)<u1))return Infinity;
     if(k===g.length-1&&ridges.some(r=>Math.abs(v-r)<MIN_GAP_IN))return Infinity;
     if(L.zones.some(z=>{const a=c===0?z.x:z.y,b=a+(c===0?z.width:z.depth),ua=q===0?z.x:z.y,ub=ua+(q===0?z.width:z.depth);return v>a&&v<b&&ub-ua>=u1-u0-24;}))return Infinity;
     // On a wall of this floor almost free; along a partial wall the posts hide in it; otherwise a new beam.
     const run=L.runs.find(r=>Math.abs(r.at-v)<1e-6);
     // The owner's beam with walls carrying on along its line already reaches across: almost free, like a full wall.
     if(!L.roof&&!run?.walls.some(w=>w.support)&&ownerLineCarries(owned,L.target,L.axis,v,u0,u1,L.runs.filter(r=>Math.abs(r.at-v)<=SUPPORT_LINE_TOLERANCE_IN).map(r=>[r.lo,r.hi])))return .01;
     if(!run)return 1;
     // A wall the owner says holds up the floor above is always a line (a negative price, so the search takes it).
     if(run.walls.some(w=>w.support))return -10;if(full(run))return .01;const covered=Math.max(0,Math.min(run.hi,u1)-Math.max(run.lo,u0))/(u1-u0);return .1+.9*(1-covered);};
    const grid=g.length>2?12:6,positions=new Set();
    for(let v=Math.ceil((v0+POST)/grid)*grid;v<v1-POST;v+=grid)positions.add(v);
    for(const L of info)for(const r of L.runs)if(r.at>v0+POST&&r.at<v1-POST)positions.add(r.at);
    for(const L of info)if(!L.roof)for(const a of owned)if(a.supportedFloor===L.target&&a.axis===L.axis&&a.position>v0+POST&&a.position<v1-POST)positions.add(a.position);
    for(const r of ridges)positions.add(r);
    const picked=jointLines(reach[0],reach[1],max,[...positions].sort((a,b)=>a-b),cost,v=>ridges.some(r=>Math.abs(v-r)<1e-6));if(!picked){failed=true;break;}
    for(const {at,m} of picked)g.forEach((L,k)=>{if(m>>k&1&&!(k===g.length-1&&ridges.some(r=>Math.abs(at-r)<1e-6))){if(!lines.has(L.level))lines.set(L.level,[]);lines.get(L.level).push({...L,v:at,domain:d,q,c});}});
   }
   if(failed)break;
  }
  if(failed)continue;
  // A group's lowest lines still need to land: carry them down a level where the lines below run the same way.
  for(let level=Math.max(0,...lines.keys());level>1;level--)for(const l of lines.get(level)??[]){
   const below=levels.find(x=>x.level===level-1);if(!below||below.axis!==l.axis)continue;
   if(!lines.has(level-1))lines.set(level-1,[]);const list=lines.get(level-1);
   if(!list.some(b=>Math.abs(b.v-l.v)<1e-6))list.push({...below,v:l.v,domain:ctx.occupiedDomains.find(d=>d.storyIndex===level-2&&(l.c===0?d.x0<l.v&&d.x1>l.v:d.y0<l.v&&d.y1>l.v))??l.domain,q:l.q,c:l.c});
  }
  const key=JSON.stringify([...lines].map(([k,v])=>[k,v.map(l=>l.v).sort((a,b)=>a-b)]));if(seen.has(key))continue;seen.add(key);
  // First the lines and the walls that carry them; then, knowing every line's load, the posts each one needs.
  let p=clone(design);const specs=[],bearing=[],placed=new Map();
  for(const [level,list] of [...lines].sort((a,b)=>a[0]-b[0]))for(const {v,domain:d,q,c,roof,target,axis} of list){
   const floor=floorOf(level),runs=wallRuns(floor).filter(r=>r.q===q),zones=open.filter(z=>z.story===level);
   const u0=q===0?d.x0:d.y0,u1=q===0?d.x1:d.y1,run=runs.find(r=>Math.abs(r.at-v)<1e-6&&r.lo<=u0+1e-6&&r.hi>=u1-1e-6);
   if(run){bearing.push({level,walls:run.walls});continue;}
   // The owner's beam and the walls continuing its line reach across together: those walls carry, and no beam is added
   // beside the owner's.
   if(!roof){const onLine=(floor?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&(!w.locked||w.bearing==='candidate')&&Math.abs(w.a[c]-w.b[c])<1e-6&&Math.abs(w.a[c]-v)<=SUPPORT_LINE_TOLERANCE_IN);
    if(ownerLineCarries(owned,target,axis,v,u0,u1,onLine.map(w=>[Math.min(w.a[q],w.b[q]),Math.max(w.a[q],w.b[q])]))){const mine=onLine.filter(w=>!w.locked);if(mine.length)bearing.push({level,walls:mine});continue;}}
   // Walls of this floor that run under the beam carry it and become load-bearing.
   const under=(floor?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&!w.locked&&Math.abs(w.a[c]-w.b[c])<1e-6&&Math.abs(w.a[c]-v)<1e-6&&Math.max(w.a[q],w.b[q])>u0+1e-6&&Math.min(w.a[q],w.b[q])<u1-1e-6);
   if(under.length)bearing.push({level,walls:under});
   const thick=w=>w.construction==='clt'?t:3.5;
   const crossing=(floor?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open&&Math.abs(w.a[q]-w.b[q])<1e-6&&Math.min(w.a[c],w.b[c])<=v+1e-6&&Math.max(w.a[c],w.b[c])>=v-1e-6).map(w=>({at:w.a[q],thickness:thick(w)}));
   const blocked=zones.filter(z=>{const a=c===0?z.x:z.y,b=a+(c===0?z.width:z.depth);return v>a&&v<b;}).map(z=>{const a=q===0?z.x:z.y;return [a,a+(q===0?z.width:z.depth)];});
   const id=LINE_PREFIX+(roof?'roof':'f'+target)+'-'+Math.round(v*8)/8;
   specs.push({id,level,v,axis,u0,u1,roof,target,covered:under.map(w=>[Math.min(w.a[q],w.b[q]),Math.max(w.a[q],w.b[q])]),crossing,blocked});
  }
  const assembly=(sp,columns)=>({id:sp.id,supportedFloor:sp.roof?'roof':sp.target,axis:sp.axis,position:sp.v,start:sp.u0,end:sp.u1,kind:'beam_columns',beam:{material:'glulam',width:6,depth:12},columns});
  try{
   for(const b of bearing)for(const w of b.walls)p=applyBuilderCommand(p,{type:'setWall',level:b.level,id:w.id,patch:{construction:bearingConstruction(w),bearing:'candidate',segments:[]}});
   // Loads use this plan's panel thickness; the posts are as far apart as the deepest allowed beam can span.
   const draft=clone(p);draft.shell.floorPly=layup;draft.shell.roofPly=layup;draft.shell.supportLayout.assemblies=[...draft.shell.supportLayout.assemblies,...specs.map(sp=>assembly(sp,[]))];
   const loads=lineLoads(draft,loadsFor(design));
   const added=specs.map(sp=>{
    const load=loads.get(sp.id),spacing=Math.max(48,load?postSpacingIn(draft,assembly(sp,[]),load):POST_SPACING_IN);
    // Upper posts stand over the posts of the same line below, so each load goes straight down.
    const crossing=[...sp.crossing,...(placed.get((sp.level-1)+':'+sp.axis+':'+sp.v)??[]).map(at=>({at,thickness:null}))];
    const posts=postsUnder(sp.u0,sp.u1,sp.covered,crossing,sp.blocked,spacing);placed.set(sp.level+':'+sp.axis+':'+sp.v,posts.map(x=>x.at));
    return assembly(sp,posts.map((x,i)=>{
     // A post inside a crossing wall is no thicker than the wall along the beam, so it stays hidden in it.
     const alongIn=x.inWallIn??POST,acrossIn=x.inWallIn?5.5:POST;
     return {id:sp.id+'-'+(i+1),at:x.at,material:'glulam',width:sp.axis==='length'?alongIn:acrossIn,depth:sp.axis==='length'?acrossIn:alongIn};}));
   });
   p=applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),supportLayout:{...clone(p.shell.supportLayout),assemblies:[...p.shell.supportLayout.assemblies,...added]}}});
   plans.push({label:'wall-first-'+layup,project:p});
  }catch{}
 }
 return plans;
}
// The same beam moved onto the line of a nearby room wall, so its posts sit inside that wall.
function alongPartitions(project,layout,target){
 const out=[];
 for(const [i,a] of layout.assemblies.entries()){
  if(a.kind!=='beam_columns')continue;
  const level=target==='roof'?project.architecture.floors.length:target-1,walls=(project.architecture.floors.find(f=>f.level===level)?.walls??[]).filter(w=>w.source!=='exterior'&&!w.open);
  const lines=[...new Set(walls.filter(w=>a.axis==='length'?Math.abs(w.a[1]-w.b[1])<1e-6:Math.abs(w.a[0]-w.b[0])<1e-6).map(w=>a.axis==='length'?w.a[1]:w.a[0]))];
  for(const line of lines.filter(v=>Math.abs(v-a.position)>1e-6&&Math.abs(v-a.position)<=48).sort((m,n)=>Math.abs(m-a.position)-Math.abs(n-a.position))){
   const moved=clone(layout);moved.assemblies[i]={...moved.assemblies[i],position:line};out.push(moved);
  }
 }
 return out;
}
function supportCandidates(project,target){
 const shell=clone(project.shell),originalZones=shell.supportLayout.keepOpenZones;
 shell.supportLayout.keepOpenZones=[...originalZones,...zonesAsKeepOpen(project)];
 let ranked=[];try{ranked=recommendSupports(shell,{supportedFloor:target});}catch{return [];}
 const order={'central-beam':0,'beam-grid':1,'central-wall':2},open=shell.supportLayout.keepOpenZones.filter(z=>z.id.startsWith('open-'));
 // Posts that would land in an open area are left out; the beam spans over it to the posts either side.
 const clear=c=>{
  if(c.applicable)return c;
  const layout=clone(c.state.supportLayout);let ok=true;
  for(const a of layout.assemblies){
   if(a.kind!=='beam_columns'){if(open.some(z=>a.axis==='length'?a.position>z.y&&a.position<z.y+z.depth&&a.end>z.x&&a.start<z.x+z.width:a.position>z.x&&a.position<z.x+z.width&&a.end>z.y&&a.start<z.y+z.depth))ok=false;continue;}
   const inside=col=>{const [x,y]=a.axis==='length'?[col.at,a.position]:[a.position,col.at];return open.some(z=>x+col.width/2>z.x&&x-col.width/2<z.x+z.width&&y+col.depth/2>z.y&&y-col.depth/2<z.y+z.depth);};
   a.columns=a.columns.filter(col=>!inside(col));if(a.columns.length<2)ok=false;
  }
  return ok?{...c,applicable:true,state:{...c.state,supportLayout:layout}}:c;
 };
 // Each planner layout is also tried with its beam moved onto a nearby room wall (posts inside the wall), first.
 const variants=ranked.flatMap(c=>[...(c.state?.supportLayout?alongPartitions(project,c.state.supportLayout,target).map(layout=>({...c,id:c.id+'-partition',applicable:false,state:{...c.state,supportLayout:layout}})):[]),c]);
 const base=id=>id.replace(/-partition$/,'');
 return variants.map(clear).filter(c=>c.applicable).sort((a,b)=>(order[base(a.id)]??9)-(order[base(b.id)]??9)||Number(b.id.endsWith('-partition'))-Number(a.id.endsWith('-partition'))).map(c=>{
  const layout=clone(c.state.supportLayout);layout.keepOpenZones=clone(originalZones);
  const kept=new Set(project.shell.supportLayout.assemblies.map(a=>a.id));
  layout.assemblies=layout.assemblies.map(a=>kept.has(a.id)?a:{...a,id:AUTO_SUPPORT_PREFIX+a.id,...(a.columns?{columns:a.columns.map(col=>({...col,id:AUTO_SUPPORT_PREFIX+col.id}))}:{})});
  return {id:c.id,layout};
 });
}
function roomWallOptions(project){
 // Existing interior walls that could carry load: making a room wall load-bearing, built as its look (studs or CLT),
 // adds no new walls to the plan. The app never swaps a wall for a beam: what a wall looks like is the owner's
 // ("Open, beam above" is theirs to choose), and a beam the app needs is planned as a beam (supportCandidates).
 const options=[];
 for(const f of project.architecture.floors)for(const w of f.walls)if(w.source!=='exterior'&&!w.locked&&!w.open)options.push({level:f.level,id:w.id,construction:bearingConstruction(w)});
 return options.slice(0,8);
}

const adjustable={
 pitch:{label:'roof pitch',min:1,step:.5,format:v=>v+'/12',applies:p=>p.shell.roof!=='flat'},
 rakeOverhang:{label:'gable-end overhang',min:0,step:1,format:v=>ftIn(v),applies:p=>['gable','shed','flat'].includes(p.shell.roof)},
 eaveOverhang:{label:'eave overhang',min:0,step:1,format:v=>ftIn(v),applies:()=>true},
};
// A roof wing with its own look can be made gentler or shorter the same way ('wing:<id>:<field>', roof-wings.mjs).
const wingAdjustable=shell=>(roofWingLayout(shell)?.segments??[]).filter(s=>!roofWingSettings(shell,s).match).flatMap(s=>['pitch','rakeOverhang','eaveOverhang'].map(k=>'wing:'+s.id+':'+k));
const adjust=key=>{if(adjustable[key])return adjustable[key];const [,id,field]=key.split(':'),a=adjustable[field],word={pitch:'pitch',rakeOverhang:'gable-end overhang',eaveOverhang:'eave overhang'}[field];
 return {...a,label:'wing roof '+word,applies:p=>{const seg=roofWingLayout(p.shell)?.segments.find(s=>s.id===id),st=seg&&roofWingSettings(p.shell,seg);return Boolean(st)&&!st.match&&(field!=='pitch'||st.roof!=='flat')&&(field!=='rakeOverhang'||st.roof!=='hip');}};};
const ftIn=inches=>{const f=Math.floor(inches/12),i=Math.round(inches-f*12);return f?f+'′'+(i?' '+i+'″':''):i+'″';};
function reasonFor(problems,project,built){
 if(problems.some(x=>x.kind==='stair'))return 'the floor around the stair opening could not be framed';
 if(problems.some(x=>x.kind==='transfer'))return 'some posts or load-bearing walls would stand on an upper floor with nothing below them';
 if(problems.some(x=>x.kind==='ridge'))return 'the roof ridge could not be given a beam to rest on';
 if(problems.some(x=>x.kind==='porch'))return 'the roof over the porch would have nothing holding it up';
 if(problems.some(x=>x.kind==='beam'))return 'one of the beams would be too long to hold its load without a post along the way';
 const ids=new Set(problems.find(x=>x.kind==='stock')?.ids??[]),pieces=built.model.pieces.filter(p=>ids.has(p.id));
 if(pieces.some(p=>['wall','gable'].includes(p.application)))return 'the tallest wall would be longer than any Sterling panel (17′ 8″)';
 if(pieces.some(p=>p.application==='roof')||problems.some(x=>x.kind==='roof'))return 'some roof panels would be longer than any Sterling panel can span';
 if(pieces.some(p=>['floor','balcony'].includes(p.application))||problems.some(x=>x.kind==='floor'))return 'some floor panels would be longer than any Sterling panel can span';
 return 'some panels would not fit Sterling stock';
}

/**
 * Make a design buildable: first by construction alone, then — only if that is
 * impossible — by the smallest change to pitch or overhangs. `changed` lists
 * design keys the user just edited; other keys are adjusted first.
 */
// Construction options evaluated per design change, shared by the search, the small adjustments and the fixes.
const WORK_UNITS=160;
export function autoBuild(input,catalog,joints,spanTables,{locks=input.construction?.locks??{},changed=[],maxBuilds=60}={}){
 // A fixed amount of work, not a timer, so the same house always gets the same answer on any computer.
 const work={left:WORK_UNITS};
 const first=autoConstruct(input,catalog,joints,spanTables,{locks,maxBuilds,work});
 if(first.buildable)return {...first,adjustments:[]};
 const reason=reasonFor(first.problems,first.project,first.built);
 const keys=[...Object.keys(adjustable),...wingAdjustable(input.shell)].filter(k=>adjust(k).applies(input)&&shellValue(input.shell,k)>adjust(k).min).sort((a,b)=>changed.includes(a)-changed.includes(b));
 const withValue=(key,value)=>applyBuilderCommand(input,{type:'setShell',shell:designShell({[key]:value},input.shell)});
 const solveAt=(key,value)=>{if(work.left<=0)return null;try{return autoConstruct(withValue(key,value),catalog,joints,spanTables,{locks,maxBuilds:12,work});}catch{return null;}};
 // If every adjustment at its minimum together still fails, no single adjustment can succeed.
 if(keys.length){let all;try{all=applyBuilderCommand(input,{type:'setShell',shell:designShell(Object.fromEntries(keys.map(k=>[k,adjust(k).min])),input.shell)});}catch{all=null;}
  const combined=all?autoConstruct(all,catalog,joints,spanTables,{locks,maxBuilds:12,work}):null;if(!combined?.buildable)keys.length=0;}
 for(const key of keys){
  const a=adjust(key),current=shellValue(input.shell,key),floor=solveAt(key,a.min);
  if(!floor?.buildable)continue;
  // Largest buildable value between the minimum and the user's value.
  let lo=a.min,hi=current,best=floor;
  while(hi-lo>a.step+1e-9){const mid=Math.round((lo+hi)/2/a.step)*a.step;if(mid<=lo||mid>=hi)break;const r=solveAt(key,mid);if(r?.buildable){lo=mid;best=r;}else hi=mid;}
  return {...best,adjustments:[{key,label:a.label,from:current,to:lo,fromText:a.format(current),toText:a.format(lo),reason}]};
 }
 return {...first,adjustments:[],unresolved:reason,fixes:quickFixes(input,catalog,joints,spanTables,locks,work)};
}
// When construction and small adjustments are not enough, offer checked one-click design changes.
function quickFixes(input,catalog,joints,spanTables,locks,work={left:WORK_UNITS}){
 const fixes=[],solve=p=>{if(work.left<=0)return null;try{return autoConstruct(p,catalog,joints,spanTables,{locks,maxBuilds:12,work});}catch{return null;}};
 const shellWith=patch=>applyBuilderCommand(input,{type:'setShell',shell:{...clone(input.shell),...patch}});
 // A porch that cannot carry its roof can always be made shallow enough to overhang from the house wall.
 for(const r of porchesNeedingSupport(input.shell)){const depth=Math.max(12,Math.floor(WEAK_AXIS_OVERHANG_IN-(input.shell.rakeOverhang??0)));
  let p;try{p=applyBuilderCommand(input,{type:'setShell',shell:{...clone(input.shell),recess:{...clone(input.shell.recess),[r.end]:{...clone(input.shell.recess[r.end]),depth}}}});}catch{continue;}
  const q=solve(p);if(q?.buildable)fixes.push({label:'Make the '+r.end+' porch '+ftIn(depth)+' deep',patch:{['recessDepth-'+r.end]:depth},panels:q.built.quantities.clt.stockCount});}
 for(const roof of ['gable','hip'])if(roof!==input.shell.roof){
  let p;try{p=shellWith({roof,pitch:input.shell.pitch||6});}catch{continue;}
  const r=solve(p);if(r?.buildable)fixes.push({label:'Switch to a '+roof+' roof',patch:{roof,pitch:p.shell.pitch},panels:r.built.quantities.clt.stockCount});
 }
 if(!input.requirements.lockFootprint&&!input.requirements.lockWidth&&!input.shell.footprint){
  // Largest buildable width, searched in whole inches below the current width.
  // Fast check (panel directions and layups, no supports) keeps this search quick; the answer is conservative.
  const at=width=>{if(work.left<=0)return null;work.left--;try{const p=resizeHouse(designOnly(input,locks),{width});let best=null;for(const axis of locks.floorAxis||p.architecture.floors.length<2?[p.shell.floorAxis]:['length','width'])for(const ridge of locks.ridge||p.shell.roof!=='flat'?[p.shell.ridge]:['length','width']){const r=evaluate(applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),floorAxis:axis,ridge}}),catalog,joints,spanTables,locks);if(better(r,best))best=r;}return best;}catch{return null;}};
  let lo=96,hi=input.shell.width,best=at(lo);
  if(best?.buildable){while(hi-lo>3){const mid=Math.round((lo+hi)/2);const r=at(mid);if(r?.buildable){lo=mid;best=r;}else hi=mid;}fixes.push({label:'Make it '+ftIn(lo)+' wide',patch:{width:lo},panels:best.built.quantities.clt.stockCount});}
 }
 return fixes.slice(0,3);
}

/** Panel count and buildability across values of one design setting, with the current construction kept. */
export function sweep(input,catalog,joints,spanTables,{key,values,maxSolves=8}){
 const measure=designMeasure(input,catalog,joints,spanTables,{maxSolves});
 return values.map(value=>({value,...measure(key,value)}));
}
const purchasedVolume=model=>model.stocks.reduce((n,s)=>n+s.width*s.length*s.thickness,0);
/**
 * measure(key,value) → {panels, volume, buildable} for the design with one slider moved. The value is applied
 * exactly as the person's slider applies it, and the app's current posts and beams are kept, as in the live
 * preview. The solver only steps in when that cannot be built, at most maxSolves times (buildable null after).
 * volume is purchased CLT volume in in³.
 */
export function designMeasure(input,catalog,joints,spanTables,{maxSolves=3}={}){
 const loads=loadsFor(input),locks=input.construction?.locks??{};let solves=0;
 return (key,value)=>{
  try{
   const moved=refitOwnerBeams(input,applySliderPatch(input,{[key]:value}).project).project;let p=withSupportsFrom(input,moved),b;
   try{b=buildBuilderProject(p,catalog,joints);}catch{p=moved;b=buildBuilderProject(p,catalog,joints);}
   const spans=spansOf(b,p),q=b.quantities.clt;
   const fits=(!spans.hasFloor||chooseLayup(spans.floor,'floor',loads,spanTables).layup)&&(!spans.hasRoof||chooseLayup(spans.roof,'roof',loads,spanTables).layup);
   if(q.takeoffComplete&&fits)return {panels:q.stockCount,volume:purchasedVolume(b.model),buildable:true};
   // The quick check failed: ask the solver what it would do (supports, directions), within a time budget.
   if(solves>=maxSolves)return {panels:null,volume:null,buildable:null};solves++;
   const r=autoConstruct(moved,catalog,joints,spanTables,{locks,maxBuilds:12});
   return r.buildable?{panels:r.built.quantities.clt.stockCount,volume:purchasedVolume(r.built.model),buildable:true,solved:true}:{panels:null,volume:null,buildable:false,solved:true};
  }catch{return {panels:null,volume:null,buildable:false};}
 };
}
/** Sample one design slider for size guidance (see builder-guidance.mjs). */
/** mode 'round': just the nearest panel changes either side (homeowner buttons); 'full': the builder view's track. */
export function sweepSliderKey(input,catalog,joints,spanTables,key,{mode='full',budget=mode==='round'?32:48}={}){
 const spec=sliderSpec(input.shell,key);if(!spec)return {key,points:[],evaluated:0,complete:true};
 const measure=designMeasure(input,catalog,joints,spanTables);
 return {key,spec,mode,...(mode==='round'?roundSlider:sweepSlider)(spec,value=>measure(key,value),{budget})};
}

/**
 * Solve construction for a design. Returns the solved project and plain-language decisions.
 * locks: {floorAxis, floorPly, roofPly, wallPly, ridge} — true keeps the design's current value.
 */
export function autoConstruct(input,catalog,joints,spanTables,{locks={},maxBuilds=60,work=null}={}){
 validateBuilderProject(input);
 const design=designOnly(input,locks),stories=design.architecture.floors.length;
 const axes=locks.floorAxis||stories<2?[design.shell.floorAxis]:[design.shell.floorAxis,design.shell.floorAxis==='length'?'width':'length'];
 // A flat roof's panels can run either way, but the ridge axis also says which ends the porches are on,
 // so it is only turned when there is no porch to move.
 const ridges=locks.ridge||design.shell.roof!=='flat'||design.shell.recess.front||design.shell.recess.back?[design.shell.ridge]:[design.shell.ridge,design.shell.ridge==='length'?'width':'length'];
 let best=null,builds=0;const tried=[];
 // Every attempt builds lazily inside the guard: an option that is not valid for this house is skipped, never thrown.
 const attempt=(make,label)=>{if(builds>=maxBuilds||(work&&work.left<=0))return null;builds++;if(work)work.left--;try{const r=evaluate(typeof make==='function'?make():make,catalog,joints,spanTables,locks);r.label=label;tried.push(label);if(better(r,best))best=r;return r;}catch{return null;}};
 const configured=(p,axis,ridge)=>()=>applyBuilderCommand(p,{type:'setShell',shell:{...clone(p.shell),floorAxis:axis,ridge}});
 for(const axis of axes)for(const ridge of ridges)attempt(configured(design,axis,ridge),'panel direction');
 // Supports shorten floor and roof spans; they cannot help a wall that is taller than any panel.
 const spanProblem=r=>r&&(r.problems.some(x=>['floor','roof','porch','transfer','beam'].includes(x.kind))||r.problems.some(x=>x.kind==='stock'&&x.ids.some(id=>['floor','roof','balcony'].includes(r.built.model.pieces.find(p=>p.id===id)?.application))));
 if(!best?.buildable&&spanProblem(best)){
  // Supports: first make existing room walls carry load, then add a beam with posts, then a new CLT wall.
  // Ridge beams and porch posts are re-added after every choice; the support planner works on the house without them.
  const base=withoutFixedSupports(best?.project??design);
  const failingFirst=best?.problems??[],roofFirst=failingFirst.some(x=>x.kind==='roof'||x.kind==='stock'&&x.ids.some(id=>best?.built.model.pieces.find(p=>p.id===id)?.application==='roof'));
  const lineTargets=[...(roofFirst||design.shell.roof==='flat'||design.shell.roof==='shed'?['roof']:[]),...Array.from({length:stories-1},(_,i)=>i+2)];
  // Wall-first: the person's walls carry load where they line up with where support is needed.
  for(const axis of axes)for(const ridge of ridges){
   let oriented;try{oriented=configured(base,axis,ridge)();}catch{continue;}
   for(const plan of wallFirstPlans(oriented,lineTargets,spanTables,catalog)){const r=attempt(plan.project,plan.label);
    if(r&&!r.buildable&&r.problems.some(x=>x.kind==='transfer')){let stacked=null;try{stacked=stackedSupports(r.project);}catch{}if(stacked)attempt(stacked,plan.label+'-stacked');}}
  }
  for(const option of best?.buildable?[]:roomWallOptions(base)){
   if(best?.buildable&&best.posts===0)break;
   let p;try{p=applyBuilderCommand(base,{type:'setWall',level:option.level,id:option.id,patch:{construction:option.construction,bearing:'candidate',segments:[]}});}catch{continue;}
   for(const axis of axes)attempt(configured(p,axis,p.shell.ridge),'room wall');
  }
  const failing=best?.problems??[];
  const roofStock=failing.some(x=>x.kind==='stock'&&x.ids.some(id=>['roof'].includes(best?.built.model.pieces.find(p=>p.id===id)?.application)));
  const targets=[...new Set([...(failing.some(x=>x.kind==='roof')||roofStock||design.shell.roof==='flat'||design.shell.roof==='shed'?['roof']:[]),...Array.from({length:stories-1},(_,i)=>i+2)])];
  // Supports depend on panel direction, so a flat roof is tried both ways here too.
  if(!best?.buildable)for(const target of targets)for(const ridge of ridges){
   let oriented;try{oriented=configured(base,base.shell.floorAxis,ridge)();}catch{continue;}let found=false;
   for(const candidate of supportCandidates(oriented,target)){
    let p;try{p=applyBuilderCommand(oriented,{type:'setShell',shell:{...clone(oriented.shell),supportLayout:candidate.layout}});}catch{continue;}
    for(const axis of axes){const r=attempt(configured(p,axis,ridge),candidate.id);if(r?.buildable)found=true;
     // Upper-floor posts with nothing below: try the same layout with matching supports stacked underneath.
     if(!found&&r?.problems.some(x=>x.kind==='transfer')){const stacked=stackedSupports(r.project);if(stacked&&attempt(stacked,candidate.id+'-stacked')?.buildable)found=true;}}
    if(found)break;
   }
  }
 }
 if(!best)best=evaluate(design,catalog,joints,spanTables,locks);

 let sizing=[];try{sizing=sizeSupports(best.project,loadsFor(best.project)).report;}catch{}
 return {project:best.project,built:best.built,buildable:best.buildable,problems:best.problems,decisions:describe(input,best,sizing),sizing,
  search:{builds,tried:[...new Set(tried)],structuralApproval:false},signature:builderSignature(best.project),inputSignature:builderSignature(input)};
}

const ft=inches=>{const total=Math.round(inches);const f=Math.floor(total/12),i=total%12;return f+'′'+(i?' '+i+'″':'');};
const EIGHTHS=['','⅛','¼','⅜','½','⅝','¾','⅞'],inch=v=>{const e=Math.round(v*8);return Math.floor(e/8)+EIGHTHS[e%8]+'″';};
const valleyTops={ridge_beam:'the ridge beam it hangs from',post:'a post where the valleys meet',wall:'a room wall where the valleys meet',beam:'the beam it meets',outside_wall:'the outside wall',outside_wall_studs:'the outside wall',porch_post:'a porch post'};
const sizeText=x=>inch(x.widthIn)+' × '+inch(x.depthIn)+' glulam';
const postText=posts=>{const groups=new Map();for(const q of posts){const k=inch(q.widthIn)+' × '+inch(q.depthIn);groups.set(k,(groups.get(k)??0)+1);}return [...groups].map(([k,n])=>n+' post'+(n===1?'':'s')+' '+k).join(', ');};
function describe(input,result,sizing=[]){
 const p=result.project,s=p.shell,c=result.choice,out=[],stories=p.architecture.floors.length,sized=new Map(sizing.map(x=>[x.id,x]));
 out.push({area:'walls',title:'Outside walls',value:layupLabels[s.wallPly],note:'Standard Sterling wall panel. Wall capacity is not part of the published tables.'});
 if(c.spans.hasFloor)out.push({area:'floor',title:stories>2?'Upper floors':'Floor '+2,value:layupLabels[s.floorPly]+', spanning the '+s.floorAxis,
  note:c.floor?.layup?'Longest floor span '+ft(c.spans.floor)+'; thinnest panel published as compliant at '+c.floor.loadPsf+' psf live + '+c.floor.deadPsf+' psf dead.':c.floor?.reason??''});
 if(c.spans.hasRoof)out.push({area:'roof',title:'Roof',value:layupLabels[s.roofPly],
  note:c.roof?.layup?'Longest roof span '+ft(c.spans.roof)+' between supports (overhangs excluded); thinnest panel published as compliant at '+c.roof.loadPsf+' psf snow + '+c.roof.deadPsf+' psf dead.':c.roof?.reason??''});
 const bearingWalls=p.architecture.floors.flatMap(f=>f.walls.filter(w=>w.source!=='exterior'&&w.bearing==='candidate').map(w=>({w,f})));
 const names=(f,w)=>w.roomIds.map(id=>f.rooms.find(r=>r.id===id)?.name).filter(Boolean).join(' / ')||'room';
 for(const {w,f} of bearingWalls)out.push({area:'support',title:{clt:'Load-bearing CLT wall',framed:'Load-bearing stud wall'}[w.construction]??'Load-bearing wall',value:'Floor '+f.level+' · '+names(f,w)+' wall',note:'Carries the '+(f.level<stories?'floor':'roof')+' above so its panels can span.',objectId:w.id});
 for(const a of p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(RIDGE_PREFIX)))out.push({area:'support',title:'Ridge beam'+(sized.get(a.id)?' · '+sizeText(sized.get(a.id)):''),value:ft(a.end-a.start)+' between the gable walls · '+(a.columns.length>2?a.columns.length+' posts, '+(a.columns.length-2)+' along the way':'posts at both ends'),note:'The roof panels span from the eave walls to the ridge, so the ridge needs a beam to rest on (Sterling measures span between supports). Its size, and whether it needs posts along the way, needs design.',objectId:a.id});
 out.push(...wingDecisions(p));
 const hf=result.built?.quantities?.timber?.hipFraming,many=(n,w)=>n+' '+w+(n===1?'':'s');
 // A house with wings frames its hip roofs along the roof's own lines (hip-framing.mjs compoundRoofFraming); a house whose
 // wings have no hip roof has beams under its valleys only (a cross-gable).
 if(hf?.compound&&hf.items.length&&!hf.wings.length){const vs=hf.items.filter(x=>x.role==='valley'),posts=hf.items.filter(x=>x.role==='post'),tops=[...new Set(vs.map(x=>valleyTops[x.restsTop]).filter(Boolean))];
  out.push({area:'roof',title:'Valley framing',value:[many(hf.valleyCount,'valley beam'),posts.length&&many(posts.length,'post')].filter(Boolean).join(' · '),
   note:'Where the wings’ roofs meet, their panels end in valleys, so a beam runs under each valley from the outside wall up to '+(tops.join(' or ')||'where they meet')+'. '+
    'They are '+inch(hf.hipSection.widthIn)+' × '+inch(hf.hipSection.depthIn)+' placeholders: size needs design. An engineer sizes them and designs where they meet the ridge beam and the walls.'+(hf.needsDesign.length?' '+hf.needsDesign.join(' '):'')});}
 else if(hf?.compound&&hf.items.length){const rs=hf.items.filter(x=>x.role==='ridge'),sized=rs.filter(x=>x.sizeStatus==='preliminary');
  out.push({area:'roof',title:'Hip roof framing',value:[hf.hipCount&&many(hf.hipCount,'hip beam'),hf.valleyCount&&many(hf.valleyCount,'valley beam'),hf.ridgeCount&&many(hf.ridgeCount,'ridge beam'),many(hf.postCount,'post')].filter(Boolean).join(' · '),
   note:'The roof follows the house’s wings, so its panels end at hips, valleys and ridges: a beam runs under each of them over the house, from the outside walls up to where they meet, with a post where they meet inside the house. '+
    (sized.length?(sized.length===rs.length?'The ridges are':'Ridges that nothing else lands on are')+' sized for the roof they carry (preliminary). ':'')+
    'Hips and valleys are '+inch(hf.hipSection.widthIn)+' × '+inch(hf.hipSection.depthIn)+' placeholders, and the posts where lines meet are placeholders too: sizes need design. An engineer sizes them and designs where they meet, at the walls, and what carries the posts.'+(hf.needsDesign.length?' '+hf.needsDesign.join(' '):'')});}
 else if(s.roof==='hip'){const h=hf;
  // The hip framing is modelled (hip-framing.mjs): the ridge is sized like a gable ridge, hips carry a stated placeholder.
  if(!h?.items?.length)out.push({area:'roof',title:'Hip roof framing',value:'Not placed for this shape',note:'The roof panels rest on beams along the hips and the ridge; none could be placed for this outline, so their layout, size and supports need design.'});
  else{const r=h.items.find(x=>x.role==='ridge'),peaks=h.items.filter(x=>x.role==='post'&&x.at==='peak'),hs=h.hipSection;
   out.push({area:'roof',title:'Hip roof framing',value:h.hipCount+' hip beam'+(h.hipCount===1?'':'s')+(r?' + ridge beam':'')+' · '+h.postCount+' post'+(h.postCount===1?'':'s'),
    note:'Each roof face’s panels span from its eave wall up to a hip or the ridge, so beams run under every hip, from the corner of the outside walls to the peak'+(r?', and along the ridge between the peaks':'')+', with a post where they meet. '+
     (r?'Ridge '+ft(r.lengthIn)+' · '+sizeText(r)+(r.sizeStatus==='preliminary'?', sized for the roof it carries (preliminary). ':', over the deepest allowed size. '):'')+
     'Hips '+ft(h.hipLengthIn/Math.max(1,h.hipCount))+' each along the slope · '+inch(hs.widthIn)+' × '+inch(hs.depthIn)+' placeholder: size needs design. '+
     (peaks.length?postText(peaks.map(x=>({widthIn:x.widthIn,depthIn:x.depthIn})))+' where the hips meet the ridge'+(peaks.some(x=>x.standsIn&&x.standsIn!=='wall')?' (standing in '+[...new Set(peaks.map(x=>x.standsIn==='wall'?'a wall':x.standsIn).filter(Boolean))].join(', ')+')':'')+'. ':'')+
     'An engineer sizes the hips and designs the hip, ridge and corner connections and the posts’ bearing.'+(h.needsDesign.length?' '+h.needsDesign.join(' '):'')});}}
 const porch=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(PORCH_PREFIX));
 for(const end of ['front','back']){const list=porch.filter(a=>a.id.startsWith(PORCH_PREFIX+end+'-'));if(list.length)out.push({area:'support',title:'Porch posts and beams',value:list.length+' beam'+(list.length===1?'':'s')+' · '+list.reduce((n,a)=>n+a.columns.length,0)+' posts · '+end+' porch',note:'The porch roof reaches further than a panel may overhang from the house wall (about 3 ft, Sterling Design Manual p.35), so it rests on beams with posts at the porch edge.',objectId:list[0].id});}
 // Beams under an overhang (withSetbackSupports, withOverhangPosts), floor by floor, with what sized them.
 const overhang=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(OVERHANG_PREFIX));
 for(const level of [...new Set(overhang.map(a=>Number(/-f(\d+)-/.exec(a.id)?.[1])))].filter(Boolean).sort((a,b)=>a-b)){
  const list=overhang.filter(a=>a.id.startsWith(OVERHANG_PREFIX+'f'+level+'-')),beams=list.filter(a=>!/-down-\d+$/.test(a.id)),ties=list.filter(a=>/-down-\d+$/.test(a.id)),reports=beams.map(a=>sized.get(a.id)).filter(Boolean);
  const count=re=>beams.reduce((n,a)=>n+a.columns.filter(c=>re.test(c.id)).length,0),along=count(/-span-\d+$/),under=count(/-carry-\d+$/),posts=list.reduce((n,a)=>n+a.columns.length,0);
  const deepest=reports.reduce((m,x)=>!m||x.depthIn>m.depthIn?x:m,null),heaviest=Math.max(0,...reports.map(x=>x.totalPlf)),over=reports.filter(x=>!x.ok).length;
  out.push({area:'support',title:'Overhang beams and posts'+(deepest?' · up to '+sizeText(deepest):''),value:'Floor '+level+' overhang · '+many(beams.length,'beam')+' · '+many(posts,'post'),
   note:'A floor can’t hang out past the walls below on its own under the published rules, so a beam runs under each open edge of the overhang. Each carries the overhanging floor and the outside wall standing on it, with what that wall holds up (up to '+Math.round(heaviest)+' lb per ft). '+
    (along?many(along,'post')+(along===1?' stands':' stand')+' along the way where no beam the headroom allows'+(deepest?' (up to '+inch(deepest.maxDepthIn)+' deep)':'')+' can span; ':'No beam needs a post along the way; ')+'there is a post at each outer corner'+(under?', and under each post standing on the wall above':'')+'. '+
    (ties.length?'Nothing is under the overhang down to the ground, so its posts carry on down, with a tie beam at each floor. ':'')+
    (over?'Even the deepest allowed beam is over its limit on '+many(over,'beam')+'; it needs design. ':'Sized for bending, shear and deflection; ')+'preliminary, not an engineered design.',objectId:beams[0]?.id});
 }
 const headers=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(STAIR_PREFIX));
 if(headers.length)out.push({area:'support',title:'Stair opening headers',value:headers.length+' header beam'+(headers.length===1?'':'s')+' · '+headers.reduce((n,a)=>n+a.columns.length,0)+' posts',note:'The stairwell cuts the floor panels that span across it; header beams along its edges carry the cut ends.',objectId:headers[0].id});
 for(const a of p.shell.supportLayout.assemblies.filter(a=>isAutoSupport(a)&&!fixedSupport(a))){const x=sized.get(a.id);
  if(a.kind!=='beam_columns'||!x){out.push({area:'support',title:'Load-bearing CLT wall',value:'Under '+(a.supportedFloor==='roof'?'the roof':'floor '+a.supportedFloor),note:'Added so the panels above stay within published spans.',objectId:a.id});continue;}
  out.push({area:'support',title:'Beam · '+sizeText(x),value:'Under '+(a.supportedFloor==='roof'?'the roof':'floor '+a.supportedFloor)+' · longest span '+ft(x.spanIn)+(a.columns.length?' · '+postText(x.posts):' · rests on walls, no posts'),
   note:'Carries '+ft(x.tributaryIn)+' of '+(a.supportedFloor==='roof'?'roof':'floor')+' ('+Math.round(x.totalPlf)+' lb per ft'+(x.posts.length?', up to '+Math.round(Math.max(...x.posts.map(q=>q.loadLb))/100)/10+'k lb on a post':'')+'). '+(x.ok?'Sized for bending, shear and deflection; preliminary, not an engineered design.':'Even the deepest allowed beam ('+inch(x.maxDepthIn)+') is over its limit here; a post or wall is needed.'),objectId:a.id});}
 const studs=p.architecture.floors.reduce((n,f)=>n+f.walls.filter(w=>w.source!=='exterior'&&w.construction==='framed').length,0);
 if(studs)out.push({area:'walls',title:'Room walls',value:'Stud partitions',note:'They don’t carry the structure, so ordinary framing is enough.'});
 return out;
}
