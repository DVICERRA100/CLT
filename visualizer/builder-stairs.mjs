// Stairs: sized from residential stair rules, placed automatically, cut into the floor above.
// A stair belongs to the floor it starts on and climbs to the next floor. Its geometry is derived
// from the house (floor-to-floor height), so it is always rebuilt rather than stored.
import {effectiveEnclosure,polygonRectangles,shellAtLevel} from './footprint.mjs';

// Residential stair rules (IRC R311.7), used here as design rules, not compliance claims.
export const STAIR_RULES=Object.freeze({maxRiserIn:7.75,minTreadIn:10,treadIn:10.5,minWidthIn:36,widthIn:36,headroomIn:80,
  maxRiseBetweenLandingsIn:151,landingIn:36});
const SLAB={TL300S:4.125,TL500S:6.875,TL700S:9.625};
// Header beams frame the stairwell; their depth hangs below the floor above.
export const HEADER_DEPTH_IN=12;
const EPS=1e-6;
const alongIndex=axis=>axis==='x'?0:1;

export function floorToFloorIn(shell,level){return shell.storyHeights[level-1]+(SLAB[shell.floorPly]??6.875);}
/**
 * The tallest whole-inch ceiling on `level` that lets one straight flight reach the floor above, whichever floor panel
 * the app ends up choosing (the thickest makes the climb longest).
 */
export function straightCeilingIn(level){return Math.floor(STAIR_RULES.maxRiseBetweenLandingsIn-Math.max(...Object.values(SLAB))+1e-9);}

export const STAIR_SHAPES=['straight','landing','left','right'];
/** The shape a stair has: the one the owner chose, or a straight run with a landing only when the rise needs one. */
export function stairShape(shell,level,stair){return stair.shape??(floorToFloorIn(shell,level)>STAIR_RULES.maxRiseBetweenLandingsIn?'landing':'straight');}
const bbox=rects=>({x0:Math.min(...rects.map(r=>r.x0)),x1:Math.max(...rects.map(r=>r.x1)),y0:Math.min(...rects.map(r=>r.y0)),y1:Math.max(...rects.map(r=>r.y1))});

/**
 * Steps, footprint on the lower floor and the stairwell opening in the floor above.
 * stair: {point:[x,y] bottom nosing centre, axis:'x'|'y' climbing direction of the first flight, dir:1|-1, width,
 *   shape?: 'straight' | 'landing' (a flat landing partway up) | 'left' | 'right' (a quarter turn at a square landing),
 *   landingAt?: the step that is the landing, counted from the bottom}
 * Each step is a plan rectangle with the height of its top; the opening covers every step that needs headroom.
 */
export function stairGeometry(shell,level,stair){
  const R=STAIR_RULES,H=floorToFloorIn(shell,level),clear=shell.storyHeights[level-1];
  const risers=Math.ceil(H/R.maxRiserIn-1e-9),riser=H/risers,shape=stairShape(shell,level,stair),hasLanding=shape!=='straight';
  const landingAt=hasLanding?Math.min(risers-2,Math.max(2,stair.landingAt??Math.ceil(risers/2))):null;
  const a=alongIndex(stair.axis),c=1-a,w=stair.width??R.widthIn,p=stair.point,turn=shape==='left'?1:shape==='right'?-1:0;
  // The turn direction in plan: left of the climbing direction is a quarter turn counter-clockwise.
  const t1=[0,0];t1[a]=stair.dir;const t2=turn?[-t1[1]*turn,t1[0]*turn]:t1;
  const rect=(o,d,len,wid)=>{const e=[o[0]+d[0]*len,o[1]+d[1]*len],n=[-d[1],d[0]],h=[n[0]*wid/2,n[1]*wid/2],xs=[o[0]-h[0],o[0]+h[0],e[0]-h[0],e[0]+h[0]],ys=[o[1]-h[1],o[1]+h[1],e[1]-h[1],e[1]+h[1]];return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};};
  const steps=[],path=[[...p]];let cursor=[...p],dir=t1,walked=0;
  for(let i=1;i<risers;i++){
    const isLanding=i===landingAt,depth=isLanding?Math.max(R.landingIn,w):R.treadIn;
    if(isLanding&&turn){
      // A square landing; the next flight leaves from its side, centred on it.
      const r=rect(cursor,dir,w,w);steps.push({...r,start:walked,end:walked+w,top:i*riser,landing:true});
      const centre=[cursor[0]+dir[0]*w/2,cursor[1]+dir[1]*w/2];path.push(centre);
      cursor=[centre[0]+t2[0]*w/2,centre[1]+t2[1]*w/2];dir=t2;walked+=w;continue;
    }
    steps.push({...rect(cursor,dir,depth,w),start:walked,end:walked+depth,top:i*riser,landing:isLanding});
    cursor=[cursor[0]+dir[0]*depth,cursor[1]+dir[1]*depth];walked+=depth;
  }
  path.push(cursor);
  // Headroom: every step whose top is closer than 6′8″ to the floor above sits under the stairwell.
  // Headroom is measured to the underside of the header beam at the low end of the stairwell.
  const under=steps.filter(st=>clear-HEADER_DEPTH_IN-st.top<R.headroomIn-EPS),open=under.length?under:steps.slice(-1);
  // A turning stair is two flights and a square landing; its footprint and its opening follow those pieces, so the
  // corner beside the lower flight keeps its floor above. A straight stair is one piece.
  const land=steps.find(x=>x.landing),pieces=list=>turn?[list.filter(st=>st.end<=land.start+EPS),list.filter(st=>st.landing),list.filter(st=>st.start>=land.end-EPS)].filter(x=>x.length).map(bbox):[bbox(list)];
  const footprints=pieces(steps),openings=pieces(open),opening=bbox(open);
  return {floorToFloorIn:H,risers,riserIn:riser,treads:risers-1-(hasLanding?1:0),treadIn:R.treadIn,landing:hasLanding,landingAt,shape,turn,runIn:walked,widthIn:w,steps,path,
    footprints,footprint:bbox(steps),openings,opening,openingLengthIn:open.reduce((n,st)=>n+st.end-st.start,0),level,upperLevel:level+1};
}

const inside=(r,rects)=>{let area=0;for(const q of rects)area+=Math.max(0,Math.min(r.x1,q.x1)-Math.max(r.x0,q.x0))*Math.max(0,Math.min(r.y1,q.y1)-Math.max(r.y0,q.y0));return Math.abs(area-(r.x1-r.x0)*(r.y1-r.y0))<1e-3;};
const overlaps=(a,b)=>Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>EPS&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>EPS;
// A wall runs through a rectangle when its line passes inside it (touching an edge is fine).
const crosses=(w,r)=>{const horizontal=Math.abs(w.a[1]-w.b[1])<EPS;
  if(horizontal){const y=w.a[1],x0=Math.min(w.a[0],w.b[0]),x1=Math.max(w.a[0],w.b[0]);return y>r.y0+1&&y<r.y1-1&&x1>r.x0+1&&x0<r.x1-1;}
  const x=w.a[0],y0=Math.min(w.a[1],w.b[1]),y1=Math.max(w.a[1],w.b[1]);return x>r.x0+1&&x<r.x1-1&&y1>r.y0+1&&y0<r.y1-1;};

/** Why a stair of this shape cannot climb to the next floor anywhere, or null: placement does not matter here. */
export function stairShapeProblem(shell,level,stair){
  if(stair.shape&&!STAIR_SHAPES.includes(stair.shape))return 'Choose a straight stair, one with a landing, or one that turns.';
  const g=stairGeometry(shell,level,stair);
  if(stair.landingAt!==undefined&&g.landingAt!==null&&g.landingAt!==stair.landingAt)return 'The landing needs at least two steps above and below it.';
  // Residential rule used as a design rule: no more than 12′ 7″ of rise without a landing.
  const flights=g.landingAt?[g.landingAt*g.riserIn,(g.risers-g.landingAt)*g.riserIn]:[g.floorToFloorIn];
  if(flights.some(r=>r>STAIR_RULES.maxRiseBetweenLandingsIn+EPS))return g.landingAt?'Move the landing nearer the middle: each flight can rise at most 12′ 7″.':'This stair rises more than 12′ 7″, so it needs a landing.';
  return null;
}

/**
 * What a beam under `level`'s ceiling does to the stairs that climb from that floor. rect is the beam's plan
 * {x0,x1,y0,y1} and depthIn how far it hangs below the ceiling. 'stairwell': it crosses the opening cut in the floor
 * above, where there is no floor to hold up and the climber passes. 'headroom': over a step it leaves less than 6′8″
 * between that step and its underside (the stair headers are 12″ deep, which the stairwell is cut for; a deeper beam
 * just outside the stairwell still hangs in the way). Touching the stairwell's edge is fine. Returns null or
 * {kind, stairId, openings, footprints, steps}.
 */
export function stairBeamConflict(shell,level,stairs,rect,depthIn){
  const clear=shell.storyHeights[level-1],tol=.5;
  const hit=r=>Math.min(rect.x1,r.x1)-Math.max(rect.x0,r.x0)>tol&&Math.min(rect.y1,r.y1)-Math.max(rect.y0,r.y0)>tol;
  for(const stair of stairs??[]){
    let g;try{g=stairGeometry(shell,level,stair);}catch{continue;}
    const low=g.steps.filter(st=>hit(st)&&clear-depthIn-st.top<STAIR_RULES.headroomIn-EPS),base={stairId:stair.id,openings:g.openings,footprints:g.footprints,steps:low};
    if(g.openings.some(hit))return {kind:'stairwell',...base};
    if(low.length)return {kind:'headroom',...base};
  }
  return null;
}

/** Why a stair cannot go where it is, in plain words, or null when it fits. */
export function stairProblem(project,level,stair,{ignoreId=stair.id}={}){
  const s=project.shell;
  if(level>=s.storyHeights.length)return 'A stair needs a floor above it.';
  if(!(stair.width>=STAIR_RULES.minWidthIn-EPS))return 'Stairs need to be at least 3′ wide.';
  // The stair stands inside its own floor's outline, and its stairwell is cut inside the outline of the floor above.
  const g=stairGeometry(s,level,stair),rects=polygonRectangles(effectiveEnclosure(shellAtLevel(s,level))),above=polygonRectangles(effectiveEnclosure(shellAtLevel(s,level+1)));
  const shapeProblem=stairShapeProblem(s,level,stair);if(shapeProblem)return shapeProblem;
  if(!g.footprints.every(r=>inside(r,rects)))return 'The stair would run outside the house.';
  if(!g.openings.every(r=>inside(r,above)))return 'The stair opening would fall outside the floor above.';
  const lower=project.architecture.floors.find(f=>f.level===level),upper=project.architecture.floors.find(f=>f.level===level+1);
  if(lower?.walls.some(w=>w.source!=='exterior'&&!w.open&&g.footprints.some(r=>crosses(w,r))))return 'The stair would run through a wall.';
  if(upper?.walls.some(w=>w.source!=='exterior'&&!w.open&&g.openings.some(r=>crosses(w,r))))return 'A wall upstairs crosses the stair opening.';
  for(const f of project.architecture.floors)for(const other of f.stairs??[]){
    if(other.id===ignoreId)continue;const o=stairGeometry(s,f.level,other);
    const any=(as,bs)=>as.some(x=>bs.some(y=>overlaps(x,y)));
    if(f.level===level&&any(o.footprints,g.footprints))return 'Two stairs would overlap.';
    if(f.level===level+1&&any(o.footprints,g.openings))return 'The stair opening would cut into the next stair up.';
    if(f.level===level-1&&any(o.openings,g.footprints))return 'This stair would stand in the opening of the stair below.';
  }
  return null;
}

// Where a homeowner expects a stair: in a hall or living space, not through a bathroom or bedroom.
const roomScore={other:40,living:30,dining:20,office:10,kitchen:5,laundry:0,garage:0,closet:-30,bedroom:-25,bath:-40};
function roomOf(floor,r){
  const hit=(floor?.rooms??[]).filter(room=>polygonRectangles(room.polygon).some(q=>overlaps(q,r)));
  return hit.length===1&&inside(r,polygonRectangles(hit[0].polygon))?{room:hit[0],whole:true}:{room:hit[0]??null,whole:hit.length===0};
}
/**
 * The best place for a stair from `level` to the floor above: against a wall, inside one room on each
 * floor, in a hall or living space, clear of walls on both floors. Returns a stair without an id, or null.
 */
export function autoPlaceStair(project,level,{width=STAIR_RULES.widthIn,keep={}}={}){
  const s=project.shell,enclosure=effectiveEnclosure(shellAtLevel(s,level)),xs=enclosure.map(p=>p[0]),ys=enclosure.map(p=>p[1]),t=SLAB[s.wallPly]??4.125;
  const box={x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};
  const lower=project.architecture.floors.find(f=>f.level===level),upper=project.architecture.floors.find(f=>f.level===level+1);
  const wallLines={x:new Set(),y:new Set()};
  for(const w of [...(lower?.walls??[]),...(upper?.walls??[])].filter(w=>!w.open)){if(Math.abs(w.a[1]-w.b[1])<EPS)wallLines.y.add(w.a[1]);else wallLines.x.add(w.a[0]);}
  let best=null;
  for(const axis of ['x','y'])for(const dir of [1,-1]){
    const a=alongIndex(axis),c=1-a,lo=a===0?box.x0:box.y0,hi=a===0?box.x1:box.y1,clo=c===0?box.x0:box.y0,chi=c===0?box.x1:box.y1;
    // Across: against a wall line (exterior inner face, or either side of an interior wall), then a plain grid.
    const across=new Set();
    for(const v of wallLines['xy'[c]]){across.add(v+t+width/2);across.add(v-t-width/2);across.add(v+2+width/2);across.add(v-2-width/2);}
    for(let v=clo+width/2+t;v<=chi-width/2-t;v+=24)across.add(v);
    for(const cv of across){if(cv-width/2<clo-EPS||cv+width/2>chi+EPS)continue;
      for(let u=lo+t;u<=hi-t;u+=12){
        const stair={point:a===0?[u,cv]:[cv,u],axis,dir,width,...keep};
        if(stairProblem(project,level,stair,{ignoreId:null}))continue;
        const g=stairGeometry(s,level,stair),down=roomOf(lower,g.footprint),up=roomOf(upper,g.opening);
        const againstWall=[...wallLines['xy'[c]]].some(v=>Math.abs(Math.abs(cv-v)-width/2-t)<1||Math.abs(Math.abs(cv-v)-width/2-2)<1);
        const score=(againstWall?100:0)+(down.whole?20:-30)+(up.whole?20:-30)+(roomScore[down.room?.use]??10)+(roomScore[up.room?.use]??10)
          // Keep the bottom of the stair away from the front door end of the house.
          -(Math.abs(u-lo)<36?5:0);
        if(!best||score>best.score)best={score,stair};
      }
    }
  }
  return best?.stair??null;
}

/**
 * The stair as asked for if it fits, otherwise the closest position that does with the same direction and
 * width: on a 6″ grid around the asked-for point, plus snug against nearby walls. Null if nothing fits nearby.
 */
export function fitStairNear(project,level,stair,{radius=120,step=6}={}){
  if(!stairProblem(project,level,stair))return stair;
  const a=alongIndex(stair.axis),c=1-a,w=stair.width,t=SLAB[project.shell.wallPly]??4.125,p=stair.point;
  const across=new Set(),along=new Set();
  for(let d=-radius;d<=radius;d+=step){across.add(p[c]+d);along.add(p[a]+d);}
  for(const f of project.architecture.floors.filter(f=>f.level===level||f.level===level+1))for(const wl of f.walls){
    const horizontal=Math.abs(wl.a[1]-wl.b[1])<EPS,v=horizontal?wl.a[1]:wl.a[0];
    if((horizontal?1:0)===c){for(const off of [t+w/2,2+w/2])for(const sgn of [1,-1])if(Math.abs(v+sgn*off-p[c])<=radius)across.add(v+sgn*off);}
  }
  const candidates=[];
  for(const u of along)for(const v of across){const q=[0,0];q[a]=u;q[c]=v;candidates.push({d:Math.hypot(u-p[a],v-p[c]),q});}
  candidates.sort((x,y)=>x.d-y.d);
  for(const {q} of candidates){const next={...stair,point:q};if(!stairProblem(project,level,next))return next;}
  return null;
}

/** Display boxes for the steps of a stair, in world inches, standing on the lower floor at baseZ. */
export function stairBoxes(shell,level,stair,baseZ){
  return stairGeometry(shell,level,stair).steps.map(step=>({x0:step.x0,x1:step.x1,y0:step.y0,y1:step.y1,z0:baseZ,z1:baseZ+step.top}));
}
/** The same stair turned, reversed or reshaped, keeping the middle of its footprint where it was. */
export function reshapedStair(shell,level,stair,patch){
  const g=stairGeometry(shell,level,stair),next={...stair,...patch},h=stairGeometry(shell,level,next);
  const mid=r=>[(r.x0+r.x1)/2,(r.y0+r.y1)/2],[a,b]=[mid(g.footprint),mid(h.footprint)];
  return {...next,point:[next.point[0]+a[0]-b[0],next.point[1]+a[1]-b[1]].map(v=>Math.round(v*8)/8)};
}

/** The stair turned a quarter turn counter-clockwise in plan, in place. */
export function turnedStair(shell,level,stair){
  return reshapedStair(shell,level,stair,stair.axis==='x'?{axis:'y',dir:stair.dir}:{axis:'x',dir:-stair.dir});
}
/**
 * The stair walked the other way: it starts where it used to arrive, a turning stair turns the other way, and it covers
 * the same floor.
 */
export function reversedStair(shell,level,stair){
  const g=stairGeometry(shell,level,stair),last=g.path.at(-1),before=g.path.at(-2);
  const d=[Math.sign(Math.round(before[0]-last[0])),Math.sign(Math.round(before[1]-last[1]))],axis=d[0]?'x':'y';
  const next={...stair,point:last.map(v=>Math.round(v*8)/8),axis,dir:d[0]||d[1]};
  if(g.turn)next.shape=g.turn>0?'right':'left';
  if(g.landingAt)next.landingAt=g.risers-g.landingAt;
  return next;
}

/**
 * A straight stair placed where the owner clicked: centred on the point, running whichever way fits best (the longer
 * room direction first), slid to the nearest spot that fits. Returns a stair without an id, or {reason}.
 */
export function stairAt(project,level,point,{width=STAIR_RULES.widthIn}={}){
  if(level>=project.shell.storyHeights.length)return {reason:'The top floor has no floor above to climb to.'};
  const s=project.shell,ways=[['x',1],['x',-1],['y',1],['y',-1]];let best=null;
  for(const [axis,dir] of ways){
    const probe={point:[...point],axis,dir,width},g=stairGeometry(s,level,probe),mid=[(g.footprint.x0+g.footprint.x1)/2,(g.footprint.y0+g.footprint.y1)/2];
    const want={...probe,point:[point[0]+point[0]-mid[0],point[1]+point[1]-mid[1]].map(v=>Math.round(v))};
    const fit=fitStairNear(project,level,want,{radius:120});if(!fit)continue;
    const d=Math.hypot(fit.point[0]-want.point[0],fit.point[1]-want.point[1]);if(!best||d<best.d-1e-6)best={d,stair:fit};
  }
  return best?best.stair:{reason:'There is no room for a stair near there. Try a bigger open space.'};
}
