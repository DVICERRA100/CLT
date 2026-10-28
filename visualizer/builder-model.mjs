// Canonical architectural intent. Inches, occupied floor numbers, no capacity claims.
import {defaults,cloneState,validate as validateShell,loadState} from './model.mjs';
import {enclosureEdges,effectiveEnclosure,footprintAreaIn2,polygonRectangles,rectangleDifference,rectangleBoundaries,shellAtLevel} from './footprint.mjs';
import {validateIntent,validateDesignMetadata} from './project-state.mjs';
import {createSupportGeometry,isPorchSupport} from './support-geometry.mjs';
import {stairProblem,autoPlaceStair,STAIR_RULES,STAIR_SHAPES} from './builder-stairs.mjs';
import {createSupportContext} from './support-context.mjs';
import {styleFits,OPENING_STYLES,DEFAULT_STYLE} from './opening-styles.mjs';
import {validateLook} from './builder-look.mjs';
import {migrateWallBeams} from './builder-wall-beams.mjs';

const EPS=1e-7,FORMAT='sterling-house-builder-v3';
// How a wall is built: studs or CLT. A beam is never a wall construction; it is a beam assembly in the support layout.
// Older documents could store a beam as a wall ('beam_posts', 'beam_clt', 'mixed'); they are read with LEGACY_TYPES and
// converted as they load (builder-wall-beams.mjs).
const TYPES=['framed','clt'],LEGACY_TYPES=[...TYPES,'beam_posts','beam_clt','mixed'];
// What a room is for. Living spaces are kept free of posts by the automatic construction.
export const ROOM_USES=['living','kitchen','dining','bedroom','bath','office','garage','closet','laundry','other'];
export const OPEN_ROOM_USES=['living','kitchen','dining','garage'];
const THICKNESS={TL300S:4.125,TL500S:6.875,TL700S:9.625};
// The owner's choice for a post where roof lines meet (hip-framing.mjs): stand it on a room wall, or move it a short way
// along the ridge. project.roofPosts is absent unless the owner chose; entries are sorted by post id.
export const ROOF_POST_ID=/^hip-framing-post(?:-\d+)?$/,ROOF_POST_SHIFT_MIN_IN=6,ROOF_POST_SHIFT_MAX_IN=36;
function validateRoofPosts(list){
  dense(list,'Roof posts');if(!list.length||list.length>64)throw Error('Roof posts: list 1–64 choices, or leave them out');
  list.forEach((x,i)=>{fields(x,['id'],'Roof post',['wallId','shiftIn']);if(typeof x.id!=='string'||!ROOF_POST_ID.test(x.id))throw Error('Roof post: choose a post where roof lines meet');
    if(i&&!(list[i-1].id<x.id))throw Error('Roof posts: one choice per post, in order');
    if(x.wallId===undefined&&x.shiftIn===undefined)throw Error('Roof post: choose a wall or a place along the ridge');
    if(x.wallId!==undefined)text(x.wallId,'Roof post wall');
    if(x.shiftIn!==undefined){finite(x.shiftIn,'Roof post move');if(x.shiftIn<ROOF_POST_SHIFT_MIN_IN||x.shiftIn>ROOF_POST_SHIFT_MAX_IN)throw Error(`Roof post move: ${ROOF_POST_SHIFT_MIN_IN}–${ROOF_POST_SHIFT_MAX_IN} inches along the ridge`);}});
}
const copy=value=>structuredClone(value);
const near=(a,b)=>Math.abs(a-b)<EPS;
const same=(a,b)=>near(a[0],b[0])&&near(a[1],b[1]);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const finite=(n,label)=>{if(typeof n!=='number'||!Number.isFinite(n))throw Error(`${label}: enter a finite number of inches`);};
const nonnegative=(n,label)=>{finite(n,label);if(n<0)throw Error(`${label}: use zero or a positive value`);};
function fields(v,required,label,optional=[]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k))||required.some(k=>!Object.hasOwn(v,k)))throw Error(`${label}: unsupported or missing fields`);}
function dense(v,label){if(!Array.isArray(v)||Object.keys(v).length!==v.length)throw Error(`${label}: provide a dense array`);}
function point(p,label='Point'){dense(p,label);if(p.length!==2)throw Error(`${label}: use exactly x and y inches`);p.forEach(v=>finite(v,label));return p;}
function text(v,label){if(typeof v!=='string'||!v.trim()||v.length>160||/[\u0000-\u001f\u007f]/.test(v))throw Error(`${label}: use 1–160 printable characters`);}
function boolean(v,label){if(typeof v!=='boolean')throw Error(`${label}: use true or false`);}
function axis(a,b){return near(a[1],b[1])?0:near(a[0],b[0])?1:-1;}
function length(a,b){return Math.hypot(b[0]-a[0],b[1]-a[1]);}
function line(a,b,label='Wall'){point(a,label);point(b,label);if(length(a,b)<EPS)throw Error(`${label}: endpoints must differ`);if(axis(a,b)<0)throw Error(`${label}: diagonal boundaries are not supported; draw an exact horizontal or vertical boundary`);}
function signedArea(poly){return poly.reduce((s,p,i)=>{const q=poly[(i+1)%poly.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2;}
export function polygonAreaFt2(poly){return Math.abs(signedArea(poly))/144;}
function onSegment(p,a,b){return Math.abs((p[0]-a[0])*(b[1]-a[1])-(p[1]-a[1])*(b[0]-a[0]))<EPS*Math.max(1,length(a,b))&&p.every((v,i)=>v>=Math.min(a[i],b[i])-EPS&&v<=Math.max(a[i],b[i])+EPS);}
function intersections(a,b,c,d){
  const q=axis(a,b),r=axis(c,d);
  if(q===r){if(!near(a[1-q],c[1-q]))return [];return [a,b,c,d].filter(p=>onSegment(p,a,b)&&onSegment(p,c,d));}
  const p=[];p[q]=c[q];p[r]=a[r];return onSegment(p,a,b)&&onSegment(p,c,d)?[p]:[];
}
function polygon(poly,label){
  dense(poly,label);if(poly.length<4||poly.length>512)throw Error(`${label}: use 4–512 vertices`);
  poly.forEach((p,i)=>line(p,poly[(i+1)%poly.length],label));
  for(let i=0;i<poly.length;i++)for(let j=i+1;j<poly.length;j++){
    if(j===i+1||i===0&&j===poly.length-1)continue;
    if(intersections(poly[i],poly[(i+1)%poly.length],poly[j],poly[(j+1)%poly.length]).length)throw Error(`${label}: boundary intersects or touches itself`);
  }
  if(signedArea(poly)<=EPS)throw Error(`${label}: use a counterclockwise boundary enclosing positive area`);
  for(let i=0;i<poly.length;i++){const a=poly[(i+poly.length-1)%poly.length],b=poly[i],c=poly[(i+1)%poly.length];if(axis(a,b)===axis(b,c)&&(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0)throw Error(`${label}: boundary doubles back`);}
}
function rect(a,b){point(a);point(b);const x0=Math.min(a[0],b[0]),x1=Math.max(a[0],b[0]),y0=Math.min(a[1],b[1]),y1=Math.max(a[1],b[1]);if(x1-x0<EPS||y1-y0<EPS)throw Error('Draw an enclosed rectangle with positive width and depth');return [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];}
const pkey=p=>p.map(v=>Math.round(v/EPS)).join(',');
const gkey=(a,b)=>[pkey(a),pkey(b)].sort().join('|');
const interval=(a,b)=>{const q=axis(a,b);return [Math.min(a[q],b[q]),Math.max(a[q],b[q])];};
const parameter=(p,a,b)=>{const q=axis(a,b);return (p[q]-a[q])/(b[q]-a[q]);};
const at=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
function covers(w,a,b){return onSegment(a,w.a,w.b)&&onSegment(b,w.a,w.b);}
function overlap(a,b){if(axis(a.a,a.b)!==axis(b.a,b.b)||!near(a.a[1-axis(a.a,a.b)],b.a[1-axis(b.a,b.b)]))return 0;const x=interval(a.a,a.b),y=interval(b.a,b.b);return Math.max(0,Math.min(x[1],y[1])-Math.max(x[0],y[0]));}
function nextId(project,kind){return `${kind}-${project.architecture.nextId++}`;}
// How a wall looks, chosen by the owner: painted drywall or exposed wood (CLT). Inside walls default to painted;
// the inside face of an outside wall defaults to wood. Construction stays automatic: a wood wall is always CLT.
export const WALL_FINISHES=['painted','wood'];
export const wallFinish=w=>w.finish??(w.source==='exterior'?'wood':'painted');
/** How a wall that carries load is built, from its look (user direction, 2026-10-05): wood is CLT, painted is studs. */
export function bearingConstruction(w){return w.finish==='wood'?'clt':'framed';}
function wallDefaults(source='room'){return {construction:source==='exterior'?'clt':'framed',bearing:source==='exterior'?'candidate':'nonbearing',locked:false,roomIds:[],source,exteriorId:null,segments:[]};}
function orderedLike(a,b,w){return parameter(a,w.a,w.b)<=parameter(b,w.a,w.b)?[a,b]:[b,a];}

// Planarize all boundaries together. Existing breakpoints keep explicit split identities.
// Walls are what the person draws; rooms are the spaces they enclose (detectRooms). Every interior wall persists
// as drawn, split where walls meet, and learns which rooms it bounds.
function topology(project,floor,{oldWalls=floor.walls,exteriorSeeds=null,dropRoom=null,claim=null}={}){
  const previousRooms=floor.rooms.filter(r=>r.id!==dropRoom),cuts=[];
  // Automatic open cuts (around a free-standing box of walls) are re-derived every time.
  const autoPrior=oldWalls.filter(w=>w.open==='auto');oldWalls=oldWalls.filter(w=>w.open!=='auto');
  for(let pass=0;pass<6;pass++){
    planarize(project,floor,oldWalls,exteriorSeeds,cuts,autoPrior);
    const found=detectRooms(project,floor,previousRooms,{final:pass===5,claim});
    if(found.cuts.length){cuts.push(...found.cuts);continue;}
    floor.rooms=found.rooms;break;
  }
  for(const w of floor.walls){
    w.roomIds=floor.rooms.filter(r=>r.polygon.some((a,i)=>covers({a,b:r.polygon[(i+1)%r.polygon.length]},w.a,w.b))).map(r=>r.id).sort();
    if(w.roomIds.length>2)throw Error('A boundary cannot belong to more than two rooms');
    if(w.source!=='exterior')w.source=w.roomIds.length?'room':'drawn';
  }
}
function planarize(project,floor,oldWalls,exteriorSeeds,cuts,autoPrior=[]){
  const seeds=[];
  if(exteriorSeeds)seeds.push(...exteriorSeeds);
  else for(const e of enclosureEdges(shellAtLevel(project.shell,floor.level)))seeds.push({a:e.start,b:e.end,source:'exterior',exteriorId:e.id,roomIds:[]});
  seeds.push(...oldWalls.filter(w=>w.source!=='exterior').map(w=>({...copy(w),source:'drawn',roomIds:[]})));
  seeds.push(...cuts.map(c=>({...wallDefaults('drawn'),a:c.a,b:c.b,open:'auto',roomIds:[]})));
  const raw=[];
  for(const seed of seeds){
    const cuts=[seed.a,seed.b];
    for(const other of seeds)cuts.push(...intersections(seed.a,seed.b,other.a,other.b));
    for(const prior of oldWalls)for(const p of [prior.a,prior.b])if(onSegment(p,seed.a,seed.b))cuts.push(p);
    const pts=[...new Map(cuts.map(p=>[pkey(p),p])).values()].sort((a,b)=>parameter(a,seed.a,seed.b)-parameter(b,seed.a,seed.b));
    for(let i=1;i<pts.length;i++)if(length(pts[i-1],pts[i])>EPS)raw.push({...seed,a:pts[i-1],b:pts[i]});
  }
  const groups=new Map();for(const item of raw){const key=gkey(item.a,item.b);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
  const used=new Set(),walls=[];
  for(const entries of groups.values()){
    const source=entries.some(e=>e.source==='exterior')?'exterior':'drawn';
    const seed=entries.find(e=>e.source===source),roomIds=[];
    // An automatic cut that is still needed keeps its identity.
    const matching=[...oldWalls,...(seed.open==='auto'?autoPrior:[])].filter(w=>covers(w,seed.a,seed.b));
    matching.sort((a,b)=>Number(b.id===seed.id)-Number(a.id===seed.id)||Number(b.source===source)-Number(a.source===source)||Number(gkey(b.a,b.b)===gkey(seed.a,seed.b))-Number(gkey(a.a,a.b)===gkey(seed.a,seed.b)));
    const prior=matching[0]??(seed.id?seed:null),[a,b]=prior?orderedLike(seed.a,seed.b,prior):[seed.a,seed.b];
    const id=prior&&!used.has(prior.id)?prior.id:nextId(project,'wall');used.add(id);
    const w={...wallDefaults(source),...(prior?copy(prior):{}),id,a:[...a],b:[...b],source,exteriorId:source==='exterior'?seed.exteriorId:null,roomIds};
    // Open only where every boundary drawn on this line is open; a real wall drawn over an open one makes it real.
    delete w.open;if(source!=='exterior'&&entries.every(e=>e.open))w.open=entries.some(e=>e.open===true)?true:'auto';
    if(prior){w.segments=[];if(id!==prior.id)w.lineage={parentId:prior.id,t0:Math.min(parameter(a,prior.a,prior.b),parameter(b,prior.a,prior.b)),t1:Math.max(parameter(a,prior.a,prior.b),parameter(b,prior.a,prior.b))};}
    walls.push(w);
  }
  floor.walls=walls;
}
/**
 * The rooms of a floor: every space closed in by walls and the outside, found on the grid of wall and outline
 * coordinates. A space keeps the identity, name and type of the earlier room it overlaps most (largest overlap
 * first), so splitting a room leaves its name on the bigger part and merging keeps the bigger room. New spaces get
 * a plain name. A space with a free-standing box of walls inside it is cut in two, as a room cannot have a hole.
 */
const MIN_ROOM_WIDTH_IN=24,ROOM_SNAP_IN=12;
function detectRooms(project,floor,previous,{final=false,claim=null}={}){
  const outline=effectiveEnclosure(shellAtLevel(project.shell,floor.level)),inside=polygonRectangles(outline),walls=floor.walls;
  const grid=values=>[...new Set(values)].sort((a,b)=>a-b).filter((v,i,a)=>!i||v-a[i-1]>EPS);
  const xs=grid([...outline.map(p=>p[0]),...walls.flatMap(w=>[w.a[0],w.b[0]])]),ys=grid([...outline.map(p=>p[1]),...walls.flatMap(w=>[w.a[1],w.b[1]])]);
  const vertical=walls.filter(w=>near(w.a[0],w.b[0])),horizontal=walls.filter(w=>near(w.a[1],w.b[1]));
  const blockedX=(x,y0,y1)=>vertical.some(w=>near(w.a[0],x)&&Math.min(w.a[1],w.b[1])<=y0+EPS&&Math.max(w.a[1],w.b[1])>=y1-EPS);
  const blockedY=(y,x0,x1)=>horizontal.some(w=>near(w.a[1],y)&&Math.min(w.a[0],w.b[0])<=x0+EPS&&Math.max(w.a[0],w.b[0])>=x1-EPS);
  const cells=new Set();
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++){const cx=(xs[i]+xs[i+1])/2,cy=(ys[j]+ys[j+1])/2;if(inside.some(r=>cx>r.x0&&cx<r.x1&&cy>r.y0&&cy<r.y1))cells.add(i+','+j);}
  const neighbours=(i,j)=>[[i-1,j,!blockedX(xs[i],ys[j],ys[j+1])],[i+1,j,!blockedX(xs[i+1],ys[j],ys[j+1])],[i,j-1,!blockedY(ys[j],xs[i],xs[i+1])],[i,j+1,!blockedY(ys[j+1],xs[i],xs[i+1])]];
  const components=(set,open=true)=>{const seen=new Set(),out=[];for(const start of set){if(seen.has(start))continue;const comp=[],stack=[start];seen.add(start);
    while(stack.length){const key=stack.pop();comp.push(key);const [i,j]=key.split(',').map(Number);for(const [a,b,ok] of neighbours(i,j)){const k=a+','+b;if((ok||!open)&&set.has(k)&&!seen.has(k)){seen.add(k);stack.push(k);}}}
    out.push(comp);}return out;};
  const rectOf=key=>{const [i,j]=key.split(',').map(Number);return {x0:xs[i],x1:xs[i+1],y0:ys[j],y1:ys[j+1]};};
  const outlines=comp=>{
    let loops=null;try{loops=rectangleBoundaries(comp.map(rectOf));}catch{}
    if(loops?.length===1)return [loops[0]];
    // A hole or a pinch: cut the space along a grid line through it and outline each part.
    const r=comp.map(rectOf),x0=Math.min(...r.map(c=>c.x0)),x1=Math.max(...r.map(c=>c.x1)),y0=Math.min(...r.map(c=>c.y0)),y1=Math.max(...r.map(c=>c.y1));
    // Cut along one edge of the hole (or through the middle of a pinch), choosing the most even split.
    const hole=loops?.[1],area=k=>{const c=rectOf(k);return (c.x1-c.x0)*(c.y1-c.y0);};
    const options=hole?[...new Set(hole.map(p=>p[0]))].map(v=>({useX:true,cut:v})).concat([...new Set(hole.map(p=>p[1]))].map(v=>({useX:false,cut:v})))
      :[{useX:true,cut:xs.find(v=>v>(x0+x1)/2-EPS&&v<x1-EPS)},{useX:false,cut:ys.find(v=>v>(y0+y1)/2-EPS&&v<y1-EPS)}];
    const scored=options.filter(o=>o.cut!==undefined&&(o.useX?o.cut>x0+EPS&&o.cut<x1-EPS:o.cut>y0+EPS&&o.cut<y1-EPS)).map(o=>{const left=comp.filter(k=>{const c=rectOf(k);return o.useX?c.x1<=o.cut+EPS:c.y1<=o.cut+EPS;}).reduce((n,k)=>n+area(k),0),all=comp.reduce((n,k)=>n+area(k),0);return {...o,score:Math.min(left,all-left)};}).sort((a,b)=>b.score-a.score);
    if(!scored.length)return [];const {useX,cut}=scored[0];
    // The cut becomes an automatic open boundary along the cell edges it crosses.
    const runs=[];for(const k of comp){const c=rectOf(k);if(useX?Math.abs(c.x1-cut)<EPS:Math.abs(c.y1-cut)<EPS){const [i,j]=k.split(',').map(Number),other=useX?(i+1)+','+j:i+','+(j+1);if(comp.includes(other))runs.push(useX?[c.y0,c.y1]:[c.x0,c.x1]);}}
    runs.sort((m,n)=>m[0]-n[0]);const merged=[];for(const r of runs){const last=merged.at(-1);if(last&&r[0]<=last[1]+EPS)last[1]=Math.max(last[1],r[1]);else merged.push([...r]);}
    const parts=[comp.filter(k=>{const c=rectOf(k);return useX?c.x1<=cut+EPS:c.y1<=cut+EPS;}),comp.filter(k=>{const c=rectOf(k);return useX?c.x0>=cut-EPS:c.y0>=cut-EPS;})];
    if(final||!merged.length)return parts.flatMap(part=>components(new Set(part),false)).flatMap(outlines);
    for(const [lo,hi] of merged)cutsFound.push(useX?{a:[cut,lo],b:[cut,hi]}:{a:[lo,cut],b:[hi,cut]});
    return [];
  };
  const cutsFound=[];
  // A gap narrower than two feet between walls (a chase or a double wall) is not a room.
  const roomy=poly=>polygonRectangles(poly).some(r=>Math.min(r.x1-r.x0,r.y1-r.y0)>=MIN_ROOM_WIDTH_IN-EPS);
  const spaces=components(cells).flatMap(outlines).filter(poly=>polygonAreaFt2(poly)>EPS&&roomy(poly));
  if(cutsFound.length)return {rooms:previous,cuts:cutsFound};
  // Match spaces to earlier rooms by overlapping area.
  const rectsOf=poly=>polygonRectangles(poly),shared=(a,b)=>a.reduce((n,p)=>n+b.reduce((m,q)=>m+Math.max(0,Math.min(p.x1,q.x1)-Math.max(p.x0,q.x0))*Math.max(0,Math.min(p.y1,q.y1)-Math.max(p.y0,q.y0)),0),0);
  const spaceRects=spaces.map(rectsOf),oldRects=previous.map(r=>rectsOf(r.polygon)),pairs=[];
  // A room just drawn (`claim`) is new, unless it redraws a room that was already exactly there; the space it was
  // carved from keeps its identity.
  const area=rs=>rs.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0),within=rs=>claim&&shared(rs,claim)>=area(rs)*.99;
  spaces.forEach((_,i)=>previous.forEach((_,j)=>{if(within(spaceRects[i])&&!within(oldRects[j]))return;const a=shared(spaceRects[i],oldRects[j]);if(a>EPS)pairs.push({i,j,a});}));
  pairs.sort((p,q)=>q.a-p.a||p.j-q.j||p.i-q.i);
  const owner=new Map(),used=new Set();for(const {i,j} of pairs)if(!owner.has(i)&&!used.has(j)){owner.set(i,j);used.add(j);}
  const sameShape=(a,b)=>a.length===b.length&&a.every(p=>b.some(q=>near(p[0],q[0])&&near(p[1],q[1])));
  const names=new Set(previous.map(r=>r.name)),fresh=()=>{let n=1;while(names.has('Room '+n))n++;names.add('Room '+n);return 'Room '+n;};
  const kept=[],added=[];
  spaces.forEach((poly,i)=>{
    if(owner.has(i)){const old=previous[owner.get(i)];kept.push({index:owner.get(i),room:{...copy(old),polygon:sameShape(old.polygon,poly)?copy(old.polygon):poly}});}
    else added.push({id:nextId(project,'room'),name:fresh(),polygon:poly,minAreaFt2:0,locked:false});
  });
  return {rooms:[...kept.sort((a,b)=>a.index-b.index).map(k=>k.room),...added],cuts:[]};
}

export function getFloor(project,level){if(!Number.isInteger(level)||level<1)throw Error('Choose an occupied floor starting at 1');const floor=project.architecture?.floors?.find(f=>f.level===level);if(!floor)throw Error(`Floor ${level} does not exist`);return floor;}
// A numeric support owns the occupied story below its supported slab. Roof
// supports own the top occupied story, including a one-story house.
export function builderSupportLevel(project,assembly){const supported=assembly?.supportedFloor;if(supported!=='roof'&&(!Number.isInteger(supported)||supported<2||supported>project.shell.storyHeights.length))throw Error('Support must target an existing upper floor or roof');
  // Porch posts stand on the ground and rise to the roof, so they belong to the first floor's plan.
  const level=supported==='roof'?(isPorchSupport(assembly,project.shell)?1:project.shell.storyHeights.length):supported-1;getFloor(project,level);return level;}
export function getFloorSupports(project,level){getFloor(project,level);return project.shell.supportLayout.assemblies.filter(a=>builderSupportLevel(project,a)===level);}
export function createBuilderProject(shell=defaults){
  validateShell(shell);const project={version:3,shell:cloneState(shell),architecture:{version:1,nextId:1,floors:[]},requirements:{minAreaFt2:0,lockFootprint:false}};
  for(let level=1;level<=shell.storyHeights.length;level++){const floor={id:`floor-${level}`,level,rooms:[],walls:[],columns:[],zones:[]};project.architecture.floors.push(floor);topology(project,floor);}
  return validateBuilderProject(project);
}

function positiveOverlap(a,b){return Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>EPS&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>EPS;}
function wallStrips(project,w,{headroom=null,level=1}={}){
  if(w.open)return [];// An open edge has no wall in it.
  // Beam constructions are only ever read from an older document (legacy validation), before they are converted.
  const parts=w.construction==='mixed'?w.segments:[{t0:0,t1:1,construction:w.construction}];
  return parts.flatMap(s=>{
    const a=at(w.a,w.b,s.t0),b=at(w.a,w.b,s.t1),q=axis(a,b),width=s.construction==='framed'?3.5:s.construction==='clt'?THICKNESS[project.shell.wallPly]:6;
    const strip=(from,to,w)=>({x0:Math.min(from[0],to[0])-(q===1?w/2:0),x1:Math.max(from[0],to[0])+(q===1?w/2:0),y0:Math.min(from[1],to[1])-(q===0?w/2:0),y1:Math.max(from[1],to[1])+(q===0?w/2:0)});
    if(!s.construction.startsWith('beam_'))return [strip(a,b,width)];
    // A beam can cross an explicit keep-open headroom envelope; its supports cannot.
    // Unknown headroom remains conservative, with no invented clearance requirement.
    if(headroom===null||headroom>project.shell.storyHeights[level-1]-12+EPS)return [strip(a,b,width)];
    if(s.construction==='beam_posts')return [a,b].map(p=>({x0:p[0]-3,x1:p[0]+3,y0:p[1]-3,y1:p[1]+3}));
    const t=Math.min(24,length(a,b)/4)/length(a,b);return [strip(a,at(a,b,t),THICKNESS[project.shell.wallPly]),strip(at(a,b,1-t),b,THICKNESS[project.shell.wallPly])];
  });
}
const columnRect=c=>({x0:c.point[0]-c.width/2,x1:c.point[0]+c.width/2,y0:c.point[1]-c.depth/2,y1:c.point[1]+c.depth/2});
function checkContained(rects,enclosure,label){if(rectangleDifference(rects,enclosure).length)throw Error(`${label} falls outside the occupied enclosure; move or explicitly remove it before changing the shell`);}
function lineContained(w,poly){const coords=[w.a,w.b,...poly.flatMap((p,i)=>intersections(w.a,w.b,p,poly[(i+1)%poly.length]))].sort((a,b)=>parameter(a,w.a,w.b)-parameter(b,w.a,w.b));return coords.every(p=>inside(p,poly))&&coords.slice(1).every((p,i)=>inside(at(coords[i],p,.5),poly));}
function inside(p,poly){let result=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i];if(onSegment(p,a,b))return true;if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])result=!result;}return result;}
// A wall's construction segments are always empty; only an older document's 'mixed' wall (read with legacy rules) had them.
function checkMixed(w,legacy){dense(w.segments,'Wall segments');if(w.construction!=='mixed'){if(w.segments.length)throw Error('Only mixed walls may have construction segments');return;}if(!legacy)throw Error('Wall construction, bearing or source is unsupported');if(!w.segments.length)throw Error('A mixed wall needs segments covering its complete length');let cursor=0;for(const s of w.segments){fields(s,['t0','t1','construction'],'Mixed wall interval');finite(s.t0,'Segment start');finite(s.t1,'Segment end');if(!near(s.t0,cursor)||s.t1-s.t0<EPS||s.t0<0||s.t1>1||!LEGACY_TYPES.slice(0,4).includes(s.construction))throw Error('Mixed wall intervals must cover 0–1 consecutively without gaps or overlaps');cursor=s.t1;}if(!near(cursor,1))throw Error('Mixed wall intervals must cover the whole boundary');}

export const OPENING_KINDS=['door','double_door','garage_door','window'];
// A garage door is a ground-floor opening in an outside wall: 9′ × 7′ by default, up to 16′ wide.
export const openingDefaults={door:{width:36,height:80,sill:0},double_door:{width:60,height:80,sill:0},garage_door:{width:108,height:84,sill:0},window:{width:36,height:48,sill:36}};
export const GARAGE_DOOR_MAX_WIDTH_IN=192;
const garageRule='A garage door goes in an outside wall on the ground floor';
const wallAxisOf=w=>Math.abs(w.a[1]-w.b[1])<EPS?'x':'y';
/** The wall an opening sits in: same direction, on its line, and wide enough around the centre. */
export function openingWall(floor,o){
  return floor.walls.find(w=>{if(w.open||wallAxisOf(w)!==o.axis)return false;const along=o.axis==='x'?0:1,across=1-along,lo=Math.min(w.a[along],w.b[along]),hi=Math.max(w.a[along],w.b[along]);
    return Math.abs(w.a[across]-o.center[across])<1e-3&&o.center[along]-o.width/2>=lo-1e-3&&o.center[along]+o.width/2<=hi+1e-3;});
}
/** Keep every opening on a wall after any edit: re-snap to the nearest parallel wall, slide or narrow to fit, or drop it if no wall remains. */
export function attachOpenings(project,{reach=60}={}){
  for(const [index,floor] of project.architecture.floors.entries()){
    const kept=[];
    for(const o of floor.openings??[]){
      const along=o.axis==='x'?0:1,across=1-along;let best=null;
      for(const w of floor.walls){if(w.open||wallAxisOf(w)!==o.axis||o.kind==='garage_door'&&(index!==0||w.source!=='exterior'))continue;const lo=Math.min(w.a[along],w.b[along]),hi=Math.max(w.a[along],w.b[along]);if(o.center[along]<lo-EPS||o.center[along]>hi+EPS)continue;const d=Math.abs(w.a[across]-o.center[across]);if(d<=reach&&(!best||d<best.d))best={w,d,lo,hi};}
      if(!best)continue;
      const width=Math.min(o.width,best.hi-best.lo-2),c=[...o.center];c[across]=best.w.a[across];c[along]=Math.min(best.hi-width/2-1,Math.max(best.lo+width/2+1,o.center[along]));
      const story=project.shell.storyHeights[index]??108,height=Math.min(o.height,story-1),sill=Math.min(o.sill,story-height);
      if(width>=12)kept.push({...o,center:c,width,height,sill});
    }
    if(floor.openings||kept.length)floor.openings=kept;
  }
  return project;
}
export const CONSTRUCTION_LOCKS=['floorAxis','floorPly','roofPly','wallPly','ridge'];
export function validateBuilderProject(project,{legacy=false}={}){
  fields(project,['version','shell','architecture','requirements'],'Builder project',['legacyMetadata','migrationNotes','construction','look','roofPosts']);if(project.version!==3)throw Error('Unsupported builder project version');validateShell(project.shell);
  // The owner's exterior look (builder-look.mjs): display only, so it never enters builderSignature or the solver.
  if(project.look!==undefined)validateLook(project.look);
  if(project.roofPosts!==undefined)validateRoofPosts(project.roofPosts);
  // Optional builder overrides: a locked choice is kept instead of being chosen automatically.
  if(project.construction!==undefined){fields(project.construction,['locks'],'Construction');fields(project.construction.locks,[],'Construction locks',CONSTRUCTION_LOCKS);for(const key of Object.keys(project.construction.locks))boolean(project.construction.locks[key],'Construction lock '+key);}
  if(project.legacyMetadata){fields(project.legacyMetadata,[],'Legacy metadata',['intent','design']);if(project.legacyMetadata.intent)validateIntent(project.legacyMetadata.intent);if(project.legacyMetadata.design)validateDesignMetadata(project.legacyMetadata.design);}
  if(project.migrationNotes!==undefined){dense(project.migrationNotes,'Migration notes');if(project.migrationNotes.some(s=>typeof s!=='string'||s.length>4000))throw Error('Migration notes must be bounded text');}
  fields(project.architecture,['version','nextId','floors'],'Architecture');if(project.architecture.version!==1||!Number.isSafeInteger(project.architecture.nextId)||project.architecture.nextId<1)throw Error('Architecture needs version 1 and a positive next identity');
  fields(project.requirements,['minAreaFt2','lockFootprint'],'Requirements',['lockLength','lockWidth','minLegacyFootprintAreaFt2']);nonnegative(project.requirements.minAreaFt2,'Minimum footprint area');boolean(project.requirements.lockFootprint,'Footprint lock');
  for(const key of ['lockLength','lockWidth'])if(project.requirements[key]!==undefined)boolean(project.requirements[key],key);
  if(project.requirements.minLegacyFootprintAreaFt2!==undefined){nonnegative(project.requirements.minLegacyFootprintAreaFt2,'Legacy footprint minimum');if(footprintAreaIn2(project.shell)/144+EPS<project.requirements.minLegacyFootprintAreaFt2)throw Error('This footprint violates the retained legacy minimum area; change the requirement explicitly before shrinking it');}
  const poly=effectiveEnclosure(project.shell),enclosure=polygonRectangles(poly);if(polygonAreaFt2(poly)+EPS<project.requirements.minAreaFt2)throw Error(`Occupied footprint is ${polygonAreaFt2(poly).toFixed(2)} ft², below the ${project.requirements.minAreaFt2} ft² minimum`);
  dense(project.architecture.floors,'Floors');if(project.architecture.floors.length!==project.shell.storyHeights.length)throw Error('Architecture must have one distinct floor for every occupied story');
  const ids=new Set();let maxId=0;const identity=(id,label)=>{text(id,label);if(ids.has(id))throw Error(`${label}: duplicate identity ${id}`);ids.add(id);const match=/^(?:wall|room|column|zone|opening|stair)-(\d+)$/.exec(id);if(match)maxId=Math.max(maxId,Number(match[1]));};
  for(const [index,floor] of project.architecture.floors.entries()){const floorShell=shellAtLevel(project.shell,floor.level),floorPoly=floorShell===project.shell?poly:effectiveEnclosure(floorShell),floorEnclosure=floorShell===project.shell?enclosure:polygonRectangles(floorPoly);
    fields(floor,['id','level','rooms','walls','columns','zones'],'Floor',['openings','stairs']);if(floor.level!==index+1||floor.id!==`floor-${floor.level}`)throw Error('Floors must be ordered and use stable floor-N identities');identity(floor.id,'Floor');for(const k of ['rooms','walls','columns','zones'])dense(floor[k],`Floor ${floor.level} ${k}`);
    const roomRects=new Map();
    for(const r of floor.rooms){fields(r,['id','name','polygon','minAreaFt2','locked'],'Room',['use']);if(r.use!==undefined&&!ROOM_USES.includes(r.use))throw Error('Room '+r.name+': choose a room type from the list');identity(r.id,'Room');text(r.name,'Room name');polygon(r.polygon,`Room ${r.name}`);nonnegative(r.minAreaFt2,'Room minimum area');boolean(r.locked,'Room lock');if(polygonAreaFt2(r.polygon)+EPS<r.minAreaFt2)throw Error(`Room ${r.name} would fall below its ${r.minAreaFt2} ft² minimum`);const rects=polygonRectangles(r.polygon);checkContained(rects,floorEnclosure,`Room ${r.name}`);for(const [id,prior] of roomRects)if(rects.some(a=>prior.some(b=>positiveOverlap(a,b))))throw Error(`Room ${r.name} overlaps room ${id}; rooms may share a boundary, not floor area`);roomRects.set(r.id,rects);}
    for(const w of floor.walls){fields(w,['id','a','b','construction','bearing','locked','roomIds','source','exteriorId','segments'],'Wall',['lineage','open','finish','support']);if(w.support!==undefined&&(w.support!==true||w.source==='exterior'))throw Error('Wall '+w.id+': only an inside wall can be set to hold up the floor above');if(w.finish!==undefined&&!WALL_FINISHES.includes(w.finish))throw Error('Wall '+w.id+': choose a painted or wood finish');if(w.open!==undefined&&(w.open!==true&&w.open!=='auto'||w.source==='exterior'))throw Error('Only inside boundaries can be open');identity(w.id,'Wall');line(w.a,w.b,'Wall');if(!(legacy?LEGACY_TYPES:TYPES).includes(w.construction)||!['nonbearing','candidate'].includes(w.bearing)||!['exterior','room','drawn'].includes(w.source))throw Error('Wall construction, bearing or source is unsupported');boolean(w.locked,'Wall lock');dense(w.roomIds,'Wall room identities');if(new Set(w.roomIds).size!==w.roomIds.length||w.roomIds.length>2||w.roomIds.some(id=>!roomRects.has(id)))throw Error('Wall room membership is invalid');checkMixed(w,legacy);if(w.lineage){fields(w.lineage,['parentId','t0','t1'],'Wall lineage');text(w.lineage.parentId,'Parent wall identity');nonnegative(w.lineage.t0,'Lineage start');finite(w.lineage.t1,'Lineage end');if(w.lineage.t1>w.lineage.t0+1||w.lineage.t1<=w.lineage.t0||w.lineage.t1>1)throw Error('Invalid split lineage interval');}if(w.source==='exterior'){const e=enclosureEdges(floorShell).find(e=>e.id===w.exteriorId);if(!e||!covers({a:e.start,b:e.end},w.a,w.b))throw Error('Exterior boundary is out of sync with the shell');}else if(w.exteriorId!==null)throw Error('Only exterior boundaries may reference a shell edge');if(w.source==='room'&&!w.roomIds.length)throw Error('A room boundary must retain its room membership');if(!lineContained(w,floorPoly))throw Error(`Wall ${w.id} falls outside the occupied enclosure`);}
    // Validate actual boundary coverage, membership, and duplicate purchases without repairing imports.
    for(let i=0;i<floor.walls.length;i++)for(let j=i+1;j<floor.walls.length;j++)if(overlap(floor.walls[i],floor.walls[j])>EPS)throw Error('Coincident wall boundaries must be shared once');
    const checkCoverage=(a,b,predicate,label)=>{const matches=floor.walls.filter(w=>predicate(w)&&covers({a,b},w.a,w.b));if(Math.abs(matches.reduce((n,w)=>n+length(w.a,w.b),0)-length(a,b))>EPS)throw Error(`${label}: boundary wall coverage is incomplete`);};
    for(const r of floor.rooms)r.polygon.forEach((a,i)=>checkCoverage(a,r.polygon[(i+1)%r.polygon.length],w=>w.roomIds.includes(r.id),`Room ${r.name}`));
    for(const w of floor.walls){const actual=floor.rooms.filter(r=>r.polygon.some((a,i)=>covers({a,b:r.polygon[(i+1)%r.polygon.length]},w.a,w.b))).map(r=>r.id).sort();if(!equal(actual,[...w.roomIds].sort()))throw Error(`Wall ${w.id}: room membership does not match geometry`);}
    for(const e of enclosureEdges(floorShell))checkCoverage(e.start,e.end,w=>w.source==='exterior'&&w.exteriorId===e.id,'Exterior shell');
    for(const c of floor.columns){fields(c,['id','point','width','depth','locked'],'Column');identity(c.id,'Column');point(c.point,'Column');for(const k of ['width','depth']){finite(c[k],`Column ${k}`);if(c[k]<=0||c[k]>120)throw Error(`Column ${k}: use a positive section up to 120 inches`);}boolean(c.locked,'Column lock');checkContained([columnRect(c)],floorEnclosure,`Column ${c.id}`);}
    for(const z of floor.zones){fields(z,['id','name','polygon','minHeadroomIn','locked'],'Keep-open zone');identity(z.id,'Zone');text(z.name,'Zone name');polygon(z.polygon,`Keep-open zone ${z.name}`);boolean(z.locked,'Zone lock');if(z.minHeadroomIn!==null){nonnegative(z.minHeadroomIn,'Zone headroom');if(z.minHeadroomIn>project.shell.storyHeights[floor.level-1])throw Error(`Keep-open zone ${z.name} needs more headroom than this story provides`);}const rects=polygonRectangles(z.polygon);checkContained(rects,floorEnclosure,`Keep-open zone ${z.name}`);for(const w of floor.walls)if(wallStrips(project,w,{headroom:z.minHeadroomIn,level:floor.level}).some(a=>rects.some(b=>positiveOverlap(a,b))))throw Error(`Wall ${w.id} conflicts with keep-open zone ${z.name}; move the boundary or zone`);for(const c of floor.columns)if(rects.some(r=>positiveOverlap(r,columnRect(c))))throw Error(`Column ${c.id} conflicts with keep-open zone ${z.name}`);}
  }
  // A stair starts on its floor, climbs to the next, stays inside the house and clear of walls on both floors.
  for(const floor of project.architecture.floors)for(const st of floor.stairs??[]){
    fields(st,['id','point','axis','dir','width'],'Stair',['shape','landingAt']);identity(st.id,'Stair');point(st.point,'Stair');
    if(!['x','y'].includes(st.axis)||![1,-1].includes(st.dir))throw Error('Stair '+st.id+': choose a direction');finite(st.width,'Stair width');
    if(st.shape!==undefined&&!STAIR_SHAPES.includes(st.shape))throw Error('Stair '+st.id+': choose a stair shape');
    if(st.landingAt!==undefined&&!Number.isInteger(st.landingAt))throw Error('Stair '+st.id+': the landing is a step number');
    const problem=stairProblem(project,floor.level,st);if(problem)throw Error(problem);
  }
  // Doors and windows sit on a wall of their floor and fit inside it.
  for(const [index,floor] of project.architecture.floors.entries())for(const o of floor.openings??[]){
    fields(o,['id','kind','center','axis','width','height','sill','hinge','swing'],'Opening',['style']);identity(o.id,'Opening');if(o.style!==undefined&&!styleFits(o.kind,o.style))throw Error('Opening '+o.id+': choose a style that fits a '+o.kind.replace('_',' '));
    if(!OPENING_KINDS.includes(o.kind))throw Error('Opening '+o.id+': choose a door, double door, garage door or window');point(o.center,'Opening');
    if(!['x','y'].includes(o.axis)||!['left','right'].includes(o.hinge)||!['in','out'].includes(o.swing))throw Error('Opening '+o.id+': unsupported orientation');
    for(const k of ['width','height','sill'])nonnegative(o[k],'Opening '+k);if(o.width<12||o.height<12)throw Error('Opening '+o.id+' is too small');
    if(o.sill+o.height>project.shell.storyHeights[index]+EPS)throw Error('Opening '+o.id+' is taller than the floor');
    if(!openingWall(floor,o))throw Error('Opening '+o.id+' must sit inside a wall');
    if(o.kind==='garage_door'&&(index!==0||openingWall(floor,o).source!=='exterior'))throw Error(garageRule);
    if(o.kind==='garage_door'&&o.width>GARAGE_DOOR_MAX_WIDTH_IN+EPS)throw Error('A garage door can be up to 16′ wide');
  }
  // Retained legacy supports and keep-open zones are part of the same house.
  // Check both directions rather than treating migration geometry as invisible.
  const hasZones=project.architecture.floors.some(f=>f.zones.length);
  if(hasZones&&project.shell.supportLayout.assemblies.length){
    const context=createSupportContext(project.shell),legacy=createSupportGeometry(project.shell,context),bodies=[...legacy.wallDomains,...legacy.members];
    for(const f of project.architecture.floors)for(const z of f.zones)for(const r of polygonRectangles(z.polygon))for(const b of bodies.filter(b=>b.storyIndex===f.level-1)){
      if(!positiveOverlap(r,b.bounds))continue;
      // An open area keeps posts and walls out; a beam may pass overhead unless a minimum headroom says otherwise.
      if(b.kind==='beam'&&z.minHeadroomIn===null)continue;
      if(b.kind==='beam'&&z.minHeadroomIn!==null){const intersection={x0:Math.max(r.x0,b.bounds.x0),x1:Math.min(r.x1,b.bounds.x1),y0:Math.max(r.y0,b.bounds.y0),y1:Math.min(r.y1,b.bounds.y1)};let clearance=b.bounds.z0-context.stories[f.level-1].baseZ;if(b.targetKind==='roof')clearance=Math.min(...[[intersection.x0,intersection.y0],[intersection.x1,intersection.y0],[intersection.x1,intersection.y1],[intersection.x0,intersection.y1]].map(([x,y])=>Math.min(...context.roofPlanes.map(p=>(p.constant-p.normal[0]*x-p.normal[1]*y)/p.normal[2]))))-b.sectionDepthIn-context.stories[f.level-1].baseZ;if(clearance+EPS>=z.minHeadroomIn)continue;}
      throw Error(`Keep-open zone ${z.name} conflicts with retained legacy ${b.kind} ${b.id}`);
    }
  }
  for(const z of project.shell.supportLayout.keepOpenZones){const f=getFloor(project,z.story),r={x0:z.x,x1:z.x+z.width,y0:z.y,y1:z.y+z.depth};for(const w of f.walls)if(wallStrips(project,w,{headroom:z.minHeadroomIn,level:f.level}).some(a=>positiveOverlap(a,r)))throw Error(`Wall ${w.id} conflicts with retained legacy keep-open zone ${z.id}`);for(const c of f.columns)if(positiveOverlap(columnRect(c),r))throw Error(`Column ${c.id} conflicts with retained legacy keep-open zone ${z.id}`);}
  if(project.architecture.nextId<=maxId)throw Error('Architecture next identity must exceed every allocated object identity');return project;
}

function inserted(poly,points){return poly.flatMap((a,i)=>{const b=poly[(i+1)%poly.length],extras=points.filter(p=>!same(p,a)&&!same(p,b)&&onSegment(p,a,b));return [a,...extras.sort((p,q)=>parameter(p,a,b)-parameter(q,a,b))].map(p=>[...p]);});}
function clean(poly){const result=poly.filter((p,i)=>!i||!same(p,poly[i-1]));if(result.length>1&&same(result[0],result.at(-1)))result.pop();return result;}
function moveBoundary(poly,wall,delta){
  const p=inserted(poly,[wall.a,wall.b]),i=p.findIndex((a,j)=>gkey(a,p[(j+1)%p.length])===gkey(wall.a,wall.b));if(i<0)return poly;
  const n=p.length,start=p[i],end=p[(i+1)%n],previous=p[(i+n-1)%n],next=p[(i+2)%n],q=axis(start,end),movedA=start.map((v,k)=>v+delta[k]),movedB=end.map((v,k)=>v+delta[k]);
  const replacement=[...(axis(previous,start)===q?[start]:[]),movedA,movedB,...(axis(end,next)===q?[end]:[])];
  const rotated=[...p.slice(i),...p.slice(0,i)];return clean([...replacement,...rotated.slice(2)]);
}
function assertUnlocked(w,label){if(w.locked)throw Error(`${label} is locked; unlock it before editing`);}
function find(floor,kind,id){const obj=floor[kind].find(o=>o.id===id);if(!obj)throw Error(`Selected ${kind.slice(0,-1)} no longer exists`);return obj;}
// A lock keeps an object's size and place; its name and room type can always change.
function patchObject(obj,patch,allowed,label){fields(patch,[],`${label} patch`,allowed);if(obj.locked&&Object.keys(patch).some(k=>!['name','use','locked'].includes(k)))throw Error(`${label} is locked; unlock it before editing`);Object.assign(obj,copy(patch));}
function selectedSupport(project,level,id){const assembly=getFloorSupports(project,level).find(a=>a.id===id);if(!assembly)throw Error(`Selected support does not belong to occupied Floor ${level} or no longer exists`);return assembly;}
function patchSupport(assembly,patch){
  fields(patch,[],'Support patch',['axis','position','start','end',...(assembly.kind==='bearing_wall'?['layup']:['beam','columns','fit','connector'])]);
  if(Object.hasOwn(patch,'beam')){fields(patch.beam,[],'Support beam section patch',['material','width','depth']);Object.assign(assembly.beam,copy(patch.beam));}
  if(Object.hasOwn(patch,'columns')){dense(patch.columns,'Support columns');if(!equal(patch.columns.map(c=>c?.id).sort(),assembly.columns.map(c=>c.id).sort()))throw Error('Support edits must retain every existing column identity; remove the assembly explicitly to delete its members');assembly.columns=copy(patch.columns);}
  for(const key of ['axis','position','start','end','layup','fit','connector'])if(Object.hasOwn(patch,key))assembly[key]=copy(patch[key]);
}
function checkSupportKeepOpen(project,id){const geometry=createSupportGeometry(project.shell),conflict=geometry.conflicts.find(c=>c.assemblyId===id);if(conflict)throw Error(`Support conflicts with retained keep-open zone: ${conflict.message}`);}
function changedLocks(before,after,command){
  for(const f of before.architecture.floors){const other=after.architecture.floors.find(x=>x.id===f.id);for(const kind of ['rooms','walls','columns','zones'])for(const obj of f[kind])if(obj.locked){const next=other?.[kind].find(o=>o.id===obj.id);const directUnlock=command.id===obj.id&&command.patch?.locked===false&&Object.keys(command.patch).length===1;if(!directUnlock&&!equal(obj,next))throw Error(`${kind.slice(0,-1)} ${obj.name??obj.id} is locked; this edit would change its geometry or membership`);}}
  for(const f of before.architecture.floors)for(const r of f.rooms.filter(r=>r.locked)){
    const other=after.architecture.floors.find(x=>x.id===f.id);
    for(const w of f.walls.filter(w=>w.roomIds.includes(r.id))){const next=other?.walls.find(x=>x.id===w.id);const physical=x=>x&&{a:x.a,b:x.b,construction:x.construction,bearing:x.bearing,segments:x.segments};if(!equal(physical(w),physical(next)))throw Error(`Room ${r.name} is locked; unlock it before changing its boundary construction or geometry`);}
  }
}
function syncShell(project,shell,{followEdges=true}={}){
  validateShell(shell);if(project.requirements.lockFootprint&&!equal(effectiveEnclosure(project.shell),effectiveEnclosure(shell)))throw Error('The footprint is locked; unlock it before changing the enclosure');
  for(const [key,dimension] of [['lockLength','length'],['lockWidth','width']])if(project.requirements[key]&&!near(project.shell[dimension],shell[dimension]))throw Error(`The ${dimension} is locked by the retained requirement; unlock it before changing the shell`);
  const oldShell=project.shell;project.shell=cloneState(shell);
  // Each floor's own outline: an end set back from a higher floor up stays put below it.
  const edgesAt=(sh,level)=>enclosureEdges(shellAtLevel(sh,level));
  // An unchanged outline (a support, panel, roof or height change) keeps each floor's walls and rooms exactly as they are
  // when they still agree with each other: working the room outlines out again could pick different open edges for the
  // same walls, which would read as the app changing the person's plan. A caller that moved walls gets the full rebuild.
  const sameOutline=(oldEdges,newEdges)=>oldEdges.length===newEdges.length&&newEdges.every((e,i)=>e.id===oldEdges[i].id&&equal(e.start,oldEdges[i].start)&&equal(e.end,oldEdges[i].end));
  const settled=floor=>floor.walls.every(w=>equal(w.roomIds,floor.rooms.filter(r=>r.polygon.some((a,i)=>covers({a,b:r.polygon[(i+1)%r.polygon.length]},w.a,w.b))).map(r=>r.id).sort()));
  for(const floor of project.architecture.floors){const oldEdges=edgesAt(oldShell,floor.level),newEdges=edgesAt(shell,floor.level);if(sameOutline(oldEdges,newEdges)&&floor.level<=shell.storyHeights.length&&settled(floor))continue;if(floor.level>shell.storyHeights.length){if(floor.columns.length||floor.zones.length||floor.walls.some(w=>w.source!=='exterior'&&w.open!=='auto'||w.source==='exterior'&&(w.locked||w.construction!=='clt'||w.bearing!=='candidate')))throw Error(`Floor ${floor.level} contains architecture; explicitly remove it before deleting this story`);continue;}
    const oldWalls=copy(floor.walls),mapped=[];
    for(const e of newEdges){const priorEdge=oldEdges.find(x=>x.id===e.id),priors=priorEdge?oldWalls.filter(w=>w.source==='exterior'&&w.exteriorId===e.id):[];
      // An edge that did not move keeps its wall ends exactly (re-interpolating adds floating-point noise).
      const same=priorEdge&&equal(priorEdge.start,e.start)&&equal(priorEdge.end,e.end);
      for(const w of priors){const a=same?[...w.a]:at(e.start,e.end,parameter(w.a,priorEdge.start,priorEdge.end)),b=same?[...w.b]:at(e.start,e.end,parameter(w.b,priorEdge.start,priorEdge.end));mapped.push({...w,a,b,roomIds:[]});}
      if(!priors.length)mapped.push({...wallDefaults('exterior'),a:e.start,b:e.end,exteriorId:e.id});
    }
    // Keep rooms attached when a straight shell edge shifts perpendicularly. Complex
    // outline substitutions preserve room polygons and fail containment if necessary.
    if(followEdges)for(const e of newEdges){const prior=oldEdges.find(x=>x.id===e.id);if(!prior||axis(e.start,e.end)!==axis(prior.start,prior.end))continue;const q=axis(e.start,e.end),delta=[0,0];delta[1-q]=e.start[1-q]-prior.start[1-q];if(Math.abs(delta[1-q])<EPS)continue;for(const w of oldWalls.filter(w=>w.source==='exterior'&&w.exteriorId===e.id))for(const r of floor.rooms)r.polygon=moveBoundary(r.polygon,w,delta);for(const w of oldWalls)if(w.source!=='exterior')for(const end of ['a','b'])if(onSegment(w[end],prior.start,prior.end))w[end]=w[end].map((v,i)=>v+delta[i]);}
    const candidates=[...oldWalls.filter(w=>w.source!=='exterior'),...mapped.filter(w=>w.id)];topology(project,floor,{oldWalls:candidates,exteriorSeeds:mapped});
  }
  project.architecture.floors=project.architecture.floors.filter(f=>f.level<=shell.storyHeights.length);
  // The top floor has nothing above it to climb to.
  const top=project.architecture.floors.at(-1);if(top?.stairs?.length)delete top.stairs;
  while(project.architecture.floors.length<shell.storyHeights.length){const level=project.architecture.floors.length+1,floor={id:`floor-${level}`,level,rooms:[],walls:[],columns:[],zones:[]};project.architecture.floors.push(floor);topology(project,floor);}
}

const rectArea=r=>(r.x1-r.x0)*(r.y1-r.y0);
// The part of an orthogonal polygon inside `inside` rectangles: its largest connected piece, or null.
function clipPolygon(poly,inside){
  const rects=polygonRectangles(poly),xs=rects.flatMap(r=>[r.x0,r.x1]),ys=rects.flatMap(r=>[r.y0,r.y1]);
  const box={x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)},outside=rectangleDifference([box],inside);
  if(!outside.length)return {polygon:poly,clipped:false};
  const kept=rectangleDifference(rects,outside);
  if(!kept.length)return {polygon:null,clipped:true};
  const total=rects.reduce((n,r)=>n+rectArea(r),0),left=kept.reduce((n,r)=>n+rectArea(r),0);
  if(Math.abs(total-left)<1e-6)return {polygon:poly,clipped:false};
  let loop;try{loop=rectangleBoundaries(kept)[0];}catch{const r=[...kept].sort((a,b)=>rectArea(b)-rectArea(a))[0];loop=[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];}
  return {polygon:loop,clipped:true};
}
// The longest piece of a straight wall that lies inside the rectangles, or null.
function clipSegment(a,b,inside){
  const q=Math.abs(a[1]-b[1])<EPS?0:1,c=a[1-q],lo=Math.min(a[q],b[q]),hi=Math.max(a[q],b[q]);
  const spans=inside.filter(r=>(q===0?r.y0<=c+EPS&&c<=r.y1+EPS:r.x0<=c+EPS&&c<=r.x1+EPS)).map(r=>q===0?[r.x0,r.x1]:[r.y0,r.y1]).sort((m,n)=>m[0]-n[0]),merged=[];
  for(const [s0,s1] of spans){const last=merged.at(-1);if(last&&s0<=last[1]+EPS)last[1]=Math.max(last[1],s1);else merged.push([s0,s1]);}
  let best=null;for(const [s0,s1] of merged){const x0=Math.max(lo,s0),x1=Math.min(hi,s1);if(x1-x0>EPS&&(!best||x1-x0>best[1]-best[0]))best=[x0,x1];}
  if(!best)return null;const p=v=>q===0?[v,c]:[c,v];return [p(best[0]),p(best[1])];
}
/**
 * Where the old outline now runs through the house (an L or step filled back in, a porch closed up), the space the house
 * gained would join every room that lay against that stretch into one. One room grows into the new space (a named room
 * before an unlabelled one, then the one with the longest edge along it); the others keep a plain wall there, so they
 * stay the rooms that were drawn.
 */
function keepOldOutline(next,floor,oldOutline,inside){
  const within=p=>inside.some(r=>p[0]>r.x0+EPS&&p[0]<r.x1-EPS&&p[1]>r.y0+EPS&&p[1]<r.y1-EPS),stretches=[];
  const mine=floor.rooms,named=new Set(mine.filter(r=>r.use||!/^Room \d+$/.test(r.name)).map(r=>r.id));
  for(let i=0;i<oldOutline.length;i++){
    const a=oldOutline[i],b=oldOutline[(i+1)%oldOutline.length],q=Math.abs(a[1]-b[1])<1e-6?0:Math.abs(a[0]-b[0])<1e-6?1:-1;if(q<0)continue;
    const c=a[1-q],[lo,hi]=[Math.min(a[q],b[q]),Math.max(a[q],b[q])],pt=(u,v)=>q===0?[u,v]:[v,u];
    for(const r of mine)for(let k=0;k<r.polygon.length;k++){const m=r.polygon[k],n=r.polygon[(k+1)%r.polygon.length];
      if(Math.abs(m[1-q]-c)>1e-6||Math.abs(n[1-q]-c)>1e-6)continue;const s0=Math.max(lo,Math.min(m[q],n[q])),s1=Math.min(hi,Math.max(m[q],n[q]));if(s1-s0<12)continue;
      // Only the stretch that is now inside the house on both sides; a room wall already on the line is left alone (the
      // old outside walls are still listed here, and are rebuilt from the new outline afterwards).
      const cuts=[...new Set([s0,s1,...inside.flatMap(x=>q===0?[x.x0,x.x1]:[x.y0,x.y1]).filter(v=>v>s0&&v<s1)])].sort((x,y)=>x-y);
      for(let j=1;j<cuts.length;j++){const u0=cuts[j-1],u1=cuts[j],mid=(u0+u1)/2;
        if(u1-u0<12||!within(pt(mid,c-1))||!within(pt(mid,c+1)))continue;
        if(floor.walls.some(w=>w.source!=='exterior'&&!w.open&&Math.abs(w.a[1-q]-c)<1e-6&&Math.abs(w.b[1-q]-c)<1e-6&&Math.min(w.a[q],w.b[q])<=u0+1e-6&&Math.max(w.a[q],w.b[q])>=u1-1e-6))continue;
        stretches.push({room:r.id,a:pt(u0,c),b:pt(u1,c),length:u1-u0});}
    }
  }
  const total=new Map();for(const x of stretches)total.set(x.room,(total.get(x.room)??0)+x.length);
  const grows=[...total].sort((m,n)=>named.has(n[0])-named.has(m[0])||n[1]-m[1])[0]?.[0];
  for(const x of stretches)if(x.room!==grows)floor.walls.push({...wallDefaults('drawn'),id:nextId(next,'wall'),a:x.a,b:x.b});
}
/**
 * Change the shell and carry the house's interior into it in one step. `mapPoint` moves every
 * room, interior wall, open area, column and opening; anything that then falls outside the new
 * occupied outline is trimmed to it. Rooms marked "keep this size" are never trimmed. Returns the
 * new project and the names of rooms that were trimmed or no longer fit at all.
 */
export function reshapeBuilderProject(project,shell,{mapPoint=p=>p,mapPointAt=null}={}){
  validateBuilderProject(project);validateShell(shell);
  // Each floor may move its own way (a setback that starts higher up leaves the floors below it in place).
  const moveAt=level=>mapPointAt?mapPointAt(level):mapPoint;
  const next=copy(project),insideAt=level=>polygonRectangles(effectiveEnclosure(shellAtLevel(shell,level))),trimmed=[],removed=[];
  const oldOutlineAt=level=>effectiveEnclosure(shellAtLevel(project.shell,level)).map(p=>moveAt(level)(p));
  for(const f of next.architecture.floors){
    if(f.level>shell.storyHeights.length)continue;
    const inside=insideAt(f.level),move=moveAt(f.level);
    for(const r of f.rooms)r.polygon=r.polygon.map(move);
    for(const z of f.zones)z.polygon=z.polygon.map(move);
    for(const c of f.columns)c.point=move(c.point);
    for(const w of f.walls)if(w.source!=='exterior'){w.a=move(w.a);w.b=move(w.b);}
    for(const o of f.openings??[])o.center=move(o.center);
    for(const st of f.stairs??[])st.point=move(st.point);
    f.rooms=f.rooms.filter(r=>{const {polygon,clipped}=clipPolygon(r.polygon,inside);if(!clipped)return true;
      if(r.locked)throw Error(`${r.name} is set to keep its size and would not fit. Untick “Keep size” on it, or make the house larger.`);
      const mine=r.use||!/^Room \d+$/.test(r.name);if(!polygon||polygonAreaFt2(polygon)<16){if(mine)removed.push(r.name);return false;}r.polygon=polygon;r.minAreaFt2=0;if(mine)trimmed.push(r.name);return true;});
    f.zones=f.zones.filter(z=>{const {polygon,clipped}=clipPolygon(z.polygon,inside);if(!clipped)return true;if(!polygon||polygonAreaFt2(polygon)<16)return false;z.polygon=polygon;return true;});
    f.columns=f.columns.filter(c=>inside.some(r=>c.point[0]>r.x0+EPS&&c.point[0]<r.x1-EPS&&c.point[1]>r.y0+EPS&&c.point[1]<r.y1-EPS));
    // A wall the new outline cuts keeps what is left of it if that is a foot or more; one it doesn't touch stays as it
    // is, however short (a short stub can be what closes a room).
    f.walls=f.walls.flatMap(w=>{if(w.source==='exterior')return [w];const seg=clipSegment(w.a,w.b,inside);if(!seg)return [];
      const whole=Math.hypot(seg[1][0]-seg[0][0],seg[1][1]-seg[0][1])>=Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1])-1e-6;return whole?[w]:Math.hypot(seg[1][0]-seg[0][0],seg[1][1]-seg[0][1])>=12?[{...w,a:seg[0],b:seg[1]}]:[];});
    keepOldOutline(next,f,oldOutlineAt(f.level),inside);
    // Room walls are rebuilt from the room outlines; stale membership must not survive the move.
    for(const w of f.walls)if(w.source!=='exterior')w.roomIds=[];
  }
  // A door on a wall that moved (a new porch front, a trimmed corner) follows it to the nearest parallel wall.
  syncShell(next,shell,{followEdges:false});refitStairs(next);attachOpenings(next,{reach:Math.max(60,...['front','back'].map(e=>shell.recess[e]?.depth??0))+12});
  const out=validateBuilderProject(next);
  // Rooms come from walls, so a trimmed room can also vanish into its neighbour once its walls are clipped away. The
  // person's rooms (by their stable ids) that are gone count as removed, however it happened.
  for(const f of project.architecture.floors){const g=out.architecture.floors.find(x=>x.level===f.level);if(!g)continue;
    for(const r of f.rooms)if((r.use||!/^Room \d+$/.test(r.name))&&!g.rooms.some(x=>x.id===r.id)&&!removed.includes(r.name))removed.push(r.name);}
  // Doors and windows on a wall the new outline took away have nowhere to go; they are counted so the change can say so.
  const lostOpenings={door:0,window:0,garage_door:0};
  for(const f of project.architecture.floors){const g=out.architecture.floors.find(x=>x.level===f.level);for(const o of f.openings??[])if(!g||!(g.openings??[]).some(x=>x.id===o.id)){const k=o.kind==='window'?'window':o.kind==='garage_door'?'garage_door':'door';lostOpenings[k]++;}}
  return {project:out,trimmed:trimmed.filter(n=>!removed.includes(n)),removed,lostOpenings};
}

/**
 * Stairs follow the house: a stair that no longer fits after a size, shape or height change is moved to the
 * best place that does (the same stair, re-placed), and is dropped only if none exists.
 */
export function refitStairs(project){
  for(const floor of project.architecture.floors){
    if(!floor.stairs?.length)continue;
    for(const st of [...floor.stairs]){
      if(!stairProblem(project,floor.level,st))continue;
      floor.stairs=floor.stairs.filter(o=>o.id!==st.id);
      // The owner's shape and landing come along when they still fit somewhere; otherwise any shape that does.
      const keep={...(st.shape?{shape:st.shape}:{}),...(st.landingAt!==undefined?{landingAt:st.landingAt}:{})};
      const placed=floor.level<project.shell.storyHeights.length?autoPlaceStair(project,floor.level,{width:st.width,keep})??autoPlaceStair(project,floor.level,{width:st.width}):null;
      if(placed)floor.stairs.push({...placed,id:st.id});
    }
    if(!floor.stairs.length)delete floor.stairs;
  }
  return project;
}
// The nearest wall line within two feet of a point, and where an opening of this width centres on it.
// Placing a door, window or garage door: one rule for clicking, dragging and the live preview.
export const OPENING_REACH_IN=36,OPENING_CLEAR_IN=4;
const openingNames={door:'door',double_door:'double door',garage_door:'garage door',window:'window'};
/**
 * Where an opening would go for a pointer at p on a floor: the nearest wall within 3′ (an outside wall on the ground
 * floor for a garage door). Its centre follows the pointer to the inch, snaps to the middle of the wall within 6″, and
 * keeps 4″ clear of the wall's ends (past the wall it meets) and of every other opening on that wall, sliding to the
 * nearest free spot. The pointer's side of the wall picks which way a door swings, and the
 * hinge goes on the end nearer a corner. Returns {ok, wall, axis, center, width, hinge, swing, gaps:[before,after], reason},
 * or null with no wall in reach.
 */
export function placeOpening(project,level,kind,p,{width=null,ignoreId=null}={}){
  const floor=getFloor(project,level),t={TL300S:4.125,TL500S:6.875,TL700S:9.625}[project.shell.wallPly]??4.125;
  let best=null;
  for(const w of floor.walls){
    if(w.open||kind==='garage_door'&&(w.source!=='exterior'||level!==1))continue;
    const ax=wallAxisOf(w),along=ax==='x'?0:1,across=1-along,lo=Math.min(w.a[along],w.b[along]),hi=Math.max(w.a[along],w.b[along]);
    if(p[along]<lo-6||p[along]>hi+6)continue;const d=Math.abs(w.a[across]-p[across]);
    if(d<=OPENING_REACH_IN&&(!best||d<best.d))best={w,ax,along,across,lo,hi,d};
  }
  if(!best)return null;
  const {w,ax,along,across,lo,hi}=best,want=width??openingDefaults[kind].width,line=w.a[across];
  // Keep clear of the walls this one meets at its ends and along it, and of the other openings on it.
  const endClear=OPENING_CLEAR_IN+t,blocked=[];
  for(const o of floor.openings??[])if(o.id!==ignoreId&&o.axis===ax&&Math.abs(o.center[across]-line)<1e-3)blocked.push([o.center[along]-o.width/2-OPENING_CLEAR_IN,o.center[along]+o.width/2+OPENING_CLEAR_IN]);
  for(const x of floor.walls)if(x!==w&&!x.open&&wallAxisOf(x)!==ax)for(const e of [x.a,x.b])if(Math.abs(e[across]-line)<=t&&e[along]>lo+1e-3&&e[along]<hi-1e-3)blocked.push([e[along]-t/2-OPENING_CLEAR_IN,e[along]+t/2+OPENING_CLEAR_IN]);
  let free=[[lo+endClear+want/2,hi-endClear-want/2]];
  for(const [b0,b1] of blocked){const c0=b0-want/2,c1=b1+want/2;free=free.flatMap(([f0,f1])=>[[f0,Math.min(f1,c0)],[Math.max(f0,c1),f1]]).filter(([f0,f1])=>f1>=f0-1e-6);}
  const name=openingNames[kind]??'opening',side=Math.sign(p[across]-line)||1;
  const mid=[...floor.walls.flatMap(x=>[x.a,x.b])].reduce((m,q)=>[m[0]+q[0],m[1]+q[1]],[0,0]).map(v=>v/(floor.walls.length*2)),inward=Math.sign(mid[across]-line)||1;
  // A point right on the wall (a typed or scripted placement) says nothing about sides: it opens in, hinged left.
  const onLine=Math.abs(p[across]-line)<.5,swing=onLine?'in':w.source==='exterior'?(side===inward?'in':'out'):(side>0?'in':'out');
  const base={wall:w,axis:ax,width:want,swing,gaps:null};
  if(!free.length){const center=[0,0];center[across]=line;center[along]=Math.min(hi,Math.max(lo,p[along]));
    return {...base,ok:false,center,hinge:'left',reason:hi-lo-2*endClear<want?`This wall is too short for a ${dimensionWords(want)} ${name}`:`No room for a ${dimensionWords(want)} ${name} here`};}
  const target=Math.abs(p[along]-(lo+hi)/2)<=6?(lo+hi)/2:Math.round(p[along]);
  let at=null;for(const [f0,f1] of free){const c=Math.min(f1,Math.max(f0,target));if(at===null||Math.abs(c-target)<Math.abs(at-target))at=c;}
  at=Math.round(at*8)/8;const center=[0,0];center[across]=line;center[along]=at;
  // The hinge goes on the end nearer a corner, so the door opens back against the wall; the card flips it.
  const gaps=[at-want/2-lo,hi-(at+want/2)];
  return {...base,ok:true,center,hinge:onLine||gaps[0]<=gaps[1]?'left':'right',gaps,reason:''};
}
const dimensionWords=inches=>{const f=Math.floor(inches/12),i=Math.round(inches-f*12);return i?`${f}′ ${i}″`:`${f}′`;};
export function applyBuilderCommand(project,command){
  validateBuilderProject(project);if(!command||typeof command!=='object'||typeof command.type!=='string')throw Error('Provide a builder command');
  if(command.type==='batch'){fields(command,['type','commands'],'Batch command');dense(command.commands,'Batch commands');if(command.commands.length>100)throw Error('Use at most 100 commands in one edit');return command.commands.reduce((p,c)=>applyBuilderCommand(p,c),copy(project));}
  // A look is display only: it replaces the stored look and touches nothing else.
  if(command.type==='setLook'){fields(command,['type','look'],'Look command');const next=copy(project);next.look=validateLook(command.look);return validateBuilderProject(next);}
  const next=copy(project),c=command;let floor;
  if(!['setShell','setRequirements','setConstructionLocks'].includes(c.type))floor=getFloor(next,c.level);
  // A post where roof lines meet: the owner's choice replaces any earlier one for that post; null puts the post back.
  if(c.type==='setRoofPost'){fields(c,['type','level','id','choice'],'Roof post command');if(c.level!==next.architecture.floors.length)throw Error('Roof posts stand on the top floor');
    if(typeof c.id!=='string'||!ROOF_POST_ID.test(c.id))throw Error('Choose a post where roof lines meet');
    if(c.choice!==null){fields(c.choice,[],'Roof post choice',['wallId','shiftIn']);if(c.choice.wallId!==undefined){const w=floor.walls.find(w=>w.id===c.choice.wallId);if(!w||w.source==='exterior'||w.open)throw Error('Choose a room wall on this floor to hold up the roof');}}
    const list=(next.roofPosts??[]).filter(x=>x.id!==c.id);if(c.choice)list.push({id:c.id,...copy(c.choice)});list.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    if(list.length)next.roofPosts=list;else delete next.roofPosts;return validateBuilderProject(next);}
  switch(c.type){
    case 'addRoom':{fields(c,['type','level','a','b'],'Add room command',['name','use']);
      // A room is drawn as its walls; the space they close in takes the room's name and type.
      // Edges drawn close to an existing parallel wall join it rather than leaving a sliver.
      const snapTo=(v,q,lo,hi)=>{let best=null;for(const w of floor.walls){if(!near(w.a[q],w.b[q]))continue;const o=1-q,wlo=Math.min(w.a[o],w.b[o]),whi=Math.max(w.a[o],w.b[o]);if(whi<=lo+EPS||wlo>=hi-EPS)continue;const d=Math.abs(w.a[q]-v);if(d<=ROOM_SNAP_IN&&(!best||d<best.d))best={d,v:w.a[q]};}return best?best.v:v;};
      {const x0=Math.min(c.a[0],c.b[0]),x1=Math.max(c.a[0],c.b[0]),y0=Math.min(c.a[1],c.b[1]),y1=Math.max(c.a[1],c.b[1]);c.a=[snapTo(x0,0,y0,y1),snapTo(y0,1,x0,x1)];c.b=[snapTo(x1,0,y0,y1),snapTo(y1,1,x0,x1)];}
      const box=rect(c.a,c.b),boxRects=polygonRectangles(box);if(rectangleDifference(boxRects,polygonRectangles(effectiveEnclosure(shellAtLevel(next.shell,c.level)))).length)throw Error('Part of that room falls outside the house; draw it inside');
      for(let i=0;i<4;i++)floor.walls.push({...wallDefaults('drawn'),id:nextId(next,'wall'),a:[...box[i]],b:[...box[(i+1)%4]]});
      topology(next,floor,{claim:boxRects});
      const inBox=room=>polygonRectangles(room.polygon).reduce((n,q)=>n+boxRects.reduce((m,p)=>m+Math.max(0,Math.min(p.x1,q.x1)-Math.max(p.x0,q.x0))*Math.max(0,Math.min(p.y1,q.y1)-Math.max(p.y0,q.y0)),0),0);
      const space=[...floor.rooms].sort((a,b)=>inBox(b)-inBox(a))[0];
      if(space){if(c.name)space.name=c.name;if(c.use)space.use=c.use;}break;}
    case 'addWall':{fields(c,['type','level','a','b'],'Add wall command',['support']);line(c.a,c.b);{const q=axis(c.a,c.b),[lo,hi]=interval(c.a,c.b),spans=floor.walls.filter(w=>!w.open&&axis(w.a,w.b)===q&&near(w.a[1-q],c.a[1-q])).map(w=>interval(w.a,w.b)).sort((m,n)=>m[0]-n[0]);let reach=lo;for(const [a,b] of spans)if(a<=reach+EPS)reach=Math.max(reach,b);if(reach>=hi-EPS)throw Error('There is already a wall there');}floor.walls.push({...wallDefaults('drawn'),id:nextId(next,'wall'),a:[...c.a],b:[...c.b],...(c.support===true?{support:true,construction:'framed',bearing:'candidate'}:{})});topology(next,floor);break;}
    case 'addColumn':fields(c,['type','level','point'],'Add column command');point(c.point);floor.columns.push({id:nextId(next,'column'),point:[...c.point],width:6,depth:6,locked:false});break;
    case 'addZone':fields(c,['type','level','a','b'],'Add zone command',['name']);floor.zones.push({id:nextId(next,'zone'),name:c.name??`Open area ${floor.zones.length+1}`,polygon:rect(c.a,c.b),minHeadroomIn:null,locked:false});break;
    case 'setOpenBoundary':{fields(c,['type','level','id','open'],'Open boundary command');boolean(c.open,'Open');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');if(w.source==='exterior')throw Error('Outside walls cannot be opened');
      // An open boundary divides two rooms without a wall: nothing is built there, so doors and windows in it go.
      if(c.open){floor.openings=(floor.openings??[]).filter(o=>openingWall(floor,o)?.id!==w.id);Object.assign(w,{open:true,construction:'framed',bearing:'nonbearing',segments:[]});}else delete w.open;
      topology(next,floor);break;}
    case 'setWall':{fields(c,['type','level','id','patch'],'Set wall command');const w=find(floor,'walls',c.id);if(w.open)throw Error('This boundary is open; make it a wall first');let patch=c.patch;if(patch&&typeof patch==='object'&&Object.hasOwn(patch,'support')){const {support,...rest}=patch;if(support!==true&&support!==null)throw Error('Choose whether the wall holds up the floor above');if(w.source==='exterior')throw Error('Outside walls always hold up the house');
        // The owner's word that this wall carries the floor above: it is built load-bearing now, so it counts straight away.
        if(support){w.support=true;if(!w.locked)w.construction=bearingConstruction(w);w.bearing='candidate';w.segments=[];}else{delete w.support;if(!w.locked){w.construction=w.finish==='wood'?'clt':'framed';w.bearing='nonbearing';w.segments=[];}}
        patch=rest;}
      patchObject(w,patch,['construction','bearing','locked','segments','finish'],'Wall');
      // A wood wall is exposed CLT; a painted inside wall that carries nothing goes back to studs. The solver decides the rest.
      if(Object.hasOwn(c.patch,'finish')&&!Object.hasOwn(c.patch,'construction')&&w.source!=='exterior'&&!w.locked){w.construction=bearingConstruction(w);w.segments=[];}
      if(Object.hasOwn(c.patch,'construction'))w.segments=[];break;}
    case 'setRoom':case 'setZone':case 'setColumn':{fields(c,['type','level','id','patch'],'Set object command');const kind={setRoom:'rooms',setZone:'zones',setColumn:'columns'}[c.type],allowed={rooms:['name','minAreaFt2','locked','use'],zones:['name','minHeadroomIn','locked'],columns:['width','depth','locked']}[kind];patchObject(find(floor,kind,c.id),c.patch,allowed,kind.slice(0,-1));break;}
    case 'moveColumn':{fields(c,['type','level','id','point'],'Move column command');const col=find(floor,'columns',c.id);assertUnlocked(col,'Column');point(c.point);col.point=[...c.point];break;}
    case 'moveSupport':{fields(c,['type','level','id','delta'],'Move support command');point(c.delta,'Support movement');const a=selectedSupport(next,c.level,c.id),along=a.axis==='length'?0:1;a.position+=c.delta[1-along];a.start+=c.delta[along];a.end+=c.delta[along];if(a.kind==='beam_columns')for(const col of a.columns)col.at+=c.delta[along];checkSupportKeepOpen(next,a.id);break;}
    // A support the app placed becomes the owner's once they change it: it gets an id of their own, so the solver keeps
    // it and plans around it. Removing it hands the job back to the app.
    case 'keepSupport':{fields(c,['type','level','id','newId'],'Keep support command');const a=selectedSupport(next,c.level,c.id);if(!a.id.startsWith('auto-'))throw Error('This support is already yours');if(typeof c.newId!=='string'||!/^support-\d+$/.test(c.newId)||next.shell.supportLayout.assemblies.some(x=>x.id===c.newId))throw Error('Choose a new support id');a.id=c.newId;break;}
    // Posts under a beam, chosen by the owner: any number, at any place along the beam, with the beam size that goes with them.
    case 'setSupportPosts':{fields(c,['type','level','id','columns','beam'],'Support posts command');const a=selectedSupport(next,c.level,c.id);if(a.kind!=='beam_columns')throw Error('Only a beam has posts');if(a.id.startsWith('auto-'))throw Error('Keep this beam before changing its posts');dense(c.columns,'Support posts');
      fields(c.beam,['material','width','depth'],'Support beam');a.beam=copy(c.beam);a.columns=c.columns.map((p,i)=>{fields(p,['at','width','depth'],'Support post');return {id:`${a.id}-post-${i+1}`,at:p.at,material:a.beam.material,width:p.width,depth:p.depth};});break;}
    case 'setSupport':{fields(c,['type','level','id','patch'],'Set support command');const a=selectedSupport(next,c.level,c.id);patchSupport(a,c.patch);checkSupportKeepOpen(next,a.id);break;}
    case 'addSupport':{fields(c,['type','level','assembly'],'Add support command');const a=copy(c.assembly);
      if(!a||a.kind!=='beam_columns'||typeof a.id!=='string'||!/^support-\d+$/.test(a.id)||next.shell.supportLayout.assemblies.some(x=>x.id===a.id))throw Error('Choose a new beam');
      if(builderSupportLevel(next,a)!==c.level)throw Error('A beam drawn on floor '+c.level+' holds up the floor or roof just above it');
      next.shell.supportLayout.assemblies.push(a);checkSupportKeepOpen(next,a.id);break;}
    case 'removeSupport':{fields(c,['type','level','id'],'Remove support command');selectedSupport(next,c.level,c.id);next.shell.supportLayout.assemblies=next.shell.supportLayout.assemblies.filter(a=>a.id!==c.id);break;}
    case 'moveWall':{fields(c,['type','level','id','delta'],'Move wall command');point(c.delta,'Wall movement');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');if(w.source==='exterior')throw Error('Move an exterior boundary through the shell footprint controls');const old=copy(w),q=axis(w.a,w.b);if(w.roomIds.length&&Math.abs(c.delta[q])>EPS)throw Error('Move a room boundary perpendicular to itself; use its endpoint to change its length');for(const r of floor.rooms)r.polygon=moveBoundary(r.polygon,old,c.delta);w.a=w.a.map((v,i)=>v+c.delta[i]);w.b=w.b.map((v,i)=>v+c.delta[i]);
      // Walls meeting its ends at right angles stretch with it. Where the line it came from carries on (another wall
      // stays on the old line), a short connecting wall closes the step, so the rooms on both sides stay enclosed.
      const connectors=[];
      for(const end of [old.a,old.b])if(floor.walls.some(o=>o.id!==w.id&&axis(o.a,o.b)===q&&near(o.a[1-q],end[1-q])&&(same(o.a,end)||same(o.b,end))))connectors.push({a:[...end],b:end.map((v,i)=>v+c.delta[i])});
      for(const other of floor.walls)if(other.id!==w.id&&other.source!=='exterior'&&axis(other.a,other.b)!==q){for(const end of ['a','b'])if(same(other[end],old.a)&&!connectors.some(k=>same(k.a,old.a))||same(other[end],old.b)&&!connectors.some(k=>same(k.a,old.b))){const proposed=other[end].map((v,i)=>v+c.delta[i]);if(axis(proposed,other[end==='a'?'b':'a'])<0)throw Error('This move would make a connected wall diagonal; move or detach that wall first');other[end]=proposed;}}
      for(const k of connectors)if(length(k.a,k.b)>EPS)floor.walls.push({...wallDefaults('drawn'),id:nextId(next,'wall'),a:k.a,b:k.b});
      topology(next,floor);break;}
    case 'stretchWall':{fields(c,['type','level','id','end','point'],'Stretch wall command');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');if(w.source==='exterior')throw Error('Stretch an exterior boundary through the shell footprint controls');if(!['a','b'].includes(c.end))throw Error('Choose endpoint a or b');point(c.point);const old=copy(w),q=axis(w.a,w.b),end=w[c.end];if(!near(c.point[1-q],end[1-q]))throw Error('Stretch an endpoint along the existing horizontal or vertical boundary');const other=w[c.end==='a'?'b':'a'];if((end[q]-other[q])*(c.point[q]-other[q])<=EPS)throw Error('The stretched endpoint must stay beyond the opposite endpoint');const shift=c.point[q]-end[q];
      const adjacent=floor.walls.filter(x=>x.id!==w.id&&axis(x.a,x.b)!==q&&(same(x.a,end)||same(x.b,end)));if(adjacent.some(x=>x.source==='exterior'))throw Error('This endpoint is attached to the exterior; edit the shell boundary to change it');
      const movedNodes=adjacent.flatMap(adj=>[copy(adj.a),copy(adj.b)]);
      for(const adj of adjacent){assertUnlocked(adj,'Connected wall');const delta=[0,0];delta[q]=shift;for(const r of floor.rooms)r.polygon=moveBoundary(r.polygon,adj,delta);adj.a[q]+=shift;adj.b[q]+=shift;}
      for(const x of floor.walls)if(x.id!==w.id&&axis(x.a,x.b)===q)for(const e of ['a','b'])if(movedNodes.some(p=>same(p,x[e])))x[e][q]+=shift;
      // An explicit split point can slide along a straight room boundary without changing room area.
      for(const r of floor.rooms)r.polygon=r.polygon.map(p=>same(p,end)?[...c.point]:p);
      w[c.end]=[...c.point];for(const x of floor.walls)if(x.id!==w.id&&axis(x.a,x.b)===q)for(const e of ['a','b'])if(same(x[e],end))x[e]=[...c.point];
      topology(next,floor);break;}
    case 'splitWall':{fields(c,['type','level','id','t'],'Split wall command');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');finite(c.t,'Split fraction');if(c.t<=EPS||c.t>=1-EPS)throw Error('Split inside the wall using a fraction strictly between 0 and 1');const p=at(w.a,w.b,c.t),second={...copy(w),id:nextId(next,'wall'),a:p,lineage:{parentId:w.id,t0:c.t,t1:1}};w.b=[...p];floor.walls.push(second);break;}
    case 'remove':{fields(c,['type','level','id'],'Remove command');if((floor.openings??[]).some(o=>o.id===c.id)){floor.openings=floor.openings.filter(o=>o.id!==c.id);break;}if((floor.stairs??[]).some(o=>o.id===c.id)){floor.stairs=floor.stairs.filter(o=>o.id!==c.id);break;}const kind=['rooms','walls','columns','zones'].find(k=>floor[k].some(o=>o.id===c.id));if(!kind)throw Error('Selected object no longer exists');const obj=find(floor,kind,c.id);assertUnlocked(obj,kind.slice(0,-1));if(kind==='walls'&&obj.source==='exterior')throw Error('Outside walls change with the house shape and size');
      if(kind==='rooms'){
        // Removing a room opens it into the neighbour it shares the most wall with; a room with no inside walls is just cleared.
        const shared=new Map();for(const w of floor.walls)if(w.source!=='exterior'&&w.roomIds.includes(c.id)&&w.roomIds.length===2){const other=w.roomIds.find(id=>id!==c.id);shared.set(other,(shared.get(other)??0)+length(w.a,w.b));}
        const neighbour=[...shared].sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1))[0]?.[0];
        if(!neighbour){const names=new Set(floor.rooms.map(r=>r.name));let n=1;while(names.has('Room '+n))n++;obj.name='Room '+n;delete obj.use;break;}
        const own=new Set(floor.walls.filter(w=>w.roomIds.includes(c.id)).map(w=>w.id));
        floor.walls=floor.walls.filter(w=>!(w.source!=='exterior'&&w.roomIds.length===2&&w.roomIds.includes(c.id)&&w.roomIds.includes(neighbour)));
        topology(next,floor,{dropRoom:c.id});
        // Its walls that now stand loose inside a room go too.
        const loose=floor.walls.filter(w=>own.has(w.id)&&w.source!=='exterior'&&!w.roomIds.length);if(loose.length){floor.walls=floor.walls.filter(w=>!loose.includes(w));topology(next,floor);}break;
      }
      floor[kind]=floor[kind].filter(o=>o.id!==c.id);if(kind==='walls')topology(next,floor);break;}
    case 'setShell':fields(c,['type','shell'],'Shell command');syncShell(next,c.shell);refitStairs(next);break;
    case 'addStair':{fields(c,['type','level','point','axis','dir'],'Add stair command',['width','shape','landingAt']);point(c.point);
      (floor.stairs??=[]).push({id:nextId(next,'stair'),point:[...c.point],axis:c.axis,dir:c.dir,width:c.width??STAIR_RULES.widthIn,...(c.shape?{shape:c.shape}:{}),...(Number.isInteger(c.landingAt)?{landingAt:c.landingAt}:{})});break;}
    case 'setStair':{fields(c,['type','level','id','patch'],'Stair command');const st=(floor.stairs??[]).find(o=>o.id===c.id);if(!st)throw Error('Selected stair no longer exists');fields(c.patch,[],'Stair patch',['point','axis','dir','width','shape','landingAt']);
      // null clears a choice, so the stair goes back to the shape and landing its rise calls for.
      for(const [k,v] of Object.entries(copy(c.patch))){if(v===null)delete st[k];else st[k]=v;}break;}
    case 'addOpening':{fields(c,['type','level','kind','point'],'Add opening command',['hinge','swing','style']);if(c.style!==undefined&&!styleFits(c.kind,c.style))throw Error('Choose a style that fits a '+c.kind.replace('_',' '));if(!OPENING_KINDS.includes(c.kind))throw Error('Choose a door, double door, garage door or window');point(c.point);
      if(c.kind==='garage_door'&&c.level!==1)throw Error(garageRule);
      const d=openingDefaults[c.kind],at=placeOpening(next,c.level,c.kind,c.point);
      if(!at)throw Error(c.kind==='garage_door'?'Point at an outside wall on the ground floor to place a garage door':'Point at a wall to place it');if(!at.ok)throw Error(at.reason);
      (floor.openings??=[]).push({id:nextId(next,'opening'),kind:c.kind,center:at.center,axis:at.axis,width:at.width,height:d.height,sill:d.sill,hinge:c.hinge??at.hinge,swing:c.swing??at.swing,...(c.style&&c.style!==DEFAULT_STYLE[c.kind]?{style:c.style}:{})});break;}
    case 'moveOpening':{fields(c,['type','level','id','point'],'Move opening command');const o=(floor.openings??[]).find(o=>o.id===c.id);if(!o)throw Error('Selected object no longer exists');point(c.point);
      // Slides along its wall, or onto another wall it is dragged to, by the same rule as placing one; it keeps its swing.
      const at=placeOpening(next,c.level,o.kind,c.point,{width:o.width,ignoreId:o.id});
      if(!at)throw Error(o.kind==='garage_door'?'Drag it onto an outside wall':'Drag it onto a wall');if(!at.ok)throw Error(at.reason);
      if(at.wall.id!==openingWall(floor,o)?.id){o.swing=at.swing;o.hinge=at.hinge;}
      Object.assign(o,{center:at.center,axis:at.axis,width:at.width});break;}
    case 'setOpening':{fields(c,['type','level','id','patch'],'Opening command');const o=(floor.openings??[]).find(o=>o.id===c.id);if(!o)throw Error('Selected object no longer exists');fields(c.patch,[],'Opening patch',['width','height','sill','hinge','swing','position','kind','style']);
      const {position,...rest}=c.patch;Object.assign(o,rest);if(o.style===null||o.style!==undefined&&!styleFits(o.kind,o.style))delete o.style;if(position!==undefined){const w=openingWall(floor,{...o,width:12})??openingWall(floor,o);if(w){const along=o.axis==='x'?0:1;o.center[along]=Math.min(w.a[along],w.b[along])+position;}}break;}
    // A style is a look plus default sizes: the opening takes the style's sizes unless it already has one of its presets, and
    // slides to where the new width fits; where nothing fits it keeps its width. It never refuses.
    case 'setOpeningStyle':{fields(c,['type','level','id','style'],'Opening style command');const o=(floor.openings??[]).find(o=>o.id===c.id);if(!o)throw Error('Selected object no longer exists');
      const group=Object.keys(OPENING_STYLES).find(g=>OPENING_STYLES[g][c.style]),st=group&&OPENING_STYLES[group][c.style];if(!st||(group==='window')!==(o.kind==='window'))throw Error('Choose one of the styles shown');
      if(st.kind==='garage_door'&&(c.level!==1||openingWall(floor,o)?.source!=='exterior'))throw Error(garageRule);
      const story=next.shell.storyHeights[c.level-1],width=st.widths.includes(o.width)?o.width:st.width,keepHeight=st.heights.includes(o.height),height=Math.min(keepHeight?o.height:st.height,story-1),sill=group==='window'?Math.min(keepHeight?o.sill:st.sill,story-height):0;
      const at=placeOpening(next,c.level,st.kind,o.center,{width,ignoreId:o.id});
      Object.assign(o,{kind:st.kind,height,sill,...(at?.ok?{center:at.center,width:at.width}:{})});
      if(c.style===DEFAULT_STYLE[st.kind])delete o.style;else o.style=c.style;break;}
    case 'setConstructionLocks':{fields(c,['type','locks'],'Construction locks command');fields(c.locks,[],'Construction locks',CONSTRUCTION_LOCKS);const locks=Object.fromEntries(Object.entries(c.locks).filter(([,v])=>v===true));if(Object.keys(locks).length)next.construction={locks};else delete next.construction;break;}
    case 'setRequirements':fields(c,['type','patch'],'Requirements command');fields(c.patch,[],'Requirements patch',['minAreaFt2','lockFootprint','lockLength','lockWidth','minLegacyFootprintAreaFt2']);Object.assign(next.requirements,copy(c.patch));break;
    default:throw Error(`Unsupported builder command: ${c.type}`);
  }
  // A stair the person places must fit; any other edit moves a stair out of its way.
  if(c.type==='addStair'||c.type==='setStair'){const st=c.type==='addStair'?floor.stairs.at(-1):floor.stairs.find(o=>o.id===c.id),why=stairProblem(next,c.level,st);if(why)throw Error(why);}
  else if(c.type!=='setShell')refitStairs(next);
  changedLocks(project,next,c);attachOpenings(next);return validateBuilderProject(next);
}
/** A stair for every floor that has a floor above and no stair up yet, each placed where it fits best. */
export function addMissingStairs(project){
  let next=project;
  for(let level=1;level<project.shell.storyHeights.length;level++){
    if(next.architecture.floors.find(f=>f.level===level)?.stairs?.length)continue;
    const placed=autoPlaceStair(next,level);if(placed)next=applyBuilderCommand(next,{type:'addStair',level,...placed});
  }
  return next;
}

export function builderSignature(project){validateBuilderProject(project);const {look:_look,...rest}=project;return JSON.stringify(canonical(rest));}
export function snapBuilderPoint(project,level,input,{grid=12,enabled=true,altKey=false,tolerance=6}={}){
  point(input);finite(grid,'Snap grid');nonnegative(tolerance,'Snap tolerance');if(grid<=0)throw Error('Snap grid must be positive');const floor=getFloor(project,level);if(!enabled||altKey)return {point:[...input],guides:[]};
  const points=floor.walls.flatMap(w=>[{point:w.a,id:w.id},{point:w.b,id:w.id}]).concat(floor.columns.map(c=>({point:c.point,id:c.id}))),result=[...input],guides=[];
  for(let q=0;q<2;q++){const candidates=[{value:Math.round(input[q]/grid)*grid,kind:'grid',id:null},...points.map(p=>({value:p.point[q],kind:'alignment',id:p.id}))];
    // Catalog panel face width is 92 inches. Guides describe a module, not a promised stock fit.
    candidates.push({value:Math.round(input[q]/92)*92,kind:'panel',id:null});candidates.sort((a,b)=>Math.abs(a.value-input[q])-Math.abs(b.value-input[q])||({alignment:0,grid:1,panel:2}[a.kind]-{alignment:0,grid:1,panel:2}[b.kind]));const best=candidates[0];if(Math.abs(best.value-input[q])<=tolerance){result[q]=best.value;guides.push({axis:q===0?'x':'y',value:best.value,kind:best.kind,objectId:best.id});}}
  return {point:result,guides};
}
export function serializeBuilderProject(project){validateBuilderProject(project);return JSON.stringify({format:FORMAT,units:'inches',project},null,2);}
export function parseBuilderProject(text){
  if(typeof text!=='string')throw Error('Import a JSON design document');const value=JSON.parse(text);
  // Beams have one stored form (builder-wall-beams.mjs): a wall saved as a beam is converted here, once, as it is read.
  const current=project=>{validateBuilderProject(project,{legacy:true});return copy(validateBuilderProject(migrateWallBeams(project).project));};
  if(value?.format===FORMAT){fields(value,['format','units','project'],'Builder document');if(value.units!=='inches')throw Error('Builder documents use inches');return current(value.project);}
  if(value?.version===3)return current(value);
  const notices=[],shell=loadState(text,{onMigration:note=>notices.push(note)}),project=createBuilderProject(shell);
  if(value.intent||value.design)project.legacyMetadata={...(value.intent?{intent:copy(value.intent)}:{}),...(value.design?{design:copy(value.design)}:{})};
  // The legacy minimum is gross footprint area; this builder measures occupied
  // enclosure. Preserve rather than silently enforce a stricter migrated minimum.
  if(value.intent){const requested=value.intent.minFootprintAreaIn2/144,available=polygonAreaFt2(effectiveEnclosure(shell));project.requirements.minAreaFt2=Math.min(requested,available);project.requirements.minLegacyFootprintAreaFt2=requested;project.requirements.lockLength=value.intent.fixedLength;project.requirements.lockWidth=value.intent.fixedWidth;project.requirements.lockFootprint=value.intent.fixedLength&&value.intent.fixedWidth;if(requested>available+EPS)notices.push(`Legacy footprint minimum ${requested} ft² remains enforced under the original footprint-area policy. Occupied enclosure is ${available.toFixed(2)} ft² and has a separate minimum; recess area is not silently counted as occupied.`);if(value.intent.fixedLength||value.intent.fixedWidth)notices.push(`Imported ${[value.intent.fixedLength?'length':null,value.intent.fixedWidth?'width':null].filter(Boolean).join(' and ')} locks remain active and can be explicitly unlocked in requirements.`);}
  project.migrationNotes=[...notices,'Imported shell, joints, recesses, roof and legacy support layout were retained. New room and boundary intent is independent; no rooms or engineered openings were inferred.'];return validateBuilderProject(project);
}
