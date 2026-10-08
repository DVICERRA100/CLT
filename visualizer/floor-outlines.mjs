// What a house with per-floor outlines (shell.floorOutlines) exposes. Where an upper floor is smaller than the one below,
// the lower floor's top is open to the sky: by default a balcony deck with a railing outline along its open edges, or a
// low flat roof when the owner picks Roof for it (floorOutlines[].lowRoofs lists the outside walls of the floor below
// whose open area is a roof). Where an upper floor is bigger, it overhangs: the slab reaches out under it and the space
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
const source=use=>({kind:'conceptual_geometry',feature:'floor_outline_exposure',use,
  interpretation:use==='roof'?'Low flat CLT roof over the part of a floor the floor above leaves open; drainage, waterproofing, roofing and support require engineering':
    'Exposed CLT balcony over the part of a floor the floor above leaves open; exposure suitability, support/fastening, guards, waterproofing, drainage and access require engineering'});
/**
 * The open tops of a house with per-floor outlines: one entry per open area on top of each floor, with its deck or low
 * roof domains (ready to panelize), its railing outlines (balconies only) and the floor-below outside walls it is open
 * along. Houses without per-floor outlines have none.
 */
export function exposedSurfaces(state,{wallThickness:t,floorThickness:ft,stories}){
  const out={areas:[],domains:[],guardOutlines:[]};if(!hasFloorOutlines(state))return out;
  for(const st of stories){if(st.floorTopZ===null)continue;
    const level=st.index+1,above=level+1,parts=slabParts(state,level,{wallInsetIn:t,axis:state.floorAxis});if(!parts.exposed.length)continue;
    const lower=shellAtLevel(state,level),upper=shellAtLevel(state,above),roofs=new Set(state.floorOutlines.find(f=>f.level===above)?.lowRoofs??[]),z=st.floorTopZ;
    areas(parts.exposed).forEach((rects,k)=>{
      const edges=deckEdges(lower,upper,rects,{wallInsetIn:t}),wallIds=[...new Set(edges.map(e=>e.edgeId))],use=wallIds.some(id=>roofs.has(id))?'roof':'balcony';
      const id=`open-floor-${level}-${wallIds[0]??k+1}`,regionIds=rects.map((_,j)=>`${use==='roof'?'low-roof':'deck'}-floor-${above}-${k+1}-${j+1}`);
      rects.forEach((r,j)=>out.domains.push({polygon:[[r.x0,r.y0,z],[r.x1,r.y0,z],[r.x1,r.y1,z],[r.x0,r.y1,z]],application:'balcony',exposedUse:use,exposedAreaId:id,
        layup:state.floorPly,thickness:ft,widthAxis:state.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:state.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:state.floorAxis,
        extrusion:[0,0,-ft],clipPlanes:[],regionId:regionIds[j],storyIndex:st.index,floorNumber:above,
        localBounds:state.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1},source:source(use),status:'conceptual'}));
      if(use==='balcony')edges.forEach((g,j)=>out.guardOutlines.push({id:`guard-${id}-${j+1}`,application:'guard',points:g.points.map(p=>[...p,z]),storyIndex:st.index,floorNumber:above,
        outlineOnly:true,heightIn:null,volumeIn3:null,hardwareCount:null,source:{...source(use),end:null},status:'unresolved',balconyRegionIds:regionIds,
        interpretation:'Open balcony edge at slab datum; required guard height, sections, attachment and hardware are unresolved'}));
      out.areas.push({id,level,floorNumber:above,use,wallIds,rects:rects.map(r=>({x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1})),areaIn2:rects.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0),regionIds});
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
 * The owner's choice for one open top: 'balcony' (deck and railing) or 'roof' (a low flat roof). It is stored on the
 * floor above as the outside walls below that area is open along (floorOutlines[].lowRoofs); that floor gets an entry
 * with the ground floor's outline when it had none.
 */
export function setExposedUse(state,areaId,use,{wallThickness:t}){
  if(!['balcony','roof'].includes(use))throw Error('Choose a balcony or a roof');
  const area=openTops(state,{wallThickness:t}).find(a=>a.id===areaId);if(!area)throw Error('That open area is no longer there');
  if(area.use===use)return state;
  const next=structuredClone(state);let entry=next.floorOutlines.find(f=>f.level===area.floorNumber);
  if(!entry){const own=shellAtLevel(state,area.floorNumber).footprint;entry={level:area.floorNumber,vertices:structuredClone(own.vertices),wallIds:[...own.wallIds]};next.floorOutlines.push(entry);next.floorOutlines.sort((a,b)=>a.level-b.level);}
  const list=new Set(entry.lowRoofs??[]);for(const id of area.wallIds)use==='roof'?list.add(id):list.delete(id);
  if(list.size)entry.lowRoofs=[...list].sort();else delete entry.lowRoofs;
  return next;
}
/** The open tops of a house (plan geometry only, no heights): id, the floor it is on top of, balcony or roof, area. */
export function openTops(state,{wallThickness:t}){
  const stories=state.storyHeights.map((_,index)=>({index,floorTopZ:index<state.storyHeights.length-1?0:null}));
  return exposedSurfaces(state,{wallThickness:t,floorThickness:1,stories}).areas;
}
