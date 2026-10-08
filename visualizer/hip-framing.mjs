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
// the parts of a wing's hips and ridge that are its visible roof are framed; valleys where roofs meet are not.
import {measurePrismVolume} from './solid.mjs';
import {effectiveFootprint,effectiveEnclosure,shellAtLevel} from './footprint.mjs';
import {sizeBeam,sizePost} from './beam-sizing.mjs';
import {areaLoads,loadsFor,MAX_RIDGE_DEPTH_IN} from './builder-sizing.mjs';
import {stairGeometry} from './builder-stairs.mjs';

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
 * The hip roofs to frame: {id, box (the hip planes' eave rectangle), planes (undersides, n·p ≤ c below), region (plan
 * outline its framing stays inside), visible(p) (whether this wing's roof is the roof there)}.
 */
export function hipRoofWings(shell,context){
  const asClip=p=>p.normal?{normal:[...p.normal],constant:p.constant}:{normal:[-p.a,-p.b,1],constant:p.c};
  const compound=context.compoundRoof;
  if(compound?.segments)return compound.segments.filter(s=>s.st?.roof==='hip').map(s=>{const planes=s.planes.map(asClip),alongX=s.st.ridge==='length',r=s.rect;
    const z=(x,y)=>Math.min(...planes.map(p=>p.constant-p.normal[0]*x-p.normal[1]*y));
    return {id:s.id,box:alongX?{x0:s.ends.lo,x1:s.ends.hi,y0:r.y0,y1:r.y1}:{x0:r.x0,x1:r.x1,y0:s.ends.lo,y1:s.ends.hi},planes,region:rectPoly(r),z,
      visible:p=>Math.abs(context.heightAtWorld(p[0],p[1])-z(p[0],p[1]))<.25};});
  if(shell.roof!=='hip')return [];
  const planes=context.roofPlanes.map(asClip);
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

/**
 * The hip roof's framing for this project: {active, members (conceptual solids), summary (takeoff and words)}.
 * context is the build's support context (roof planes, stories, wall thickness).
 */
export function hipRoofFraming(project,context){
  const s=project.shell,wings=hipRoofWings(s,context);if(!wings.length)return {active:false,members:[],summary:null};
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
      const height=zA-depth-top.baseZ,sized=sizePost({loadLb,heightIn:height,kind:'roof'}),size=sized?.widthIn??10.75;
      const post=postPiece(id,A,size,top.baseZ,zA-depth,topInfo,wing.id);if(!post)continue;members.push(post);
      const wall=(floor?.walls??[]).find(w=>w.source!=='exterior'&&!w.open&&distanceToSegment(A,w.a,w.b)<=size/2+2);
      const room=(floor?.rooms??[]).find(r=>covered(r.polygon,A));
      items.push({id,role:'post',at:'peak',wingId:wing.id,lengthIn:height,widthIn:size,depthIn:size,loadLb,sizeStatus:sized?'preliminary':'over_limit',standsIn:wall?'wall':room?.name??null,standsOn:level>1?'floor':'ground',level});
    }
  }
  for(const x of items)delete x.ends;
  const beams=items.filter(x=>x.role!=='post'),posts=items.filter(x=>x.role==='post'),hips=beams.filter(x=>x.role==='hip');
  if(level>1&&posts.some(x=>x.at==='peak'))needsDesign.push('The posts where the hips meet the ridge stand on the floor '+level+' panels; what carries them down to the ground needs design.');
  const summary={roof:'hip',wings:wings.map(w=>w.id),items,hipCount:hips.length,ridgeCount:beams.filter(x=>x.role==='ridge').length,postCount:posts.length,
    beamLengthIn:beams.reduce((n,x)=>n+x.lengthIn,0),hipLengthIn:hips.reduce((n,x)=>n+x.lengthIn,0),ridgeLengthIn:beams.filter(x=>x.role==='ridge').reduce((n,x)=>n+x.lengthIn,0),
    volumeIn3:members.reduce((n,p)=>n+p.volumeIn3,0),hipSection:hips[0]?{widthIn:hips[0].widthIn,depthIn:hips[0].depthIn}:{...HIP_PLACEHOLDER_IN},hipSectionSource:'placeholder',needsDesign:[...new Set(needsDesign)],
    stillNeedsEngineer:['hip beam sizes (load grows toward the peak; sloped beams)','hip-to-ridge and hip-to-wall connections','outward thrust at the wall corners','post bearing and what carries it to the foundation','valleys where roofs meet'],
    structuralStatus:'NOT_EVALUATED',structuralApproval:false,source:copy(provenance)};
  return {active:members.length>0,members,summary};
}
