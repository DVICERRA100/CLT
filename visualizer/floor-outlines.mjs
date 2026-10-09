// What a house with per-floor outlines (shell.floorOutlines) exposes. Where an upper floor is smaller than the one below,
// the lower floor's top is open to the sky: by default a balcony deck with a railing outline along its open edges, or a
// low roof when the owner picks Roof for it (floorOutlines[].lowRoofs lists the outside walls of the floor below
// whose open area is a roof; lowRoofPitch, keyed the same way, makes it a shed falling away from the wall above). Where an upper floor is bigger, it overhangs: the slab reaches out under it and the space
// under the overhang is covered, so the floor below's supports can stand there (support-context occupiedDomains).
// Inches, world x/y. Geometry only: exposure, waterproofing, drainage, guards and every support stay engineering
// questions (structuralApproval:false), and no capacity is inferred for any cantilever.
import {hasFloorOutlines,shellAtLevel,slabParts,deckEdges,rectangleBoundaries,polygonRectangles,effectiveEnclosure,rectangleDifference,rectangleUnion} from './footprint.mjs';
const EPS=1e-8;
// The width of the beam under an overhanging floor's outside wall (the app's placeholder glulam, like porch beams).
export const OVERHANG_BEAM_IN=6;
const touches=(a,b)=>Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>=-EPS&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>=-EPS&&(Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>EPS||Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>EPS);
// Rectangles that share an edge form one open area.
function areas(rects){
  const seen=new Set(),out=[];
  rects.forEach((r,i)=>{if(seen.has(i))return;const group=[],stack=[i];seen.add(i);
    while(stack.length){const k=stack.pop();group.push(rects[k]);rects.forEach((q,j)=>{if(!seen.has(j)&&touches(rects[k],q)){seen.add(j);stack.push(j);}});}
    out.push(group);});
  return out;
}
const source=(use,sloped=false)=>({kind:'conceptual_geometry',feature:'floor_outline_exposure',use,
  interpretation:use==='roof'?(sloped?'Low sloped CLT roof (a shed falling away from the wall above) over the part of a floor the floor above leaves open; its high edge rests on a ledger on that wall; drainage, waterproofing, roofing and support require engineering':
    'Low flat CLT roof over the part of a floor the floor above leaves open; drainage, waterproofing, roofing and support require engineering'):
    'Exposed CLT balcony over the part of a floor the floor above leaves open; exposure suitability, support/fastening, guards, waterproofing, drainage and access require engineering'});
// A sloped low roof: a gentle shed by default, steepness from 1 to 6 in 12 (floorOutlines[].lowRoofPitch, keyed like lowRoofs).
export const LOW_ROOF_PITCH=Object.freeze({default:3,min:1,max:6,step:.5});
const boundsOf=rects=>({x0:Math.min(...rects.map(r=>r.x0)),x1:Math.max(...rects.map(r=>r.x1)),y0:Math.min(...rects.map(r=>r.y0)),y1:Math.max(...rects.map(r=>r.y1))});
const areaOf=rects=>rects.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0);
/**
 * Whether an open top can take a shed roof, and how: the part outside the floor above (the strip under that floor's wall
 * stays flat, the wall stands on it) must be one rectangle with the floor above along exactly one whole side. The roof
 * falls away from that wall (`dir`) to the floor below's wall opposite, where its top is level with the slab (`eave`, the
 * coordinate along dir). Returns null when the open top turns a corner or the floor above is beside it on more sides.
 */
export function lowRoofSlope(rects,upper){
  const enclosure=polygonRectangles(effectiveEnclosure(upper)),open=rectangleDifference(rects,enclosure);if(!open.length)return null;
  const r=boundsOf(open);if(Math.abs(areaOf(open)-(r.x1-r.x0)*(r.y1-r.y0))>1)return null;
  // How much of each side has the floor above just past it.
  const beside=(q,at,lo,hi)=>enclosure.filter(e=>q===0?e.x0<at&&e.x1>at:e.y0<at&&e.y1>at).map(e=>q===0?[Math.max(lo,e.y0),Math.min(hi,e.y1)]:[Math.max(lo,e.x0),Math.min(hi,e.x1)]).filter(([a,b])=>b>a).reduce((n,[a,b])=>n+b-a,0);
  const sides=[{dir:[1,0],len:r.y1-r.y0,cover:beside(0,r.x0-.5,r.y0,r.y1)},{dir:[-1,0],len:r.y1-r.y0,cover:beside(0,r.x1+.5,r.y0,r.y1)},
    {dir:[0,1],len:r.x1-r.x0,cover:beside(1,r.y0-.5,r.x0,r.x1)},{dir:[0,-1],len:r.x1-r.x0,cover:beside(1,r.y1+.5,r.x0,r.x1)}];
  const full=sides.filter(x=>x.cover>=x.len-1),any=sides.filter(x=>x.cover>1);
  if(full.length!==1||any.length!==1)return null;
  const dir=full[0].dir,d=p=>p[0]*dir[0]+p[1]*dir[1],corners=[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];
  return {rect:r,flat:rectangleDifference(rects,open),dir,high:Math.min(...corners.map(d)),eave:Math.max(...corners.map(d))};
}
/** The top of a sloped low roof at plan point p (its top face is level with the slab at the eave). */
export const lowRoofHeight=(slope,z,p)=>z+slope.pitch/12*(slope.eave-(p[0]*slope.dir[0]+p[1]*slope.dir[1]));
/**
 * The open tops of a house with per-floor outlines: one entry per open area on top of each floor, with its deck or low
 * roof domains (ready to panelize), its railing outlines (balconies only) and the floor-below outside walls it is open
 * along. A low roof is flat unless the owner chose a slope for it (lowRoofPitch) and the area can take one
 * (lowRoofSlope); a sloped one is a shed of CLT panels running down the slope, with the floor below's walls along its
 * sides rising to meet it (model.mjs). Houses without per-floor outlines have none.
 */
export function exposedSurfaces(state,{wallThickness:t,floorThickness:ft,stories}){
  const out={areas:[],domains:[],guardOutlines:[]};if(!hasFloorOutlines(state))return out;
  for(const st of stories){if(st.floorTopZ===null)continue;
    const level=st.index+1,above=level+1,parts=slabParts(state,level,{wallInsetIn:t,axis:state.floorAxis});if(!parts.exposed.length)continue;
    const entry=state.floorOutlines.find(f=>f.level===above),lower=shellAtLevel(state,level),upper=shellAtLevel(state,above),roofs=new Set(entry?.lowRoofs??[]),z=st.floorTopZ;
    areas(parts.exposed).forEach((rects,k)=>{
      const edges=deckEdges(lower,upper,rects,{wallInsetIn:t}),wallIds=[...new Set(edges.map(e=>e.edgeId))],use=wallIds.some(id=>roofs.has(id))?'roof':'balcony';
      const id=`open-floor-${level}-${wallIds[0]??k+1}`,shape=lowRoofSlope(rects,upper),chosen=use==='roof'?wallIds.map(w=>entry?.lowRoofPitch?.[w]).find(Number.isFinite)??null:null;
      const slope=chosen&&shape?{...shape,pitch:chosen}:null,edgeList=()=>edges.map(e=>({...e,points:e.points.map(p=>[...p])}));
      if(slope){
        // The shed: one sloped domain outside the floor above, and the flat strip under that floor's wall.
        const k2=slope.pitch/12,cos=1/Math.sqrt(1+k2*k2),r=slope.rect,uphill=[-slope.dir[0],-slope.dir[1]],lengthAxis=[uphill[0]*cos,uphill[1]*cos,k2*cos];
        const width=[-uphill[1],uphill[0],0],widthAxis=width[0]+width[1]<-EPS?width.map(v=>v===0?0:-v):width,regionIds=[`low-roof-floor-${above}-${k+1}-1`,...slope.flat.map((_,j)=>`low-roof-floor-${above}-${k+1}-${j+2}`)];
        const at=p=>[...p,lowRoofHeight(slope,z,p)];
        out.domains.push({polygon:[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]].map(at),application:'balcony',exposedUse:'roof',exposedAreaId:id,lowRoofPitch:slope.pitch,
          layup:state.floorPly,thickness:ft,widthAxis,lengthAxis,strongAxis:'down_slope',extrusion:[0,0,-ft/cos],clipPlanes:[],regionId:regionIds[0],storyIndex:st.index,floorNumber:above,
          localBounds:state.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1},source:source('roof',true),status:'conceptual'});
        slope.flat.forEach((q,j)=>out.domains.push({polygon:[[q.x0,q.y0,z],[q.x1,q.y0,z],[q.x1,q.y1,z],[q.x0,q.y1,z]],application:'balcony',exposedUse:'roof',exposedAreaId:id,
          layup:state.floorPly,thickness:ft,widthAxis:state.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:state.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:state.floorAxis,
          extrusion:[0,0,-ft],clipPlanes:[],regionId:regionIds[j+1],storyIndex:st.index,floorNumber:above,
          localBounds:state.ridge==='length'?{u0:q.x0,u1:q.x1,v0:q.y0,v1:q.y1}:{u0:q.y0,u1:q.y1,v0:q.x0,v1:q.x1},source:source('roof'),status:'conceptual'}));
        out.areas.push({id,level,floorNumber:above,use,wallIds,rects:rects.map(r=>({x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1})),areaIn2:areaOf(rects),regionIds,slopeable:true,pitch:slope.pitch,
          slope:{rect:{...slope.rect},dir:[...slope.dir],eave:slope.eave,high:slope.high,pitch:slope.pitch,z,riseIn:k2*(slope.eave-slope.high)},edges:edgeList()});
        return;
      }
      const regionIds=rects.map((_,j)=>`${use==='roof'?'low-roof':'deck'}-floor-${above}-${k+1}-${j+1}`);
      rects.forEach((r,j)=>out.domains.push({polygon:[[r.x0,r.y0,z],[r.x1,r.y0,z],[r.x1,r.y1,z],[r.x0,r.y1,z]],application:'balcony',exposedUse:use,exposedAreaId:id,
        layup:state.floorPly,thickness:ft,widthAxis:state.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:state.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:state.floorAxis,
        extrusion:[0,0,-ft],clipPlanes:[],regionId:regionIds[j],storyIndex:st.index,floorNumber:above,
        localBounds:state.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1},source:source(use),status:'conceptual'}));
      if(use==='balcony')edges.forEach((g,j)=>out.guardOutlines.push({id:`guard-${id}-${j+1}`,application:'guard',points:g.points.map(p=>[...p,z]),storyIndex:st.index,floorNumber:above,
        outlineOnly:true,heightIn:null,volumeIn3:null,hardwareCount:null,source:{...source(use),end:null},status:'unresolved',balconyRegionIds:regionIds,
        interpretation:'Open balcony edge at slab datum; required guard height, sections, attachment and hardware are unresolved'}));
      out.areas.push({id,level,floorNumber:above,use,wallIds,rects:rects.map(r=>({x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1})),areaIn2:rects.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0),regionIds,
        slopeable:Boolean(shape),pitch:null,...(use==='roof'?{z,edges:edgeList()}:{})});
    });
  }
  return out;
}
/**
 * Overhangs: for each floor that reaches past the floor below, the covered rectangles under it (on the lower story) and
 * the edges of the overhang that need a beam under the upper floor's outside wall, with the corners that need a post
 * down to the ground. An edge along the lower floor's own wall needs neither.
 */
export function overhangs(state,{wallThickness:t}){
  const out=[];if(!hasFloorOutlines(state))return out;
  for(let level=1;level<state.storyHeights.length;level++){
    const parts=slabParts(state,level,{wallInsetIn:t,axis:state.floorAxis});if(!parts.overhang.length)continue;
    const lowerRects=polygonRectangles(effectiveEnclosure(shellAtLevel(state,level)));
    const inLower=(p,strict=true)=>lowerRects.some(r=>strict?p[0]>r.x0+EPS&&p[0]<r.x1-EPS&&p[1]>r.y0+EPS&&p[1]<r.y1-EPS:p[0]>=r.x0-EPS&&p[0]<=r.x1+EPS&&p[1]>=r.y0-EPS&&p[1]<=r.y1+EPS);
    const edges=[];
    // Each overhang edge with open air beyond it (not the floor below) is under the upper floor's outside wall; an end
    // of it that meets the floor below rests on that floor's wall, any other end is an outer corner and needs a post.
    for(const loop of rectangleBoundaries(parts.overhang))loop.forEach((a,i)=>{const b=loop[(i+1)%loop.length],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=[-(b[1]-a[1])/len,(b[0]-a[0])/len],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      if(!inLower([mid[0]-n[0]*.5,mid[1]-n[1]*.5]))edges.push({a:[...a],b:[...b],inward:n,post:[!inLower(a,false),!inLower(b,false)]});});
    // The covered space is split into a band along each open edge, where its beam goes, and the rest, where any other
    // support line for the floor above stops against those beams.
    const bands=edges.map(e=>{const xs=[e.a[0],e.b[0],e.a[0]+e.inward[0]*OVERHANG_BEAM_IN,e.b[0]+e.inward[0]*OVERHANG_BEAM_IN],ys=[e.a[1],e.b[1],e.a[1]+e.inward[1]*OVERHANG_BEAM_IN,e.b[1]+e.inward[1]*OVERHANG_BEAM_IN];
      return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};});
    const plain=r=>({x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1});
    out.push({level,floorNumber:level+1,storyIndex:level-1,covered:rectangleDifference(parts.overhang,bands).map(plain),edgeBands:rectangleUnion(bands).map(plain),edges});
  }
  return out;
}
/**
 * Open air further down: on a house of three or more floors a floor can reach past both floors below it (floor 3 past
 * floors 1 and 2). Under it, below the storey its overhang beams stand in, there is nothing until the ground, so the
 * posts of those beams carry on down through it. For each storey: the part under some floor two or more levels up that
 * is outside this storey's own walls and outside the storey directly above (that part is covered()).
 */
export function openAirBelow(state){
  const out=[],n=state.storyHeights.length;if(!hasFloorOutlines(state)||n<3)return out;
  const enclosure=level=>polygonRectangles(effectiveEnclosure(shellAtLevel(state,level)));
  for(let level=1;level<=n-2;level++){
    const above=[];for(let j=level+2;j<=n;j++)above.push(...enclosure(j));
    const rects=rectangleDifference(above,[...enclosure(level),...enclosure(level+1)]).map(r=>({x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1}));
    if(rects.length)out.push({level,storyIndex:level-1,rects});
  }
  return out;
}

/**
 * The owner's choice for one open top: 'balcony' (deck and railing), 'roof' (a low flat roof) or 'sloped' (a low shed
 * roof falling away from the wall above, at its last steepness or a gentle 3 in 12). It is stored on the floor above as
 * the outside walls below that area is open along (floorOutlines[].lowRoofs, and lowRoofPitch for a slope); that floor
 * gets an entry with the ground floor's outline when it had none.
 */
export function setExposedUse(state,areaId,use,{wallThickness:t}){
  if(!['balcony','roof','sloped'].includes(use))throw Error('Choose a balcony, a flat roof or a sloped roof');
  const area=openTops(state,{wallThickness:t}).find(a=>a.id===areaId);if(!area)throw Error('That open area is no longer there');
  if(use==='sloped'&&!area.slopeable)throw Error('A sloped roof needs an open top along one wall of the floor above; this one turns a corner, so it stays flat');
  if(use==='balcony'&&area.use==='balcony'||use==='roof'&&area.use==='roof'&&area.pitch===null||use==='sloped'&&area.pitch!==null)return state;
  const next=structuredClone(state);let entry=next.floorOutlines.find(f=>f.level===area.floorNumber);
  if(!entry){const own=shellAtLevel(state,area.floorNumber).footprint;entry={level:area.floorNumber,vertices:structuredClone(own.vertices),wallIds:[...own.wallIds]};next.floorOutlines.push(entry);next.floorOutlines.sort((a,b)=>a.level-b.level);}
  const list=new Set(entry.lowRoofs??[]),pitches={...(entry.lowRoofPitch??{})},keep=area.wallIds.map(id=>pitches[id]).find(Number.isFinite)??LOW_ROOF_PITCH.default;
  for(const id of area.wallIds){if(use==='balcony')list.delete(id);else list.add(id);if(use==='sloped')pitches[id]=keep;else delete pitches[id];}
  if(list.size)entry.lowRoofs=[...list].sort();else delete entry.lowRoofs;
  const keys=Object.keys(pitches).filter(id=>list.has(id)).sort();
  if(keys.length)entry.lowRoofPitch=Object.fromEntries(keys.map(id=>[id,pitches[id]]));else delete entry.lowRoofPitch;
  return next;
}
/** A sloped low roof's steepness (in 12), kept within LOW_ROOF_PITCH; the same shell if it is already that. */
export function setLowRoofPitch(state,areaId,pitch,{wallThickness:t}){
  if(!Number.isFinite(pitch))throw Error('Steepness: enter a number');
  const p=Math.min(LOW_ROOF_PITCH.max,Math.max(LOW_ROOF_PITCH.min,Math.round(pitch/LOW_ROOF_PITCH.step)*LOW_ROOF_PITCH.step));
  const area=openTops(state,{wallThickness:t}).find(a=>a.id===areaId);if(!area)throw Error('That open area is no longer there');
  if(area.pitch===null)throw Error('Choose a sloped roof first');if(area.pitch===p)return state;
  const next=structuredClone(state),entry=next.floorOutlines.find(f=>f.level===area.floorNumber);
  for(const id of area.wallIds)if(entry.lowRoofPitch&&Object.hasOwn(entry.lowRoofPitch,id))entry.lowRoofPitch[id]=p;
  return next;
}
/** The open tops of a house (plan geometry only, no heights): id, the floor it is on top of, balcony or roof, area. */
export function openTops(state,{wallThickness:t}){
  const stories=state.storyHeights.map((_,index)=>({index,floorTopZ:index<state.storyHeights.length-1?0:null}));
  return exposedSurfaces(state,{wallThickness:t,floorThickness:1,stories}).areas;
}
