// Hip roof framing: the beams a hip roof's panels rest on. Each roof face's panels span from its eave wall up to where
// it meets the next face, so the hip lines (corner to peak) and the ridge between the two peaks need beams under them,
// and the points where the hips meet the ridge need posts. These are conceptual timber members with real geometry and
// takeoff quantities; the support model (support-geometry.mjs) only knows level, axis-aligned beams, so the diagonal
// hips are built here and added to the members list without changing panel bays or the panel takeoff.
// Sizes: the ridge is a level beam under an even load from the two long roof faces, which is what the app's beam
// sizing assumes, so it is sized like the gable ridge. A hip is sloped, carries a load that grows toward the peak and
// meets other beams at both ends, which that sizing does not cover: its section is a stated placeholder, size needs
// design. Posts are checked for the roof area around them. None of this is an engineered design.
// The framing is worked out per hip roof "wing": the one roof over the house, or, where a compound roof gives each
// wing of an L, T or U house its own roof (context.compoundRoof, roof-wings.mjs), every wing whose roof is a hip. Only
// the parts of a wing's hips and ridge that are its visible roof are framed. On a compound roof every valley between
// two sloped roofs is framed too, including the valleys of a cross-gable (two gable roofs meeting).
// Owners choose what they see: a post where roof lines meet can stand on a room wall instead (the wall then holds up
// the roof there and is built as its look) or move a short way along the ridge (project.roofPosts, roofPostSites).
import {measurePrismVolume} from './solid.mjs';
import {createSupportContext} from './support-context.mjs';
import {effectiveFootprint,effectiveEnclosure,shellAtLevel} from './footprint.mjs';
import {sizeBeam,sizePost} from './beam-sizing.mjs';
import {areaLoads,loadsFor,MAX_RIDGE_DEPTH_IN} from './builder-sizing.mjs';
import {stairGeometry} from './builder-stairs.mjs';
import {ROOF_POST_SHIFT_MIN_IN,ROOF_POST_SHIFT_MAX_IN,ROOF_POST_ID} from './builder-model.mjs';

const EPS=1e-6,copy=v=>structuredClone(v);
export const HIP_FRAMING_ID='hip-framing';
// The hips' stated placeholder section: a mid-range glulam, and never smaller than the ridge it meets. Size needs design.
export const HIP_PLACEHOLDER_IN=Object.freeze({widthIn:6.75,depthIn:13.5});
const POST_PLACEHOLDER_IN=6.75;
const provenance={kind:'conceptual_hip_framing',interpretation:'Hip and ridge beams follow the ideal hip and ridge lines under the roof panels; posts stand where hips meet the ridge. Sections are preliminary or placeholders; connections, thrust, bearing and capacity are not evaluated',structuralStatus:'NOT_EVALUATED',structuralApproval:false};
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k);
const rectPoly=r=>[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];

function inside(poly,p){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>p[1])!==(yj>p[1])&&p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi)hit=!hit;}return hit;}
function distanceToSegment(p,a,b){const d=sub(b,a),L=d[0]*d[0]+d[1]*d[1],t=L?Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/L)):0;return Math.hypot(p[0]-a[0]-t*d[0],p[1]-a[1]-t*d[1]);}
const onEdge=(poly,p,tol=1e-3)=>poly.some((a,i)=>distanceToSegment(p,a,poly[(i+1)%poly.length])<=tol);
const covered=(poly,p)=>inside(poly,p)||onEdge(poly,p);
/** The stretches [t0,t1] of the plan segment a→b where test(point) holds: sampled, then each change found to 1/100″. */
export function segmentRuns(a,b,test){
  const len=Math.hypot(...sub(b,a)),n=Math.max(8,Math.ceil(len/6)),at=t=>add(a,mul(sub(b,a),t)),ok=t=>test(at(t)),out=[];
  const edge=(lo,hi,loOk)=>{for(let i=0;i<40&&(hi-lo)*len>.01;i++){const m=(lo+hi)/2;if(ok(m)===loOk)lo=m;else hi=m;}return loOk?lo:hi;};
  let prev=ok(0),start=prev?0:null;
  for(let i=1;i<=n;i++){const t=i/n,cur=ok(t);if(cur!==prev){const e=edge((i-1)/n,t,prev);if(cur)start=e;else{out.push([start,e]);start=null;}}prev=cur;}
  if(start!==null)out.push([start,1]);
  return out;
}

/** The plan layout of a hip roof over the box x0..x1 × y0..y1: peaks (where hips meet the ridge), hip lines and the ridge. */
export function hipRoofLines(box,prefix=HIP_FRAMING_ID){
  const L=box.x1-box.x0,W=box.y1-box.y0,h=Math.min(L,W)/2,cx=(box.x0+box.x1)/2,cy=(box.y0+box.y1)/2;
  // Equal-pitch hip faces meet in a ridge along the longer side; a square plan is a pyramid with one peak.
  const peaks=Math.abs(L-W)<EPS?[[cx,cy]]:L>W?[[box.x0+h,cy],[box.x1-h,cy]]:[[cx,box.y0+h],[cx,box.y1-h]];
  const corners=[[box.x0,box.y0],[box.x1,box.y0],[box.x1,box.y1],[box.x0,box.y1]],nearest=c=>peaks.reduce((best,p)=>Math.hypot(...sub(p,c))<Math.hypot(...sub(best,c))-EPS?p:best,peaks[0]);
  return {peaks,hips:corners.map((corner,i)=>({id:`${prefix}-hip-${i+1}`,corner,peak:nearest(corner)})),ridge:peaks.length===2?{id:`${prefix}-ridge`,a:peaks[0],b:peaks[1]}:null,halfSpanIn:h};
}
/**
 * The plain hip roof to frame when the house has one roof: {id, box (its eave rectangle), planes (undersides, n·p ≤ c
 * below), region (plan outline the framing stays inside), z(x,y), visible(p)}. A drawn outline with wings has a compound
 * roof instead (context.compoundRoof), framed from its actual roof lines by compoundRoofFraming.
 */
export function hipRoofWings(shell,context){
  if(shell.roof!=='hip'||context.compoundRoof)return [];
  const planes=context.roofPlanes.map(p=>({normal:[...p.normal],constant:p.constant}));
  return [{id:'main',box:{x0:0,x1:shell.length,y0:0,y1:shell.width},planes,region:effectiveFootprint(shell),z:(x,y)=>context.heightAtWorld(x,y),visible:()=>true}];
}

// A convex planar face extruded sideways into a timber member, clipped by the roof undersides (a backed top) and any
// end planes. Metadata matches the app's other conceptual members, so it renders, selects and counts like them.
function member(id,{polygon,extrusion,widthAxis,lengthAxis,thickness,clipPlanes,role,application,top,wingId,widthIn,depthIn,lengthIn,planLengthIn}){
  const piece={id,pieceId:id,application,material:'glulam',kind:application,memberRole:application==='column'?'post':'beam',hipRole:role,roofWingId:wingId,polygon,extrusion,thickness,widthAxis,lengthAxis,
    strongAxis:application==='column'?'vertical':'along_member',operations:[],clipPlanes,supportAssemblyId:HIP_FRAMING_ID,assemblyId:HIP_FRAMING_ID,supportedFloor:'roof',
    floorLevel:top.level,storyIndex:top.index,ownerStoryIndex:top.index,architecturalKind:'roof_framing',sectionWidthIn:widthIn,sectionDepthIn:depthIn,lengthIn,planLengthIn,
    source:copy(provenance),status:'conceptual',structuralStatus:'NOT_EVALUATED',structuralApproval:false};
  const pts=[...polygon,...polygon.map(p=>add(p,extrusion))];
  piece.bounds={x0:Math.min(...pts.map(p=>p[0])),x1:Math.max(...pts.map(p=>p[0])),y0:Math.min(...pts.map(p=>p[1])),y1:Math.max(...pts.map(p=>p[1])),z0:Math.min(...pts.map(p=>p[2])),z1:Math.max(...pts.map(p=>p[2]))};
  piece.footprintPolygon=[polygon[0],polygon[1],add(polygon[1],extrusion),add(polygon[0],extrusion)].map(p=>p.slice(0,2));
  try{piece.volumeIn3=measurePrismVolume(piece);}catch{return null;}
  if(!(piece.volumeIn3>1))return null;
  piece.grossVolumeIn3=piece.volumeIn3;return piece;
}
function postPiece(id,[x,y],size,z0,z1,top,wingId){
  if(z1-z0<12)return null;const h=size/2;
  return member(id,{polygon:[[x-h,y-h,z1],[x+h,y-h,z1],[x+h,y+h,z1],[x-h,y+h,z1]],extrusion:[0,0,z0-z1],widthAxis:[1,0,0],lengthAxis:[0,0,1],thickness:z1-z0,clipPlanes:[],role:'post',application:'column',top,wingId,widthIn:size,depthIn:size,lengthIn:z1-z0,planLengthIn:0});
}

// ---- The owner's roof posts ---------------------------------------------------------------------------------------
// A post where roof lines meet stands in a top-floor room. The owner may stand it on a room wall instead: the wall holds
// up the roof at that point, built as its look (a painted wall is studs, with studs or a post built in under the point;
// a wood wall is CLT). It carries that point only: the roof panels do not rest on it, so their layout is unchanged. Or
// the post moves a short way along the ridge it holds up (the ridge then reaches past the post to where the lines meet).
// Stored as project.roofPosts [{id, wallId?, shiftIn?}] by post id; a choice that no longer fits is ignored, and the
// post is back.
export {ROOF_POST_SHIFT_MIN_IN,ROOF_POST_SHIFT_MAX_IN,ROOF_POST_ID};
const overStair=(openings,p)=>openings.some(o=>p[0]>o.x0-3&&p[0]<o.x1+3&&p[1]>o.y0-3&&p[1]<o.y1+3);
const roomWall=w=>w.source!=='exterior'&&!w.open;
// A wall can take a roof point where it is solid there: studs or CLT (not an opening or a beam on posts).
function solidAt(w,q){
  if(['framed','clt'].includes(w.construction))return w.construction;if(w.construction!=='mixed')return null;
  const d=sub(w.b,w.a),L2=d[0]*d[0]+d[1]*d[1],t=L2?((q[0]-w.a[0])*d[0]+(q[1]-w.a[1])*d[1])/L2:0,seg=w.segments?.find(s=>t>=s.t0-1e-9&&t<=s.t1+1e-9);
  return ['framed','clt'].includes(seg?.construction)?seg.construction:null;
}
/** Where a roof post may stand: its point where the lines meet, how far it may move along the ridge, and the walls it can use. */
function postSite({id,point,along,spanIn,choice,floor,enclosure,openings,size,holds,level}){
  const maxShiftIn=along?Math.max(0,Math.min(ROOF_POST_SHIFT_MAX_IN,Math.floor(spanIn/2-12))):0,walls=(floor?.walls??[]).filter(roomWall);
  const reach=size/2+2,fits=q=>covered(enclosure,q)&&!overStair(openings,q),under=q=>walls.filter(w=>distanceToSegment(q,w.a,w.b)<=reach&&solidAt(w,q)).map(w=>w.id);
  // Room walls that cross the ridge within the allowed move: the post can go there and the wall take over.
  const along_=[];if(along&&maxShiftIn>=ROOF_POST_SHIFT_MIN_IN)for(const w of walls){const d=sub(w.b,w.a),den=along[0]*d[1]-along[1]*d[0];if(Math.abs(den)<1e-9)continue;
    const s=((w.a[0]-point[0])*d[1]-(w.a[1]-point[1])*d[0])/den,u=((w.a[0]-point[0])*along[1]-(w.a[1]-point[1])*along[0])/den,shiftIn=Math.round(s);
    if(u<-1e-6||u>1+1e-6||shiftIn<ROOF_POST_SHIFT_MIN_IN||shiftIn>maxShiftIn)continue;const q=add(point,mul(along,shiftIn));if(fits(q)&&distanceToSegment(q,w.a,w.b)<=reach&&solidAt(w,q))along_.push({wallId:w.id,shiftIn});}
  const roomAt=q=>(floor?.rooms??[]).find(r=>covered(r.polygon,q))?.name??null;
  const site={id,level,at:[...point],point:[...point],room:roomAt(point),holds,sizeIn:size,along:along?[...along]:null,maxShiftIn,shiftIn:0,wallId:null,wallsUnder:under(point),wallsAlong:along_.sort((a,b)=>a.shiftIn-b.shiftIn||(a.wallId<b.wallId?-1:1)),choice:choice?copy(choice):null,ignored:false};
  if(!choice)return site;
  let q=point;
  if(choice.shiftIn!==undefined){if(!along||choice.shiftIn<ROOF_POST_SHIFT_MIN_IN||choice.shiftIn>maxShiftIn+1e-9||!fits(add(point,mul(along,choice.shiftIn))))return {...site,ignored:true};q=add(point,mul(along,choice.shiftIn));}
  let wall=null;if(choice.wallId!==undefined){wall=walls.find(w=>w.id===choice.wallId&&distanceToSegment(q,w.a,w.b)<=reach&&solidAt(w,q))??null;if(!wall)return {...site,ignored:true};}
  return {...site,point:q,room:roomAt(q),shiftIn:choice.shiftIn??0,wallId:wall?.id??null,wallConstruction:wall?solidAt(wall,q):null,wallsUnder:under(q)};
}
/**
 * The posts where roof lines meet on this house, each with where it may stand: {id, level, at (where the lines meet),
 * point (where it stands now), room, holds (the roof lines it holds up), along/maxShiftIn (the ridge it may move along),
 * shiftIn, wallId (the room wall holding up the roof there instead), wallsUnder, wallsAlong, choice, ignored}.
 */
export function roofPostSites(project,catalog=null){
  const layupThickness=catalog?Object.fromEntries(catalog.map(p=>[p.layup,p.thickness_in])):null;
  const context={...createSupportContext(project.shell,layupThickness?{layupThickness}:{}),state:project.shell};
  return hipRoofFraming(project,context).sites??[];
}
const shiftNote='A ridge that reaches past its post to where the roof lines meet carries them at its end; its size and that end need design.';
const wallNote=(site,level)=>(site.wallConstruction==='clt'?'Where roof lines meet on a CLT room wall, the wall carries them; the bearing there needs design.':'Where roof lines meet on a stud wall, studs or a post built into the wall under that point carry them; their size needs design.')+(level>1?' What carries that wall’s load down to the ground needs design.':'');

/**
 * The hip roof's framing for this project: {active, members (conceptual solids), summary (takeoff and words)}.
 * context is the build's support context (roof planes, stories, wall thickness).
 */
export function hipRoofFraming(project,context){
  const s=project.shell;
  if(context.compoundRoof)return compoundRoofFraming(project,context);
  const wings=hipRoofWings(s,context);if(!wings.length)return {active:false,members:[],summary:null,sites:[]};
  const choices=new Map((project.roofPosts??[]).map(x=>[x.id,x])),sites=[],wallRests=[];
  const top=context.stories.at(-1),level=top.index+1,t=context.t,topInfo={level,index:top.index};
  let enclosure;try{enclosure=effectiveEnclosure(shellAtLevel(s,level));}catch{enclosure=effectiveFootprint(s);}
  const loads=loadsFor(project),area=areaLoads(s,'roof',loads),floor=project.architecture.floors.find(f=>f.level===level);
  const openings=(project.architecture.floors.find(f=>f.level===level-1)?.stairs??[]).flatMap(st=>{try{return stairGeometry(s,level-1,st).openings;}catch{return [];}});
  const members=[],items=[],needsDesign=[];
  for(const wing of wings){
    const prefix=wing.id==='main'?HIP_FRAMING_ID:`${HIP_FRAMING_ID}-${wing.id}`,lines=hipRoofLines(wing.box,prefix),z=p=>wing.z(p[0],p[1]);
    const box=wing.box,insideBox=[{normal:[-1,0,0],constant:-box.x0},{normal:[1,0,0],constant:box.x1},{normal:[0,-1,0],constant:-box.y0},{normal:[0,1,0],constant:box.y1}];
    const framed=p=>covered(wing.region,p)&&wing.visible(p),clips=[...wing.planes,...insideBox],ridgeHere=[];
    // Ridge: level, between the peaks, carrying half of each long face's panels (eave wall centre to ridge), so the
    // app's uniform-load glulam sizing applies, simply supported on the posts at the peaks.
    let ridgeSection=null;
    if(lines.ridge){
      const tribIn=Math.max(0,2*lines.halfSpanIn-t)/2;
      for(const [t0,t1] of segmentRuns(lines.ridge.a,lines.ridge.b,framed)){
        const a=add(lines.ridge.a,mul(sub(lines.ridge.b,lines.ridge.a),t0)),b=add(lines.ridge.a,mul(sub(lines.ridge.b,lines.ridge.a),t1)),span=Math.hypot(...sub(b,a));if(span<12)continue;
        const sized=sizeBeam({spanIn:span,totalPlf:area.totalPsf*tribIn/12,livePlf:area.livePsf*tribIn/12,kind:'roof',maxDepthIn:MAX_RIDGE_DEPTH_IN});
        const section=sized?{widthIn:sized.widthIn,depthIn:sized.depthIn}:{widthIn:10.75,depthIn:MAX_RIDGE_DEPTH_IN};ridgeSection=section;
        const d=mul(sub(b,a),1/span),n=[-d[1],d[0]],zr=z(a),off=mul(n,-section.widthIn/2);
        const polygon=[[...add(a,off),zr],[...add(b,off),zr],[...add(b,off),zr-section.depthIn],[...add(a,off),zr-section.depthIn]];
        const id=ridgeHere.length?`${lines.ridge.id}-${ridgeHere.length+1}`:lines.ridge.id;
        const piece=member(id,{polygon,extrusion:[...mul(n,section.widthIn),0],widthAxis:[d[0],d[1],0],lengthAxis:[d[0],d[1],0],thickness:section.widthIn,clipPlanes:clips,role:'ridge',application:'beam',top:topInfo,wingId:wing.id,...section,lengthIn:span,planLengthIn:span});
        if(!piece)continue;members.push(piece);
        // An end that stops short of a peak dies into the roof this wing joins; what holds it there needs design.
        const ends=[a,b].filter(p=>!lines.peaks.some(q=>Math.hypot(...sub(p,q))<1));
        const item={id,role:'ridge',wingId:wing.id,lengthIn:span,planLengthIn:span,widthIn:section.widthIn,depthIn:section.depthIn,sizeStatus:sized?'preliminary':'over_limit',tributaryIn:tribIn,totalPlf:area.totalPsf*tribIn/12,ends:[a,b]};
        items.push(item);ridgeHere.push(item);
        if(!sized)needsDesign.push('The hip roof’s ridge is too long for a beam up to '+MAX_RIDGE_DEPTH_IN+'″ deep on posts at its ends alone; it needs posts along the way or another design.');
        if(ends.length)needsDesign.push('Where a hip roof’s ridge runs into the roof it joins, the end of its ridge beam and the valleys there need design.');
      }
    }
    // Hips: corner of the outside walls up to the peak, following the line where two roof faces meet.
    const hipSection={widthIn:Math.max(HIP_PLACEHOLDER_IN.widthIn,ridgeSection?.widthIn??0),depthIn:Math.max(HIP_PLACEHOLDER_IN.depthIn,ridgeSection?.depthIn??0)},hipAtPeak=new Map();
    for(const hip of lines.hips){
      const last=segmentRuns(hip.corner,hip.peak,framed).find(([,t1])=>t1>1-1e-4);if(!last)continue;
      const P=add(hip.corner,mul(sub(hip.peak,hip.corner),last[0])),A=hip.peak,planLength=Math.hypot(...sub(A,P));if(planLength<12)continue;
      const d=mul(sub(A,P),1/planLength),n=[-d[1],d[0]],zP=z(P),zA=z(A),m=(zA-zP)/planLength,dv=hipSection.depthIn*Math.hypot(1,m),off=mul(n,-hipSection.widthIn/2);
      // Run on past the peak by a beam's width and let the end planes mitre it against the other hips and the ridge.
      const reach=hipSection.widthIn,E=add(A,mul(d,reach)),zE=zA+m*reach,sx=Math.sign(A[0]-hip.corner[0]),sy=Math.sign(A[1]-hip.corner[1]);
      const ends=[...(sx?[{normal:[sx,0,0],constant:sx*A[0]}]:[]),...(sy?[{normal:[0,sy,0],constant:sy*A[1]}]:[])];
      const polygon=[[...add(P,off),zP],[...add(E,off),zE],[...add(E,off),zE-dv],[...add(P,off),zP-dv]],lengthIn=planLength*Math.hypot(1,m),k=Math.hypot(1,m);
      const piece=member(hip.id,{polygon,extrusion:[...mul(n,hipSection.widthIn),0],widthAxis:[d[0],d[1],0],lengthAxis:[d[0]/k,d[1]/k,m/k],thickness:hipSection.widthIn,clipPlanes:[...clips,...ends],role:'hip',application:'beam',top:topInfo,wingId:wing.id,...hipSection,lengthIn,planLengthIn:planLength});
      if(!piece)continue;members.push(piece);
      // What the low end rests on: the outside walls' corner, a porch post, or nothing modelled (a valley, open space).
      const onWalls=covered(enclosure,P)||segmentRuns(P,add(P,mul(d,t*1.5)),p=>covered(enclosure,p)).length>0;
      const walls=onWalls?(floor?.walls??[]).filter(w=>w.source==='exterior'&&!w.open&&distanceToSegment(P,w.a,w.b)<=t+1):[];
      const porchPost=!onWalls&&s.supportLayout.assemblies.some(a=>a.id.startsWith('auto-porch-')&&a.columns.some(c=>{const q=a.axis==='length'?[c.at,a.position]:[a.position,c.at];return Math.hypot(...sub(q,P))<=24;}));
      const stud=walls.some(w=>w.construction!=='clt'&&!(w.construction==='mixed'&&w.segments?.every(x=>x.construction==='clt')));
      let rests=onWalls&&walls.length?(stud?'corner_post':'outside_wall'):porchPost?'porch_post':null;
      if(rests==='corner_post'){
        // A stud corner can't take a beam's end on its own: a post built into the corner, flush with the outside faces.
        const loadLb=area.totalPsf*lines.halfSpanIn**2/2/144/3,p=sizePost({loadLb,heightIn:top.clearHeight,kind:'roof',braced:true,widthIn:POST_PLACEHOLDER_IN,depthIn:POST_PLACEHOLDER_IN})?POST_PLACEHOLDER_IN:(sizePost({loadLb,heightIn:top.clearHeight,kind:'roof'})?.widthIn??10.75);
        const cx=Math.min(Math.max(P[0],box.x0+p/2),box.x1-p/2),cy=Math.min(Math.max(P[1],box.y0+p/2),box.y1-p/2),post=postPiece(`${hip.id}-post`,[cx,cy],p,top.baseZ,zP-dv,topInfo,wing.id);
        if(post){members.push(post);items.push({id:post.id,role:'post',at:'hip_end',wingId:wing.id,lengthIn:post.lengthIn,widthIn:p,depthIn:p,loadLb,sizeStatus:'preliminary',standsOn:level>1?'floor':'ground'});}else rests=null;
      }
      if(!rests)needsDesign.push('One hip’s low end is over '+(onWalls?'a wall that isn’t an outside wall here':'open space or a valley')+', with nothing modelled under it; its support needs design.');
      items.push({id:piece.id,role:'hip',wingId:wing.id,lengthIn,planLengthIn:planLength,widthIn:hipSection.widthIn,depthIn:hipSection.depthIn,sizeStatus:'placeholder',rests,pitch:`${Math.round(m*12*10)/10} in 12`});
      const key=A.join(':');hipAtPeak.set(key,[...(hipAtPeak.get(key)??[]),{dv,zA}]);
    }
    // Posts where hips meet the ridge: from the top floor up to the underside of the beams there.
    for(const [i,A] of lines.peaks.entries()){
      const meeting=hipAtPeak.get(A.join(':'))??[],ridge=ridgeHere.find(r=>r.ends.some(p=>Math.hypot(...sub(p,A))<1));if(!meeting.length&&!ridge)continue;
      const zA=z(A),depth=Math.max(ridge?ridge.depthIn:0,...meeting.map(x=>x.dv)),id=lines.peaks.length>1?`${prefix}-post-${i+1}`:`${prefix}-post`;
      if(!covered(enclosure,A)){needsDesign.push('Where a hip roof’s hips meet its ridge is outside the top floor’s walls; a post there needs design.');continue;}
      if(openings.some(o=>A[0]>o.x0-3&&A[0]<o.x1+3&&A[1]>o.y0-3&&A[1]<o.y1+3)){needsDesign.push('Where the hips meet the ridge is over the stairwell, so no post can stand there; that point needs design.');continue;}
      const ridgeShare=ridge?ridge.totalPlf*ridge.lengthIn/2/12:0,hipShare=meeting.length*area.totalPsf*lines.halfSpanIn**2/2/144*2/3,loadLb=ridgeShare+hipShare;
      const height0=zA-depth-top.baseZ,sized0=sizePost({loadLb,heightIn:height0,kind:'roof'});
      // The owner's choice: stand on a room wall, or move a short way along the ridge (postSite).
      const other=ridge?.ends.find(p=>Math.hypot(...sub(p,A))>=1),span=other?Math.hypot(...sub(other,A)):0;
      const site=postSite({id,point:A,along:other?mul(sub(other,A),1/span):null,spanIn:span,choice:choices.get(id),floor,enclosure,openings,size:sized0?.widthIn??10.75,holds:[...(ridge?['ridge']:[]),...meeting.map(()=>'hip')],level});sites.push(site);
      if(site.shiftIn){ridge.sizeStatus='placeholder';ridge.postInsetIn=Math.max(ridge.postInsetIn??0,site.shiftIn);needsDesign.push(shiftNote);}
      if(site.wallId){wallRests.push({id,wallId:site.wallId,point:[...site.point],construction:site.wallConstruction,loadLb,level});needsDesign.push(wallNote(site,level));continue;}
      const Q=site.point,zTop=site.shiftIn?z(Q)-ridge.depthIn:zA-depth,height=zTop-top.baseZ,sized=site.shiftIn?sizePost({loadLb,heightIn:height,kind:'roof'}):sized0,size=sized?.widthIn??10.75;
      const post=postPiece(id,Q,size,top.baseZ,zTop,topInfo,wing.id);if(!post)continue;members.push(post);
      const wall=(floor?.walls??[]).find(w=>w.source!=='exterior'&&!w.open&&distanceToSegment(Q,w.a,w.b)<=size/2+2);
      const room=(floor?.rooms??[]).find(r=>covered(r.polygon,Q));
      items.push({id,role:'post',at:'peak',wingId:wing.id,lengthIn:height,widthIn:size,depthIn:size,loadLb,sizeStatus:sized?'preliminary':'over_limit',standsIn:wall?'wall':room?.name??null,standsOn:level>1?'floor':'ground',level,...(site.shiftIn?{shiftIn:site.shiftIn}:{})});
    }
  }
  for(const x of items)delete x.ends;
  const beams=items.filter(x=>x.role!=='post'),posts=items.filter(x=>x.role==='post'),hips=beams.filter(x=>x.role==='hip');
  if(level>1&&posts.some(x=>x.at==='peak'))needsDesign.push('The posts where the hips meet the ridge stand on the floor '+level+' panels; what carries them down to the ground needs design.');
  const summary={roof:'hip',wings:wings.map(w=>w.id),items,hipCount:hips.length,valleyCount:0,ridgeCount:beams.filter(x=>x.role==='ridge').length,postCount:posts.length,valleyLengthIn:0,
    beamLengthIn:beams.reduce((n,x)=>n+x.lengthIn,0),hipLengthIn:hips.reduce((n,x)=>n+x.lengthIn,0),ridgeLengthIn:beams.filter(x=>x.role==='ridge').reduce((n,x)=>n+x.lengthIn,0),
    volumeIn3:members.reduce((n,p)=>n+p.volumeIn3,0),hipSection:hips[0]?{widthIn:hips[0].widthIn,depthIn:hips[0].depthIn}:{...HIP_PLACEHOLDER_IN},hipSectionSource:'placeholder',needsDesign:[...new Set(needsDesign)],
    stillNeedsEngineer:['hip beam sizes (load grows toward the peak; sloped beams)','hip-to-ridge and hip-to-wall connections','outward thrust at the wall corners','post bearing and what carries it to the foundation','valleys where roofs meet'],
    structuralStatus:'NOT_EVALUATED',structuralApproval:false,source:copy(provenance),...(wallRests.length?{wallRests}:{})};
  return {active:members.length>0,members,summary,sites};
}

// ---- Compound roofs ---------------------------------------------------------------------------------------------
// An L, stepped, T or U house has a roof per wing (roof-wings.mjs); where any of them is a hip, its roof lines are not
// the four corner-to-peak lines of a box. They are read off the roof itself: every edge where two faces on different
// planes meet is a ridge (level, the roof falls away on both sides), a hip (sloped, falls away) or a valley (the roof
// rises on both sides). Hips, valleys and ridges that involve a hip roof are framed, the parts over the house only;
// a gable wing's ridge is the app's ridge beam (roof-wing-supports.mjs) and valleys between gable wings stay unframed.
const samePlane=(p,q)=>Math.abs(p.a-q.a)<1e-9&&Math.abs(p.b-q.b)<1e-9&&Math.abs(p.c-q.c)<1e-6;
const planeZ=(p,[x,y])=>p.a*x+p.b*y+p.c,planeClip=p=>({normal:[-p.a,-p.b,1],constant:p.c});
/**
 * The roof lines of a compound roof, merged along each straight line: [{kind:'ridge'|'hip'|'valley', a, b (plan ends),
 * planes:[A,B], wings:[idA,idB]}]. Coplanar faces (strips of one plane, or two wings' planes that line up) are no line.
 */
export function compoundRoofLines(compound){
  const faces=compound.faces,raw=[],tol=1e-4;
  const centroid=poly=>poly.reduce((m,p)=>[m[0]+p[0]/poly.length,m[1]+p[1]/poly.length],[0,0]);
  for(let i=0;i<faces.length;i++)for(let j=i+1;j<faces.length;j++){
    const A=faces[i],B=faces[j];if(samePlane(A.plane,B.plane))continue;
    for(let e=0;e<A.polygon.length;e++){
      const p=A.polygon[e],q=A.polygon[(e+1)%A.polygon.length],L=Math.hypot(...sub(q,p));if(L<tol)continue;
      const u=mul(sub(q,p),1/L),n=[-u[1],u[0]],dot=v=>v[0]*u[0]+v[1]*u[1],off=v=>v[0]*n[0]+v[1]*n[1];
      for(let f=0;f<B.polygon.length;f++){
        const r=B.polygon[f],s=B.polygon[(f+1)%B.polygon.length];
        if(Math.abs(off(sub(r,p)))>tol||Math.abs(off(sub(s,p)))>tol)continue;
        const t0=Math.max(0,Math.min(dot(sub(r,p)),dot(sub(s,p)))),t1=Math.min(L,Math.max(dot(sub(r,p)),dot(sub(s,p))));if(t1-t0<.5)continue;
        const a=add(p,mul(u,t0)),b=add(p,mul(u,t1)),m=mul(add(a,b),.5),side=Math.sign(off(sub(centroid(A.polygon),m)))||1,probe=add(m,mul(n,side));
        // Convex where the other face's plane, carried over this face, lies above it: there the roof is the lower of the two.
        const convex=planeZ(B.plane,probe)>planeZ(A.plane,probe)+1e-9,level=Math.abs(planeZ(A.plane,a)-planeZ(A.plane,b))<1e-6;
        raw.push({kind:convex?(level?'ridge':'hip'):'valley',a,b,planes:[A.plane,B.plane],wings:[A.wingId,B.wingId]});
      }
    }
  }
  // One line per straight run with the same two planes.
  const key=x=>{const d=sub(x.b,x.a),L=Math.hypot(...d);let u=mul(d,1/L);if(u[0]< -1e-9||Math.abs(u[0])<=1e-9&&u[1]<0)u=mul(u,-1);
    const off=-u[1]*x.a[0]+u[0]*x.a[1],pk=x.planes.map(p=>[p.a,p.b,p.c].map(v=>v.toFixed(6)).join(',')).sort().join('|');return {u,id:[u.map(v=>v.toFixed(6)).join(','),off.toFixed(3),x.kind,pk].join('#')};};
  const groups=new Map();for(const x of raw){const k=key(x);(groups.get(k.id)??groups.set(k.id,{u:k.u,list:[]}).get(k.id)).list.push(x);}
  const out=[];
  for(const {u,list} of groups.values()){
    const at=p=>p[0]*u[0]+p[1]*u[1],spans=list.map(x=>{const s0=at(x.a),s1=at(x.b);return s0<=s1?[s0,x.a,s1,x.b,x]:[s1,x.b,s0,x.a,x];}).sort((m,n)=>m[0]-n[0]);
    let cur=null;for(const sp of spans){if(cur&&sp[0]<=cur[2]+.01){if(sp[2]>cur[2]){cur[2]=sp[2];cur[3]=sp[3];}continue;}if(cur)out.push(cur);cur=[...sp];}
    if(cur)out.push(cur);
  }
  return out.map(([,a,,b,x])=>({kind:x.kind,a,b,planes:x.planes,wings:x.wings}));
}
function compoundRoofFraming(project,context){
  const s=project.shell,c=context.compoundRoof,top=context.stories.at(-1),level=top.index+1,t=context.t,topInfo={level,index:top.index};
  const style=new Map(c.segments.map(w=>[w.id,w.st?.roof])),hipWing=id=>style.get(id)==='hip';
  // The roof is over the top floor, which may have its own outline (shell.floorOutlines); with none this is the house's.
  const footprint=effectiveFootprint(shellAtLevel(s,level));let enclosure;try{enclosure=effectiveEnclosure(shellAtLevel(s,level));}catch{enclosure=footprint;}
  const loads=loadsFor(project),area=areaLoads(s,'roof',loads),floor=project.architecture.floors.find(f=>f.level===level);
  const openings=(project.architecture.floors.find(f=>f.level===level-1)?.stairs??[]).flatMap(st=>{try{return stairGeometry(s,level-1,st).openings;}catch{return [];}});
  const lines=compoundRoofLines(c),sloped=p=>Math.hypot(p.a,p.b)>1e-9,choices=new Map((project.roofPosts??[]).map(x=>[x.id,x])),sites=[],wallRests=[];
  const framed=[...lines.filter(l=>l.kind==='ridge'?l.wings.every(hipWing):l.wings.some(hipWing)),
    // Valleys where two roofs that are not hips meet (a cross-gable), listed after the hip roofs' lines so those keep their ids.
    ...lines.filter(l=>l.kind==='valley'&&!l.wings.some(hipWing)&&l.planes.every(sloped)).map(l=>({...l,plain:true}))];
  // The parts over the house only (eaves overhang without framing).
  const runs=[];
  // Ends found where the line leaves the outline are snapped onto the corner they reach (found to 1/100″).
  const snap=p=>footprint.find(v=>Math.hypot(...sub(v,p))<.05)??p;
  for(const l of framed)for(const [t0,t1] of segmentRuns(l.a,l.b,p=>covered(footprint,p))){const a=snap(add(l.a,mul(sub(l.b,l.a),t0))),b=snap(add(l.a,mul(sub(l.b,l.a),t1)));if(Math.hypot(...sub(b,a))>=12)runs.push({...l,a,b});}
  // A ridge that other roof lines land on part-way along carries point loads, which the beam sizing does not cover.
  const onRun=(p,r,margin)=>{const d=sub(r.b,r.a),L=Math.hypot(...d),t=((p[0]-r.a[0])*d[0]+(p[1]-r.a[1])*d[1])/L;return t>margin&&t<L-margin&&distanceToSegment(p,r.a,r.b)<2;};
  const members=[],items=[],needsDesign=[],count={hip:0,valley:0,ridge:0},sections=new Map();let biggest=null;
  for(const r of runs.filter(r=>r.kind==='ridge')){
    const span=Math.hypot(...sub(r.b,r.a)),k=Math.hypot(r.planes[0].a,r.planes[0].b),half=k>0?(planeZ(r.planes[0],r.a)-context.eaveZ)/k:0,tribIn=Math.max(0,2*half-t)/2;
    const loaded=runs.some(o=>o!==r&&[o.a,o.b].some(p=>onRun(p,r,6)));
    const sized=loaded?null:sizeBeam({spanIn:span,totalPlf:area.totalPsf*tribIn/12,livePlf:area.livePsf*tribIn/12,kind:'roof',maxDepthIn:MAX_RIDGE_DEPTH_IN});
    const section=sized?{widthIn:sized.widthIn,depthIn:sized.depthIn,status:'preliminary'}:{...HIP_PLACEHOLDER_IN,status:loaded?'placeholder':'over_limit'};
    sections.set(r,section);if(!biggest||section.depthIn>biggest.depthIn)biggest=section;
    if(loaded)needsDesign.push('A ridge beam that other roof lines land on part-way along needs its size designed.');
    else if(!sized)needsDesign.push('A ridge is too long for a beam up to '+MAX_RIDGE_DEPTH_IN+'″ deep on posts at its ends alone; it needs posts along the way or another design.');
  }
  const slopedSection={widthIn:Math.max(HIP_PLACEHOLDER_IN.widthIn,biggest?.widthIn??0),depthIn:Math.max(HIP_PLACEHOLDER_IN.depthIn,biggest?.depthIn??0),status:'placeholder'};
  for(const r of runs)if(!sections.has(r))sections.set(r,slopedSection);
  // Outline edges trim a member's end where it meets an outside wall, at corners that point outward only.
  const outline=footprint.map((p,i)=>[p,footprint[(i+1)%footprint.length]]),orientation=Math.sign(footprint.reduce((n,p,i)=>{const q=footprint[(i+1)%footprint.length];return n+p[0]*q[1]-q[0]*p[1];},0))||1;
  const reflex=p=>{const i=footprint.findIndex(v=>Math.hypot(...sub(v,p))<.5);if(i<0)return false;const a=footprint[(i+footprint.length-1)%footprint.length],b=footprint[(i+1)%footprint.length],cr=(p[0]-a[0])*(b[1]-p[1])-(p[1]-a[1])*(b[0]-p[0]);return Math.sign(cr)===-orientation;};
  const endTrim=p=>reflex(p)?[]:outline.filter(([a,b])=>distanceToSegment(p,a,b)<.5).map(([a,b])=>{const d=sub(b,a),L=Math.hypot(...d),n=[d[1]/L*orientation,-d[0]/L*orientation];return {normal:[n[0],n[1],0],constant:n[0]*a[0]+n[1]*a[1]};});
  // Ends within a foot of each other are one meeting point (a nearly square wing's ridge is shorter than that and is left out).
  // The app's roof beams (gable ridge beams, roof beams): a cross-gable valley's high end rests against the side of one.
  const ridgeBeams=s.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof'&&a.kind==='beam_columns').map(a=>({...(a.axis==='length'?{a:[a.start,a.position],b:[a.end,a.position]}:{a:[a.position,a.start],b:[a.position,a.end]}),axis:a.axis,position:a.position,start:a.start,end:a.end,half:(a.beam?.width??6)/2}));
  const ends=[],node=p=>{let v=ends.find(e=>Math.hypot(...sub(e.point,p))<12);if(!v){v={point:p,points:[],lines:[]};ends.push(v);}v.points.push(p);v.point=mul(v.points.reduce((m,q)=>add(m,q),[0,0]),1/v.points.length);return v;};
  for(const r of runs){
    const section=sections.get(r);let P=r.a,A=r.b;const d=mul(sub(A,P),1/Math.hypot(...sub(A,P))),n=[-d[1],d[0]],half=section.widthIn/2;
    // A valley's flat top meets a falling roof past its high end: it stops short there, as far as its top corners need.
    let faceClip=null;
    if(r.kind==='valley'){const hi=planeZ(r.planes[0],P)>planeZ(r.planes[0],A)?'a':'b',end=hi==='a'?P:A,back=hi==='a'?d:mul(d,-1),z=planeZ(r.planes[0],end);
      // A cross-gable valley runs up to the side of the ridge beam it lands on and is cut square to that side (it hangs
      // from the beam there); the beam's top is the ridge, above the valley's, so nothing pokes through the roof.
      const lowEnd=hi==='a'?A:P,at=(b,q)=>b.axis==='length'?q[0]:q[1],across=(b,q)=>b.axis==='length'?q[1]:q[0];
      const host=r.plain?ridgeBeams.find(b=>distanceToSegment(end,b.a,b.b)<=6&&at(b,end)>b.start+1&&at(b,end)<b.end-1&&Math.abs(across(b,lowEnd)-b.position)>b.half):null;
      if(host){const mv=host.axis==='length'?[0,1]:[1,0],side=Math.sign(across(host,lowEnd)-host.position),face=host.position+side*host.half,up=mul(back,-1),dm=up[0]*mv[0]+up[1]*mv[1],nn=[-up[1],up[0]];
        const reach=(face-across(host,lowEnd))/dm+half*Math.abs(nn[0]*mv[0]+nn[1]*mv[1])/Math.abs(dm),E=add(lowEnd,mul(up,reach));
        if(hi==='a')P=E;else A=E;faceClip={normal:[-side*mv[0],-side*mv[1],0],constant:-side*face};}
      else for(let trim=0;trim<=4*half;trim+=.25){const q=add(end,mul(back,trim)),zq=planeZ(r.planes[0],q);if([1,-1].every(sg=>c.heightAt(...add(q,mul(n,sg*half)))>=zq-1e-9)){if(hi==='a')P=q;else A=q;break;}}}
    const planLength=Math.hypot(...sub(A,P)),zP=planeZ(r.planes[0],P),zA=planeZ(r.planes[0],A),m=(zA-zP)/planLength,kk=Math.hypot(1,m),dv=section.depthIn*kk,off=mul(n,-half);
    const polygon=[[...add(P,off),zP],[...add(A,off),zA],[...add(A,off),zA-dv],[...add(P,off),zP-dv]],role=r.kind,id=`${HIP_FRAMING_ID}-${role}-${count[role]+1}`;
    // A hip or ridge is backed to the two roof faces over it; a valley's faces rise away from it, so its top stays flat.
    const clips=[...(r.kind==='valley'?[]:r.planes.map(planeClip)),...endTrim(P),...endTrim(A),...(faceClip?[faceClip]:[])];
    const piece=member(id,{polygon,extrusion:[...mul(n,section.widthIn),0],widthAxis:[d[0],d[1],0],lengthAxis:[d[0]/kk,d[1]/kk,m/kk],thickness:section.widthIn,clipPlanes:clips,role,application:'beam',top:topInfo,wingId:r.wings.find(hipWing)??r.wings[0],widthIn:section.widthIn,depthIn:section.depthIn,lengthIn:planLength*kk,planLengthIn:planLength});
    if(!piece)continue;count[role]++;members.push(piece);
    const low=zP<=zA?r.a:r.b;
    items.push({id,role,wingIds:[...new Set(r.wings)],planEnds:[[...r.a],[...r.b]],lengthIn:planLength*kk,planLengthIn:planLength,widthIn:section.widthIn,depthIn:section.depthIn,sizeStatus:section.status,...(role==='ridge'?{}:{pitch:`${Math.round(Math.abs(m)*12*10)/10} in 12`})});
    for(const p of [r.a,r.b])node(p).lines.push({dv,z:planeZ(r.planes[0],p),id,role,low:p===low&&role!=='ridge',plain:Boolean(r.plain)});
  }
  // What each end rests on: an outside wall, another of these beams, the app's ridge beam, a porch post, a room wall the
  // owner chose, or a post where the lines meet inside the house.
  const enclosureEdges=enclosure.map((p,i)=>[p,enclosure[(i+1)%enclosure.length]]);let posts=0;
  for(const e of ends){
    const p=e.point,onWalls=enclosureEdges.some(([a,b])=>distanceToSegment(p,a,b)<=t+1);
    let rests=null;
    if(onWalls){const walls=(floor?.walls??[]).filter(w=>w.source==='exterior'&&!w.open&&distanceToSegment(p,w.a,w.b)<=t+1);rests=walls.some(w=>w.construction!=='clt'&&!(w.construction==='mixed'&&w.segments?.every(x=>x.construction==='clt')))?'outside_wall_studs':'outside_wall';}
    else if(runs.some(r=>onRun(p,r,6)))rests='beam';
    else if(ridgeBeams.some(r=>distanceToSegment(p,r.a,r.b)<=6))rests='ridge_beam';
    else if(s.supportLayout.assemblies.some(a=>a.id.startsWith('auto-porch-')&&a.columns.some(col=>Math.hypot(...sub(a.axis==='length'?[col.at,a.position]:[a.position,col.at],p))<=24)))rests='porch_post';
    else if(covered(enclosure,p)){
      if(openings.some(o=>p[0]>o.x0-3&&p[0]<o.x1+3&&p[1]>o.y0-3&&p[1]<o.y1+3))needsDesign.push('Where roof lines meet over the stairwell no post can stand; that point needs design.');
      else{const z=Math.min(...e.lines.map(x=>x.z)),depth=Math.max(...e.lines.map(x=>x.dv)),id=`${HIP_FRAMING_ID}-post-${posts+1}`,size=POST_PLACEHOLDER_IN;
        // The owner's choice: a room wall, or a short way along a ridge that ends here (postSite).
        const rl=e.lines.find(x=>x.role==='ridge'),ri=rl&&items.find(i=>i.id===rl.id),other=ri?.planEnds.find(q=>Math.hypot(...sub(q,p))>=12),span=other?Math.hypot(...sub(other,p)):0;
        const site=postSite({id,point:p,along:other?mul(sub(other,p),1/span):null,spanIn:span,choice:choices.get(id),floor,enclosure,openings,size,holds:e.lines.map(x=>x.role),level});sites.push(site);
        if(site.shiftIn){ri.sizeStatus='placeholder';ri.postInsetIn=Math.max(ri.postInsetIn??0,site.shiftIn);needsDesign.push(shiftNote);}
        if(site.wallId){posts++;rests='wall';wallRests.push({id,wallId:site.wallId,point:[...site.point],construction:site.wallConstruction,level,lines:e.lines.length});needsDesign.push(wallNote(site,level));}
        else{const Q=site.point,zTop=site.shiftIn?rl.z-rl.dv:z-depth,post=postPiece(id,Q,size,top.baseZ,zTop,topInfo,null);
        if(post){posts++;members.push(post);rests='post';const wall=(floor?.walls??[]).find(w=>w.source!=='exterior'&&!w.open&&distanceToSegment(Q,w.a,w.b)<=size/2+2),room=(floor?.rooms??[]).find(r=>covered(r.polygon,Q));
          items.push({id,role:'post',at:'meeting',lengthIn:zTop-top.baseZ,widthIn:size,depthIn:size,sizeStatus:'placeholder',standsIn:wall?'wall':room?.name??null,standsOn:level>1?'floor':'ground',level,lines:e.lines.length,...(site.shiftIn?{shiftIn:site.shiftIn}:{})});}}}
    }
    for(const x of e.lines){const item=items.find(i=>i.id===x.id);if(x.low)item.rests=rests;else if(x.plain)item.restsTop=rests;}
    if(rests==='ridge_beam'&&e.lines.some(x=>x.plain&&!x.low))needsDesign.push('The ridge beam the valleys land on carries them as point loads, which its sizing does not include; its size needs design.');
    if(!rests)needsDesign.push('One roof line ends over open space with nothing modelled under it; its support needs design.');
  }
  const beams=items.filter(x=>x.role!=='post'),postItems=items.filter(x=>x.role==='post'),of=role=>beams.filter(x=>x.role===role),len=role=>of(role).reduce((n,x)=>n+x.lengthIn,0);
  if(level>1&&postItems.length)needsDesign.push('The posts where roof lines meet stand on the floor '+level+' panels; what carries them down to the ground needs design.');
  const hipWings=c.segments.filter(w=>hipWing(w.id)).map(w=>w.id);
  // A compound roof with no hip roof is framed only where it has valleys; with none, there is nothing to add.
  if(!hipWings.length&&!members.length)return {active:false,members:[],summary:null,sites};
  const summary={roof:hipWings.length?'hip':'valleys',compound:true,wings:hipWings,items,hipCount:of('hip').length,valleyCount:of('valley').length,ridgeCount:of('ridge').length,postCount:postItems.length,
    beamLengthIn:beams.reduce((n,x)=>n+x.lengthIn,0),hipLengthIn:len('hip'),valleyLengthIn:len('valley'),ridgeLengthIn:len('ridge'),volumeIn3:members.reduce((n,p)=>n+p.volumeIn3,0),
    hipSection:{widthIn:slopedSection.widthIn,depthIn:slopedSection.depthIn},hipSectionSource:'placeholder',needsDesign:[...new Set(needsDesign)],
    stillNeedsEngineer:hipWings.length?['hip and valley beam sizes (sloped beams; loads vary along them)','post sizes where roof lines meet','connections where hips, valleys and ridges meet and at the walls','outward thrust at the wall corners','post bearing and what carries it to the foundation']:
      ['valley beam sizes (sloped beams; loads vary along them)','ridge beam sizes where the valleys land on them','connections where the valleys meet the ridge beams and at the walls',...(postItems.length?['post sizes where roof lines meet','post bearing and what carries it to the foundation']:[])],
    structuralStatus:'NOT_EVALUATED',structuralApproval:false,source:copy(provenance),...(wallRests.length?{wallRests}:{})};
  return {active:members.length>0,members,summary,sites};
}
