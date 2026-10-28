// Compound roofs for drawn outlines. An L, stepped, T or U house gets a main roof and a roof over each wing instead
// of one roof over its bounding box. The outline is split into rectangles from the footprint alone, so a wing keeps
// its id (taken from the outside wall at its tip) and its settings through edits that keep it. Each wing has its own
// style, steepness, overhangs and ridge direction, matching the main roof unless the owner changes it
// (shell.roofWings). A wing runs into the roof it joins until it is buried under it, so the roofs meet in valleys;
// the roof at every point is the highest wing roof there. Inches, world x/y. Geometry only: valleys, hips, every
// junction and the framing under them stay conceptual and need engineering (structuralApproval:false).
import {effectiveFootprint,isCustomFootprint,footprintEdges} from './footprint.mjs';
const EPS=1e-7,TIE=1e-10,AREA=1e-4;
export const ROOF_STYLES=['gable','hip','shed','flat'];
export const MAIN_ROOF_ID='main';
const STYLE_KEYS=['roof','pitch','eaveOverhang','rakeOverhang'];
const MAX_VERTICES=24,MAX_SEGMENTS=8;
// The roofs of the wings, keyed by the roof-plane array a support context hands out, so the support geometry can ask
// for heights and clip planes of a compound roof where it would otherwise take the lowest of all the planes.
export const compoundRoofs=new WeakMap();

const uniq=values=>[...new Set(values)].sort((a,b)=>a-b).filter((v,i,a)=>!i||v-a[i-1]>1e-9);
function inside(p,poly){let r=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])r=!r;}return r;}
const area2=poly=>Math.abs(poly.reduce((n,p,i)=>{const q=poly[(i+1)%poly.length];return n+p[0]*q[1]-q[0]*p[1];},0))/2;
const opposite={x0:'x1',x1:'x0',y0:'y1',y1:'y0'};

// ---- Splitting the outline into a main roof and wings ----
function cellGrid(poly){
 const xs=uniq(poly.map(p=>p[0])),ys=uniq(poly.map(p=>p[1])),nx=xs.length-1,ny=ys.length-1,mask=new Uint8Array(nx*ny);
 for(let i=0;i<nx;i++)for(let j=0;j<ny;j++)mask[i*ny+j]=inside([(xs[i]+xs[i+1])/2,(ys[j]+ys[j+1])/2],poly)?1:0;
 return {xs,ys,nx,ny,mask};
}
const dims=(g,r)=>({w:g.xs[r.i1+1]-g.xs[r.i0],h:g.ys[r.j1+1]-g.ys[r.j0]});
const cellArea=(g,r)=>{const d=dims(g,r);return d.w*d.h;};
// Every rectangle of cells that cannot grow in any direction.
function maximalRects(g,mask){
 const {nx,ny}=g,out=[],has=(i,j)=>i>=0&&i<nx&&j>=0&&j<ny&&mask[i*ny+j]===1;
 for(let i0=0;i0<nx;i0++){const full=new Uint8Array(ny).fill(1);
  for(let i1=i0;i1<nx;i1++){for(let j=0;j<ny;j++)full[j]&=has(i1,j)?1:0;
   for(let j=0;j<ny;){if(!full[j]){j++;continue;}let j1=j;while(j1+1<ny&&full[j1+1])j1++;
    const column=i=>{for(let k=j;k<=j1;k++)if(!has(i,k))return false;return true;};
    if(!column(i0-1)&&!column(i1+1))out.push({i0,i1,j0:j,j1});j=j1+1;}}}
 return out;
}
function components(g,mask){
 const {nx,ny}=g,seen=new Uint8Array(nx*ny),out=[];
 for(let s=0;s<nx*ny;s++){if(!mask[s]||seen[s])continue;const m=new Uint8Array(nx*ny),stack=[s];seen[s]=1;
  while(stack.length){const c=stack.pop();m[c]=1;const i=Math.floor(c/ny),j=c%ny;
   for(const [a,b] of [[i-1,j],[i+1,j],[i,j-1],[i,j+1]])if(a>=0&&a<nx&&b>=0&&b<ny){const n=a*ny+b;if(mask[n]&&!seen[n]){seen[n]=1;stack.push(n);}}}
  out.push(m);}
 return out;
}
// The side of r lying against p (r's side), or null.
function touching(r,p){
 if((r.i1+1===p.i0||p.i1+1===r.i0)&&Math.min(r.j1,p.j1)>=Math.max(r.j0,p.j0))return r.i1+1===p.i0?'x1':'x0';
 if((r.j1+1===p.j0||p.j1+1===r.j0)&&Math.min(r.i1,p.i1)>=Math.max(r.i0,p.i0))return r.j1+1===p.j0?'y1':'y0';
 return null;
}
// A wing's ridge runs out from the roof it joins; the main roof's ridge runs along the sides its wings join, so they
// meet its slopes in valleys rather than its gable walls.
function autoAxis(g,node){
 if(node.side)return node.side[0];
 let along=0,across=0;for(const c of node.children){const a=cellArea(g,c.rect);if(c.side[0]==='x')along+=a;else across+=a;}
 if(along!==across)return along>across?'y':'x';const d=dims(g,node.rect);return d.w>=d.h?'x':'y';
}
// Lower is better: fewer pieces, wings no wider than the slope they run into, no wing against a gable end.
function scoreOf(g,node){
 const R=dims(g,node.rect),axis=autoAxis(g,node),span=axis==='x'?R.h:R.w;let s=10;
 for(const c of node.children){s+=c.score;const C=dims(g,c.rect),vertical=c.side[0]==='x',cspan=vertical?C.h:C.w,depth=vertical?C.w:C.h;
  if((axis==='y')===vertical){if(cspan>span+1e-6)s+=30+100*(cspan/span-1);}else s+=20;
  if(depth<30)s+=40;}
 return s;
}
function decompose(g,mask,parent,memo){
 const key=mask.join('')+'|'+(parent?[parent.i0,parent.i1,parent.j0,parent.j1].join(','):'');
 if(memo.has(key))return memo.get(key);
 let rects=maximalRects(g,mask).map(r=>({...r,side:parent?touching(r,parent):null})).filter(r=>!parent||r.side);
 rects.sort((a,b)=>cellArea(g,b)-cellArea(g,a)||a.i0-b.i0||a.j0-b.j0);rects=rects.slice(0,4);
 let best=null;
 for(const r of rects){
  const rest=mask.slice();for(let i=r.i0;i<=r.i1;i++)for(let j=r.j0;j<=r.j1;j++)rest[i*g.ny+j]=0;
  const children=[];let ok=true;
  for(const c of components(g,rest)){const k=decompose(g,c,r,memo);if(!k){ok=false;break;}children.push(k);}
  if(!ok)continue;const node={rect:r,side:r.side,children};node.score=scoreOf(g,node);
  if(!best||node.score<best.score-1e-9)best=node;
 }
 memo.set(key,best);return best;
}
const layoutCache=new Map();
/**
 * The roof wings of a drawn outline: the main roof and every wing, parents first, or null when the outline is a
 * plain rectangle (or too intricate to split, when it keeps one roof over the whole outline).
 * Segment: {id, index, rect, parent (index), side (the wing's side against its parent), autoRidge ('length' = along x)}.
 */
export function roofWingLayout(state){
 if(!isCustomFootprint(state))return null;
 const poly=effectiveFootprint(state),ids=footprintEdges(state);
 if(poly.length<=4||poly.length>MAX_VERTICES)return null;
 const key=JSON.stringify([poly,ids.map(e=>e.id)]);if(layoutCache.has(key))return layoutCache.get(key);
 const g=cellGrid(poly),root=decompose(g,g.mask,null,new Map());let result=null;
 if(root){
  const segments=[];
  const walk=(node,parent)=>{const r=node.rect,seg={index:segments.length,rect:{x0:g.xs[r.i0],x1:g.xs[r.i1+1],y0:g.ys[r.j0],y1:g.ys[r.j1+1]},parent,side:node.side,autoRidge:autoAxis(g,node)==='x'?'length':'width'};
   segments.push(seg);for(const c of [...node.children].sort((a,b)=>a.rect.i0-b.rect.i0||a.rect.j0-b.rect.j0))walk(c,seg.index);};
  walk(root,null);
  const used=new Set([MAIN_ROOF_ID]);
  for(const seg of segments){
   if(seg.parent===null){seg.id=MAIN_ROOF_ID;continue;}
   // A wing is named after the outside wall at its tip, so it keeps its settings while the house is reshaped.
   const r=seg.rect,overlap=(e,side)=>{const vertical=side[0]==='x',line=r[side];if((e.axis==='width')!==vertical||Math.abs(e.position-line)>1e-6)return 0;const [a,b]=vertical?[r.y0,r.y1]:[r.x0,r.x1],q=vertical?1:0;return Math.min(b,Math.max(e.start[q],e.end[q]))-Math.max(a,Math.min(e.start[q],e.end[q]));};
   const pick=sides=>ids.map(e=>({e,n:Math.max(...sides.map(s=>overlap(e,s)))})).filter(x=>x.n>1e-6).sort((a,b)=>b.n-a.n)[0]?.e;
   const tip=pick([opposite[seg.side]])??pick(['x0','x1','y0','y1'].filter(s=>s!==seg.side));
   let id='wing-'+(tip?.id??seg.index);while(used.has(id))id+='-b';used.add(id);seg.id=id;
  }
  if(segments.length>1&&segments.length<=MAX_SEGMENTS)result={segments,wings:segments.length-1};
 }
 if(layoutCache.size>64)layoutCache.delete(layoutCache.keys().next().value);
 layoutCache.set(key,result);return result;
}

// ---- Settings per wing ----
/** What a wing's roof is: the owner's choices for it, or the main roof's where it matches. */
export function roofWingSettings(state,seg){
 const o=state.roofWings?.[seg.id]??{},main=seg.id===MAIN_ROOF_ID,match=main||!STYLE_KEYS.some(k=>Object.hasOwn(o,k));
 const roof=match?state.roof:o.roof??state.roof;
 let pitch=roof==='flat'?0:match?state.pitch:o.pitch??state.pitch;if(roof!=='flat'&&!(pitch>=1))pitch=6;
 return {roof,pitch,eaveOverhang:match?state.eaveOverhang:o.eaveOverhang??state.eaveOverhang,rakeOverhang:match?state.rakeOverhang:o.rakeOverhang??state.rakeOverhang,
  ridge:o.ridge??seg.autoRidge,ridgeChosen:Object.hasOwn(o,'ridge'),match};
}
const finite=(v,label,min,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`${label}: use ${min}–${max}`);};
/** shell.roofWings: {wingId: {roof?, pitch?, eaveOverhang?, rakeOverhang?, ridge?}}; absent keys follow the main roof. */
export function validateRoofWings(state,eaveZ){
 if(!Object.hasOwn(state,'roofWings'))return;const w=state.roofWings;
 if(!w||typeof w!=='object'||Array.isArray(w))throw Error('Roof wings: use an object keyed by wing');
 for(const [id,o] of Object.entries(w)){
  if(!/^[A-Za-z0-9_-]{1,160}$/.test(id))throw Error('Roof wings: unsupported wing id');
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>![...STYLE_KEYS,'ridge'].includes(k)))throw Error(`Roof wing ${id}: unsupported fields`);
  if(id===MAIN_ROOF_ID&&Object.keys(o).some(k=>k!=='ridge'))throw Error('The main roof takes its style from the house; only its ridge direction is stored per wing');
  if(Object.hasOwn(o,'roof')&&!ROOF_STYLES.includes(o.roof))throw Error(`Roof wing ${id}: unsupported roof type`);
  if(Object.hasOwn(o,'pitch')){finite(o.pitch,`Roof wing ${id} pitch`,0,18);if(o.roof==='flat'?o.pitch!==0:o.pitch<1&&o.roof!==undefined)throw Error(`Roof wing ${id}: pitch must suit its roof type`);}
  if(Object.hasOwn(o,'eaveOverhang'))finite(o.eaveOverhang,`Roof wing ${id} eave overhang`,0,60);
  if(Object.hasOwn(o,'rakeOverhang'))finite(o.rakeOverhang,`Roof wing ${id} rake overhang`,0,48);
  if(Object.hasOwn(o,'ridge')&&!['length','width'].includes(o.ridge))throw Error(`Roof wing ${id}: ridge runs along length or width`);
 }
 // Like the main roof, a wing's eaves must stay above the base datum.
 const layout=roofWingLayout(state);if(!layout||!Number.isFinite(eaveZ))return;
 for(const seg of layout.segments){const st=roofWingSettings(state,seg);
  if(eaveZ-roofWingDrop(st)<=1e-8)throw Error('Roof underside at an overhang must stay above the base datum; increase clear heights or reduce pitch/overhang');}
}
/** How far a wing's eave drops below the eave line at the edge of its overhang. */
export const roofWingDrop=st=>st.roof==='flat'?0:(st.roof==='hip'?Math.max(st.eaveOverhang,st.rakeOverhang):st.eaveOverhang)*st.pitch/12;
/** Override entries without the wings the outline no longer has removed; null when nothing is left. */
export function liveRoofWings(state){
 const w=state.roofWings;if(!w)return null;const ids=new Set((roofWingLayout(state)?.segments??[]).map(s=>s.id)),out={};
 for(const [id,o] of Object.entries(w))if(ids.has(id)&&Object.keys(o).length)out[id]=structuredClone(o);
 return Object.keys(out).length?out:null;
}

// ---- Geometry ----
const height=(planes,x,y)=>{let z=Infinity;for(const p of planes)z=Math.min(z,p.a*x+p.b*y+p.c);return z;};
function clipHalf(poly,a,b,c){// keep a*x+b*y<=c
 const out=[];
 for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length],dp=a*p[0]+b*p[1]-c,dq=a*q[0]+b*q[1]-c;
  if(dp<=EPS)out.push(p);if((dp< -EPS&&dq>EPS)||(dp>EPS&&dq< -EPS)){const t=dp/(dp-dq);out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t]);}}
 return out.filter((p,i)=>{const q=out[(i+1)%out.length];return out.length<2||Math.hypot(p[0]-q[0],p[1]-q[1])>1e-9;});
}
const rectPoly=r=>[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];
const rectSides=r=>[[-1,0,-r.x0],[1,0,r.x1],[0,-1,-r.y0],[0,1,r.y1]];
// The planes of one wing's roof, z = a*x + b*y + c, passing the eave height at its wall lines.
function planesFor(seg,st,E,ends){
 const k=st.roof==='flat'?0:st.pitch/12,alongX=st.ridge==='length',r=seg.rect,P=[],add=(name,a,b,c)=>P.push({id:`${seg.id}-${name}`,a,b,c,wingId:seg.id});
 if(st.roof==='flat'){add('roof-flat',0,0,E);return P;}
 if(st.roof==='shed'){
  // A lean-to: a wing whose slope runs toward the roof it joins rises toward it; otherwise high at the far side.
  const lean=seg.side&&seg.side[0]!==(alongX?'x':'y'),high=lean?seg.side:(alongX?'y1':'x1');
  if(high==='y1')add('roof-shed',0,k,E-k*r.y0);else if(high==='y0')add('roof-shed',0,-k,E+k*r.y1);else if(high==='x1')add('roof-shed',k,0,E-k*r.x0);else add('roof-shed',-k,0,E+k*r.x1);
  return P;
 }
 const hip=st.roof==='hip',v=hip?'hip-v-':'roof-';
 if(alongX){add(v+'low',0,k,E-k*r.y0);add(v+'high',0,-k,E+k*r.y1);}else{add(v+'low',k,0,E-k*r.x0);add(v+'high',-k,0,E+k*r.x1);}
 if(hip){if(alongX){add('hip-u-low',k,0,E-k*ends.lo);add('hip-u-high',-k,0,E+k*ends.hi);}else{add('hip-u-low',0,k,E-k*ends.lo);add('hip-u-high',0,-k,E+k*ends.hi);}}
 return P;
}
// How far into the roof it joins a wing must run before it is buried under that roof, or null if it never is.
function burialDepth(seg,st,wingPlanes,parent,E){
 const side=seg.side,vertical=side[0]==='x',sign=side.endsWith('1')?1:-1,line=seg.rect[side],pr=parent.rect,avail=vertical?(sign>0?pr.x1-line:line-pr.x0):(sign>0?pr.y1-line:line-pr.y0);
 const [s0,s1]=vertical?[seg.rect.y0,seg.rect.y1]:[seg.rect.x0,seg.rect.x1],all=[...wingPlanes,...parent.planes];
 const gap=depth=>{const at=line+sign*depth,pt=s=>vertical?[at,s]:[s,at],ss=[s0,s1];
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){const p=all[i],q=all[j],den=vertical?p.b-q.b:p.a-q.a;if(Math.abs(den)<1e-12)continue;
   const s=vertical?(q.a*at+q.c-p.a*at-p.c)/den:(q.b*at+q.c-p.b*at-p.c)/den;if(s>s0&&s<s1)ss.push(s);}
  return Math.max(...ss.map(s=>{const [x,y]=pt(s);return height(wingPlanes,x,y)-height(parent.planes,x,y);}));};
 if(gap(0)<=1e-6)return {depth:0,avail};
 const step=Math.max(.5,avail/256);let lo=0,hi=null;
 for(let d=step;d<avail+step;d+=step){const x=Math.min(d,avail);if(gap(x)<=1e-6){hi=x;break;}lo=x;if(x>=avail)break;}
 if(hi===null)return {depth:null,avail};
 for(let n=0;n<80&&hi-lo>1e-10;n++){const m=(lo+hi)/2;if(gap(m)<=1e-9)hi=m;else lo=m;}
 return {depth:hi,avail};
}
// Strips of one roof plane, cut only along its slope so every panel runs the full way from ridge to eave or valley.
function slabMerge(pieces,widthX){
 const W=uniq(pieces.flatMap(p=>p.map(v=>widthX?v[0]:v[1]))).filter((v,i,a)=>!i||v-a[i-1]>1e-6),cols=[];
 const range=(poly,w)=>{let lo=Infinity,hi=-Infinity;for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length],pw=widthX?p[0]:p[1],qw=widthX?q[0]:q[1],pl=widthX?p[1]:p[0],ql=widthX?q[1]:q[0];
   if(Math.abs(pw-w)<=1e-6){lo=Math.min(lo,pl);hi=Math.max(hi,pl);}
   if((pw-w)*(qw-w)<0){const t=(w-pw)/(qw-pw),l=pl+(ql-pl)*t;lo=Math.min(lo,l);hi=Math.max(hi,l);}}return lo<=hi?[lo,hi]:null;};
 for(let k=0;k<W.length-1;k++){
  const wa=W[k],wb=W[k+1];if(wb-wa<=1e-6)continue;const traps=[];
  for(const p of pieces){let q=clipHalf(clipHalf(p,widthX?-1:0,widthX?0:-1,-wa),widthX?1:0,widthX?0:1,wb);if(q.length<3||area2(q)<=AREA)continue;
   const A=range(q,wa),B=range(q,wb);if(A&&B)traps.push({wa,wb,loA:A[0],hiA:A[1],loB:B[0],hiB:B[1]});}
  traps.sort((a,b)=>a.loA+a.loB-b.loA-b.loB);const merged=[];
  for(const t of traps){const m=merged.at(-1);if(m&&Math.abs(m.hiA-t.loA)<=1e-5&&Math.abs(m.hiB-t.loB)<=1e-5){m.hiA=t.hiA;m.hiB=t.hiB;}else merged.push({...t});}
  cols.push(merged);
 }
 const out=[],open=[];
 for(const col of cols){const next=[];
  for(const t of col){const slope=(a,b)=>(b-a)/(t.wb-t.wa),prev=open.find(o=>Math.abs(o.wb-t.wa)<=1e-6&&Math.abs(o.loB-t.loA)<=1e-5&&Math.abs(o.hiB-t.hiA)<=1e-5&&
    Math.abs((o.loB-o.loA)/(o.wb-o.wa)-slope(t.loA,t.loB))<=1e-7&&Math.abs((o.hiB-o.hiA)/(o.wb-o.wa)-slope(t.hiA,t.hiB))<=1e-7);
   if(prev){open.splice(open.indexOf(prev),1);prev.wb=t.wb;prev.loB=t.loB;prev.hiB=t.hiB;next.push(prev);}else next.push({...t});}
  for(const o of open)out.push(o);open.length=0;open.push(...next);}
 out.push(...open);
 return out.map(t=>{const pt=(w,l)=>widthX?[w,l]:[l,w],poly=[pt(t.wa,t.loA),pt(t.wb,t.loB),pt(t.wb,t.hiB),pt(t.wa,t.hiA)];
  return poly.filter((p,i)=>{const q=poly[(i+1)%poly.length];return Math.hypot(p[0]-q[0],p[1]-q[1])>1e-9;});}).filter(p=>p.length>=3&&area2(p)>AREA&&area2(p)>1e-3*Math.max(...p.map((v,i)=>Math.hypot(v[0]-p[(i+1)%p.length][0],v[1]-p[(i+1)%p.length][1]))));
}
function subtract(pieces,halfPlanes){
 const out=[];
 for(const piece of pieces){let rest=piece;
  for(const [a,b,c] of halfPlanes){if(rest.length<3)break;const outside=clipHalf(rest,-a,-b,-c);if(outside.length>=3&&area2(outside)>AREA)out.push(outside);rest=clipHalf(rest,a,b,c);}
  // What is left lies inside the hiding region and is dropped.
 }
 return out;
}
const inRect=(r,x,y,t=1e-9)=>x>=r.x0-t&&x<=r.x1+t&&y>=r.y0-t&&y<=r.y1+t;
const contains=(a,b,t=1e-6)=>a.x0<=b.x0+t&&a.x1>=b.x1-t&&a.y0<=b.y0+t&&a.y1>=b.y1-t;
const toClip=p=>({normal:[-p.a,-p.b,1],constant:p.c,source:{kind:'conceptual_geometry',interpretation:'Wall top bevel/roof seat follows the underside of the wing roof above it; no bearing design or engineering approval'},status:'conceptual'});
function maxOver(planes,r){
 const pts=rectPoly(r),ok=(x,y)=>inRect(r,x,y,EPS);
 for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++){const p=planes[i],q=planes[j],a=p.a-q.a,b=p.b-q.b,c=q.c-p.c;
  for(const x of [r.x0,r.x1])if(Math.abs(b)>EPS){const y=(c-a*x)/b;if(ok(x,y))pts.push([x,y]);}
  for(const y of [r.y0,r.y1])if(Math.abs(a)>EPS){const x=(c-b*y)/a;if(ok(x,y))pts.push([x,y]);}
  for(let n=j+1;n<planes.length;n++){const o=planes[n],d=p.a-o.a,e=p.b-o.b,f=o.c-p.c,det=a*e-b*d;if(Math.abs(det)>EPS){const x=(c*e-b*f)/det,y=(a*f-c*d)/det;if(ok(x,y))pts.push([x,y]);}}}
 return Math.max(...pts.map(([x,y])=>height(planes,x,y)));
}
/**
 * The compound roof of a drawn outline, or null where the one roof over the whole outline still applies (a
 * rectangle, or flat and shed roofs the owner has not split by wing).
 * Returns {segments, faces, planes, heightAt, rangeIn, planesIn, stationsAlong, splitStrips, summary}; each face is a
 * convex part of one plane, cut only along its slope.
 */
const compoundCache=new Map();
export function compoundRoof(state,{eaveZ}){
 const layout=roofWingLayout(state);if(!layout)return null;
 const key=JSON.stringify([effectiveFootprint(state),layout.segments.map(s=>s.id),state.roof,state.pitch,state.eaveOverhang,state.rakeOverhang,state.roofWings??null,eaveZ]);
 if(compoundCache.has(key))return compoundCache.get(key);
 const result=buildCompound(state,layout,eaveZ);
 if(compoundCache.size>48)compoundCache.delete(compoundCache.keys().next().value);
 compoundCache.set(key,result);return result;
}
function buildCompound(state,layout,E){
 const settings=layout.segments.map(seg=>roofWingSettings(state,seg));
 if(settings.every(st=>st.match&&!st.ridgeChosen)&&['flat','shed'].includes(state.roof))return null;
 const segs=layout.segments.map((seg,i)=>({...seg,rect:{...seg.rect},st:settings[i]}));
 for(const seg of segs){
  const st=seg.st,alongX=st.ridge==='length',r=seg.rect,parent=seg.parent===null?null:segs[seg.parent];
  let ends=alongX?{lo:r.x0,hi:r.x1}:{lo:r.y0,hi:r.y1},ext=0,through=false,junction=null;
  if(parent){
   const vertical=seg.side[0]==='x',sign=seg.side.endsWith('1')?1:-1,line=r[seg.side],far=line+sign*1e4;
   // Burial is tested with the wing's own slopes running on into the roof it joins.
   const probeEnds=(alongX===vertical)?{...ends,[sign>0?'hi':'lo']:far}:ends,probe=planesFor(seg,st,E,probeEnds);
   const b=burialDepth(seg,st,probe,parent,E);through=b.depth===null;
   const halfSpan=(vertical?r.y1-r.y0:r.x1-r.x0)/2,runsIn=alongX===vertical;
   ext=through?b.avail:Math.min(b.avail,b.depth+(st.roof==='hip'&&runsIn?halfSpan:0));
   if(!through&&runsIn&&['gable','hip'].includes(st.roof))junction=line+sign*b.depth;
   if(runsIn)ends={...ends,[sign>0?'hi':'lo']:line+sign*ext};
   seg.ext={side:seg.side,line,depth:ext,through,buried:b.depth,junction};
  }
  seg.planes=planesFor(seg,st,E,ends);seg.ends=ends;
  const q={...r},grow=side=>{const parallel=side[0]!==(alongX?'x':'y'),o=parallel?st.eaveOverhang:st.rakeOverhang;q[side]+=side.endsWith('1')?o:-o;};
  for(const side of ['x0','x1','y0','y1']){if(parent&&side===seg.side){const sign=side.endsWith('1')?1:-1;q[side]=r[side]+sign*ext;if(through)q[side]+=sign*(side[0]!==(alongX?'x':'y')?st.eaveOverhang:st.rakeOverhang);}else grow(side);}
  seg.q=q;
 }
 // Visible parts of every plane: inside its own wing, where it is that wing's roof, and not under another wing's.
 const faces=[];
 for(const seg of segs)for(const p of seg.planes){
  let base=rectPoly(seg.q);for(const o of seg.planes)if(o!==p&&base.length>=3)base=clipHalf(base,p.a-o.a,p.b-o.b,o.c-p.c);
  if(base.length<3||area2(base)<=AREA)continue;let pieces=[base];
  for(const other of segs){if(other===seg||!pieces.length)continue;const q=other.q,bx=pieces.flatMap(v=>v);
   if(Math.min(...bx.map(v=>v[0]))>=q.x1-EPS||Math.max(...bx.map(v=>v[0]))<=q.x0+EPS||Math.min(...bx.map(v=>v[1]))>=q.y1-EPS||Math.max(...bx.map(v=>v[1]))<=q.y0+EPS)continue;
   const tie=other.index<seg.index?TIE:-TIE,hp=[...rectSides(q)];let empty=false;
   for(const o of other.planes){const a=p.a-o.a,b=p.b-o.b,c=o.c-p.c+tie;if(Math.abs(a)<1e-12&&Math.abs(b)<1e-12){if(c<0){empty=true;break;}continue;}hp.push([a,b,c]);}
   if(!empty)pieces=subtract(pieces,hp);
  }
  const g=Math.hypot(p.a,p.b),widthX=g>EPS?Math.abs(p.b)>Math.abs(p.a):seg.st.ridge==='length';
  slabMerge(pieces,widthX).forEach((poly,n)=>faces.push({wingId:seg.id,segment:seg.index,plane:p,polygon:poly,regionId:`${p.id}-part-${n+1}`}));
 }
 const allPlanes=segs.flatMap(s=>s.planes);
 const heightAt=(x,y)=>{let z=-Infinity;for(const s of segs)if(inRect(s.q,x,y))z=Math.max(z,height(s.planes,x,y));return z===-Infinity?height(segs[0].planes,x,y):z;};
 const facesIn=r=>faces.map(f=>({f,poly:clipHalf(clipHalf(clipHalf(clipHalf(f.polygon,-1,0,-r.x0),1,0,r.x1),0,-1,-r.y0),0,1,r.y1)})).filter(x=>x.poly.length>=1);
 const rangeIn=r=>{let lo=Infinity,hi=-Infinity;for(const {f,poly} of facesIn(r))for(const [x,y] of poly){const z=f.plane.a*x+f.plane.b*y+f.plane.c;lo=Math.min(lo,z);hi=Math.max(hi,z);}
  if(lo===Infinity){const z=heightAt((r.x0+r.x1)/2,(r.y0+r.y1)/2);return {min:z,max:z};}return {min:lo,max:hi};};
 // The one wing whose roof lies over (and beyond) the rectangle, most of it first: its planes never rise above the roof.
 const ownerIn=r=>{const areas=new Map();for(const {f,poly} of facesIn(r))if(poly.length>=3)areas.set(f.segment,(areas.get(f.segment)??0)+area2(poly));
  const ok=segs.filter(s=>contains(s.q,r));return [...ok].sort((a,b)=>(areas.get(b.index)??0)-(areas.get(a.index)??0)||a.index-b.index)[0]??segs[0];};
 const planesIn=r=>ownerIn(r).planes;
 const stationsAlong=(p,q)=>{const ts=[],dx=q[0]-p[0],dy=q[1]-p[1];
  for(const f of faces)for(let i=0;i<f.polygon.length;i++){const a=f.polygon[i],b=f.polygon[(i+1)%f.polygon.length],ex=b[0]-a[0],ey=b[1]-a[1],den=dx*ey-dy*ex;if(Math.abs(den)<1e-12)continue;
   const t=((a[0]-p[0])*ey-(a[1]-p[1])*ex)/den,u=((a[0]-p[0])*dy-(a[1]-p[1])*dx)/den;if(t>1e-9&&t<1-1e-9&&u>=-1e-9&&u<=1+1e-9)ts.push(t);}
  return uniq(ts);};
 // Top-storey outside walls are split where the wing roof above them changes, so each part is seated under one wing.
 const splitStrips=strips=>strips.flatMap(r=>{
  const alongX=r.edge.axis==='length',lo=alongX?r.x0:r.y0,hi=alongX?r.x1:r.y1,cuts=[];
  for(const v of alongX?[r.y0,r.y1]:[r.x0,r.x1]){const p=alongX?[lo,v]:[v,lo],q=alongX?[hi,v]:[v,hi];for(const t of stationsAlong(p,q))cuts.push(lo+(hi-lo)*t);}
  for(const s of segs)for(const v of alongX?[s.q.x0,s.q.x1]:[s.q.y0,s.q.y1])cuts.push(v);
  const at=[lo,...uniq(cuts.filter(v=>v>lo+1e-4&&v<hi-1e-4)).filter((v,i,a)=>!i||v-a[i-1]>1e-4),hi],parts=[];
  for(let i=0;i<at.length-1;i++){const sub=alongX?{...r,x0:at[i],x1:at[i+1]}:{...r,y0:at[i],y1:at[i+1]},areas=new Map();
   for(const {f,poly} of facesIn(sub))if(poly.length>=3)areas.set(f.segment,(areas.get(f.segment)??0)+area2(poly));
   parts.push({sub,areas,owner:ownerIn(sub).index});}
  // Where two wings meet over a wall (a valley at an inside corner) the part follows its neighbour.
  parts.forEach((x,i)=>{if([...x.areas.values()].filter(a=>a>AREA).length<2)return;const n=[parts[i-1],parts[i+1]].filter(Boolean).sort((a,b)=>{const L=y=>alongX?y.sub.x1-y.sub.x0:y.sub.y1-y.sub.y0;return L(b)-L(a);});
   const pick=n.find(y=>contains(segs[y.owner].q,x.sub));if(pick)x.owner=pick.owner;});
  const merged=[];for(const x of parts){const m=merged.at(-1);if(m&&m.owner===x.owner){if(alongX)m.sub.x1=x.sub.x1;else m.sub.y1=x.sub.y1;}else merged.push({owner:x.owner,sub:{...x.sub}});}
  return merged.map(({owner,sub},k)=>{const s=segs[owner],planes=s.planes;
   return {...sub,polygon:rectPoly(sub),stripId:k?`${r.stripId}-roof-${k+1}`:r.stripId,roofWingId:s.id,
    roofPlanes:planes.map(p=>({normal:[-p.a,-p.b,1],constant:p.c})),roofClips:planes.map(toClip),roofHeight:(x,y)=>height(planes,x,y),roofMaximum:maxOver(planes,sub)};});
 });
 const summary={version:1,wings:segs.map(s=>({id:s.id,index:s.index,parent:s.parent===null?null:segs[s.parent].id,rect:{...s.rect},roofRect:{...s.q},side:s.side,
  roof:s.st.roof,pitch:s.st.pitch,eaveOverhang:s.st.eaveOverhang,rakeOverhang:s.st.rakeOverhang,ridge:s.st.ridge,autoRidge:s.autoRidge,match:s.st.match,
  ridgeLine:ridgeLine(s,E),extension:s.ext?{...s.ext}:null})),structuralApproval:false};
 return {segments:segs,faces,planes:allPlanes,heightAt,rangeIn,planesIn,stationsAlong,splitStrips,summary,
  rise:Math.max(...segs.map(s=>s.st.roof==='flat'?0:s.st.pitch/12*(s.st.roof==='shed'?(s.st.ridge==='length'?s.rect.y1-s.rect.y0:s.rect.x1-s.rect.x0):Math.min(s.rect.x1-s.rect.x0,s.rect.y1-s.rect.y0)/2)))};
}
// Where a gable or hip wing's ridge runs in plan, from end to end (its junction end where it dies into another roof).
// A hip's ridge stops half a span short of each end; a wing's ridge ends where it dies into the roof it joins.
function ridgeLine(s,E){
 if(!['gable','hip'].includes(s.st.roof))return null;const r=s.rect,alongX=s.st.ridge==='length',half=alongX?(r.y1-r.y0)/2:(r.x1-r.x0)/2,inset=s.st.roof==='hip'?half:0;
 const a=s.ends.lo+inset,b=s.ends.hi-inset,mid=(a+b)/2;
 return {axis:alongX?'length':'width',position:alongX?(r.y0+r.y1)/2:(r.x0+r.x1)/2,start:Math.min(a,mid),end:Math.max(b,mid),z:E+s.st.pitch/12*half,
  junctionEnd:s.ext?.junction==null?null:(s.ext.side.endsWith('1')?'end':'start')};
}
/** Roof domains for createSupportContext: one per face, laid out like the single-roof domains. */
export function compoundRoofDomains(state,compound,{roofThickness:rt,layup}){
 return compound.faces.map(f=>{
  const p=f.plane,g=Math.hypot(p.a,p.b),faceCos=1/Math.sqrt(1+g*g),separation=rt/faceCos,seg=compound.segments[f.segment];
  const along=g>EPS?[-p.b/g,p.a/g,0]:(seg.st.ridge==='length'?[1,0,0]:[0,1,0]),widthAxis=along[0]+along[1]< -EPS?along.map(v=>v===0?0:-v):along;
  const n=Math.hypot(p.a/g||0,p.b/g||0,g),lengthAxis=g>EPS?[p.a/g/n,p.b/g/n,g/n]:(seg.st.ridge==='length'?[0,1,0]:[1,0,0]);
  const polygon=f.polygon.map(([x,y])=>[x,y,p.a*x+p.b*y+p.c+separation]),normal=[-p.a,-p.b,1],xs=polygon.map(v=>v[0]),ys=polygon.map(v=>v[1]);
  return {polygon,application:'roof',layup,thickness:rt,widthAxis,lengthAxis,strongAxis:g>EPS?'down_slope':'across_ridge',extrusion:[0,0,-separation],
   regionId:f.regionId,baseDomainId:f.regionId,surfaceId:f.regionId,faceId:p.id,roofFaceId:p.id,segmentId:f.wingId,
   undersidePlane:{normal:[...normal],constant:p.c},faceCos,slope:g,plane:{id:p.id,a:p.a,b:p.b,c:p.c,normal:[...normal],constant:p.c,world:true},
   x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys),
   source:{kind:'conceptual_geometry',roofType:seg.st.roof,roofWingId:f.wingId,undersidePlane:{normal:[...normal],constant:p.c},interpretation:'Wing roof plane clipped where it meets the next roof in a valley or hip; ideal mitered boundaries, vertical shear, engineering required'}};
 });
}

// ---- Owner edits (Roof step) ----
const FLOOR_T={TL300S:4.125,TL500S:6.875,TL700S:9.625};
export const WING_KEY=/^wing:([A-Za-z0-9_-]+):(roof|pitch|eaveOverhang|rakeOverhang|ridge|match)$/;
const eaveOf=s=>s.storyHeights.reduce((a,b)=>a+b,0)+(s.storyHeights.length-1)*(FLOOR_T[s.floorPly]??6.875);
/** A wing setting's current value ('wing:<id>:<field>'), as the owner sees it. */
export function roofWingValue(shell,key){
 const m=WING_KEY.exec(key);if(!m)return undefined;const seg=roofWingLayout(shell)?.segments.find(s=>s.id===m[1]);if(!seg)return undefined;
 const st=roofWingSettings(shell,seg);return m[2]==='match'?st.match:st[m[2]];
}
/**
 * The shell with one wing setting changed. 'roofWings' replaces them all; 'wing:<id>:<field>' sets one. Changing a
 * wing that matches the main roof first copies the main roof's look into it, so only the changed setting differs;
 * 'match' true hands its look back to the main roof. A ridge set back to the wing's own default is forgotten, and an
 * eave that would drop below the base datum is held to the most that fits, with a note pushed to notes.
 */
export function withRoofWingSetting(shell,key,value,notes=[]){
 const s={...shell};let w=structuredClone(shell.roofWings??{});
 if(key==='roofWings')w=structuredClone(value??{});
 else{
  const m=WING_KEY.exec(key);if(!m)throw Error('Unknown roof wing setting');const [,id,field]=m,o=w[id]??{};
  if(field==='match'){if(value)for(const k of STYLE_KEYS)delete o[k];else for(const k of STYLE_KEYS)o[k]??=shell[k];}
  else if(field==='ridge'){const seg=roofWingLayout(shell)?.segments.find(x=>x.id===id);if(seg&&value===seg.autoRidge)delete o.ridge;else o.ridge=value;}
  else{if(id===MAIN_ROOF_ID)throw Error('The main roof takes its look from the house');if(!STYLE_KEYS.some(k=>Object.hasOwn(o,k)))for(const k of STYLE_KEYS)o[k]=shell[k];
   o[field]=value;if(field==='roof')o.pitch=value==='flat'?0:o.pitch>=1?o.pitch:6;
   const room=eaveOf(shell)-1,reach=()=>o.roof==='hip'?Math.max(o.eaveOverhang,o.rakeOverhang):o.eaveOverhang,drop=()=>o.roof==='flat'?0:reach()*o.pitch/12;
   if(drop()>room){const before=o[field];
    if(field==='pitch')o.pitch=Math.max(1,Math.floor(room*12/Math.max(1e-9,reach())*2)/2);
    else for(const f of ['eaveOverhang','rakeOverhang'])if(o.roof==='hip'||f==='eaveOverhang')o[f]=Math.min(o[f],Math.floor(room*12/o.pitch));
    notes.push({key,from:before,to:o[field]});}
  }
  if(Object.keys(o).length)w[id]=o;else delete w[id];
 }
 if(Object.keys(w).length)s.roofWings=w;else delete s.roofWings;
 return s;
}
/** "Main roof", "Wing", or "Wing 1", "Wing 2"… in the order the wings join the house. */
export function roofWingLabel(layout,id){
 if(id===MAIN_ROOF_ID)return 'Main roof';const wings=layout.segments.filter(s=>s.id!==MAIN_ROOF_ID);
 return wings.length===1?'Wing':'Wing '+(wings.findIndex(s=>s.id===id)+1);
}
