// Canonical architectural intent. Inches, occupied floor numbers, no capacity claims.
import {defaults,cloneState,validate as validateShell,loadState} from './model.mjs';
import {enclosureEdges,effectiveEnclosure,footprintAreaIn2,polygonRectangles,rectangleDifference} from './footprint.mjs';
import {validateIntent,validateDesignMetadata} from './project-state.mjs';
import {createSupportGeometry} from './support-geometry.mjs';
import {createSupportContext} from './support-context.mjs';

const EPS=1e-7,FORMAT='sterling-house-builder-v3';
const TYPES=['framed','clt','beam_posts','beam_clt','mixed'];
const THICKNESS={TL300S:4.125,TL500S:6.875,TL700S:9.625};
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
function wallDefaults(source='room'){return {construction:source==='exterior'?'clt':'framed',bearing:source==='exterior'?'candidate':'nonbearing',locked:false,roomIds:[],source,exteriorId:null,segments:[]};}
function clippedSegments(w,a,b){
  if(w.construction!=='mixed')return [];
  const ta=parameter(a,w.a,w.b),tb=parameter(b,w.a,w.b),lo=Math.min(ta,tb),hi=Math.max(ta,tb);
  const parts=w.segments.flatMap(s=>{const l=Math.max(lo,s.t0),h=Math.min(hi,s.t1);return h-l>EPS?[{t0:(l-ta)/(tb-ta),t1:(h-ta)/(tb-ta),construction:s.construction}]:[];}).map(s=>({...s,t0:Math.min(s.t0,s.t1),t1:Math.max(s.t0,s.t1)})).sort((a,b)=>a.t0-b.t0);
  if(parts.length){parts[0].t0=0;parts.at(-1).t1=1;}return parts;
}
function orderedLike(a,b,w){return parameter(a,w.a,w.b)<=parameter(b,w.a,w.b)?[a,b]:[b,a];}

// Planarize all boundaries together. Existing breakpoints keep explicit split identities.
function topology(project,floor,{oldWalls=floor.walls,exteriorSeeds=null}={}){
  const seeds=[];
  if(exteriorSeeds)seeds.push(...exteriorSeeds);
  else for(const e of enclosureEdges(project.shell))seeds.push({a:e.start,b:e.end,source:'exterior',exteriorId:e.id,roomIds:[]});
  for(const room of floor.rooms)room.polygon.forEach((a,i)=>seeds.push({a,b:room.polygon[(i+1)%room.polygon.length],source:'room',roomIds:[room.id],exteriorId:null}));
  seeds.push(...oldWalls.filter(w=>w.source==='drawn').map(w=>({...copy(w),roomIds:[]})));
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
    const source=entries.some(e=>e.source==='exterior')?'exterior':entries.some(e=>e.source==='room')?'room':'drawn';
    const seed=entries.find(e=>e.source===source),roomIds=[...new Set(entries.flatMap(e=>e.roomIds))].sort();
    if(roomIds.length>2)throw Error('A boundary cannot belong to more than two rooms');
    const matching=oldWalls.filter(w=>covers(w,seed.a,seed.b));
    matching.sort((a,b)=>Number(b.id===seed.id)-Number(a.id===seed.id)||Number(b.source===source)-Number(a.source===source)||Number(gkey(b.a,b.b)===gkey(seed.a,seed.b))-Number(gkey(a.a,a.b)===gkey(seed.a,seed.b)));
    const prior=matching[0]??(seed.id?seed:null),[a,b]=prior?orderedLike(seed.a,seed.b,prior):[seed.a,seed.b];
    const id=prior&&!used.has(prior.id)?prior.id:nextId(project,'wall');used.add(id);
    const w={...wallDefaults(source),...(prior?copy(prior):{}),id,a:[...a],b:[...b],source,exteriorId:source==='exterior'?seed.exteriorId:null,roomIds};
    if(prior){w.segments=clippedSegments(prior,a,b);if(id!==prior.id)w.lineage={parentId:prior.id,t0:Math.min(parameter(a,prior.a,prior.b),parameter(b,prior.a,prior.b)),t1:Math.max(parameter(a,prior.a,prior.b),parameter(b,prior.a,prior.b))};}
    walls.push(w);
  }
  floor.walls=walls;
}

export function getFloor(project,level){if(!Number.isInteger(level)||level<1)throw Error('Choose an occupied floor starting at 1');const floor=project.architecture?.floors?.find(f=>f.level===level);if(!floor)throw Error(`Floor ${level} does not exist`);return floor;}
// A numeric support owns the occupied story below its supported slab. Roof
// supports own the top occupied story, including a one-story house.
export function builderSupportLevel(project,assembly){const supported=assembly?.supportedFloor;if(supported!=='roof'&&(!Number.isInteger(supported)||supported<2||supported>project.shell.storyHeights.length))throw Error('Support must target an existing upper floor or roof');const level=supported==='roof'?project.shell.storyHeights.length:supported-1;getFloor(project,level);return level;}
export function getFloorSupports(project,level){getFloor(project,level);return project.shell.supportLayout.assemblies.filter(a=>builderSupportLevel(project,a)===level);}
export function createBuilderProject(shell=defaults){
  validateShell(shell);const project={version:3,shell:cloneState(shell),architecture:{version:1,nextId:1,floors:[]},requirements:{minAreaFt2:0,lockFootprint:false}};
  for(let level=1;level<=shell.storyHeights.length;level++){const floor={id:`floor-${level}`,level,rooms:[],walls:[],columns:[],zones:[]};project.architecture.floors.push(floor);topology(project,floor);}
  return validateBuilderProject(project);
}

function positiveOverlap(a,b){return Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>EPS&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>EPS;}
function wallStrips(project,w,{headroom=null,level=1}={}){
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
function checkMixed(w){dense(w.segments,'Wall segments');if(w.construction!=='mixed'){if(w.segments.length)throw Error('Only mixed walls may have construction segments');return;}if(!w.segments.length)throw Error('A mixed wall needs segments covering its complete length');let cursor=0;for(const s of w.segments){fields(s,['t0','t1','construction'],'Mixed wall interval');finite(s.t0,'Segment start');finite(s.t1,'Segment end');if(!near(s.t0,cursor)||s.t1-s.t0<EPS||s.t0<0||s.t1>1||!TYPES.slice(0,4).includes(s.construction))throw Error('Mixed wall intervals must cover 0–1 consecutively without gaps or overlaps');cursor=s.t1;}if(!near(cursor,1))throw Error('Mixed wall intervals must cover the whole boundary');}

export function validateBuilderProject(project){
  fields(project,['version','shell','architecture','requirements'],'Builder project',['legacyMetadata','migrationNotes']);if(project.version!==3)throw Error('Unsupported builder project version');validateShell(project.shell);
  if(project.legacyMetadata){fields(project.legacyMetadata,[],'Legacy metadata',['intent','design']);if(project.legacyMetadata.intent)validateIntent(project.legacyMetadata.intent);if(project.legacyMetadata.design)validateDesignMetadata(project.legacyMetadata.design);}
  if(project.migrationNotes!==undefined){dense(project.migrationNotes,'Migration notes');if(project.migrationNotes.some(s=>typeof s!=='string'||s.length>4000))throw Error('Migration notes must be bounded text');}
  fields(project.architecture,['version','nextId','floors'],'Architecture');if(project.architecture.version!==1||!Number.isSafeInteger(project.architecture.nextId)||project.architecture.nextId<1)throw Error('Architecture needs version 1 and a positive next identity');
  fields(project.requirements,['minAreaFt2','lockFootprint'],'Requirements',['lockLength','lockWidth','minLegacyFootprintAreaFt2']);nonnegative(project.requirements.minAreaFt2,'Minimum footprint area');boolean(project.requirements.lockFootprint,'Footprint lock');
  for(const key of ['lockLength','lockWidth'])if(project.requirements[key]!==undefined)boolean(project.requirements[key],key);
  if(project.requirements.minLegacyFootprintAreaFt2!==undefined){nonnegative(project.requirements.minLegacyFootprintAreaFt2,'Legacy footprint minimum');if(footprintAreaIn2(project.shell)/144+EPS<project.requirements.minLegacyFootprintAreaFt2)throw Error('This footprint violates the retained legacy minimum area; change the requirement explicitly before shrinking it');}
  const poly=effectiveEnclosure(project.shell),enclosure=polygonRectangles(poly);if(polygonAreaFt2(poly)+EPS<project.requirements.minAreaFt2)throw Error(`Occupied footprint is ${polygonAreaFt2(poly).toFixed(2)} ft², below the ${project.requirements.minAreaFt2} ft² minimum`);
  dense(project.architecture.floors,'Floors');if(project.architecture.floors.length!==project.shell.storyHeights.length)throw Error('Architecture must have one distinct floor for every occupied story');
  const ids=new Set();let maxId=0;const identity=(id,label)=>{text(id,label);if(ids.has(id))throw Error(`${label}: duplicate identity ${id}`);ids.add(id);const match=/^(?:wall|room|column|zone)-(\d+)$/.exec(id);if(match)maxId=Math.max(maxId,Number(match[1]));};
  for(const [index,floor] of project.architecture.floors.entries()){
    fields(floor,['id','level','rooms','walls','columns','zones'],'Floor');if(floor.level!==index+1||floor.id!==`floor-${floor.level}`)throw Error('Floors must be ordered and use stable floor-N identities');identity(floor.id,'Floor');for(const k of ['rooms','walls','columns','zones'])dense(floor[k],`Floor ${floor.level} ${k}`);
    const roomRects=new Map();
    for(const r of floor.rooms){fields(r,['id','name','polygon','minAreaFt2','locked'],'Room');identity(r.id,'Room');text(r.name,'Room name');polygon(r.polygon,`Room ${r.name}`);nonnegative(r.minAreaFt2,'Room minimum area');boolean(r.locked,'Room lock');if(polygonAreaFt2(r.polygon)+EPS<r.minAreaFt2)throw Error(`Room ${r.name} would fall below its ${r.minAreaFt2} ft² minimum`);const rects=polygonRectangles(r.polygon);checkContained(rects,enclosure,`Room ${r.name}`);for(const [id,prior] of roomRects)if(rects.some(a=>prior.some(b=>positiveOverlap(a,b))))throw Error(`Room ${r.name} overlaps room ${id}; rooms may share a boundary, not floor area`);roomRects.set(r.id,rects);}
    for(const w of floor.walls){fields(w,['id','a','b','construction','bearing','locked','roomIds','source','exteriorId','segments'],'Wall',['lineage']);identity(w.id,'Wall');line(w.a,w.b,'Wall');if(!TYPES.includes(w.construction)||!['nonbearing','candidate'].includes(w.bearing)||!['exterior','room','drawn'].includes(w.source))throw Error('Wall construction, bearing or source is unsupported');boolean(w.locked,'Wall lock');dense(w.roomIds,'Wall room identities');if(new Set(w.roomIds).size!==w.roomIds.length||w.roomIds.length>2||w.roomIds.some(id=>!roomRects.has(id)))throw Error('Wall room membership is invalid');checkMixed(w);if(w.lineage){fields(w.lineage,['parentId','t0','t1'],'Wall lineage');text(w.lineage.parentId,'Parent wall identity');nonnegative(w.lineage.t0,'Lineage start');finite(w.lineage.t1,'Lineage end');if(w.lineage.t1>w.lineage.t0+1||w.lineage.t1<=w.lineage.t0||w.lineage.t1>1)throw Error('Invalid split lineage interval');}if(w.source==='exterior'){const e=enclosureEdges(project.shell).find(e=>e.id===w.exteriorId);if(!e||!covers({a:e.start,b:e.end},w.a,w.b))throw Error('Exterior boundary is out of sync with the shell');}else if(w.exteriorId!==null)throw Error('Only exterior boundaries may reference a shell edge');if(w.source==='room'&&!w.roomIds.length)throw Error('A room boundary must retain its room membership');if(!lineContained(w,poly))throw Error(`Wall ${w.id} falls outside the occupied enclosure`);}
    // Validate actual boundary coverage, membership, and duplicate purchases without repairing imports.
    for(let i=0;i<floor.walls.length;i++)for(let j=i+1;j<floor.walls.length;j++)if(overlap(floor.walls[i],floor.walls[j])>EPS)throw Error('Coincident wall boundaries must be shared once');
    const checkCoverage=(a,b,predicate,label)=>{const matches=floor.walls.filter(w=>predicate(w)&&covers({a,b},w.a,w.b));if(Math.abs(matches.reduce((n,w)=>n+length(w.a,w.b),0)-length(a,b))>EPS)throw Error(`${label}: boundary wall coverage is incomplete`);};
    for(const r of floor.rooms)r.polygon.forEach((a,i)=>checkCoverage(a,r.polygon[(i+1)%r.polygon.length],w=>w.roomIds.includes(r.id),`Room ${r.name}`));
    for(const w of floor.walls){const actual=floor.rooms.filter(r=>r.polygon.some((a,i)=>covers({a,b:r.polygon[(i+1)%r.polygon.length]},w.a,w.b))).map(r=>r.id).sort();if(!equal(actual,[...w.roomIds].sort()))throw Error(`Wall ${w.id}: room membership does not match geometry`);}
    for(const e of enclosureEdges(project.shell))checkCoverage(e.start,e.end,w=>w.source==='exterior'&&w.exteriorId===e.id,'Exterior shell');
    for(const c of floor.columns){fields(c,['id','point','width','depth','locked'],'Column');identity(c.id,'Column');point(c.point,'Column');for(const k of ['width','depth']){finite(c[k],`Column ${k}`);if(c[k]<=0||c[k]>120)throw Error(`Column ${k}: use a positive section up to 120 inches`);}boolean(c.locked,'Column lock');checkContained([columnRect(c)],enclosure,`Column ${c.id}`);}
    for(const z of floor.zones){fields(z,['id','name','polygon','minHeadroomIn','locked'],'Keep-open zone');identity(z.id,'Zone');text(z.name,'Zone name');polygon(z.polygon,`Keep-open zone ${z.name}`);boolean(z.locked,'Zone lock');if(z.minHeadroomIn!==null){nonnegative(z.minHeadroomIn,'Zone headroom');if(z.minHeadroomIn>project.shell.storyHeights[floor.level-1])throw Error(`Keep-open zone ${z.name} needs more headroom than this story provides`);}const rects=polygonRectangles(z.polygon);checkContained(rects,enclosure,`Keep-open zone ${z.name}`);for(const w of floor.walls)if(wallStrips(project,w,{headroom:z.minHeadroomIn,level:floor.level}).some(a=>rects.some(b=>positiveOverlap(a,b))))throw Error(`Wall ${w.id} conflicts with keep-open zone ${z.name}; move the boundary or zone`);for(const c of floor.columns)if(rects.some(r=>positiveOverlap(r,columnRect(c))))throw Error(`Column ${c.id} conflicts with keep-open zone ${z.name}`);}
  }
  // Retained legacy supports and keep-open zones are part of the same house.
  // Check both directions rather than treating migration geometry as invisible.
  const hasZones=project.architecture.floors.some(f=>f.zones.length);
  if(hasZones&&project.shell.supportLayout.assemblies.length){
    const context=createSupportContext(project.shell),legacy=createSupportGeometry(project.shell,context),bodies=[...legacy.wallDomains,...legacy.members];
    for(const f of project.architecture.floors)for(const z of f.zones)for(const r of polygonRectangles(z.polygon))for(const b of bodies.filter(b=>b.storyIndex===f.level-1)){
      if(!positiveOverlap(r,b.bounds))continue;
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
function patchObject(obj,patch,allowed,label){fields(patch,[],`${label} patch`,allowed);if(obj.locked&&!(Object.keys(patch).length===1&&patch.locked===false))throw Error(`${label} is locked; unlock it before editing`);Object.assign(obj,copy(patch));}
function selectedSupport(project,level,id){const assembly=getFloorSupports(project,level).find(a=>a.id===id);if(!assembly)throw Error(`Selected support does not belong to occupied Floor ${level} or no longer exists`);return assembly;}
function patchSupport(assembly,patch){
  fields(patch,[],'Support patch',['axis','position','start','end',...(assembly.kind==='bearing_wall'?['layup']:['beam','columns'])]);
  if(Object.hasOwn(patch,'beam')){fields(patch.beam,[],'Support beam section patch',['material','width','depth']);Object.assign(assembly.beam,copy(patch.beam));}
  if(Object.hasOwn(patch,'columns')){dense(patch.columns,'Support columns');if(!equal(patch.columns.map(c=>c?.id).sort(),assembly.columns.map(c=>c.id).sort()))throw Error('Support edits must retain every existing column identity; remove the assembly explicitly to delete its members');assembly.columns=copy(patch.columns);}
  for(const key of ['axis','position','start','end','layup'])if(Object.hasOwn(patch,key))assembly[key]=copy(patch[key]);
}
function checkSupportKeepOpen(project,id){const geometry=createSupportGeometry(project.shell),conflict=geometry.conflicts.find(c=>c.assemblyId===id);if(conflict)throw Error(`Support conflicts with retained keep-open zone: ${conflict.message}`);}
function changedLocks(before,after,command){
  for(const f of before.architecture.floors){const other=after.architecture.floors.find(x=>x.id===f.id);for(const kind of ['rooms','walls','columns','zones'])for(const obj of f[kind])if(obj.locked){const next=other?.[kind].find(o=>o.id===obj.id);const directUnlock=command.id===obj.id&&command.patch?.locked===false&&Object.keys(command.patch).length===1;if(!directUnlock&&!equal(obj,next))throw Error(`${kind.slice(0,-1)} ${obj.name??obj.id} is locked; this edit would change its geometry or membership`);}}
  for(const f of before.architecture.floors)for(const r of f.rooms.filter(r=>r.locked)){
    const other=after.architecture.floors.find(x=>x.id===f.id);
    for(const w of f.walls.filter(w=>w.roomIds.includes(r.id))){const next=other?.walls.find(x=>x.id===w.id);const physical=x=>x&&{a:x.a,b:x.b,construction:x.construction,bearing:x.bearing,segments:x.segments};if(!equal(physical(w),physical(next)))throw Error(`Room ${r.name} is locked; unlock it before changing its boundary construction or geometry`);}
  }
}
function syncShell(project,shell){
  validateShell(shell);if(project.requirements.lockFootprint&&!equal(effectiveEnclosure(project.shell),effectiveEnclosure(shell)))throw Error('The footprint is locked; unlock it before changing the enclosure');
  for(const [key,dimension] of [['lockLength','length'],['lockWidth','width']])if(project.requirements[key]&&!near(project.shell[dimension],shell[dimension]))throw Error(`The ${dimension} is locked by the retained requirement; unlock it before changing the shell`);
  const oldShell=project.shell,oldEdges=enclosureEdges(oldShell),newEdges=enclosureEdges(shell);project.shell=cloneState(shell);
  for(const floor of project.architecture.floors){if(floor.level>shell.storyHeights.length){if(floor.rooms.length||floor.columns.length||floor.zones.length||floor.walls.some(w=>w.source!=='exterior'||w.locked||w.construction!=='clt'||w.bearing!=='candidate'))throw Error(`Floor ${floor.level} contains architecture; explicitly remove it before deleting this story`);continue;}
    const oldWalls=copy(floor.walls),mapped=[];
    for(const e of newEdges){const priorEdge=oldEdges.find(x=>x.id===e.id),priors=priorEdge?oldWalls.filter(w=>w.source==='exterior'&&w.exteriorId===e.id):[];
      for(const w of priors){const a=at(e.start,e.end,parameter(w.a,priorEdge.start,priorEdge.end)),b=at(e.start,e.end,parameter(w.b,priorEdge.start,priorEdge.end));mapped.push({...w,a,b});}
      if(!priors.length)mapped.push({...wallDefaults('exterior'),a:e.start,b:e.end,exteriorId:e.id});
    }
    // Keep rooms attached when a straight shell edge shifts perpendicularly. Complex
    // outline substitutions preserve room polygons and fail containment if necessary.
    for(const e of newEdges){const prior=oldEdges.find(x=>x.id===e.id);if(!prior||axis(e.start,e.end)!==axis(prior.start,prior.end))continue;const q=axis(e.start,e.end),delta=[0,0];delta[1-q]=e.start[1-q]-prior.start[1-q];if(Math.abs(delta[1-q])<EPS)continue;for(const w of oldWalls.filter(w=>w.source==='exterior'&&w.exteriorId===e.id))for(const r of floor.rooms)r.polygon=moveBoundary(r.polygon,w,delta);}
    const candidates=[...oldWalls.filter(w=>w.source!=='exterior'),...mapped.filter(w=>w.id)];topology(project,floor,{oldWalls:candidates,exteriorSeeds:mapped});
  }
  project.architecture.floors=project.architecture.floors.filter(f=>f.level<=shell.storyHeights.length);
  while(project.architecture.floors.length<shell.storyHeights.length){const level=project.architecture.floors.length+1,floor={id:`floor-${level}`,level,rooms:[],walls:[],columns:[],zones:[]};project.architecture.floors.push(floor);topology(project,floor);}
}

export function applyBuilderCommand(project,command){
  validateBuilderProject(project);if(!command||typeof command!=='object'||typeof command.type!=='string')throw Error('Provide a builder command');
  if(command.type==='batch'){fields(command,['type','commands'],'Batch command');dense(command.commands,'Batch commands');if(command.commands.length>100)throw Error('Use at most 100 commands in one edit');return command.commands.reduce((p,c)=>applyBuilderCommand(p,c),copy(project));}
  const next=copy(project),c=command;let floor;
  if(!['setShell','setRequirements'].includes(c.type))floor=getFloor(next,c.level);
  switch(c.type){
    case 'addRoom':{fields(c,['type','level','a','b'],'Add room command',['name']);const r={id:nextId(next,'room'),name:c.name??`Room ${floor.rooms.length+1}`,polygon:rect(c.a,c.b),minAreaFt2:0,locked:false};floor.rooms.push(r);topology(next,floor);break;}
    case 'addWall':{fields(c,['type','level','a','b'],'Add wall command');line(c.a,c.b);if(floor.walls.some(w=>overlap(w,c)>EPS))throw Error('A wall already occupies part of this line; select the existing boundary to change its construction');floor.walls.push({...wallDefaults('drawn'),id:nextId(next,'wall'),a:[...c.a],b:[...c.b]});topology(next,floor);break;}
    case 'addColumn':fields(c,['type','level','point'],'Add column command');point(c.point);floor.columns.push({id:nextId(next,'column'),point:[...c.point],width:6,depth:6,locked:false});break;
    case 'addZone':fields(c,['type','level','a','b'],'Add zone command',['name']);floor.zones.push({id:nextId(next,'zone'),name:c.name??`Keep open ${floor.zones.length+1}`,polygon:rect(c.a,c.b),minHeadroomIn:null,locked:true});break;
    case 'setWall':{fields(c,['type','level','id','patch'],'Set wall command');const w=find(floor,'walls',c.id);patchObject(w,c.patch,['construction','bearing','locked','segments'],'Wall');if(Object.hasOwn(c.patch,'construction')){if(w.construction!=='mixed')w.segments=[];else if(!Object.hasOwn(c.patch,'segments')&&!w.segments.length)w.segments=[{t0:0,t1:.5,construction:'clt'},{t0:.5,t1:1,construction:'beam_posts'}];}break;}
    case 'setRoom':case 'setZone':case 'setColumn':{fields(c,['type','level','id','patch'],'Set object command');const kind={setRoom:'rooms',setZone:'zones',setColumn:'columns'}[c.type],allowed={rooms:['name','minAreaFt2','locked'],zones:['name','minHeadroomIn','locked'],columns:['width','depth','locked']}[kind];patchObject(find(floor,kind,c.id),c.patch,allowed,kind.slice(0,-1));break;}
    case 'moveColumn':{fields(c,['type','level','id','point'],'Move column command');const col=find(floor,'columns',c.id);assertUnlocked(col,'Column');point(c.point);col.point=[...c.point];break;}
    case 'moveSupport':{fields(c,['type','level','id','delta'],'Move support command');point(c.delta,'Support movement');const a=selectedSupport(next,c.level,c.id),along=a.axis==='length'?0:1;a.position+=c.delta[1-along];a.start+=c.delta[along];a.end+=c.delta[along];if(a.kind==='beam_columns')for(const col of a.columns)col.at+=c.delta[along];checkSupportKeepOpen(next,a.id);break;}
    case 'setSupport':{fields(c,['type','level','id','patch'],'Set support command');const a=selectedSupport(next,c.level,c.id);patchSupport(a,c.patch);checkSupportKeepOpen(next,a.id);break;}
    case 'removeSupport':{fields(c,['type','level','id'],'Remove support command');selectedSupport(next,c.level,c.id);next.shell.supportLayout.assemblies=next.shell.supportLayout.assemblies.filter(a=>a.id!==c.id);break;}
    case 'moveWall':{fields(c,['type','level','id','delta'],'Move wall command');point(c.delta,'Wall movement');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');if(w.source==='exterior')throw Error('Move an exterior boundary through the shell footprint controls');const old=copy(w),q=axis(w.a,w.b);if(w.roomIds.length&&Math.abs(c.delta[q])>EPS)throw Error('Move a room boundary perpendicular to itself; use its endpoint to change its length');for(const r of floor.rooms)r.polygon=moveBoundary(r.polygon,old,c.delta);w.a=w.a.map((v,i)=>v+c.delta[i]);w.b=w.b.map((v,i)=>v+c.delta[i]);
      for(const other of floor.walls)if(other.id!==w.id&&other.source!=='exterior'&&(other.source==='drawn'||axis(other.a,other.b)!==q)){for(const end of ['a','b'])if(same(other[end],old.a)||same(other[end],old.b)){const proposed=other[end].map((v,i)=>v+c.delta[i]);if(axis(proposed,other[end==='a'?'b':'a'])<0)throw Error('This move would make a connected wall diagonal; move or detach that wall first');other[end]=proposed;}}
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
    case 'splitWall':{fields(c,['type','level','id','t'],'Split wall command');const w=find(floor,'walls',c.id);assertUnlocked(w,'Wall');finite(c.t,'Split fraction');if(c.t<=EPS||c.t>=1-EPS)throw Error('Split inside the wall using a fraction strictly between 0 and 1');const old=copy(w),p=at(w.a,w.b,c.t),second={...copy(w),id:nextId(next,'wall'),a:p,lineage:{parentId:w.id,t0:c.t,t1:1}};second.segments=clippedSegments(old,p,old.b);w.b=[...p];w.segments=clippedSegments(old,old.a,p);floor.walls.push(second);break;}
    case 'remove':{fields(c,['type','level','id'],'Remove command');const kind=['rooms','walls','columns','zones'].find(k=>floor[k].some(o=>o.id===c.id));if(!kind)throw Error('Selected object no longer exists');const obj=find(floor,kind,c.id);assertUnlocked(obj,kind.slice(0,-1));if(kind==='walls'&&(obj.source==='exterior'||obj.roomIds.length))throw Error('An enclosed room or exterior needs this boundary; remove the room or edit the shell before deleting it');floor[kind]=floor[kind].filter(o=>o.id!==c.id);if(kind==='rooms')topology(next,floor);else if(kind==='walls')topology(next,floor);break;}
    case 'setShell':fields(c,['type','shell'],'Shell command');syncShell(next,c.shell);break;
    case 'setRequirements':fields(c,['type','patch'],'Requirements command');fields(c.patch,[],'Requirements patch',['minAreaFt2','lockFootprint','lockLength','lockWidth','minLegacyFootprintAreaFt2']);Object.assign(next.requirements,copy(c.patch));break;
    default:throw Error(`Unsupported builder command: ${c.type}`);
  }
  changedLocks(project,next,c);return validateBuilderProject(next);
}

export function builderSignature(project){validateBuilderProject(project);return JSON.stringify(canonical(project));}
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
  if(value?.format===FORMAT){fields(value,['format','units','project'],'Builder document');if(value.units!=='inches')throw Error('Builder documents use inches');return copy(validateBuilderProject(value.project));}
  if(value?.version===3)return copy(validateBuilderProject(value));
  const notices=[],shell=loadState(text,{onMigration:note=>notices.push(note)}),project=createBuilderProject(shell);
  if(value.intent||value.design)project.legacyMetadata={...(value.intent?{intent:copy(value.intent)}:{}),...(value.design?{design:copy(value.design)}:{})};
  // The legacy minimum is gross footprint area; this builder measures occupied
  // enclosure. Preserve rather than silently enforce a stricter migrated minimum.
  if(value.intent){const requested=value.intent.minFootprintAreaIn2/144,available=polygonAreaFt2(effectiveEnclosure(shell));project.requirements.minAreaFt2=Math.min(requested,available);project.requirements.minLegacyFootprintAreaFt2=requested;project.requirements.lockLength=value.intent.fixedLength;project.requirements.lockWidth=value.intent.fixedWidth;project.requirements.lockFootprint=value.intent.fixedLength&&value.intent.fixedWidth;if(requested>available+EPS)notices.push(`Legacy footprint minimum ${requested} ft² remains enforced under the original footprint-area policy. Occupied enclosure is ${available.toFixed(2)} ft² and has a separate minimum; recess area is not silently counted as occupied.`);if(value.intent.fixedLength||value.intent.fixedWidth)notices.push(`Imported ${[value.intent.fixedLength?'length':null,value.intent.fixedWidth?'width':null].filter(Boolean).join(' and ')} locks remain active and can be explicitly unlocked in requirements.`);}
  project.migrationNotes=[...notices,'Imported shell, joints, recesses, roof and legacy support layout were retained. New room and boundary intent is independent; no rooms or engineered openings were inferred.'];return validateBuilderProject(project);
}
