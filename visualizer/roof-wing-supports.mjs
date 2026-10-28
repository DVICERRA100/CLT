// Supports the app places under a compound roof (roof-wings.mjs): a ridge beam under every gable wing's ridge, and
// porch beams that follow the wing roof over each open porch. Sizes are placeholders for builder-sizing; the valleys
// and hips where wings meet are not placed here: hip-framing.mjs frames the hips, valleys and ridges of hip roofs, and
// the valleys between any two sloped roofs (a cross-gable's valleys hang from these ridge beams).
import {createSupportContext} from './support-context.mjs';
import {compoundRoofLines} from './hip-framing.mjs';
import {recessCutRectangles} from './footprint.mjs';
import {WEAK_AXIS_OVERHANG_IN,STRONG_AXIS_OVERHANG_IN} from './support-geometry.mjs';
const WALL_T={TL300S:4.125,TL500S:6.875,TL700S:9.625},POST=6,beam=()=>({material:'glulam',width:6,depth:12});
const column=(id,at)=>({id,at,material:'glulam',width:POST,depth:POST});
export const wingRoofOf=shell=>{try{return createSupportContext(shell).compoundRoof;}catch{return null;}};
/**
 * Ridge beams for a compound roof, or null for a single roof. A wing's beam runs from its gable wall to where its ridge
 * meets the roof it joins; if that roof's own ridge beam is straight ahead it runs on to rest against it, otherwise a
 * post holds that end. The main roof keeps the plain ids (prefix + n).
 */
export function wingRidgeBeams(shell,prefix){
 const ctx=createSupportContext(shell),c=ctx.compoundRoof;if(!c)return null;
 const top=shell.storyHeights.length-1,wings=c.summary.wings,out=[],lines=new Map();
 const runsAt=(axis,at)=>{const u=axis==='length'?'x':'y',v=u==='x'?'y':'x',runs=[];
  for(const [a,b] of ctx.occupiedDomains.filter(d=>d.storyIndex===top&&d[v+'0']<at-3&&d[v+'1']>at+3).map(d=>[d[u+'0'],d[u+'1']]).sort((m,n)=>m[0]-n[0])){const last=runs.at(-1);if(last&&a<=last[1]+1e-6)last[1]=Math.max(last[1],b);else runs.push([a,b]);}
  return runs;};
 for(const w of wings)if(w.roof==='gable'&&w.ridgeLine)lines.set(w.id,w.ridgeLine);
 for(const w of wings){const r=lines.get(w.id);if(!r)continue;
  let lo=r.start,hi=r.end,rest=null;
  // Where the ridge ends in another roof whose ridge beam crosses straight ahead, the beam runs on to that beam's side.
  // A roof beam the planner already put across the way (nearer than that ridge) takes the end instead.
  const host=w.parent&&lines.get(w.parent),across=shell.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof'&&a.kind==='beam_columns'&&!a.id.startsWith(prefix)&&a.axis!==r.axis&&a.start<r.position-3&&a.end>r.position+3).map(a=>({position:a.position,half:a.beam.width/2}));
  if(r.junctionEnd&&host&&host.axis!==r.axis&&r.position>host.start+3&&r.position<host.end-3)across.push({position:host.position,half:3});
  if(r.junctionEnd){const start=r.junctionEnd==='start',faces=across.map(a=>a.position+(start?a.half:-a.half)).filter(f=>start?f<lo:f>hi).sort((m,n)=>start?n-m:m-n);
   if(faces.length){if(start)lo=faces[0];else hi=faces[0];rest=r.junctionEnd;}}
  runsAt(r.axis,r.position).map(([a,b])=>[Math.max(a,lo),Math.min(b,hi)]).filter(([a,b])=>b-a>2*POST).forEach(([a,b],i)=>{
   const id=prefix+(w.id==='main'?'':w.id+'-')+(i+1),columns=[];
   if(rest!=='start'||a>lo+1e-6)columns.push(column(id+'-a',a+POST/2));if(rest!=='end'||b<hi-1e-6)columns.push(column(id+'-b',b-POST/2));
   out.push({id,supportedFloor:'roof',axis:r.axis,position:r.position,start:a,end:b,kind:'beam_columns',beam:beam(),columns});});
 }
 return out;
}
/**
 * Porch beams under a compound roof, or null for a single roof. Over each open porch, every wing roof that reaches past
 * the porch further than a panel may overhang gets beams: where the porch is at the wing's gable end, beams under its
 * eaves and ridge run out to the porch edge (as on a plain house); where the porch is under the wing's eave, one beam
 * runs along the porch edge, across the panels, with a post at each end.
 */
export function wingPorchSupports(shell,prefix){
 const c=wingRoofOf(shell);if(!c)return null;
 const t=WALL_T[shell.wallPly]??4.125,uAxis=shell.ridge==='width'?'width':'length',U=uAxis==='length'?shell.length:shell.width,out=[],b=beam();
 const uv=r=>uAxis==='length'?{u0:r.x0,u1:r.x1,v0:r.y0,v1:r.y1}:{u0:r.y0,u1:r.y1,v0:r.x0,v1:r.x1};
 for(const p of recessCutRectangles(shell).filter(r=>!r.spec.balconyFloor)){
  const P=uv(p),depth=p.spec.depth,front=p.end==='front';
  for(const w of c.summary.wings){const W=uv(w.rect),v0=Math.max(P.v0,W.v0),v1=Math.min(P.v1,W.v1);
   if(v1-v0<=2*POST||Math.min(P.u1,W.u1)-Math.max(P.u0,W.u0)<=1e-6)continue;
   const gableEnd=(w.ridge==='length')===(uAxis==='length');
   if(gableEnd){
    if(depth+w.rakeOverhang<=WEAK_AXIS_OVERHANG_IN+t+1e-6)continue;
    const lines=new Set();if(Math.abs(v0-W.v0)<1e-6)lines.add(v0+b.width/2);if(Math.abs(v1-W.v1)<1e-6)lines.add(v1-b.width/2);
    const ridge=w.ridgeLine?.position;if(w.roof==='gable'&&ridge>v0+b.width&&ridge<v1-b.width)lines.add(ridge);
    const [start,end]=front?[P.u0,P.u0+depth+t/2]:[P.u1-depth-t/2,P.u1];
    for(const v of [...lines].sort((m,n)=>m-n)){const id=prefix+p.end+'-'+Math.round(v);
     out.push({id,supportedFloor:'roof',axis:uAxis,position:v,start,end,kind:'beam_columns',beam:{...b},columns:[column(id+'-edge',front?start+POST/2:end-POST/2)]});}
   }else{
    if(depth+w.eaveOverhang<=STRONG_AXIS_OVERHANG_IN+t+1e-6)continue;
    const at=front?P.u0+b.width/2:P.u1-b.width/2,id=prefix+p.end+'-edge-'+Math.round(v0);
    out.push({id,supportedFloor:'roof',axis:uAxis==='length'?'width':'length',position:at,start:v0,end:v1,kind:'beam_columns',beam:{...b},columns:[column(id+'-a',v0+POST/2),column(id+'-b',v1-POST/2)]});
   }
  }
 }
 return out;
}
/** Plain-language construction notes for a compound roof (builder view and the design package). */
export function wingDecisions(project){
 const c=wingRoofOf(project.shell);if(!c)return [];const wings=c.summary.wings,out=[];
 // Every valley between two sloped roofs has a beam under it (hip-framing.mjs); one against a flat roof does not.
 const flatValleys=compoundRoofLines(c).filter(l=>l.kind==='valley'&&l.planes.some(p=>Math.hypot(p.a,p.b)<=1e-9)).length;
 out.push({area:'roof',title:'Roof wings',value:wings.length+' roofs · '+wings.map(w=>w.roof).join(', '),note:'Each wing has its own roof planes; where wings meet, their roofs meet in valleys. '+(wings.some(w=>w.roof==='hip')?'Hip roofs are framed along their hips, valleys and ridges (see Hip roof framing); the sizes of those beams and where they meet need design.':'A beam runs under each valley, from the outside wall up to the ridge beam (see Valley framing); the sizes of those beams and where they meet need design.')+(flatValleys?' Where a sloped roof meets a flat one, that valley’s framing needs design.':'')});
 return out;
}
