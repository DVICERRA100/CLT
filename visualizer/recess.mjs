// Pure gable-end recess domains. All dimensions and world coordinates are inches.
// These domains replace end walls and interstory floors before stock panelization.
// The roof and the original full-length side walls are deliberately not generated here.
import {isCustomFootprint,occupiedRectangles,expandedFootprintRectangles,shellAtLevel,slabParts,deckEdges,rectangleIntersection,recessCutRectangles,hasFloorOutlines} from './footprint.mjs';
const EPS = 1e-8;
const ENDS = ['front', 'back'];
export const emptyRecess = Object.freeze({front: null, back: null});

function fields(value, expected, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !expected.includes(key)) ||
      expected.some(key => !Object.hasOwn(value, key))) throw Error(`${label}: unsupported or missing fields`);
}
function number(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(`${label}: enter a finite number of inches`);
}
const near = (a, b) => Math.abs(a - b) <= EPS;
const active = state => ENDS.some(end => state.recess[end] !== null);

export function cloneRecess(recess) {
  return Object.fromEntries(ENDS.map(end => [end, recess[end] === null ? null : {
    ...recess[end], segment: recess[end].segment === null ? null : {...recess[end].segment},
  }]));
}

export function validateRecess(state, wallThickness) {
  fields(state.recess, ENDS, 'Gable-end recess');
  number(wallThickness, 'Recess wall thickness');
  if (wallThickness <= 0) throw Error('Recess wall thickness must be positive');
  if (!active(state)) return state.recess;
  const U = state.ridge === 'length' ? state.length : state.width;
  const V = state.ridge === 'length' ? state.width : state.length;
  const t = wallThickness;
  const ranges = {};
  for (const end of ENDS) {
    const spec = state.recess[end];
    if (spec === null) continue;
    const label = `${end === 'front' ? 'Front' : 'Back'} recess`;
    fields(spec, ['depth', 'segment', 'balconyFloor', 'accessRequired', ...(Object.hasOwn(spec, 'startFloor') ? ['startFloor'] : [])], label);
    // A setback that starts on an upper floor: the floors below keep this end, and the setback floor's slab over the
    // strip is a balcony deck on top of the enclosed floor below.
    if (Object.hasOwn(spec, 'startFloor')) {
      if (!Number.isInteger(spec.startFloor) || spec.startFloor < 2 || spec.startFloor > state.storyHeights.length)
        throw Error(`${label}: start the setback on an existing upper floor (2–${state.storyHeights.length})`);
      if (spec.balconyFloor !== spec.startFloor) throw Error(`${label}: a setback over an enclosed floor is a balcony on the floor where it starts`);
    }
    number(spec.depth, `${label} depth`);
    if (spec.depth <= EPS || spec.depth + 2 * t >= U - EPS)
      throw Error(`${label} depth must be positive and leave interior clearance before the opposite end wall`);
    if (spec.accessRequired !== true) throw Error(`${label}: accessRequired must remain true; access is unresolved and no opening is generated`);
    if (spec.balconyFloor !== null && (!Number.isInteger(spec.balconyFloor) || spec.balconyFloor < 2 || spec.balconyFloor > state.storyHeights.length))
      throw Error(`${label} balcony: select an existing upper floor (2–${state.storyHeights.length}) or no balcony`);
    let a = 0, b = V;
    if (spec.segment !== null) {
      fields(spec.segment, ['start', 'width'], `${label} segment`);
      number(spec.segment.start, `${label} segment start`);
      number(spec.segment.width, `${label} segment width`);
      a = spec.segment.start; b = a + spec.segment.width;
      if (a < 0 || spec.segment.width <= 0 || b > V)
        throw Error(`${label} segment must lie inside the exterior cross-ridge footprint`);
      if ((a > EPS && a < t - EPS) || (b < V - EPS && V - b < t - EPS))
        throw Error(`${label} segment must meet a side wall or leave at least one wall thickness outside the segment`);
    }
    const clearStart = near(a, 0) ? t : a + t;
    const clearEnd = near(b, V) ? V - t : b - t;
    if (clearEnd - clearStart <= EPS)
      throw Error(`${label} segment must leave positive clear width between side/return walls`);
    ranges[end] = {a, b, depth: spec.depth};
  }
  if (ranges.front && ranges.back &&
      Math.min(ranges.front.b, ranges.back.b) - Math.max(ranges.front.a, ranges.back.a) > EPS &&
      ranges.front.depth + ranges.back.depth + 2 * t >= U - EPS)
    throw Error('Front and back recesses intersect or leave no interior clearance between their facade walls');
  return state.recess;
}

function clean(polygon) {
  const same = (a, b) => a.every((value, i) => near(value, b[i]));
  const result = polygon.filter((point, i) => !i || !same(point, polygon[i - 1]));
  if (result.length > 1 && same(result[0], result.at(-1))) result.pop();
  return result;
}
function source(end, part) {
  return {kind: 'conceptual_geometry', feature: 'gable_end_recess', end, part,
    interpretation: 'Conceptual facade setback and exact corner ownership; roof/floor bearing, fastening, access and structural capacity require engineering'};
}
function mergeIntervals(intervals) {
  const result = [];
  for (const [lo, hi] of [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (hi - lo <= EPS) continue;
    if (result.length && lo <= result.at(-1)[1] + EPS) result.at(-1)[1] = Math.max(hi, result.at(-1)[1]);
    else result.push([lo, hi]);
  }
  return result;
}

// Partition only across the chosen strong axis. Each rectangle spans the entire
// connected floor interval in that direction; no cross-span splice is introduced.
export function partitionFloor(U, V, t, removals, strongAlongU) {
  const bounds = {u0: t, u1: U - t, v0: t, v1: V - t};
  const w0 = strongAlongU ? bounds.v0 : bounds.u0;
  const w1 = strongAlongU ? bounds.v1 : bounds.u1;
  const l0 = strongAlongU ? bounds.u0 : bounds.v0;
  const l1 = strongAlongU ? bounds.u1 : bounds.v1;
  const projected = removals.map(r => strongAlongU
    ? {w0: Math.max(w0, r.v0), w1: Math.min(w1, r.v1), l0: Math.max(l0, r.u0), l1: Math.min(l1, r.u1)}
    : {w0: Math.max(w0, r.u0), w1: Math.min(w1, r.u1), l0: Math.max(l0, r.v0), l1: Math.min(l1, r.v1)})
    .filter(r => r.w1 - r.w0 > EPS && r.l1 - r.l0 > EPS);
  const breaks = [...new Set([w0, w1, ...projected.flatMap(r => [r.w0, r.w1])])].sort((a, b) => a - b);
  const strips = [];
  for (let i = 0; i < breaks.length - 1; i++) {
    const a = breaks[i], b = breaks[i + 1];
    if (b - a <= EPS) continue;
    const middle = (a + b) / 2;
    const cuts = mergeIntervals(projected.filter(r => middle > r.w0 - EPS && middle < r.w1 + EPS).map(r => [r.l0, r.l1]));
    const spans = []; let cursor = l0;
    for (const [start, end] of cuts) { if (start - cursor > EPS) spans.push([cursor, start]); cursor = Math.max(cursor, end); }
    if (l1 - cursor > EPS) spans.push([cursor, l1]);
    const previous = strips.at(-1);
    if (previous && previous.spans.length === spans.length && spans.every((span, j) => span.every((value, k) => near(value, previous.spans[j][k])))) previous.w1 = b;
    else strips.push({w0: a, w1: b, spans});
  }
  return strips.flatMap(strip => strip.spans.map(([a, b]) => strongAlongU
    ? {u0: a, u1: b, v0: strip.w0, v1: strip.w1}
    : {u0: strip.w0, u1: strip.w1, v0: a, v1: b}));
}

// The same occupied interior union is used for floors and support footprints,
// including a one-story building without an interstory slab. Balconies are excluded.
export function createOccupiedPlanDomains(state, {wallThickness:t, storyIndex=null} = {}) {
  validateRecess(state,t);
  const setBack=spec=>storyIndex===null||(spec.startFloor??1)<=storyIndex+1;
  // A drawn outline: each story's own outline (a setback that starts higher up leaves the floors below it whole).
  if(isCustomFootprint(state))return occupiedRectangles(storyIndex===null?state:shellAtLevel(state,storyIndex+1),{wallInsetIn:t,axis:state.floorAxis}).map((r,index)=>({
    ...r,id:`occupied-plan-${index+1}`,polygon:[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]],
    localBounds:state.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1},
  }));
  const U=state.ridge==='length'?state.length:state.width,V=state.ridge==='length'?state.width:state.length,removals=[];
  for(const end of ENDS) {
    const spec=state.recess[end];if(spec===null||!setBack(spec))continue;
    const a=spec.segment===null?0:spec.segment.start,b=spec.segment===null?V:a+spec.segment.width;
    const interiorU=end==='front'?spec.depth+t:U-spec.depth-t;
    removals.push({u0:end==='front'?t:interiorU,u1:end==='front'?interiorU:U-t,v0:Math.max(t,a),v1:Math.min(V-t,b)});
  }
  return partitionFloor(U,V,t,removals,state.floorAxis===state.ridge).map((r,i)=>{
    const x0=state.ridge==='length'?r.u0:r.v0,x1=state.ridge==='length'?r.u1:r.v1,
      y0=state.ridge==='length'?r.v0:r.u0,y1=state.ridge==='length'?r.v1:r.u1;
    return {id:`occupied-plan-${i+1}`,x0,x1,y0,y1,localBounds:{...r},polygon:[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]};
  });
}

export function createRecessDomains(state, context) {
  const {wallThickness: t, floorThickness: ft, stories, eaveZ, roofClips} = context;
  validateRecess(state, t);
  if (!active(state)) return {active: false, wallDomains: [], floorDomains: [], balconyDomains: [], ends: [], guardOutlines: [], review: [], structuralApproval: false};
  if(isCustomFootprint(state)) {
    // Keep the legacy setback/balcony inputs and datum interpretations, then clip
    // their decks against the requested custom outline. Exterior walls and floors
    // come from the composed enclosure producer rather than rectangular facades.
    const legacy=createRecessDomains({...state,footprint:null},context);
    const raw=expandedFootprintRectangles(state,{xOutsetIn:0,yOutsetIn:0,axis:state.floorAxis});
    const balconyDomains=[];
    // Decks of setbacks over enclosed floors are worked out from the floors' own outlines below.
    const enclosedEnd=end=>Boolean(state.recess[end]?.startFloor);
    for(const deck of legacy.balconyDomains.filter(deck=>!enclosedEnd(deck.source.end))) {
      const x0=Math.min(...deck.polygon.map(p=>p[0])),x1=Math.max(...deck.polygon.map(p=>p[0]));
      const y0=Math.min(...deck.polygon.map(p=>p[1])),y1=Math.max(...deck.polygon.map(p=>p[1])),z=deck.polygon[0][2];
      for(const r of raw) {
        const clipped={x0:Math.max(x0,r.x0),x1:Math.min(x1,r.x1),y0:Math.max(y0,r.y0),y1:Math.min(y1,r.y1)};
        if(clipped.x1-clipped.x0<=EPS||clipped.y1-clipped.y0<=EPS)continue;
        const localBounds=state.ridge==='length'?{u0:clipped.x0,u1:clipped.x1,v0:clipped.y0,v1:clipped.y1}:
          {u0:clipped.y0,u1:clipped.y1,v0:clipped.x0,v1:clipped.x1};
        balconyDomains.push({...deck,regionId:`${deck.regionId}-footprint-${balconyDomains.length+1}`,localBounds,
          polygon:[[clipped.x0,clipped.y0,z],[clipped.x1,clipped.y0,z],[clipped.x1,clipped.y1,z],[clipped.x0,clipped.y1,z]],
          source:{...deck.source,interpretation:'The selected legacy balcony intersects the actual custom outline; exposed service, all bearing, connections, edge guards and access remain engineering questions'}});
      }
    }
    const guardOutlines=legacy.guardOutlines.filter(guard=>!enclosedEnd(guard.source.end)).flatMap(guard=>{
      const axis=state.ridge==='length'?0:1,crossAxis=1-axis,position=guard.points[0][axis],z=guard.points[0][2];
      const related=balconyDomains.filter(deck=>deck.floorNumber===guard.floorNumber&&deck.source.end===guard.source.end);
      const intervals=mergeIntervals(related.flatMap(deck=>{
        const along=deck.polygon.map(p=>p[axis]),cross=deck.polygon.map(p=>p[crossAxis]);
        return position>=Math.min(...along)-EPS&&position<=Math.max(...along)+EPS?[[Math.min(...cross),Math.max(...cross)]]:[];
      }));
      return intervals.map(([start,end],index)=>({...guard,id:`${guard.id}-footprint-${index+1}`,
        points:state.ridge==='length'?[[position,start,z],[position,end,z]]:[[start,position,z],[end,position,z]],
        balconyRegionIds:related.map(deck=>deck.regionId)}));
    });
    // A setback over an enclosed floor: its deck is the part of the slab below that the stepped-back floor leaves open,
    // inside the lower floor's walls and on under the new walls; its railing runs along the lower floor's open walls.
    // With per-floor outlines every open top, these included, comes from floor-outlines.mjs.
    for(const end of hasFloorOutlines(state)?[]:ENDS.filter(enclosedEnd)) {
      const spec=state.recess[end],below=spec.startFloor-1,st=stories[below-1],z=st.floorTopZ,cut=recessCutRectangles(state).find(r=>r.end===end);
      const reach={x0:cut.x0-t,x1:cut.x1+t,y0:cut.y0-t,y1:cut.y1+t},rects=rectangleIntersection(slabParts(state,below,{wallInsetIn:t,axis:state.floorAxis}).exposed,[reach],{axis:state.floorAxis});
      const sourceInfo={...source(end,'weather_exposed_balcony'),interpretation:'Exposed CLT balcony over an enclosed floor, from the floors\' own outlines; exposure suitability, support/fastening, guards, waterproofing, drainage and access require engineering'};
      const ids=rects.map((r,i)=>`balcony-${end}-floor-${spec.startFloor}-footprint-${balconyDomains.length+i+1}`);
      rects.forEach((r,i)=>balconyDomains.push({polygon:[[r.x0,r.y0,z],[r.x1,r.y0,z],[r.x1,r.y1,z],[r.x0,r.y1,z]],application:'balcony',layup:state.floorPly,thickness:ft,
        widthAxis:state.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:state.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:state.floorAxis,
        extrusion:[0,0,-ft],clipPlanes:[],regionId:ids[i],storyIndex:st.index,floorNumber:spec.startFloor,
        localBounds:state.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1},source:sourceInfo,status:'conceptual'}));
      deckEdges(shellAtLevel(state,below),shellAtLevel(state,spec.startFloor),rects,{wallInsetIn:t}).forEach((g,i)=>guardOutlines.push({
        id:`guard-${end}-floor-${spec.startFloor}-footprint-${i+1}`,application:'guard',points:g.points.map(p=>[...p,z]),storyIndex:st.index,floorNumber:spec.startFloor,
        outlineOnly:true,heightIn:null,volumeIn3:null,hardwareCount:null,source:sourceInfo,status:'unresolved',balconyRegionIds:ids,
        interpretation:'Open balcony edge at slab datum; required guard height, sections, attachment and hardware are unresolved'}));
    }
    const cells=occupiedRectangles(state,{wallInsetIn:t,axis:state.floorAxis});
    const baseCells=occupiedRectangles({...state,recess:{front:null,back:null}},{wallInsetIn:t,axis:state.floorAxis});
    const cellArea=rects=>rects.reduce((sum,r)=>sum+(r.x1-r.x0)*(r.y1-r.y0),0);
    const missingDecks=legacy.balconyDomains.filter(deck=>!balconyDomains.some(part=>part.floorNumber===deck.floorNumber&&part.source.end===deck.source.end));
    return {...legacy,wallDomains:[],floorDomains:[],balconyDomains,guardOutlines,
      occupiedPlanDomains:createOccupiedPlanDomains(state,{wallThickness:t}),floorAreaPerLevelIn2:cellArea(cells),
      floorAreaRemovedPerLevelIn2:cellArea(baseCells)-cellArea(cells),
      balconyAreaIn2:balconyDomains.reduce((sum,deck)=>sum+(deck.localBounds.u1-deck.localBounds.u0)*(deck.localBounds.v1-deck.localBounds.v0),0),
      review:['Legacy setbacks are subtracted from the requested custom outline before occupied wall inset; selected balconies are clipped to that outline and retain their original story datums.',
        'Roof coverage follows the requested outline and explicit overhangs; existing setbacks remain roof-covered concepts without bearing or cantilever approval.',
        'New exterior corners, return-wall joints and floor-domain interfaces have no designed connections; source applicability and engineering remain unresolved.',
        ...(balconyDomains.length?['Weather-exposed balcony suitability, supports, guard edges, waterproofing, drainage and safe access require engineering; outlines provide no guard quantity or approval.']:[]),
        ...(missingDecks.length?['A selected balcony lies wholly outside the requested custom outline; its canonical selection is retained, with no deck volume in the absent wing.']:[]),
        'Access is a requirement flag only. No door or window opening is generated.'],structuralApproval:false};
  }
  number(ft, 'Recess floor thickness'); number(eaveZ, 'Recess eave elevation');
  if (ft <= 0 || !Array.isArray(stories) || stories.length !== state.storyHeights.length || !Array.isArray(roofClips))
    throw Error('Recess geometry needs matching story records, positive floor thickness and roof clip planes');
  const U = state.ridge === 'length' ? state.length : state.width;
  const V = state.ridge === 'length' ? state.width : state.length;
  const world = (u, v, z) => state.ridge === 'length' ? [u, v, z] : [v, u, z];
  const vector = world;
  const heightAt = typeof context.heightAt==='function'?context.heightAt:(u,v)=>{
    const p=world(u,v,0);return Math.min(...roofClips.map(c=>(c.constant-c.normal[0]*p[0]-c.normal[1]*p[1])/c.normal[2]));
  };
  function profilePoints(u0,v0,u1,v1) {
    const p=world(u0,v0,0),q=world(u1,v1,0),breaks=[0,1];
    for(let i=0;i<roofClips.length;i++)for(let j=i+1;j<roofClips.length;j++) {
      const a=roofClips[i],b=roofClips[j],n=a.normal.map((v,k)=>v/a.normal[2]-b.normal[k]/b.normal[2]),c=a.constant/a.normal[2]-b.constant/b.normal[2];
      const d=n[0]*(q[0]-p[0])+n[1]*(q[1]-p[1]);
      if(Math.abs(d)>EPS) {const f=(c-n[0]*p[0]-n[1]*p[1])/d;if(f>EPS&&f<1-EPS)breaks.push(f);}
    }
    return [...new Set(breaks)].sort((a,b)=>a-b).map(f=>{
      const u=u0+(u1-u0)*f,v=v0+(v1-v0)*f;return world(u,v,heightAt(u,v));
    });
  }
  function roofMaximum(u0,u1,v0,v1) {
    const p=world(u0,v0,0),q=world(u1,v1,0),bounds={x0:Math.min(p[0],q[0]),x1:Math.max(p[0],q[0]),y0:Math.min(p[1],q[1]),y1:Math.max(p[1],q[1])};
    const points=[[bounds.x0,bounds.y0],[bounds.x1,bounds.y0],[bounds.x1,bounds.y1],[bounds.x0,bounds.y1]],
      linear=roofClips.map(c=>({a:-c.normal[0]/c.normal[2],b:-c.normal[1]/c.normal[2],c:c.constant/c.normal[2]}));
    const inside=(x,y)=>x>=bounds.x0-EPS&&x<=bounds.x1+EPS&&y>=bounds.y0-EPS&&y<=bounds.y1+EPS;
    for(let i=0;i<linear.length;i++)for(let j=i+1;j<linear.length;j++) {
      const a=linear[i].a-linear[j].a,b=linear[i].b-linear[j].b,c=linear[j].c-linear[i].c;
      for(const x of [bounds.x0,bounds.x1])if(Math.abs(b)>EPS){const y=(c-a*x)/b;if(inside(x,y))points.push([x,y]);}
      for(const y of [bounds.y0,bounds.y1])if(Math.abs(a)>EPS){const x=(c-b*y)/a;if(inside(x,y))points.push([x,y]);}
      for(let k=j+1;k<linear.length;k++) {
        const d=linear[i].a-linear[k].a,e=linear[i].b-linear[k].b,f=linear[k].c-linear[i].c,det=a*e-b*d;
        if(Math.abs(det)>EPS){const x=(c*e-b*f)/det,y=(a*f-c*d)/det;if(inside(x,y))points.push([x,y]);}
      }
    }
    return Math.max(...points.map(([x,y])=>Math.min(...linear.map(p=>p.a*x+p.b*y+p.c))));
  }
  const wallDomains = [], floorDomains = [], balconyDomains = [], ends = [], guardOutlines = [], removals = [];
  const wallData = (end, part, regionId, st, extrusion, widthAxis) => ({
    application: 'wall', layup: state.wallPly, thickness: t,
    widthAxis, lengthAxis: [0, 0, 1], strongAxis: 'vertical', extrusion,
    clipPlanes: st.index === stories.length - 1 ? roofClips : [], regionId,
    storyIndex: st.index, source: source(end, part), status: 'conceptual',
  });
  function facade(end, u, v0, v1, st, part, tag) {
    if (v1 - v0 <= EPS) return;
    const extrusion = vector(end === 'front' ? t : -t, 0, 0);
    const regionId = `story-${st.index + 1}-end-${end}-${tag}`;
    const polygon = [world(u, v0, st.baseZ), world(u, v1, st.baseZ), world(u, v1, st.wallTopZ), world(u, v0, st.wallTopZ)];
    const topStory=st.index===stories.length-1,topLine=topStory?profilePoints(u,v0,u,v1):[],
      blankTop=topStory?roofMaximum(Math.min(u,u+(end==='front'?t:-t)),Math.max(u,u+(end==='front'?t:-t)),v0,v1):st.wallTopZ,
      infill=topStory&&topLine.some(p=>p[2]>eaveZ+EPS);
    const rawDomain=topStory&&!infill&&blankTop>st.wallTopZ+EPS?
      [world(u,v0,st.baseZ),world(u,v1,st.baseZ),world(u,v1,blankTop),world(u,v0,blankTop)]:null;
    wallDomains.push({polygon,...(rawDomain?{rawDomain}:{}),...wallData(end,part,regionId,st,extrusion,vector(0,1,0))});
    if (st.index === stories.length - 1) {
      const top = clean([world(u,v0,eaveZ),world(u,v1,eaveZ),...topLine.reverse()]);
      if(top.length>=3&&top.some(p=>p[2]>eaveZ+EPS))wallDomains.push({polygon:top,
        ...(blankTop>Math.max(...top.map(p=>p[2]))+EPS?{rawDomain:[world(u,v0,eaveZ),world(u,v1,eaveZ),world(u,v1,blankTop),world(u,v0,blankTop)]}:{}),
        ...wallData(end,part,`roof-infill-end-${end}-${tag}`,st,extrusion,vector(0,1,0)),application:'gable'});
    }
  }
  function returned(end, v, inwardV, u0, u1, st, tag) {
    const top = st.index === stories.length - 1;
    const topLine=top?profilePoints(u0,v,u1,v):[world(u0,v,st.wallTopZ),world(u1,v,st.wallTopZ)];
    const blankTop=top?Math.max(st.wallTopZ,roofMaximum(u0,u1,Math.min(v,v+inwardV),Math.max(v,v+inwardV))):st.wallTopZ;
    const polygon=clean([world(u0,v,st.baseZ),world(u1,v,st.baseZ),...topLine.reverse()]);
    const rawDomain = [world(u0, v, st.baseZ), world(u1, v, st.baseZ), world(u1, v, blankTop), world(u0, v, blankTop)];
    wallDomains.push({polygon, rawDomain, ...wallData(end, 'return_wall', `story-${st.index + 1}-return-${end}-${tag}`, st, vector(0, inwardV, 0), vector(1, 0, 0))});
  }
  // Per slab (by the story below it): the ends whose setback strip is outside at that slab.
  const slabRemovals = stories.map(() => []);
  for (const end of ENDS) {
    const spec = state.recess[end], originalU = end === 'front' ? 0 : U;
    if (spec === null) {
      for (const st of stories) facade(end, originalU, t, V - t, st, 'original_end', 'original');
      continue;
    }
    const a = spec.segment === null ? 0 : spec.segment.start;
    const b = spec.segment === null ? V : a + spec.segment.width;
    const lowerReturn = !near(a, 0), upperReturn = !near(b, V);
    const clearStart = lowerReturn ? a + t : t;
    const clearEnd = upperReturn ? b - t : V - t;
    const facadeU = end === 'front' ? spec.depth : U - spec.depth;
    const interiorU = facadeU + (end === 'front' ? t : -t);
    const u0 = end === 'front' ? 0 : interiorU, u1 = end === 'front' ? interiorU : U;
    const start = spec.startFloor ?? 1;
    for (const st of stories) {
      // Below the setback this end stays where it was.
      if (st.index + 1 < start) { facade(end, originalU, t, V - t, st, 'original_end', 'original'); continue; }
      if (lowerReturn) facade(end, originalU, t, a, st, 'original_end_wing', 'wing-low');
      if (upperReturn) facade(end, originalU, b, V - t, st, 'original_end_wing', 'wing-high');
      facade(end, facadeU, clearStart, clearEnd, st, 'setback_facade', 'recess');
      if (lowerReturn) returned(end, clearStart, -t, u0, u1, st, 'low');
      if (upperReturn) returned(end, clearEnd, t, u0, u1, st, 'high');
    }
    const removal = {u0: end === 'front' ? t : interiorU, u1: end === 'front' ? interiorU : U - t,
      v0: Math.max(t, a), v1: Math.min(V - t, b)};
    removals.push(removal);
    // A slab is cut where the story below it is set back too, and at the floor where the setback starts (that strip is
    // the deck instead).
    stories.forEach((st, i) => { if (st.index + 2 >= start) slabRemovals[i].push(removal); });
    ends.push({end, depth: spec.depth, segment: spec.segment === null ? null : {...spec.segment},
      exteriorSegment: [a, b], clearRecess: [clearStart, clearEnd], clearWidthIn: clearEnd - clearStart,
      originalPlaneU: originalU, facadePlaneU: facadeU, interiorPlaneU: interiorU,
      balconyFloor: spec.balconyFloor, accessRequired: true, accessOpeningGenerated: false,
      roofSupportApproval: false, balconySupportApproval: false, weatherExposureApproval: false});
    if (spec.balconyFloor !== null) {
      const st = stories[spec.balconyFloor - 2], z = st.floorTopZ;
      if (!Number.isFinite(z)) throw Error('Selected balcony floor needs an interstory slab datum');
      // Over an enclosed floor the deck is that floor's roof: inside the end walls below, across the whole strip, and
      // on under the new facade so it stands on the deck.
      const enclosedBelow = start > 1;
      const deckU0 = end === 'front' ? (enclosedBelow ? t : 0) : (enclosedBelow ? interiorU : facadeU), deckU1 = end === 'front' ? (enclosedBelow ? interiorU : facadeU) : (enclosedBelow ? U - t : U);
      const deckV0 = enclosedBelow ? removal.v0 : clearStart, deckV1 = enclosedBelow ? removal.v1 : clearEnd;
      const polygon = [world(deckU0, deckV0, z), world(deckU1, deckV0, z), world(deckU1, deckV1, z), world(deckU0, deckV1, z)];
      const sourceInfo = {...source(end, 'weather_exposed_balcony'), interpretation: 'Exposed CLT balcony geometry only; material exposure suitability, support/fastening, guards, waterproofing, drainage and access require engineering'};
      balconyDomains.push({polygon, application: 'balcony', layup: state.floorPly, thickness: ft,
        widthAxis: state.floorAxis === 'length' ? [0, 1, 0] : [1, 0, 0],
        lengthAxis: state.floorAxis === 'length' ? [1, 0, 0] : [0, 1, 0], strongAxis: state.floorAxis,
        extrusion: [0, 0, -ft], clipPlanes: [], regionId: `balcony-${end}-floor-${spec.balconyFloor}`,
        storyIndex: st.index, floorNumber: spec.balconyFloor, localBounds: {u0: deckU0, u1: deckU1, v0: deckV0, v1: deckV1},
        source: sourceInfo, status: 'conceptual'});
      guardOutlines.push({id: `guard-${end}-floor-${spec.balconyFloor}`, application: 'guard',
        points: [world(originalU, deckV0, z), world(originalU, deckV1, z)],
        storyIndex: st.index, floorNumber: spec.balconyFloor, outlineOnly: true, heightIn: null,
        volumeIn3: null, hardwareCount: null, source: sourceInfo, status: 'unresolved',
        interpretation: 'Open balcony edge at slab datum; required guard height, sections, attachment and hardware are unresolved'});
    }
  }
  const rectangles = partitionFloor(U, V, t, removals, state.floorAxis === state.ridge);
  for (const st of stories) if (st.floorTopZ !== null) {
    const own = slabRemovals[st.index].length === removals.length ? rectangles : partitionFloor(U, V, t, slabRemovals[st.index], state.floorAxis === state.ridge);
    own.forEach((r, i) => floorDomains.push({
      polygon: [world(r.u0, r.v0, st.floorTopZ), world(r.u1, r.v0, st.floorTopZ), world(r.u1, r.v1, st.floorTopZ), world(r.u0, r.v1, st.floorTopZ)],
      application: 'floor', layup: state.floorPly, thickness: ft,
      widthAxis: state.floorAxis === 'length' ? [0, 1, 0] : [1, 0, 0],
      lengthAxis: state.floorAxis === 'length' ? [1, 0, 0] : [0, 1, 0], strongAxis: state.floorAxis,
      extrusion: [0, 0, -ft], clipPlanes: [], regionId: `floor-${st.index + 1}-recess-region-${i + 1}`,
      storyIndex: st.index, localBounds: {...r}, source: {...source(null, 'interior_floor'),
        interpretation: 'Interstory slab follows the recessed enclosure; each domain spans its connected strong-axis interval, without cross-span splices; bearing and fasteners require engineering'}, status: 'conceptual',
    }));
  }
  const floorAreaPerLevelIn2 = rectangles.reduce((n, r) => n + (r.u1 - r.u0) * (r.v1 - r.v0), 0);
  const balconyAreaIn2 = balconyDomains.reduce((n, d) => n + (d.localBounds.u1 - d.localBounds.u0) * (d.localBounds.v1 - d.localBounds.v0), 0);
  return {active: true, wallDomains, floorDomains, balconyDomains, ends, guardOutlines,
    occupiedPlanDomains:createOccupiedPlanDomains(state,{wallThickness:t}),
    floorAreaPerLevelIn2, floorAreaRemovedPerLevelIn2: (U - 2 * t) * (V - 2 * t) - floorAreaPerLevelIn2,
    balconyAreaIn2, structuralApproval: false,
    review: ['End setbacks apply to every story. The original roof and full-length side walls remain; roof support over each recess and all return-wall/facade connections require engineering.',
      'Interior floor partition boundaries are unmodeled contacts. Connections at those boundaries require design; selected source profiles apply only to seams within each panelized domain.',
      ...(balconyDomains.length ? ['Weather-exposed CLT balcony suitability, supports/fasteners, guard design, waterproofing, drainage and safe access require engineering. Guard edge outlines carry no assumed height, material volume or hardware count.'] : []),
      'Access is a requirement flag only. No door or window opening is generated.'],
  };
}
