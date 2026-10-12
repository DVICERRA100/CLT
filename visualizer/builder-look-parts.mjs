// The outside of the house as the owner picked it (builder-look.mjs): thin display layers over the CLT, never new
// construction. Cladding over each outside wall (cut around doors and windows), roofing over each roof panel, corner
// boards, fascia, door and window casings, styled porch posts and non-structural railings along open porch and balcony
// edges. Quantities (finishQuantities) come from this same geometry. Nothing here enters the takeoff or the solver.
import {recessCutRectangles,effectiveEnclosure,polygonRectangles,shellAtLevel,hasFloorOutlines} from './footprint.mjs';
import {openTops,lowRoofHeight} from './floor-outlines.mjs';
import {isPorchSupport} from './support-geometry.mjs';
import {lookOf} from './builder-look.mjs';

const CLAD_IN=.75,ROOFING_IN=.75,CORNER_IN=3.5,CASING_IN=3.5,CASING_OUT=1.5,FASCIA_IN=1.25,FASCIA_DROP_IN=8,EPS=1e-6;
const THICK={TL300S:4.125,TL500S:6.875,TL700S:9.625};
const BIG=1e9,sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=a=>Math.hypot(...a),unit=a=>{const l=len(a)||1;return a.map(v=>v/l);};
const newell=p=>p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return [n[0]+(a[1]-b[1])*(a[2]+b[2]),n[1]+(a[2]-b[2])*(a[0]+b[0]),n[2]+(a[0]-b[0])*(a[1]+b[1])];},[0,0,0]);
export const polygonArea3=p=>p.length<3?0:len(newell(p))/2;
// ---- Solids: closed prisms that merge into one display part, so a railing is one mesh, not a hundred. ----
const prismFaces=n=>[[...Array(n).keys()].reverse(),[...Array(n).keys()].map(i=>i+n),...[...Array(n).keys()].map(i=>[i,(i+1)%n,(i+1)%n+n,i+n])];
function prism(base,offset){
 if(dot(newell(base),offset)<0)base=[...base].reverse();
 const n=base.length,faces=prismFaces(n);
 return {vertices:[...base,...base.map(p=>add(p,offset))],faces,triangles:faces.flatMap(f=>f.slice(1,-1).map((_,i)=>[f[0],f[i+1],f[i+2]]))};
}
const box=(x0,x1,y0,y1,z0,z1)=>prism([[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]],[0,0,z1-z0]);
function merge(solids){
 const out={vertices:[],faces:[],triangles:[]};
 for(const s of solids){const at=out.vertices.length;out.vertices.push(...s.vertices);out.faces.push(...s.faces.map(f=>f.map(i=>i+at)));out.triangles.push(...s.triangles.map(t=>t.map(i=>i+at)));}
 return out;
}
function clipBetween(poly,k,lo,hi){
 const clip=(pts,keep,at)=>{const out=[];for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[(i+1)%pts.length],pin=keep(p[k]),qin=keep(q[k]);if(pin)out.push(p);if(pin!==qin){const t=(at-p[k])/(q[k]-p[k]);out.push(p.map((v,j)=>v+(q[j]-v)*t));}}return out;};
 return clip(clip(poly,v=>v>=lo-EPS,lo),v=>v<=hi+EPS,hi);
}
// A wall panel's outer face with a hole cut for each opening: the pieces around, above and below.
function withHoles(poly,k,holes){
 const out=[];let at=-BIG;
 for(const h of [...holes].sort((a,b)=>a.lo-b.lo)){
  out.push(clipBetween(poly,k,at,h.lo));
  const column=clipBetween(poly,k,h.lo,h.hi);out.push(clipBetween(column,2,-BIG,h.z0),clipBetween(column,2,h.z1,BIG));at=Math.max(at,h.hi);
 }
 out.push(clipBetween(poly,k,at,BIG));
 return out.filter(q=>q.length>=3&&polygonArea3(q)>1);
}
// A layer a hair larger than its panel, so the 1/8 in gaps between neighbouring panels do not show through.
const inflate=(poly,d)=>{const c=poly.reduce((m,q)=>add(m,q),[0,0,0]).map(v=>v/poly.length);return poly.map(q=>{const away=sub(q,c),l=len(away);return l>d*4?add(q,mul(away,d/l)):q;});};
const planeOf=poly=>{for(const a of [0,1])if(poly.every(p=>Math.abs(p[a]-poly[0][a])<1e-4))return a;return null;};
const rangeOf=(w,k)=>[Math.min(w.a[k],w.b[k]),Math.max(w.a[k],w.b[k])];
function mergeRanges(rs){const out=[];for(const r of [...rs].sort((a,b)=>a[0]-b[0])){const last=out.at(-1);if(last&&r[0]<=last[1]+1e-6)last[1]=Math.max(last[1],r[1]);else out.push([...r]);}return out;}
const OPENING_KINDS={window:'window',door:'door',double_door:'door',garage_door:'door'};

/**
 * Everything the look draws, as plain geometry. `built` is the house's build (buildBuilderProject). Independent of the
 * look's styles except through `post` and `rail`, which shape the posts and railings.
 */
export function lookGeometry(project,built,look=lookOf(project)){
 const model=built.model,shell=project.shell,stories=model.stories??[],floors=project.architecture.floors;
 const walls=new Map(floors.flatMap(f=>f.walls.map(w=>[w.id,{...w,level:f.level}])));
 const baseZ=l=>stories[l-1]?.baseZ??shell.storyHeights.slice(0,l-1).reduce((a,b)=>a+b,0);
 const out={cladding:[],roofing:[],corners:[],fascia:[],frames:[],posts:[],porchBeams:[],rails:[]};
 // Each exterior opening, as a rectangle on its wall plane.
 const openings=floors.flatMap(f=>(f.openings??[]).map(o=>({o,level:f.level,k:o.axis==='x'?0:1,lo:o.center[o.axis==='x'?0:1]-o.width/2,hi:o.center[o.axis==='x'?0:1]+o.width/2,z0:baseZ(f.level)+o.sill,z1:baseZ(f.level)+o.sill+o.height})));
 const framed=new Set();
 for(const piece of model.pieces){
  if(!['wall','gable'].includes(piece.application)||!piece.polygon||!piece.extrusion)continue;
  const all=(piece.architecturalIds?.length?piece.architecturalIds:[piece.architecturalId]).map(id=>walls.get(id)).filter(Boolean),owners=all.filter(w=>w.source==='exterior');
  if(!owners.length)continue;
  const a=planeOf(piece.polygon);if(a===null)continue;
  const k=1-a,c=piece.polygon[0][a],n=unit(mul(piece.extrusion,-1)),s=Math.sign(n[a])||1;
  // A panel on outside walls only is clad whole (it includes the porch side walls past the wall's end); one that also
  // holds an inside wall is clad only where its outside walls are.
  const spans=owners.length===all.length?[[-BIG,BIG]]:mergeRanges(owners.map(w=>rangeOf(w,k)));
  const holes=openings.filter(h=>h.k===k&&Math.abs(h.o.center[a]-c)<1e-3).map(h=>({lo:h.lo,hi:h.hi,z0:h.z0,z1:h.z1,h}));
  let gross=0,net=0;const polys=[],inner=[];
  // What is drawn is a hair larger than the panel (inflate); the quantities use the exact panel.
  for(const [lo,hi] of spans){
   const exact=clipBetween(piece.polygon,k,lo,hi);if(exact.length<3)continue;
   const here=holes.filter(h=>h.hi>lo+EPS&&h.lo<hi-EPS);gross+=polygonArea3(exact);
   for(const q of withHoles(exact,k,here))net+=polygonArea3(q);
   polys.push(...withHoles(clipBetween(inflate(piece.polygon,.3),k,lo,hi),k,here));
  }
  // Where a panel runs past its outside walls it is a porch side wall: its porch face is outdoors too, so it is clad as well.
  if(owners.length===all.length){
   const lo0=Math.min(...piece.polygon.map(q=>q[k])),hi0=Math.max(...piece.polygon.map(q=>q[k])),gaps=[];let at=lo0;
   for(const [lo,hi] of mergeRanges(owners.map(w=>rangeOf(w,k)))){if(lo>at+8)gaps.push([at,lo]);at=Math.max(at,hi);}if(hi0>at+8)gaps.push([at,hi0]);
   const face=piece.polygon.map(q=>add(q,piece.extrusion)),big=inflate(face,.3);
   for(const [lo,hi] of gaps){const q=clipBetween(face,k,lo,hi);if(q.length>=3){inner.push(clipBetween(big,k,lo,hi));gross+=polygonArea3(q);net+=polygonArea3(q);}}
  }
  if(polys.length||inner.length)out.cladding.push({pieceId:piece.id,architecturalId:owners[0].id,application:piece.application,floorLevel:piece.floorLevel,storyIndex:piece.storyIndex,offset:mul(n,CLAD_IN),polys,inner,innerOffset:mul(unit(piece.extrusion),CLAD_IN),grossIn2:gross,areaIn2:net});
  // A casing around each opening, once, on the first panel that holds it.
  for(const h of holes){
   if(framed.has(h.h.o.id)||!polys.length)continue;
   const {o,level,lo,hi,z0,z1}=h.h,kind=OPENING_KINDS[o.kind]??'door',W=CASING_IN,out1=kind==='window'?3:CASING_OUT;
   // Boxes in (along, up, outward) coordinates on this wall plane.
   const wb=(u0,u1,zz0,zz1,t1=CASING_OUT)=>{const lo2=Math.min(c,c+s*t1),hi2=Math.max(c,c+s*t1);return k===0?box(u0,u1,lo2,hi2,zz0,zz1):box(lo2,hi2,u0,u1,zz0,zz1);};
   // The bars reach .3 in into the opening so none of their faces sits flush with the cladding's cut edge.
   const bars=[wb(lo-W,hi+W,z1-.3,z1+W),wb(lo-W,lo+.3,z0,z1),wb(hi-.3,hi+W,z0,z1)];
   if(kind==='window')bars.push(wb(lo-W,hi+W,z0-2.5,z0+.3,out1));
   const lengthIn=(hi-lo)+2*(z1-z0)+2*W+(kind==='window'?hi-lo+2*W:0);
   out.frames.push({openingId:o.id,kind,floorLevel:level,solids:bars,lengthIn});framed.add(o.id);
  }
 }
 // Roofing over each roof panel's top face.
 const roofPieces=model.pieces.filter(p=>p.application==='roof'&&p.polygon&&p.extrusion);
 const tops=roofPieces.map(p=>{
  let normal=unit(newell(p.polygon));if(normal[2]<0)normal=mul(normal,-1);
  const up=dot(p.extrusion,normal)>0,top=up?p.polygon.map(q=>add(q,p.extrusion)):p.polygon;
  return {piece:p,top,normal};
 });
 for(const t of tops)out.roofing.push({pieceId:t.piece.id,storyIndex:t.piece.storyIndex,top:t.top,offset:mul(t.normal,ROOFING_IN),areaIn2:polygonArea3(t.top)});
 // Fascia along every roof edge no other panel shares.
 for(const t of tops){
  const centre=t.top.reduce((m,q)=>add(m,q),[0,0,0]).map(v=>v/t.top.length);
  t.top.forEach((A,i)=>{
   const B=t.top[(i+1)%t.top.length],d=sub(B,A),L=len(d);if(L<2)return;
   const dir=unit(d),h=[dir[0],dir[1],0],hl=len(h);if(hl<1e-6)return;
   const covered=[];
   for(const o of tops){if(o===t)continue;o.top.forEach((C,j)=>{const D=o.top[(j+1)%o.top.length];
    const off=P=>len(sub(sub(P,A),mul(dir,dot(sub(P,A),dir))));if(off(C)>.6||off(D)>.6)return;
    const t0=dot(sub(C,A),dir),t1=dot(sub(D,A),dir),lo=Math.max(0,Math.min(t0,t1)),hi=Math.min(L,Math.max(t0,t1));if(hi-lo>.5)covered.push([lo,hi]);});}
   let at=0;const free=[];for(const [lo,hi] of mergeRanges(covered)){if(lo>at+2)free.push([at,lo]);at=Math.max(at,hi);}if(L>at+2)free.push([at,L]);
   let outward=unit([dir[1],-dir[0],0]);const mid=add(A,mul(d,.5));if(dot(outward,sub(mid,centre))<0)outward=mul(outward,-1);
   for(const [lo,hi] of free){
    const P=add(A,mul(dir,lo)),Q=add(A,mul(dir,hi)),up=[0,0,ROOFING_IN],down=[0,0,FASCIA_DROP_IN];
    out.fascia.push({solid:prism([add(P,up),add(Q,up),sub(Q,down),sub(P,down)],mul(outward,FASCIA_IN)),lengthIn:hi-lo,storyIndex:t.piece.storyIndex});
   }
  });
 }
 // Low roofs over the open top of a floor (floor-outlines.mjs): the same roofing, carried over the tops of the walls
 // below to their outer faces, and fascia along those open edges (sloping along the sides of a shed).
 for(const r of lowRoofLayers(model,shell)){
  out.roofing.push({pieceId:r.pieceId,storyIndex:r.storyIndex,top:r.top,offset:[0,0,ROOFING_IN],areaIn2:polygonArea3(r.top),lowRoof:true});
  for(const e of r.edges)out.fascia.push({solid:prism([add(e.p,[0,0,ROOFING_IN]),add(e.q,[0,0,ROOFING_IN]),sub(e.q,[0,0,FASCIA_DROP_IN]),sub(e.p,[0,0,FASCIA_DROP_IN])],mul(e.outward,FASCIA_IN)),lengthIn:Math.hypot(e.q[0]-e.p[0],e.q[1]-e.p[1]),storyIndex:r.storyIndex,lowRoof:true});
 }
 // Corner boards where two outside walls meet, one per storey.
 const outline=effectiveEnclosure(shell),wallTop=i=>stories[i]?.wallTopZ??baseZ(i+1)+shell.storyHeights[i];
 // With per-floor outlines each storey has its own corners (no board floats where an upper floor stepped in).
 if(hasFloorOutlines(shell))for(let st=0;st<shell.storyHeights.length;st++){const own=effectiveEnclosure(shellAtLevel(shell,st+1));own.forEach((v,i)=>{
  const p=own[(i+own.length-1)%own.length],q=own[(i+1)%own.length],d1=unit([v[0]-p[0],v[1]-p[1]]),d2=unit([q[0]-v[0],q[1]-v[1]]);
  const n1=[d1[1],-d1[0]],n2=[d2[1],-d2[0]],w=[(n1[0]+n2[0])*CORNER_IN,(n1[1]+n2[1])*CORNER_IN];if(Math.abs(w[0])<1e-6||Math.abs(w[1])<1e-6)return;
  // A board beside a sloped low roof starts on top of it.
  const shed=(model.lowRoofs??[]).find(a=>a.slope&&a.level===st&&v[0]>=a.slope.rect.x0-CORNER_IN-1&&v[0]<=a.slope.rect.x1+CORNER_IN+1&&v[1]>=a.slope.rect.y0-CORNER_IN-1&&v[1]<=a.slope.rect.y1+CORNER_IN+1);
  const z0=Math.max(baseZ(st+1),shed?lowRoofHeight(shed.slope,shed.slope.z,v)+ROOFING_IN:-Infinity),z1=wallTop(st);if(z1-z0<1)return;out.corners.push({floorLevel:st+1,solid:box(Math.min(v[0],v[0]+w[0]),Math.max(v[0],v[0]+w[0]),Math.min(v[1],v[1]+w[1]),Math.max(v[1],v[1]+w[1]),z0,z1),lengthIn:z1-z0});});}
 else outline.forEach((v,i)=>{
  const p=outline[(i+outline.length-1)%outline.length],q=outline[(i+1)%outline.length],d1=unit([v[0]-p[0],v[1]-p[1]]),d2=unit([q[0]-v[0],q[1]-v[1]]);
  const n1=[d1[1],-d1[0]],n2=[d2[1],-d2[0]],w=[(n1[0]+n2[0])*CORNER_IN,(n1[1]+n2[1])*CORNER_IN];
  if(Math.abs(w[0])<1e-6||Math.abs(w[1])<1e-6)return;
  for(let st=0;st<shell.storyHeights.length;st++){
   const z0=baseZ(st+1),z1=wallTop(st);
   out.corners.push({floorLevel:st+1,solid:box(Math.min(v[0],v[0]+w[0]),Math.max(v[0],v[0]+w[0]),Math.min(v[1],v[1]+w[1]),Math.max(v[1],v[1]+w[1]),z0,z1),lengthIn:z1-z0});
  }
 });
 // Porch posts (the app's own, restyled) and the beams between them.
 const porchIds=new Set(shell.supportLayout.assemblies.filter(a=>{try{return isPorchSupport(a,shell);}catch{return false;}}).map(a=>a.id));
 for(const part of built.solids.parts){
  const asm=part.supportAssemblyId??part.assemblyId;if(!porchIds.has(asm))continue;
  if(part.application==='column')out.posts.push(postGeometry(part,look.post));
  else if(part.application==='beam')out.porchBeams.push(part.id);
 }
 out.rails=railGeometry(project,built,look,baseZ);
 return out;
}
// ---- Low roofs: the top of each low roof (model.lowRoofs) carried out over the tops of the walls below to their outer
// faces along its open edges, and those edges as lines on the outer faces at the roof's height, where the fascia goes. ----
function lowRoofLayers(model,shell){
 const t=THICK[shell.wallPly]??4.125,out=[];
 for(const a of model.lowRoofs??[]){
  const s=a.slope,storyIndex=a.level-1,height=p=>s?lowRoofHeight(s,s.z,p):a.z,edges=a.edges??[];
  const pieceId=model.pieces.find(p=>p.exposedAreaId===a.id&&(!s||p.lowRoofPitch))?.id??model.pieces.find(p=>p.exposedAreaId===a.id)?.id;if(!pieceId)continue;
  const rects=(s?[s.rect]:a.rects).map(r0=>{const r={...r0};
   for(const e of edges){const q=e.axis==='length'?0:1,inner=e.position-e.outwardNormal[1-q]*t,[lo,hi]=q===0?[r.x0,r.x1]:[r.y0,r.y1];
    if(Math.min(hi,e.end)-Math.max(lo,e.start)<=1)continue;
    for(const key of q===0?['y0','y1']:['x0','x1'])if(Math.abs(r[key]-inner)<1e-3)r[key]=e.position;}
   return r;});
  const box={x0:Math.min(...rects.map(r=>r.x0)),x1:Math.max(...rects.map(r=>r.x1)),y0:Math.min(...rects.map(r=>r.y0)),y1:Math.max(...rects.map(r=>r.y1))};
  rects.forEach(r=>out.push({pieceId,storyIndex,top:[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]].map(p=>[...p,height(p)]),edges:[]}));
  // An edge stops a wall's thickness short of the corner; it runs on to the outer corner where the roofing does.
  const last=out.at(-1);
  if(last)for(const e of edges){const q=e.axis==='length'?0:1,[lo,hi]=q===0?[box.x0,box.x1]:[box.y0,box.y1],a0=Math.abs(e.start-lo)<=t+1e-3?lo:e.start,a1=Math.abs(e.end-hi)<=t+1e-3?hi:e.end;
   const point=v=>{const p=[0,0];p[q]=v;p[1-q]=e.position;return [...p,height(p)];};
   last.edges.push({p:point(a0),q:point(a1),outward:[e.outwardNormal[0],e.outwardNormal[1],0]});}
 }
 return out;
}
// ---- Porch posts: the structural post's footprint and height, drawn square, round or tapered. ----
// A shaft joins a bottom ring to a top ring wound the same way (counter-clockwise from above).
function shaft(bottom,top){const n=bottom.length,faces=prismFaces(n);return {vertices:[...bottom,...top],faces,triangles:faces.flatMap(f=>f.slice(1,-1).map((_,i)=>[f[0],f[i+1],f[i+2]]))};}
function postGeometry(part,style){
 const xs=part.vertices.map(v=>v[0]),ys=part.vertices.map(v=>v[1]),zs=part.vertices.map(v=>v[2]),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
 const hw=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))/2,z0=Math.min(...zs),zMax=Math.max(...zs);
 // The top follows the roof's slope: a plane through the post's top corners.
 const top=part.vertices.filter(v=>v[2]>(z0+zMax)/2),P=top[0],Q=top[1],R=top.find(v=>len(cross(sub(top[1],top[0]),sub(v,top[0])))>1e-6);
 let nrm=null;if(P&&Q&&R){const m=cross(sub(Q,P),sub(R,P));if(Math.abs(m[2])>1e-9)nrm=m;}
 const plane=(x,y)=>nrm?P[2]-(nrm[0]*(x-P[0])+nrm[1]*(y-P[1]))/nrm[2]:zMax;
 // A post at a ridge is cut to a peak; its top is lifted level with the peak, so it ends inside the roof, never short of it.
 const lift=Math.max(0,zMax-Math.max(...[[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy])=>plane(cx+sx*hw,cy+sy*hw)))),zTop=(x,y)=>plane(x,y)+lift;
 const ring=(r,z=null,n=16)=>Array.from({length:n},(_,i)=>{const a=i/n*Math.PI*2,x=cx+r*Math.cos(a),y=cy+r*Math.sin(a);return [x,y,z??zTop(x,y)];});
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]],square=(r,z=null)=>corners.map(([sx,sy])=>{const x=cx+sx*r,y=cy+sy*r;return [x,y,z??zTop(x,y)];});
 const plate=(r,a,b)=>box(cx-r,cx+r,cy-r,cy+r,a,b),solids=[];
 if(style==='round')solids.push(shaft(ring(hw*.92,z0+3),ring(hw*.92)),prism(ring(hw*1.35,z0),[0,0,3.5]),prism(ring(hw*1.15,z0+3.5),[0,0,2]));
 else if(style==='tapered'){
  // A craftsman column: a square pedestal, then a shaft that narrows toward the roof.
  const ped=Math.min(26,(zMax-z0)*.3);
  solids.push(plate(hw*1.55,z0,z0+ped),plate(hw*1.7,z0+ped,z0+ped+2),shaft(square(hw*1.1,z0+ped+2),square(hw*.82)));
 }else solids.push(shaft(square(hw,z0),square(hw)),plate(hw*1.3,z0,z0+2.5));
 return {partId:part.id,style,center:[cx,cy],solid:merge(solids)};
}
// ---- Railings: along the open edge of a porch or balcony, never across a doorway or walkway. ----
function railGeometry(project,built,look,baseZ){
 // A porch at the ground takes the porch railing (none by default); balconies, porch-top balconies and open tops take
 // the balcony railing, since they guard a drop.
 const balcony=look.rail,porch=look.porchRail??'none';
 const shell=project.shell,stories=built.model.stories??[],uAxis=shell.ridge==='width'?1:0,vAxis=1-uAxis,U=uAxis===0?shell.length:shell.width,V=vAxis===0?shell.length:shell.width;
 const t=THICK[shell.wallPly]??4.125,floor1=project.architecture.floors.find(f=>f.level===1),runs=[];
 const postsAt=shell.supportLayout.assemblies.filter(a=>{try{return isPorchSupport(a,shell);}catch{return false;}});
 // A balcony over rooms (a setback that starts on an upper floor) and the open tops of floors with their own outline
 // (shell.floorOutlines) take their railing from the model's railing outlines, which follow the actual open edges.
 for(const r of recessCutRectangles(shell)){
  if(r.spec.startFloor)continue;
  const [vLo,vHi]=vAxis===0?[r.x0,r.x1]:[r.y0,r.y1],[uLo,uHi]=uAxis===0?[r.x0,r.x1]:[r.y0,r.y1],front=r.end==='front';
  const v0=vLo+(vLo<=EPS?t:0),v1=vHi-(vHi>=V-EPS?t:0);if(v1-v0<24)continue;
  const edgeU=front?uLo:uHi,lineU=front?edgeU+3:edgeU-3,bf=r.spec.balconyFloor;
  const level=bf??1,z0=bf?(stories[bf-2]?.floorTopZ??baseZ(bf)):0,height=bf?42:36,style=bf?balcony:porch;if(style==='none')continue;
  let cuts=[];
  if(!bf){
   // Where people walk onto the porch: in front of each door on the house wall behind it, otherwise the middle. A post is never in the gap.
   const wallU=front?uHi:uLo,doors=(floor1?.openings??[]).filter(o=>o.kind!=='window'&&(o.axis==='x'?0:1)===vAxis&&Math.abs(o.center[uAxis]-wallU)<=t+1&&o.center[vAxis]>=v0&&o.center[vAxis]<=v1);
   const spots=doors.length?doors.map(o=>({c:o.center[vAxis],w:Math.max(40,o.width+12)})):[{c:(v0+v1)/2,w:40}];
   const posts=postsAt.map(a=>a.position).filter(p=>p>=v0-3&&p<=v1+3);
   for(const sp of spots){
    if(v1-v0<sp.w+36)continue;
    let c=Math.min(Math.max(sp.c,v0+sp.w/2+6),v1-sp.w/2-6);
    const hit=posts.find(p=>Math.abs(p-c)<sp.w/2+7);
    if(hit!==undefined){const left=hit-(sp.w/2+7),right=hit+(sp.w/2+7),pick=Math.abs(left-sp.c)<=Math.abs(right-sp.c)?left:right;c=Math.min(Math.max(pick,v0+sp.w/2+6),v1-sp.w/2-6);}
    cuts.push([c-sp.w/2,c+sp.w/2]);
   }
   cuts=mergeRanges(cuts);
  }
  let at=v0;const pieces=[];for(const [lo,hi] of cuts){if(lo-at>=12)pieces.push([at,lo]);at=hi;}if(v1-at>=12)pieces.push([at,v1]);
  for(const [a,b] of pieces)runs.push({end:r.end,level,z0,height,uAxis,vAxis,u:lineU,v0:a,v1:b,style,lengthIn:b-a});
 }
 if(balcony!=='none')runs.push(...guardRails(project,built,balcony));
 return runs.map(run=>({...run,solid:railSolid(run)}));
}
// Railings along the model's guard outlines for balconies over rooms and open tops: 3″ in from the outer face of the
// wall below, on the deck side, 42″ high, with no walkway gap (the floor above opens onto it).
function guardRails(project,built,style){
 const shell=project.shell,runs=[],guards=(built.model.guardOutlines??[]).filter(g=>g.id.startsWith('guard-open-floor-')||(shell.floorOutlines?.length?false:['front','back'].some(e=>shell.recess?.[e]?.startFloor&&g.source?.end===e&&g.floorNumber===shell.recess[e].startFloor)));
 for(const g of guards){
  const [a,b]=g.points,vAxis=Math.abs(a[0]-b[0])>Math.abs(a[1]-b[1])?0:1,uAxis=1-vAxis,u=a[uAxis],mid=(a[vAxis]+b[vAxis])/2,inside=polygonRectangles(effectiveEnclosure(shellAtLevel(shell,g.floorNumber-1)));
  const probe=d=>{const q=[0,0];q[vAxis]=mid;q[uAxis]=u+d;return inside.some(r=>q[0]>r.x0&&q[0]<r.x1&&q[1]>r.y0&&q[1]<r.y1);},dir=probe(6)?1:-1;
  const v0=Math.min(a[vAxis],b[vAxis]),v1=Math.max(a[vAxis],b[vAxis]);if(v1-v0<12)continue;
  runs.push({end:g.source?.end??null,level:g.floorNumber,z0:a[2],height:42,uAxis,vAxis,u:u+3*dir,v0,v1,style,lengthIn:v1-v0});
 }
 return runs;
}
function railSolid({uAxis,vAxis,u,v0,v1,z0,height,style}){
 // Boxes in (along the run, across it, up) coordinates. Proportions follow ordinary residential railings: a slim cap
 // (2½″ × 1½″), 3″ posts, and infill that reads as a light screen rather than a fence (user feedback, 2026-10-10).
 const b=(a0,a1,c0,c1,zz0,zz1)=>{const lo=[0,0],hi=[0,0];lo[vAxis]=a0;hi[vAxis]=a1;lo[uAxis]=u+c0;hi[uAxis]=u+c1;return box(lo[0],hi[0],lo[1],hi[1],zz0,zz1);};
 const top=z0+height,solids=[],L=v1-v0,spacing=style==='cable'?48:60,bays=Math.max(1,Math.ceil(L/spacing)),post=3,cap=1.5;
 solids.push(b(v0,v1,-1.25,1.25,top-cap,top));
 for(let i=0;i<=bays;i++){const c=v0+post/2+(L-post)*i/bays;solids.push(b(c-post/2,c+post/2,-post/2,post/2,z0,top+.75));}
 if(style==='simple'){
  // Two slim rails between the posts.
  solids.push(b(v0,v1,-.6,.6,z0+3.5,z0+4.75),b(v0,v1,-.6,.6,z0+(height-cap)/2,z0+(height-cap)/2+1.25));
 }else if(style==='picket'){
  // Slender ¾″ balusters on 4″ centres between a bottom rail and the cap.
  solids.push(b(v0,v1,-.6,.6,z0+3.5,z0+4.75));
  const count=Math.max(1,Math.floor(L/4));for(let i=0;i<count;i++){const c=v0+(i+.5)*L/count;solids.push(b(c-.375,c+.375,-.375,.375,z0+4.75,top-cap));}
 }else{
  // Thin cables 3″ apart.
  solids.push(b(v0,v1,-.6,.6,z0+3.5,z0+4.5));
  for(let z=z0+7.5;z<top-cap-2;z+=3)solids.push(b(v0,v1,-.125,.125,z,z+.25));
 }
 return merge(solids);
}

// ---- Display parts: what the viewer draws for this look. ----
const shade=(hex,k)=>{const n=parseInt(hex.slice(1),16),c=s=>Math.max(0,Math.min(255,Math.round(((n>>s)&255)*k)));return (c(16)<<16)|(c(8)<<8)|c(0);};
const hexNum=hex=>parseInt(hex.slice(1),16);
const TEXTURES={wood:{texture:'wood',tile:[48,24]},smooth:{texture:null,tile:null},batten:{texture:'batten',tile:[24,24]},stucco:{texture:'stucco',tile:[48,48]},metal:{texture:'metal',tile:[32,32]},shingle:{texture:'shingle',tile:[36,20]},shake:{texture:'shake',tile:[48,28]}};
const strip=part=>{const {vertices:_v,faces:_f,triangles:_t,volumeIn3:_vol,id:_i,pieceId:_p,architecturalId:_a,...meta}=part;return meta;};
/**
 * The solids with the look drawn on them: the app's own parts recoloured or restyled (porch posts and their beams) plus the
 * thin layers above. Parts that only decorate are `lookLayer` (hidden on floor plans) and `noPick` (never selectable);
 * cladding and roofing select their wall or roof panel like the panel itself.
 */
export function lookDisplayParts(solids,{project,built,look=lookOf(project)}){
 const g=lookGeometry(project,built,look),parts=[],metaFor=new Map(solids.parts.map(p=>[p.pieceId??p.id,p]));
 const trim=hexNum(look.trim),roofShade=shade(look.roof.color,.72);
 const posts=new Map(g.posts.map(p=>[p.partId,p])),porchBeams=new Set(g.porchBeams);
 for(const part of solids.parts){
  if(posts.has(part.id)){const p=posts.get(part.id);parts.push({...part,...p.solid,volumeIn3:part.volumeIn3,lookColor:trim,lookPost:p.style});continue;}
  if(porchBeams.has(part.id)){parts.push({...part,lookColor:trim});continue;}
  parts.push((part.application==='roof'||part.application==='balcony'&&part.regionId?.startsWith('low-roof'))&&!part.displayOnly?{...part,lookColor:roofShade}:part);
 }
 const layer=(id,base,solid,extra)=>parts.push({...base,...solid,id,pieceId:extra.pieceId??id,material:'look',displayOnly:true,volumeIn3:0,lookLayer:true,...extra});
 const wallTex=TEXTURES[look.wall.kind],roofTex=TEXTURES[look.roof.kind],wallColor=hexNum(look.wall.color),roofColor=hexNum(look.roof.color);
 for(const c of g.cladding){
  const base=strip(metaFor.get(c.pieceId)??{application:c.application,floorLevel:c.floorLevel,storyIndex:c.storyIndex});
  const wall={pieceId:c.pieceId,architecturalId:c.architecturalId,lookColor:wallColor,lookTexture:wallTex.texture,lookTile:wallTex.tile};
  c.polys.forEach((poly,i)=>layer(c.pieceId+'-clad-'+i,base,prism(poly,c.offset),wall));
  c.inner.forEach((poly,i)=>layer(c.pieceId+'-clad-in-'+i,base,prism(poly,c.innerOffset),wall));
 }
 g.roofing.forEach((r,i)=>{
  const base=strip(metaFor.get(r.pieceId)??{application:'roof',storyIndex:r.storyIndex});
  // A low roof's roofing is cut away with its floor like the low roof itself.
  layer(r.pieceId+'-roofing'+(r.lowRoof?'-low-'+i:''),base,prism(r.lowRoof?r.top:inflate(r.top,.3),r.offset),{pieceId:r.pieceId,application:r.lowRoof?base.application??'balcony':'roof',lookColor:roofColor,lookTexture:roofTex.texture,lookTile:roofTex.tile});
 });
 const trimMeta=(floorLevel,application='wall')=>({application,floorLevel,storyIndex:floorLevel-1,structuralStatus:'NOT_EVALUATED'});
 g.corners.forEach((c,i)=>layer('look-corner-'+i,trimMeta(c.floorLevel),c.solid,{lookColor:trim,noPick:true}));
 const mainFascia=g.fascia.filter(f=>!f.lowRoof);mainFascia.length&&layer('look-fascia',trimMeta(project.shell.storyHeights.length,'roof'),merge(mainFascia.map(f=>f.solid)),{lookColor:trim,noPick:true});
 for(const st of [...new Set(g.fascia.filter(f=>f.lowRoof).map(f=>f.storyIndex))])layer('look-fascia-low-'+st,{application:'balcony',floorLevel:st+2,storyIndex:st,structuralStatus:'NOT_EVALUATED'},merge(g.fascia.filter(f=>f.lowRoof&&f.storyIndex===st).map(f=>f.solid)),{lookColor:trim,noPick:true});
 for(const f of g.frames)layer('look-frame-'+f.openingId,trimMeta(f.floorLevel),merge(f.solids),{lookColor:f.kind==='window'?hexNum(look.windowFrame):trim,noPick:true});
 g.rails.forEach((r,i)=>layer('look-rail-'+i,trimMeta(r.level,'railing'),r.solid,{lookColor:trim,noPick:true,floorLevel:r.level}));
 return {...solids,parts};
}
/** What the Look step can show for this house: porch posts, and open porch or balcony edges to rail. */
export function lookFeatures(project){
 const shell=project.shell,porch=a=>{try{return isPorchSupport(a,shell);}catch{return false;}};
 let tops=0;try{tops=openTops(shell,{wallThickness:THICK[shell.wallPly]??4.125}).filter(a=>a.use==='balcony').length;}catch{}
 const cuts=recessCutRectangles(shell),porches=cuts.filter(r=>!r.spec.startFloor&&!r.spec.balconyFloor).length;
 return {posts:shell.supportLayout.assemblies.filter(porch).reduce((n,a)=>n+(a.columns?.length??0),0),edges:cuts.length+tops,porches,balconies:cuts.length-porches+tops};
}
/**
 * What the finishes need, as plain geometry (no prices, no brands): cladding area net of openings, roof surface, trim
 * and railing lengths, porch posts. Independent of Sterling's panel counts and never changes them.
 */
export function finishQuantities(project,built){
 const look=lookOf(project),g=lookGeometry(project,built,look),sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0),ft2=n=>Math.round(n/144*100)/100,ft=n=>Math.round(n/12*100)/100;
 const casings=sum(g.frames,f=>f.lengthIn),corners=sum(g.corners,c=>c.lengthIn),fascia=sum(g.fascia,f=>f.lengthIn),railing=sum(g.rails,r=>r.lengthIn);
 return {
  cladding:{kind:look.wall.kind,color:look.wall.color,areaFt2:ft2(sum(g.cladding,c=>c.areaIn2)),openingsFt2:ft2(sum(g.cladding,c=>c.grossIn2-c.areaIn2))},
  roof:{material:look.roof.kind,color:look.roof.color,areaFt2:ft2(sum(g.roofing,r=>r.areaIn2))},
  trim:{color:look.trim,lengthFt:ft(corners+fascia+casings),cornersFt:ft(corners),fasciaFt:ft(fascia),casingsFt:ft(casings),windowFrameColor:look.windowFrame,doorColor:look.door},
  railing:{style:look.rail,porchStyle:look.porchRail,lengthFt:ft(railing),runs:g.rails.length,
   // Length by the style each run is built in (balcony and porch railings can differ).
   byStyle:Object.fromEntries([...new Set(g.rails.map(r=>r.style))].map(st=>[st,ft(sum(g.rails.filter(r=>r.style===st),r=>r.lengthIn))]))},
  porchPosts:{style:look.post,count:g.posts.length},
 };
}
