// One deterministic envelope/surface producer for model, supports and comparison.
// World coordinates and dimensions are inches; surface descriptors precede panels.
import {createRecessDomains,createOccupiedPlanDomains} from './recess.mjs';
import {exposedSurfaces,overhangs,openAirBelow} from './floor-outlines.mjs';
import {isCustomFootprint,effectiveFootprint,effectiveEnclosure,occupiedRectangles,expandedFootprintRectangles,slabParts,shellAtLevel,hasFloorOutlines,footprintBounds} from './footprint.mjs';
import {compoundRoof,compoundRoofs,compoundRoofDomains} from './roof-wings.mjs';
const EPS=1e-8;
const THICKNESS={TL300S:4.125,TL500S:6.875,TL700S:9.625};
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>a.map(v=>v/norm(a));
function clean(poly){
  const out=[];
  for(const p of poly)if(!out.length||norm(sub(p,out.at(-1)))>EPS)out.push(p);
  if(out.length>1&&norm(sub(out[0],out.at(-1)))<=EPS)out.pop();
  let changed=true;
  while(out.length>3&&changed){changed=false;for(let i=0;i<out.length;i++){
    const a=sub(out[i],out[(i+out.length-1)%out.length]),b=sub(out[(i+1)%out.length],out[i]);
    if(norm(cross(a,b))<=EPS*Math.max(1,norm(a),norm(b))){out.splice(i,1);changed=true;break;}
  }}
  return out;
}
function clip(poly,normal,constant){
  if(!poly.length)return [];
  const out=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=dot(normal,a)-constant,db=dot(normal,b)-constant;
    if(da<=EPS)out.push(a);
    if((da< -EPS&&db>EPS)||(da>EPS&&db< -EPS)){const f=da/(da-db);out.push(a.map((v,j)=>v+(b[j]-v)*f));}
  }
  return clean(out);
}
function area(poly){
  if(poly.length<3)return 0;let a=[0,0,0];
  for(let i=0;i<poly.length;i++)a=a.map((v,j)=>v+cross(poly[i],poly[(i+1)%poly.length])[j]);
  return norm(a)/2;
}
function xyBounds(polygon){return {x0:Math.min(...polygon.map(p=>p[0])),x1:Math.max(...polygon.map(p=>p[0])),y0:Math.min(...polygon.map(p=>p[1])),y1:Math.max(...polygon.map(p=>p[1]))};}

export function createSupportContext(state,options={}){
  const s=state,layupThickness={...THICKNESS,...options.layupThickness};
  const t=layupThickness[s.wallPly],ft=layupThickness[s.floorPly],rt=layupThickness[s.roofPly];
  if(![t,ft,rt].every(v=>Number.isFinite(v)&&v>0))throw Error('Support context needs positive sourced wall, floor and roof thicknesses');
  const U=s.ridge==='length'?s.length:s.width,V=s.ridge==='length'?s.width:s.length;
  const world=(u,v,z)=>s.ridge==='length'?[u,v,z]:[v,u,z],vector=world;
  const k=s.pitch/12,cos=1/Math.sqrt(1+k*k),roofSlope=s.roof==='flat'?V+2*s.eaveOverhang:(s.roof==='shed'?V+2*s.eaveOverhang:V/2+s.eaveOverhang)/cos;
  const roofBlank=roofSlope+rt*k,stories=[];let baseZ=0;
  s.storyHeights.forEach((height,index)=>{const clearTopZ=baseZ+height,wallTopZ=clearTopZ+(index<s.storyHeights.length-1?ft:0);stories.push({index,indexLabel:index+1,baseZ,clearHeight:height,clearTopZ,wallTopZ,floorTopZ:index<s.storyHeights.length-1?wallTopZ:null});baseZ=wallTopZ;});
  const eaveZ=stories.at(-1).clearTopZ;
  // The main roof covers the top floor: its own outline when it has one (shell.floorOutlines), else the house's. With
  // per-floor outlines the roof slopes span the top floor, which may be smaller than the house's overall box.
  const topShell=shellAtLevel(s,s.storyHeights.length),top=hasFloorOutlines(s)?footprintBounds(topShell):null;
  const [u0,u1,v0,v1]=top?(s.ridge==='length'?[top.x0,top.x1,top.y0,top.y1]:[top.y0,top.y1,top.x0,top.x1]):[0,U,0,V];
  // A drawn outline with wings gets a roof per wing (roof-wings.mjs); its planes are in world x/y.
  const compound=isCustomFootprint(topShell)?compoundRoof(topShell,{eaveZ}):null;
  const localPlanes=s.roof==='gable'?[{id:'roof-low',a:0,b:k,c:eaveZ-k*v0},{id:'roof-high',a:0,b:-k,c:eaveZ+k*v1}]:
    s.roof==='shed'?[{id:'roof-shed',a:0,b:k,c:eaveZ-k*v0}]:s.roof==='flat'?[{id:'roof-flat',a:0,b:0,c:eaveZ}]:
    [{id:'hip-v-low',a:0,b:k,c:eaveZ-k*v0},{id:'hip-v-high',a:0,b:-k,c:eaveZ+k*v1},{id:'hip-u-low',a:k,b:0,c:eaveZ-k*u0},{id:'hip-u-high',a:-k,b:0,c:eaveZ+k*u1}];
  const roofPlanes=compound?compound.planes.map(p=>({...p,normal:[-p.a,-p.b,1],constant:p.c,world:true})):localPlanes.map(p=>({...p,normal:vector(-p.a,-p.b,1),constant:p.c}));
  if(compound)compoundRoofs.set(roofPlanes,compound);
  const heightAt=compound?(u,v)=>compound.heightAt(...world(u,v,0).slice(0,2)):(u,v)=>Math.min(...roofPlanes.map(p=>p.a*u+p.b*v+p.c));
  const heightAtWorld=compound?compound.heightAt:(x,y)=>s.ridge==='length'?heightAt(x,y):heightAt(y,x);
  const rise=compound?compound.rise:s.roof==='shed'?k*(v1-v0):s.roof==='flat'?0:k*(s.roof==='hip'?Math.min(u1-u0,v1-v0):v1-v0)/2;
  const supportSource={kind:'conceptual_geometry',interpretation:'Wall top bevel/roof seat follows underside planes; no bearing design or engineering approval'};
  const roofClips=roofPlanes.map(p=>({normal:[...p.normal],constant:p.constant,source:supportSource,status:'conceptual'}));
  const recessGeometry=createRecessDomains(s,{wallThickness:t,floorThickness:ft,stories,eaveZ,roofClips,roofPlanes,heightAt,heightAtWorld});
  const custom=isCustomFootprint(s);
  // Each slab is the floor of the story above it: a story that steps back leaves the rest of the slab to its deck.
  const floorDomains=custom?stories.filter(st=>st.floorTopZ!==null).flatMap(st=>(parts=>[...parts.floor,...parts.overhang])(slabParts(s,st.index+1,{wallInsetIn:t,axis:s.floorAxis})).map((r,index)=>({
    application:'floor',layup:s.floorPly,thickness:ft,widthAxis:s.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:s.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:s.floorAxis,extrusion:[0,0,-ft],
    polygon:[[r.x0,r.y0,st.floorTopZ],[r.x1,r.y0,st.floorTopZ],[r.x1,r.y1,st.floorTopZ],[r.x0,r.y1,st.floorTopZ]],
    regionId:`floor-${st.index+1}-footprint-${index+1}`,baseDomainId:`floor-${st.index+1}-footprint-${index+1}`,surfaceId:`floor-${st.index+1}-footprint-${index+1}`,
    storyIndex:st.index,floorNumber:st.index+2,x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1,
    source:{kind:'conceptual_geometry',feature:'custom_footprint',interpretation:'Interstory slab follows the composed outline and connected chosen-grain intervals; partition connections, bearing and fasteners require engineering'},
  }))):recessGeometry.active?recessGeometry.floorDomains.map(d=>({...d,baseDomainId:d.regionId,surfaceId:d.regionId,...xyBounds(d.polygon)})):
    stories.filter(st=>st.floorTopZ!==null).map(st=>({application:'floor',layup:s.floorPly,thickness:ft,widthAxis:s.floorAxis==='length'?[0,1,0]:[1,0,0],lengthAxis:s.floorAxis==='length'?[1,0,0]:[0,1,0],strongAxis:s.floorAxis,extrusion:[0,0,-ft],
      polygon:[[t,t,st.floorTopZ],[s.length-t,t,st.floorTopZ],[s.length-t,s.width-t,st.floorTopZ],[t,s.width-t,st.floorTopZ]],
      regionId:`floor-${st.index+1}`,baseDomainId:`floor-${st.index+1}`,surfaceId:`floor-${st.index+1}`,storyIndex:st.index,
      x0:t,x1:s.length-t,y0:t,y1:s.width-t,
      source:{kind:'conceptual_geometry',interpretation:'Interstory slab inside exterior walls; bearing and fasteners unresolved'}}));
  const rectangles=createOccupiedPlanDomains(s,{wallThickness:t});
  // Each story's own occupied area: a setback that starts higher up leaves the floors below it whole.
  const perStory=['front','back'].some(e=>(s.recess?.[e]?.startFloor??1)>1)||hasFloorOutlines(s);
  const occupiedDomains=stories.flatMap(st=>(perStory?createOccupiedPlanDomains(s,{wallThickness:t,storyIndex:st.index}):rectangles).map((r,i)=>{
    const polygon=r.polygon.map(p=>[p[0],p[1],st.baseZ]);
    return {...r,id:`occupied-story-${st.index+1}-${i+1}`,storyIndex:st.index,ownerStoryIndex:st.index,baseZ:st.baseZ,polygon};
  }));
  // Under a floor that overhangs the one below is covered space on the lower story: supports for the overhang stand there.
  const overhangGeometry=overhangs(s,{wallThickness:t});
  for(const o of overhangGeometry)[...o.covered,...o.edgeBands.map(r=>({...r,overhangEdge:true}))].forEach((r,i)=>{const st=stories[o.storyIndex];occupiedDomains.push({...r,id:`occupied-story-${st.index+1}-overhang-${i+1}`,storyIndex:st.index,ownerStoryIndex:st.index,baseZ:st.baseZ,covered:true,
    polygon:[[r.x0,r.y0,st.baseZ],[r.x1,r.y0,st.baseZ],[r.x1,r.y1,st.baseZ],[r.x0,r.y1,st.baseZ]],localBounds:s.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1}});});
  // Open air under a floor that reaches past the two floors below it: only the posts carried down from its overhang
  // beams stand there (openBelow; no support line for a floor is planned in it).
  for(const o of openAirBelow(s))o.rects.forEach((r,i)=>{const st=stories[o.storyIndex];occupiedDomains.push({...r,id:`occupied-story-${st.index+1}-open-below-${i+1}`,storyIndex:st.index,ownerStoryIndex:st.index,baseZ:st.baseZ,covered:true,openBelow:true,
    polygon:[[r.x0,r.y0,st.baseZ],[r.x1,r.y0,st.baseZ],[r.x1,r.y1,st.baseZ],[r.x0,r.y1,st.baseZ]],localBounds:s.ridge==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1}});});
  const exposedGeometry=exposedSurfaces(s,{wallThickness:t,floorThickness:ft,stories});
  const roofDomains=compound?compoundRoofDomains(topShell,compound,{roofThickness:rt,layup:s.roofPly}):[];
  if(!compound)for(const plane of roofPlanes){
    const slope=Math.hypot(plane.a,plane.b),faceCos=1/Math.sqrt(1+slope*slope),separation=rt/faceCos;
    const z=(u,v)=>plane.a*u+plane.b*v+plane.c+separation;
    // Panels run from the front (or near side) on every face, so both slopes keep their partial panel at the back
    // and their seams line up across the ridge; growing the house only changes the panels at the back.
    const along=slope>EPS?vector(-plane.b/slope,plane.a/slope,0):vector(1,0,0),widthAxis=along[0]+along[1]<-EPS?along.map(v=>v===0?0:-v):along;
    const lengthAxis=slope>EPS?unit(vector(plane.a/slope,plane.b/slope,slope)):vector(0,1,0);
    // The main roof covers the top floor (its own outline when it has one).
    const planPolygons=custom?expandedFootprintRectangles(topShell,{xOutsetIn:s.ridge==='length'?s.rakeOverhang:s.eaveOverhang,
      yOutsetIn:s.ridge==='length'?s.eaveOverhang:s.rakeOverhang,axis:Math.abs(lengthAxis[0])>EPS?'length':'width'}).map(r=>
      [[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]].map(([x,y])=>{const u=s.ridge==='length'?x:y,v=s.ridge==='length'?y:x;return [x,y,z(u,v)];})):
      [[world(-s.rakeOverhang,-s.eaveOverhang,z(-s.rakeOverhang,-s.eaveOverhang)),world(U+s.rakeOverhang,-s.eaveOverhang,z(U+s.rakeOverhang,-s.eaveOverhang)),world(U+s.rakeOverhang,V+s.eaveOverhang,z(U+s.rakeOverhang,V+s.eaveOverhang)),world(-s.rakeOverhang,V+s.eaveOverhang,z(-s.rakeOverhang,V+s.eaveOverhang))]];
    for(let index=0;index<planPolygons.length;index++) {
    let polygon=planPolygons[index];
    for(const other of roofPlanes)if(other!==plane)polygon=clip(polygon,vector(plane.a-other.a,plane.b-other.b,0),other.c-plane.c);
    if(area(polygon)<=EPS)continue;
    const regionId=custom?`${plane.id}-footprint-${index+1}`:plane.id;
    roofDomains.push({polygon,application:'roof',layup:s.roofPly,thickness:rt,widthAxis,lengthAxis,strongAxis:slope>EPS?'down_slope':'across_ridge',extrusion:[0,0,-separation],regionId,baseDomainId:regionId,surfaceId:regionId,faceId:plane.id,roofFaceId:plane.id,
      undersidePlane:{normal:[...plane.normal],constant:plane.constant},faceCos,slope,plane:{...plane,normal:[...plane.normal]},...xyBounds(polygon),
      source:{kind:'conceptual_geometry',roofType:s.roof,undersidePlane:{normal:vector(-plane.a,-plane.b,1),constant:plane.c},interpretation:'Ideal mitered plane boundary and vertical shear, engineering required'}});
    }
  }
  return {stories,storyRecords:stories,wallThickness:t,floorThickness:ft,roofThickness:rt,t,ft,rt,layupThickness,U,V,world,vector,k,eaveZ,rise,cos,roofSlope,roofBlank,roofPlanes,roofClips,heightAt,heightAtWorld,supportSource,recessGeometry,exposedGeometry,overhangGeometry,
    floorDomains,baseFloorDomains:floorDomains,roofDomains,baseRoofDomains:roofDomains,occupiedDomains,occupiedPlanDomains:occupiedDomains,compoundRoof:compound,
    ...(custom?{footprintGeometry:{active:true,requestedOutline:effectiveFootprint(s),enclosureOutline:effectiveEnclosure(s)}}:{})};
}
