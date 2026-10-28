// Deterministic conceptual interior supports. All coordinates and dimensions are inches.
// Geometry describes contacts; it does not evaluate bearing, connections or capacity.
import {createSupportContext} from './support-context.mjs';
import {recessCutRectangles} from './footprint.mjs';
import {measurePrismVolume} from './solid.mjs';
import {compoundRoofs} from './roof-wings.mjs';
const EPS = 1e-8;
const LAYUP_THICKNESS = Object.freeze({TL300S:4.125,TL500S:6.875,TL700S:9.625});
// A load-bearing stud wall (2×4 framing, as walls are drawn). It is a support line for the panels above, not CLT stock.
export const FRAMED_BEARING_IN=3.5;
const MATERIALS = ['glulam','generic_timber'];
const AXES = ['length','width'];
const compareText=(a,b)=>a<b?-1:a>b?1:0;
export const emptySupportLayout = Object.freeze({assemblies:Object.freeze([]),keepOpenZones:Object.freeze([]),
  manualTargetBayIn:96,loads:Object.freeze({livePsf:null,superimposedDeadPsf:null,snowPsf:null})});

function fields(value, expected, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key=>!expected.includes(key)) || expected.some(key=>!Object.hasOwn(value,key)))
    throw Error(`${label}: unsupported or missing fields`);
}
function array(value,label) {
  if (!Array.isArray(value) || Object.keys(value).length!==value.length ||
      Object.keys(value).some((key,i)=>key!==String(i))) throw Error(`${label}: provide a dense array without extra fields`);
}
function finite(value,label,min=0,strict=false) {
  if (typeof value!=='number'||!Number.isFinite(value)) throw Error(`${label}: enter a finite number`);
  if (strict?value<=min:value<min) throw Error(`${label}: must be ${strict?'greater than':'at least'} ${min}`);
}
function integer(value,label,min,max=Infinity) {
  if (!Number.isInteger(value)||value<min||value>max) throw Error(`${label}: select an existing ${label.includes('floor')?'upper floor':'occupied story'}`);
}
function id(value,label,ids) {
  if (typeof value!=='string'||!value.length||value.trim()!==value||value.length>128||/[\u0000-\u001f\u007f]/.test(value))
    throw Error(`${label}: use a nonempty ID without surrounding whitespace or control characters`);
  if (/^(?:W|G|R|F|B|BW|J)\d+$/.test(value)) throw Error(`${label}: ID ${value} is reserved for generated panel or joint geometry`);
  if (ids.has(value)) throw Error(`${label}: duplicate support ID ${value}`);
  ids.add(value);
}
function section(value,label) {
  fields(value,['material','width','depth'],label);
  if (!MATERIALS.includes(value.material)) throw Error(`${label}: use conceptual glulam or generic_timber material`);
  finite(value.width,`${label} width`,EPS,true);finite(value.depth,`${label} depth`,EPS,true);
}
function shape(layout) {
  fields(layout,['assemblies','keepOpenZones','manualTargetBayIn','loads'],'Support layout');
  array(layout.assemblies,'Support assemblies');array(layout.keepOpenZones,'Keep-open zones');
  finite(layout.manualTargetBayIn,'Chosen manual target bay',EPS,true);
  fields(layout.loads,['livePsf','superimposedDeadPsf','snowPsf'],'Optional support loads');
  for(const key of ['livePsf','superimposedDeadPsf','snowPsf']) if(layout.loads[key]!==null) finite(layout.loads[key],key);
  const ids=new Set();
  for(const a of layout.assemblies) {
    const label=`Support ${a?.id??''}`;
    if(a?.kind==='bearing_wall') fields(a,['id','supportedFloor','kind','axis','position','start','end','layup'],label);
    else if(a?.kind==='beam_columns'){
      // Owner choices: fit to the wall below (flush or proud) and the end connection style (Sterling Design Manual p.23).
      fields(a,['id','supportedFloor','kind','axis','position','start','end','beam','columns',...['fit','connector'].filter(k=>Object.hasOwn(a,k))],label);
      if(a.fit!==undefined&&!['flush','proud'].includes(a.fit))throw Error(`${label}: fit is flush or proud`);
      if(a.connector!==undefined&&!['hidden','hanger'].includes(a.connector))throw Error(`${label}: connector is hidden or a hanger`);
    }
    else throw Error(`${label}: unsupported support kind`);
    id(a.id,label,ids);if(a.supportedFloor!=='roof')integer(a.supportedFloor,`${label} supported floor`,2);
    if(!AXES.includes(a.axis)) throw Error(`${label}: select length or width axis`);
    for(const key of ['position','start','end']) finite(a[key],`${label} ${key}`);
    if(a.end-a.start<=EPS) throw Error(`${label}: end must follow start with positive length`);
    if(a.kind==='bearing_wall') {
      if(!Object.hasOwn(LAYUP_THICKNESS,a.layup)&&a.layup!=='framed') throw Error(`${label}: select a sourced CLT layup or a stud wall`);
    } else {
      section(a.beam,`${label} beam`);array(a.columns,`${label} columns`);
      for(const c of a.columns) {
        fields(c,['id','at','material','width','depth'],`${label} column`);id(c.id,`${label} column`,ids);
        finite(c.at,`${label} column position`);
        section({material:c.material,width:c.width,depth:c.depth},`${label} column ${c.id}`);
        if(c.at<a.start-EPS||c.at>a.end+EPS) throw Error(`${label}: column ${c.id} must contact the beam along its length`);
      }
    }
  }
  for(const z of layout.keepOpenZones) {
    fields(z,['id','story','x','y','width','depth','minHeadroomIn'],'Keep-open zone');id(z.id,'Keep-open zone',ids);
    integer(z.story,`Zone ${z.id} story`,1);
    finite(z.x,`Zone ${z.id} x`);finite(z.y,`Zone ${z.id} y`);
    finite(z.width,`Zone ${z.id} width`,EPS,true);finite(z.depth,`Zone ${z.id} depth`,EPS,true);
    if(z.minHeadroomIn!==null) finite(z.minHeadroomIn,`Zone ${z.id} minimum headroom`,EPS,true);
  }
  return layout;
}
export function cloneSupportLayout(layout) {
  shape(layout);
  return {...layout,assemblies:layout.assemblies.map(a=>a.kind==='bearing_wall'?{...a}:
    {...a,beam:{...a.beam},columns:a.columns.map(c=>({...c}))}),
  keepOpenZones:layout.keepOpenZones.map(z=>({...z})),loads:{...layout.loads}};
}

const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const unit=a=>a.map(v=>v/norm(a));
const overlap1=(a0,a1,b0,b1)=>Math.min(a1,b1)-Math.max(a0,b0);
const footprintOverlap=(a,b)=>overlap1(a.x0,a.x1,b.x0,b.x1)>EPS&&overlap1(a.y0,a.y1,b.y0,b.y1)>EPS;
const contains=(a,b)=>a.x0<=b.x0+EPS&&a.x1>=b.x1-EPS&&a.y0<=b.y0+EPS&&a.y1>=b.y1-EPS;
const sameCenter=(a,b)=>Math.abs(a.x0+a.x1-b.x0-b.x1)<=2*EPS&&Math.abs(a.y0+a.y1-b.y0-b.y1)<=2*EPS;
const targetKind=a=>a.supportedFloor==='roof'?'roof':'floor';
// Open porches (no balcony above) are voids from the ground to the roof. A roof beam standing entirely in one,
// up to the house wall it bears on, is a porch support: its posts rise from the ground, not from the top story.
function porchVoids(s){
  const t=LAYUP_THICKNESS[s.wallPly]??0,U=s.ridge==='width'?'y':'x';
  return recessCutRectangles(s).filter(r=>!r.spec.balconyFloor).map(r=>{const k=r.end==='front'?U+'1':U+'0',q={x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1};q[k]+=r.end==='front'?t:-t;return q;});
}
function beamRect(a){const w=a.beam?.width??0;return a.axis==='length'?{x0:a.start,x1:a.end,y0:a.position-w/2,y1:a.position+w/2}:{x0:a.position-w/2,x1:a.position+w/2,y0:a.start,y1:a.end};}
export function isPorchSupport(a,s){return a?.supportedFloor==='roof'&&a.kind==='beam_columns'&&occupiedCoverage(beamRect(a),porchVoids(s));}
const owner=(a,s)=>a.supportedFloor==='roof'?(isPorchSupport(a,s)?0:s.storyHeights.length-1):a.supportedFloor-2;
function source(assemblyId=null,interpretation=null) {
  return {kind:'conceptual_support_geometry',assemblyId,structuralStatus:'NOT_EVALUATED',structuralApproval:false,
    interpretation:interpretation??'Geometry and chosen member sections only; bearing, member capacities, connections, load transfer, foundation and source applicability remain unresolved'};
}
function meta(a,state) {return {assemblyId:a.id,supportAssemblyId:a.id,supportedFloor:a.supportedFloor,targetKind:targetKind(a),
  storyIndex:owner(a,state),ownerStoryIndex:owner(a,state),structuralStatus:'NOT_EVALUATED',structuralApproval:false};}
function clean(poly) {
  const out=[];for(const p of poly)if(!out.length||norm(sub(p,out.at(-1)))>EPS)out.push(p);
  if(out.length>1&&norm(sub(out[0],out.at(-1)))<=EPS)out.pop();
  let changed=true;while(out.length>3&&changed){changed=false;for(let i=0;i<out.length;i++){
    const a=sub(out[i],out[(i+out.length-1)%out.length]),b=sub(out[(i+1)%out.length],out[i]);
    if(norm(cross(a,b))<=EPS*Math.max(1,norm(a),norm(b))){out.splice(i,1);changed=true;break;}
  }}return out;
}
function clip(poly,normal,constant) {
  if(!poly.length)return [];const out=[];
  for(let i=0;i<poly.length;i++) {
    const a=poly[i],b=poly[(i+1)%poly.length],da=dot(a,normal)-constant,db=dot(b,normal)-constant;
    if(da<=EPS)out.push(a);
    if((da< -EPS&&db>EPS)||(da>EPS&&db< -EPS)){const f=da/(da-db);out.push(a.map((v,j)=>v+(b[j]-v)*f));}
  }return clean(out);
}
const strip=(poly,axis,lo,hi)=>clip(clip(poly,axis,hi),axis.map(v=>-v),-lo);
const extents=(poly,axis)=>{const v=poly.map(p=>dot(p,axis));return [Math.min(...v),Math.max(...v)];};
function area(poly){if(poly.length<3)return 0;let a=[0,0,0];for(let i=0;i<poly.length;i++)a=a.map((v,j)=>v+cross(poly[i],poly[(i+1)%poly.length])[j]);return norm(a)/2;}
function xyBounds(poly){return {x0:Math.min(...poly.map(p=>p[0])),x1:Math.max(...poly.map(p=>p[0])),y0:Math.min(...poly.map(p=>p[1])),y1:Math.max(...poly.map(p=>p[1]))};}
const footprint=b=>({x:b.x0,y:b.y0,width:b.x1-b.x0,depth:b.y1-b.y0});
const rectangle=(b,z)=>[[b.x0,b.y0,z],[b.x1,b.y0,z],[b.x1,b.y1,z],[b.x0,b.y1,z]];
function clipRectangle(poly,b) {return strip(strip(poly,[1,0,0],b.x0,b.x1),[0,1,0],b.y0,b.y1);}
function sharedBoundaries(a,b) {
  const result=[];
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++) {
    const p=a[i],q=a[(i+1)%a.length],r=b[j],s=b[(j+1)%b.length],u=sub(q,p),v=sub(s,r),len=norm(u);
    if(len<=EPS||norm(v)<=EPS||norm(cross(u,v))>EPS*len*norm(v)||norm(cross(u,sub(r,p)))>EPS*len)continue;
    const axis=u.map(v=>v/len),ra=dot(sub(r,p),axis),rb=dot(sub(s,p),axis),lo=Math.max(0,Math.min(ra,rb)),hi=Math.min(len,Math.max(ra,rb));
    if(hi-lo>EPS)result.push([p.map((v,k)=>v+axis[k]*lo),p.map((v,k)=>v+axis[k]*hi)]);
  }return result;
}
// A compound roof (roof-wings.mjs) is the highest of its wings' roofs, not the lowest of all their planes.
const height=(planes,x,y)=>compoundRoofs.get(planes)?.heightAt(x,y)??Math.min(...planes.map(p=>(p.constant-p.normal[0]*x-p.normal[1]*y)/p.normal[2]));
const planesOver=(planes,b)=>compoundRoofs.get(planes)?.planesIn(b).map(p=>({normal:[-p.a,-p.b,1],constant:p.c}))??planes;
function roofExtrema(planes,b) {
  const compound=compoundRoofs.get(planes);if(compound)return compound.rangeIn(b);
  const points=rectangle(b,0).map(p=>p.slice(0,2)),linear=planes.map(p=>({a:-p.normal[0]/p.normal[2],b:-p.normal[1]/p.normal[2],c:p.constant/p.normal[2]}));
  const inside=(x,y)=>x>=b.x0-EPS&&x<=b.x1+EPS&&y>=b.y0-EPS&&y<=b.y1+EPS;
  for(let i=0;i<linear.length;i++)for(let j=i+1;j<linear.length;j++) {
    const a=linear[i].a-linear[j].a,d=linear[i].b-linear[j].b,c=linear[j].c-linear[i].c;
    for(const x of [b.x0,b.x1])if(Math.abs(d)>EPS){const y=(c-a*x)/d;if(inside(x,y))points.push([x,y]);}
    for(const y of [b.y0,b.y1])if(Math.abs(a)>EPS){const x=(c-d*y)/a;if(inside(x,y))points.push([x,y]);}
    for(let k=j+1;k<linear.length;k++) {
      const e=linear[i].a-linear[k].a,f=linear[i].b-linear[k].b,g=linear[k].c-linear[i].c,det=a*f-d*e;
      if(Math.abs(det)>EPS){const x=(c*f-d*g)/det,y=(a*g-c*e)/det;if(inside(x,y))points.push([x,y]);}
    }
  }
  const values=points.map(([x,y])=>height(planes,x,y));return {min:Math.min(...values),max:Math.max(...values)};
}
function resolveContext(state,context={}) {
  const complete=(context.occupiedDomains??context.occupiedPlanDomains)&&(context.baseFloorDomains??context.floorDomains)&&
    (context.baseRoofDomains??context.roofDomains)&&context.roofPlanes;
  const base=complete?{}:createSupportContext(state,{layupThickness:context.layupThickness});
  const c={...base,...context};c.stories=context.storyRecords??context.stories??base.stories;
  c.floorDomains=context.baseFloorDomains??context.floorDomains??base.floorDomains;
  c.roofDomains=context.baseRoofDomains??context.roofDomains??base.roofDomains;
  c.occupiedDomains=context.occupiedDomains??context.occupiedPlanDomains??base.occupiedDomains;
  c.layupThickness={...LAYUP_THICKNESS,framed:FRAMED_BEARING_IN,...base.layupThickness,...context.layupThickness};
  c.wallThickness??=LAYUP_THICKNESS[state.wallPly];c.floorThickness??=LAYUP_THICKNESS[state.floorPly];
  if(!Array.isArray(c.stories)||c.stories.length!==state.storyHeights.length)throw Error('Support geometry needs matching story records');
  let baseZ=0;c.stories.forEach((st,i)=>{
    if(st.index!==i||![st.baseZ,st.clearTopZ].every(Number.isFinite)||Math.abs(st.baseZ-baseZ)>EPS||
      Math.abs(st.clearTopZ-st.baseZ-state.storyHeights[i])>EPS||
      (i<c.stories.length-1&&Math.abs(st.floorTopZ-st.clearTopZ-c.floorThickness)>EPS))
      throw Error(`Support story ${i+1}: inconsistent occupied-story or slab datums`);
    baseZ=st.clearTopZ+(i<c.stories.length-1?c.floorThickness:0);
  });return c;
}
function occupiedCoverage(b,rects) {
  const covered=rects.reduce((n,r)=>n+Math.max(0,overlap1(b.x0,b.x1,r.x0,r.x1))*Math.max(0,overlap1(b.y0,b.y1,r.y0,r.y1)),0);
  return Math.abs(covered-(b.x1-b.x0)*(b.y1-b.y0))<=Math.max(EPS,((b.x1-b.x0)*(b.y1-b.y0))*1e-9);
}
function bodyPlanes(piece) {
  const p=piece.polygon,e=piece.extrusion,low=p.map(q=>q.map((v,i)=>v+e[i])),center=p.reduce((a,q)=>a.map((v,i)=>v+q[i]/p.length),[0,0,0]).map((v,i)=>v+e[i]/2);
  const faces=[p,low,...p.map((q,i)=>[q,p[(i+1)%p.length],low[(i+1)%p.length],low[i]])];
  return [...faces.map(f=>{
    let n=cross(sub(f[1],f[0]),sub(f[2],f[0])),constant=dot(n,f[0]);
    if(dot(n,center)>constant){n=n.map(v=>-v);constant=-constant;}return {normal:n,constant};
  }),...(piece.clipPlanes??[])];
}
function actualIntersection(a,b) {
  if(!footprintOverlap(a.bounds,b.bounds)||overlap1(a.bounds.z0,a.bounds.z1,b.bounds.z0,b.bounds.z1)<=EPS)return 0;
  return measurePrismVolume({...a,clipPlanes:[...(a.clipPlanes??[]),...bodyPlanes(b)]});
}
function beamSpans(a,planes=null) {
  const cols=[...a.columns].sort((a,b)=>a.at-b.at||compareText(a.id,b.id)),size=c=>a.axis==='length'?c.width:c.depth;
  const profileLength=(start,end)=>{
    if(!planes)return end-start;
    const point=at=>a.axis==='length'?[at,a.position]:[a.position,at],p=point(start),q=point(end),ts=[start,end],compound=compoundRoofs.get(planes);
    if(compound)ts.push(...compound.stationsAlong(p,q).map(f=>start+(end-start)*f));
    else for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++) {
      const u=planes[i],v=planes[j],n=u.normal.map((x,k)=>x/u.normal[2]-v.normal[k]/v.normal[2]),c=u.constant/u.normal[2]-v.constant/v.normal[2];
      const d=n[0]*(q[0]-p[0])+n[1]*(q[1]-p[1]);if(Math.abs(d)>EPS){const f=(c-n[0]*p[0]-n[1]*p[1])/d;if(f>EPS&&f<1-EPS)ts.push(start+(end-start)*f);}
    }
    ts.sort((a,b)=>a-b);return ts.slice(1).reduce((n,x,i)=>{const p=point(ts[i]),q=point(x);return n+Math.hypot(x-ts[i],height(planes,...q)-height(planes,...p));},0);
  };
  const spans=cols.slice(1).map((c,i)=>{
    const startFace=cols[i].at+size(cols[i])/2,endFace=c.at-size(c)/2,projectedClearSpanIn=endFace-startFace;
    return {startColumnId:cols[i].id,endColumnId:c.id,startFace,endFace,projectedClearSpanIn,
      clearSpanIn:profileLength(startFace,endFace),profileClearSpanIn:profileLength(startFace,endFace),centerlineSpanIn:c.at-cols[i].at,
      bearingStatus:'unresolved',structuralStatus:'NOT_EVALUATED'};
  });
  return {beamSpans:spans,beamClearSpansIn:spans.map(s=>s.clearSpanIn),beamProjectedClearSpansIn:spans.map(s=>s.projectedClearSpanIn),
    unsupportedEndLengthsIn:cols.length?[Math.max(0,cols[0].at-size(cols[0])/2-a.start),Math.max(0,a.end-cols.at(-1).at-size(cols.at(-1))/2)]:[a.end-a.start,a.end-a.start],
    beamSupportStatus:cols.length>=2?'conceptual_contacts_unresolved':cols.length?'single_column_transfer_unresolved':'unsupported_beam',
    profileLengthIn:profileLength(a.start,a.end),projectedLengthIn:a.end-a.start};
}
function bodiesFor(a,state,c) {
  const roof=targetKind(a)==='roof',st=c.stories[owner(a,state)],alongX=a.axis==='length',w=a.kind==='bearing_wall'?c.layupThickness[a.layup]:a.beam.width;
  const b=alongX?{x0:a.start,x1:a.end,y0:a.position-w/2,y1:a.position+w/2}:{x0:a.position-w/2,x1:a.position+w/2,y0:a.start,y1:a.end};
  const top=roof?roofExtrema(c.roofPlanes,b).max:st.clearTopZ,partMeta=meta(a,state),bodies=[];
  if(a.kind==='bearing_wall') {
    const polygon=alongX?[[b.x0,b.y0,st.baseZ],[b.x1,b.y0,st.baseZ],[b.x1,b.y0,top],[b.x0,b.y0,top]]:
      [[b.x0,b.y0,st.baseZ],[b.x0,b.y1,st.baseZ],[b.x0,b.y1,top],[b.x0,b.y0,top]];
    bodies.push({...partMeta,id:`support-wall-${a.id}`,kind:'bearing_wall',application:'bearing_wall',layup:a.layup,thickness:w,
      polygon,widthAxis:alongX?[1,0,0]:[0,1,0],lengthAxis:[0,0,1],strongAxis:'vertical',
      extrusion:alongX?[0,w,0]:[w,0,0],clipPlanes:roof?planesOver(c.roofPlanes,b).map(p=>({normal:[...p.normal],constant:p.constant})):[],
      regionId:`support-wall-${a.id}`,floorNumber:roof?null:a.supportedFloor,bounds:{...b,z0:st.baseZ,z1:top},
      footprint:footprint(b),footprintPolygon:rectangle(b,0).map(p=>p.slice(0,2)),source:source(a.id),status:'conceptual'});
  } else {
    const segments=roof?c.roofDomains.map(d=>({d,poly:clipRectangle(d.polygon.map(p=>[p[0],p[1],0]),b)})).filter(({poly})=>area(poly)>EPS):
      [{d:null,poly:rectangle(b,0)}];
    for(const {d,poly} of segments) {
      const plane=d?.undersidePlane??d?.source?.undersidePlane,at=(x,y)=>roof?(plane.constant-plane.normal[0]*x-plane.normal[1]*y)/plane.normal[2]:top;
      const polygon=poly.map(([x,y])=>[x,y,at(x,y)]),bb=xyBounds(polygon),z=polygon.map(p=>p[2]),
        dz=roof?-(alongX?plane.normal[0]:plane.normal[1])/plane.normal[2]:0,la=alongX?unit([1,0,dz]):unit([0,1,dz]),spans=beamSpans(a,roof?c.roofPlanes:null);
      bodies.push({...partMeta,id:roof?`support-beam-${a.id}-${d.regionId??d.surfaceId??d.faceId}`:`support-beam-${a.id}`,
        application:'beam',kind:'beam',material:a.beam.material,polygon,extrusion:[0,0,-a.beam.depth],
        thickness:roof?a.beam.depth/Math.hypot(...plane.normal.map(v=>v/plane.normal[2])):a.beam.depth,
        widthAxis:alongX?[0,1,0]:[1,0,0],lengthAxis:la,strongAxis:roof?'roof_profile':a.axis,
        operations:[],clipPlanes:[],bounds:{...bb,z0:Math.min(...z)-a.beam.depth,z1:Math.max(...z)},footprint:footprint(bb),
        footprintPolygon:polygon.map(p=>p.slice(0,2)),sectionWidthIn:a.beam.width,sectionDepthIn:a.beam.depth,
        sectionDepthInterpretation:roof?'vertical_concept_depth':'vertical',...spans,
        assemblyProfileLengthIn:spans.profileLengthIn,assemblyProjectedLengthIn:spans.projectedLengthIn,
        segmentProfileLengthIn:roof?extents(polygon,la)[1]-extents(polygon,la)[0]:a.end-a.start,
        segmentProjectedLengthIn:extents(polygon,alongX?[1,0,0]:[0,1,0])[1]-extents(polygon,alongX?[1,0,0]:[0,1,0])[0],
        lengthIn:roof?extents(polygon,la)[1]-extents(polygon,la)[0]:a.end-a.start,
        profileLengthIn:roof?extents(polygon,la)[1]-extents(polygon,la)[0]:a.end-a.start,
        projectedLengthIn:extents(polygon,alongX?[1,0,0]:[0,1,0])[1]-extents(polygon,alongX?[1,0,0]:[0,1,0])[0],
        beamSpansScope:'assembly_profile_between_column_contacts',
        ...(roof?{faceId:d.faceId??d.regionId,roofFaceId:d.faceId??d.regionId,surfaceId:d.surfaceId??d.regionId,
          baseDomainId:d.baseDomainId??d.regionId,segmentId:`${a.id}-${d.regionId??d.surfaceId??d.faceId}`,roofProfileSegment:true}:{}),source:source(a.id),status:'conceptual'});
    }
    for(const col of [...a.columns].sort((a,b)=>a.at-b.at||compareText(a.id,b.id))) {
      const x=alongX?col.at:a.position,y=alongX?a.position:col.at,bb={x0:x-col.width/2,x1:x+col.width/2,y0:y-col.depth/2,y1:y+col.depth/2},
        z1=roof?roofExtrema(c.roofPlanes,bb).max-a.beam.depth:top-a.beam.depth,lengthIn=(roof?height(c.roofPlanes,x,y)-a.beam.depth:z1)-st.baseZ;
      bodies.push({...partMeta,id:`support-column-${col.id}`,columnId:col.id,application:'column',kind:'column',material:col.material,
        polygon:rectangle(bb,z1),extrusion:[0,0,st.baseZ-z1],thickness:z1-st.baseZ,widthAxis:[1,0,0],lengthAxis:[0,0,1],strongAxis:'vertical',
        operations:[],clipPlanes:roof?planesOver(c.roofPlanes,bb).map(p=>({normal:[...p.normal],constant:p.constant-a.beam.depth*p.normal[2]})):[],
        bounds:{...bb,z0:st.baseZ,z1},footprint:footprint(bb),footprintPolygon:rectangle(bb,0).map(p=>p.slice(0,2)),
        sectionWidthIn:col.width,sectionDepthIn:col.depth,lengthIn,projectedLengthIn:lengthIn,
        source:source(a.id),status:'conceptual'});
    }
  }
  for(const body of bodies) {body.volumeIn3=measurePrismVolume(body);body.grossVolumeIn3=body.volumeIn3;}
  return bodies;
}
function validateWithContext(layout,state,c) {
  const bodies=[];
  for(const a of layout.assemblies) {
    if(a.supportedFloor!=='roof')integer(a.supportedFloor,`Support ${a.id} supported floor`,2,state.storyHeights.length);
    const st=c.stories[owner(a,state)],roof=targetKind(a)==='roof';
    if(a.kind==='beam_columns') {
      const alongX=a.axis==='length',width=a.beam.width,b=alongX?{x0:a.start,x1:a.end,y0:a.position-width/2,y1:a.position+width/2}:
        {x0:a.position-width/2,x1:a.position+width/2,y0:a.start,y1:a.end},top=roof?roofExtrema(c.roofPlanes,b).min:st.clearTopZ;
      if(top-a.beam.depth<=st.baseZ+EPS)throw Error(`Support ${a.id}: beam depth must leave positive occupied-story clearance and column height`);
    }
    const porch=isPorchSupport(a,state),own=bodiesFor(a,state,c),rects=porch?porchVoids(state):c.occupiedDomains.filter(d=>d.storyIndex===st.index);
    for(const m of own) {
      if(!occupiedCoverage(m.bounds,rects))throw Error(`Support ${a.id}: ${m.kind} footprint lies outside the actual occupied interior or crosses a setback/return wall; voids and balconies cannot support it`);
      if(m.bounds.z1-st.baseZ<=EPS||m.volumeIn3<=EPS)throw Error(`Support ${a.id}: member must have positive height above its occupied-story base`);
    }
    if(a.kind==='beam_columns') {
      const beam=own.filter(m=>m.kind==='beam');
      const low=roof?Math.min(...beam.map(m=>m.bounds.z0)):st.clearTopZ-a.beam.depth;
      if(low<=st.baseZ+EPS)throw Error(`Support ${a.id}: beam depth must leave positive occupied-story clearance and column height`);
    }
    bodies.push(...own);
  }
  for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++)if(bodies[i].storyIndex===bodies[j].storyIndex&&
    actualIntersection(bodies[i],bodies[j])>Math.max(EPS,Math.min(bodies[i].volumeIn3,bodies[j].volumeIn3)*1e-9))
    throw Error(`Support members ${bodies[i].id} and ${bodies[j].id} overlap in positive volume; crossing assemblies need an engineered joint and are unsupported`);
  for(const z of layout.keepOpenZones) {
    integer(z.story,`Zone ${z.id} story`,1,state.storyHeights.length);
    if(z.x+z.width>state.length+EPS||z.y+z.depth>state.width+EPS)throw Error(`Zone ${z.id}: keep-open rectangle must remain inside the exterior footprint`);
  }
  return bodies;
}
export function validateSupportLayout(layout,state) {
  shape(layout);
  if(!state||!Array.isArray(state.storyHeights)||!Number.isFinite(state.length)||!Number.isFinite(state.width))
    throw Error('Support validation needs the building envelope and story heights');
  if(!layout.assemblies.length&&!layout.keepOpenZones.length)return layout;
  validateWithContext(layout,state,resolveContext(state));return layout;
}
function centerSegments(a,d,c) {
  const poly=d.polygon,alongX=a.axis==='length',perp=alongX?[0,1,0]:[1,0,0],pts=[];
  for(let i=0;i<poly.length;i++) {
    const p=poly[i],q=poly[(i+1)%poly.length],u=dot(p,perp)-a.position,v=dot(q,perp)-a.position;
    if(Math.abs(u)<=EPS)pts.push(p);
    if(u*v< -EPS*EPS){const f=u/(u-v);pts.push(p.map((x,j)=>x+(q[j]-x)*f));}
  }
  if(pts.length<2)return null;
  const coordinates=pts.map(p=>p[alongX?0:1]),start=Math.max(a.start,Math.min(...coordinates)),end=Math.min(a.end,Math.max(...coordinates));
  if(end-start<=EPS)return null;const point=at=>alongX?[at,a.position,height(c.roofPlanes,at,a.position)]:[a.position,at,height(c.roofPlanes,a.position,at)];
  return {start,end,points:[point(start),point(end)]};
}
// Supports on one line count together: a beam that ends where a load-bearing wall carries on along the same line reaches
// wall to wall with it, so the floor panels rest on both. Members within this distance of one line, and gaps along it no
// longer than this, read as one line. Geometry only: the butt where the two meet is not evaluated.
export const SUPPORT_LINE_TOLERANCE_IN=1;
/** The stretches a set of collinear [start,end] intervals cover once touching ones (gap ≤ tolerance) are joined. */
export function lineCoverage(intervals,tolerance=SUPPORT_LINE_TOLERANCE_IN){
  const out=[];for(const [s,e] of [...intervals].sort((m,n)=>m[0]-n[0]||m[1]-n[1])){const last=out.at(-1);
    if(last&&s<=last[1]+tolerance+EPS)last[1]=Math.max(last[1],e);else out.push([s,e]);}
  return out;
}
/** The floor-target assemblies on the same line as `a` (same supported floor and axis, position within tolerance). */
function collinear(a,assemblies){
  return assemblies.filter(b=>b.supportedFloor===a.supportedFloor&&b.axis===a.axis&&Math.abs(b.position-a.position)<=SUPPORT_LINE_TOLERANCE_IN+EPS);
}
function bearingLines(state,c,assemblies) {
  const lines=[];
  for(const a of assemblies) {
    const m=meta(a,state),st=c.stories[m.storyIndex],width=a.kind==='bearing_wall'?c.layupThickness[a.layup]:a.beam.width;
    if(m.targetKind==='floor') {
      const alongX=a.axis==='length',point=at=>alongX?[at,a.position,st.clearTopZ]:[a.position,at,st.clearTopZ];
      // The stretch of the line this member is part of, joined with every support that continues it.
      const partners=collinear(a,assemblies),run=lineCoverage(partners.map(b=>[b.start,b.end])).find(([s,e])=>a.start>=s-EPS&&a.end<=e+EPS)??[a.start,a.end];
      const eligible=c.floorDomains.filter(d=>d.storyIndex===st.index&&a.axis!==state.floorAxis).some(d=>{
        const cross=extents(d.polygon,alongX?[1,0,0]:[0,1,0]),span=extents(d.polygon,alongX?[0,1,0]:[1,0,0]);
        return run[0]<=cross[0]+EPS&&run[1]>=cross[1]-EPS&&a.position>span[0]+EPS&&a.position<span[1]-EPS;
      });
      const joined=eligible&&(a.start>run[0]+EPS||a.end<run[1]-EPS)?partners.filter(b=>b.id!==a.id&&b.start<run[1]+EPS&&b.end>run[0]-EPS).map(b=>b.id).sort(compareText):[];
      lines.push({...m,id:`bearing-${a.id}`,axis:a.axis,position:a.position,start:a.start,end:a.end,bearingWidthIn:width,
        fullTransverse:eligible,eligibleForPanelBays:eligible,points:[point(a.start),point(a.end)],kind:a.kind,bearingStatus:'unresolved',
        ...(joined.length?{combinedWithAssemblyIds:joined}:{}),source:source(a.id)});
    } else for(const d of c.roofDomains) {
      const segment=centerSegments(a,d,c);if(!segment)continue;
      const projectedAxis=unit([d.lengthAxis[0],d.lengthAxis[1],0]),along=a.axis==='length'?[1,0,0]:[0,1,0],eligible=Math.abs(dot(projectedAxis,along))<=EPS;
      lines.push({...m,id:`bearing-${a.id}-${d.regionId??d.faceId}`,axis:a.axis,position:a.position,...segment,bearingWidthIn:width,
        fullTransverse:false,eligibleForPanelBays:eligible,kind:a.kind,faceId:d.faceId??d.regionId,roofFaceId:d.faceId??d.regionId,
        surfaceId:d.surfaceId??d.regionId,baseDomainId:d.baseDomainId??d.regionId,bearingStatus:'unresolved',source:source(a.id)});
    }
  }return lines;
}
// Sterling Design Manual p.35: roof panel overhangs are limited to about 3 ft in the weak axis and about 5 ft in the
// strong axis, depending on layup, location and the engineer of record.
export const WEAK_AXIS_OVERHANG_IN=36,STRONG_AXIS_OVERHANG_IN=60;
function surfaceBays(state,c,lines) {
  const bays=[],floorDomains=[],roofDomains=[],endSeams=[],partitionConnections=[],review=[];
  function process(d,roof) {
    const pa=roof?unit([d.lengthAxis[0],d.lengthAxis[1],0]):d.lengthAxis,wa=d.widthAxis,
      sid=d.baseDomainId??d.regionId,ownerStoryIndex=roof?state.storyHeights.length-1:d.storyIndex,supportedFloor=roof?'roof':d.storyIndex+2;
    const wb=extents(d.polygon,wa),lb=extents(d.polygon,pa);
    // A panel may overhang a support sideways (its weak axis) by about 3 ft (Sterling Design Manual p.35, confirmed
    // by the engineer of record). A beam therefore carries the panel strip beyond its end when that strip is no wider
    // than the allowance, plus the wall the beam bears on. Wider leftovers keep their own span and need support.
    const sideReach=WEAK_AXIS_OVERHANG_IN+(c.layupThickness?.[state.wallPly]??0)+EPS;
    // The manual states this for roof panels only (support-policy roofOverhang: roof_only); floors keep full-width bearing.
    const reach=w=>roof?[w[0]-wb[0]<=sideReach?wb[0]:w[0],wb[1]-w[1]<=sideReach?wb[1]:w[1]]:w;
    // Collinear beams with a short gap between them (a porch beam meeting an interior beam across the house wall)
    // act as one line: a panel in the gap overhangs sideways from both ends. On a floor, supports that meet end to end
    // on one line (a beam ending where a load-bearing wall carries on) are one line too, with no overhang between them.
    const lineTol=roof?EPS:SUPPORT_LINE_TOLERANCE_IN+EPS;
    const raw=lines.filter(l=>l.supportedFloor===supportedFloor&&l.eligibleForPanelBays&&(!roof||l.faceId===(d.faceId??d.regionId)))
      .map(l=>({...l,own:extents(l.points,wa),at:dot(l.points[0],pa)})).sort((a,b)=>a.at-b.at||a.own[0]-b.own[0]),merged=[];
    for(const l of raw){const last=merged.at(-1);
      if(last&&Math.abs(last.at-l.at)<=lineTol&&l.own[0]-last.own[1]<=(roof?2*WEAK_AXIS_OVERHANG_IN:SUPPORT_LINE_TOLERANCE_IN)+EPS){last.own=[Math.min(last.own[0],l.own[0]),Math.max(last.own[1],l.own[1])];
        if(!roof&&l.assemblyId!==last.assemblyId)last.assemblyIds=[...new Set([...(last.assemblyIds??[last.assemblyId]),l.assemblyId])].sort(compareText);}
      else merged.push({...l,own:[...l.own]});}
    const relevant=merged.map(l=>({...l,w:reach(l.own)}));
    const
      eligible=roof?relevant.filter(l=>l.at>lb[0]+EPS&&l.at<lb[1]-EPS):relevant.filter(l=>l.w[0]<=wb[0]+EPS&&l.w[1]>=wb[1]-EPS&&l.at>lb[0]+EPS&&l.at<lb[1]-EPS);
    const breaks=roof?[...new Set([wb[0],wb[1],...eligible.flatMap(l=>l.w).filter(w=>w>wb[0]+EPS&&w<wb[1]-EPS)])].sort((a,b)=>a-b):[...wb];
    const children=[],seamRecords=[];
    for(let wi=0;wi<breaks.length-1;wi++) {
      const w0=breaks[wi],w1=breaks[wi+1],poly=strip(d.polygon,wa,w0,w1);if(area(poly)<=EPS)continue;
      const span=extents(poly,pa),covered=eligible.filter(l=>l.w[0]<=w0+EPS&&l.w[1]>=w1-EPS&&l.at>span[0]+EPS&&l.at<span[1]-EPS)
        .sort((a,b)=>a.at-b.at||compareText(a.id,b.id));
      const edge=(side,at)=>({id:`${sid}-${roof?'roof':'floor'}-edge-${side}-${wi+1}`,kind:'surface_edge',at,bearingWidthIn:0,
        bearingStatus:roof?'unresolved_roof_edge':'unresolved_occupied_floor_seat'});
      const ends=[edge('start',span[0]),...covered,edge('end',span[1])],stripChildren=[];
      for(let bi=0;bi<ends.length-1;bi++) {
        const left=ends[bi],right=ends[bi+1],piece=strip(poly,pa,left.at,right.at);if(area(piece)<=EPS)continue;
        const changed=breaks.length>2||covered.length>0,id=changed?`${sid}-support-strip-${wi+1}-bay-${bi+1}`:d.regionId;
        const clearStart=left.at+left.bearingWidthIn/2,clearEnd=right.at-right.bearingWidthIn/2,faceCos=roof?(d.faceCos??1):1,
          projectedClearSpanIn=clearEnd-clearStart,surfaceBounds=extents(piece,d.lengthAxis),panelSurfaceLengthIn=surfaceBounds[1]-surfaceBounds[0],
          requiredPanelLengthIn=panelSurfaceLengthIn+Math.abs(dot(d.extrusion,d.lengthAxis)),slopeClearSpanIn=projectedClearSpanIn/faceCos,
          missingBearing=!left.assemblyId||!right.assemblyId,roofClearKnown=!roof||!missingBearing;
        const bay={id,bayId:id,targetKind:roof?'roof':'floor',supportedFloor,storyIndex:ownerStoryIndex,ownerStoryIndex,axis:roof?'roof_slope':state.floorAxis,
          surfaceId:d.surfaceId??sid,baseDomainId:sid,faceId:roof?d.faceId??sid:null,start:left.at,end:right.at,clearStart,clearEnd,
          projectedIntervalIn:right.at-left.at,slopeIntervalIn:panelSurfaceLengthIn,
          projectedClearSpanIn:roofClearKnown?projectedClearSpanIn:null,panelProjectedClearSpanIn:roofClearKnown?projectedClearSpanIn:null,
          slopeClearSpanIn:roofClearKnown?slopeClearSpanIn:null,panelClearSpanIn:roofClearKnown?slopeClearSpanIn:null,clearPanelSpanIn:roofClearKnown?slopeClearSpanIn:null,
          panelSurfaceLengthIn,panelCutLengthIn:requiredPanelLengthIn,requiredPanelLengthIn,
          panelStockLengthIn:requiredPanelLengthIn,stockLengthIn:requiredPanelLengthIn,stockLengthMeaning:'required_panel_cut_length_compatibility_alias',
          bearingIds:[left.id,right.id],endBearings:[left,right].map((b,j)=>({id:b.id,kind:b.kind,assemblyId:b.assemblyId??null,...(b.assemblyIds?{assemblyIds:[...b.assemblyIds]}:{}),position:b.at,
            facePosition:j?clearEnd:clearStart,bearingWidthIn:b.bearingWidthIn,bearingStatus:b.bearingStatus,structuralStatus:'NOT_EVALUATED'})),
          missingBearing,fullySupported:!missingBearing,unsupportedStrip:roof&&!covered.length,
          // How far this strip reaches sideways past the end of the beams it rests on (weak-axis overhang), if at all.
          weakAxisOverhangIn:covered.length?Math.max(0,...covered.map(l=>Math.max(l.own[0]-w0,w1-l.own[1]))):0,
          supportCondition:!missingBearing?'between_modeled_bearings':left.assemblyId||right.assemblyId?'one_modeled_bearing_other_edge_unresolved':'no_modeled_bearing',
          structuralStatus:'NOT_EVALUATED',structuralApproval:false,source:source()};
        bays.push(bay);
        const child=changed?{...d,...bay,polygon:piece,regionId:id,localBounds:roof?d.localBounds:{...xyBounds(piece)},
          floorNumber:roof?null:supportedFloor,status:'conceptual',source:{...d.source,...source(),parentSource:d.source}}:d;
        children.push(child);stripChildren.push({child,bay});
      }
      covered.forEach((line,bi)=>{
        const near=stripChildren[bi],far=stripChildren[bi+1];if(!near||!far)return;
        const pts=[];
        for(let i=0;i<poly.length;i++) {
          const p=poly[i],q=poly[(i+1)%poly.length],a=dot(p,pa)-line.at,b=dot(q,pa)-line.at;
          if(Math.abs(a)<=EPS)pts.push(p);
          if(a*b< -EPS*EPS){const f=a/(a-b);pts.push(p.map((v,j)=>v+(q[j]-v)*f));}
        }
        const unique=pts.filter((p,i)=>!pts.slice(0,i).some(q=>norm(sub(p,q))<=EPS));if(unique.length<2)return;
        const ordered=unique.sort((a,b)=>dot(a,wa)-dot(b,wa)),points=[ordered[0],ordered.at(-1)];
        const seam={id:`support-end-seam-${line.assemblyId}-${sid}-${wi+1}`,application:roof?'roof':'floor',kind:'bearing_end_seam',
          assemblyId:line.assemblyId,supportAssemblyId:line.assemblyId,...(line.assemblyIds?{assemblyIds:[...line.assemblyIds]}:{}),supportedFloor,targetKind:roof?'roof':'floor',storyIndex:ownerStoryIndex,ownerStoryIndex,
          surfaceId:d.surfaceId??sid,baseDomainId:sid,faceId:roof?d.faceId??sid:null,points,bearingPoints:points.map(p=>p.map((v,i)=>v+d.extrusion[i])),
          length:norm(sub(points[1],points[0])),bayIds:[near.child.regionId,far.child.regionId],bearingId:line.id,jointId:'butt',status:'conceptual',
          operationIds:[],structuralStatus:'NOT_EVALUATED',structuralApproval:false,source:source(line.assemblyId,
            'Unmachined conceptual panel end butt seam over an actual modeled bearing segment; bearing, fastening and continuity remain unresolved')};
        endSeams.push(seam);seamRecords.push(seam);
      });
      if(roof&&!covered.length&&breaks.length>2)review.push(`Roof face ${d.faceId??sid} width strip ${wi+1} has no complete interior bearing line; its original connected strong-axis span is retained.`);
    }
    if(roof&&breaks.length>2) {
      review.push(`Roof face ${d.faceId??sid} has lateral support-strip interfaces with no modeled machining/connection; rake overhangs and roof edges do not become approved bearings.`);
      for(let i=0;i<children.length;i++)for(let j=i+1;j<children.length;j++) {
        const a=children[i],b=children[j],shared=sharedBoundaries(a.polygon,b.polygon);
        if(shared.length&&!seamRecords.some(s=>s.bayIds.includes(a.regionId)&&s.bayIds.includes(b.regionId)))shared.forEach((points,index)=>partitionConnections.push({
          id:`support-partition-${a.regionId}-${b.regionId}-${index+1}`,application:'roof',targetKind:'roof',storyIndex:ownerStoryIndex,ownerStoryIndex,
          regionIds:[a.regionId,b.regionId],points,operationsModeled:false,status:'unmodeled',structuralApproval:false,
          source:source(null,'Lateral roof domain partition; matching profiles and connection detail remain unmodeled, without inferred bearing')}));
      }
    }
    (roof?roofDomains:floorDomains).push(...children);
  }
  for(const d of c.floorDomains)process(d,false);
  for(const d of c.roofDomains)process(d,true);
  return {bays,floorDomains,roofDomains,endSeams,partitionConnections,review};
}
function loadPaths(layout,bodies,state) {
  const assemblies=[],flags=[],add=(a,type,message)=>flags.push({id:`load-path-${a.id}-${type}`,type,assemblyId:a.id,
    supportedFloor:a.supportedFloor,targetKind:targetKind(a),storyIndex:owner(a,state),ownerStoryIndex:owner(a,state),message});
  for(const a of layout.assemblies) {
    const storyIndex=owner(a,state),feet=bodies.filter(b=>b.assemblyId===a.id&&(a.kind==='bearing_wall'?b.kind==='bearing_wall':b.kind==='column')),
      lower=bodies.filter(b=>b.storyIndex===storyIndex-1&&(b.kind==='bearing_wall'||b.kind==='beam')),
      lowerColumns=bodies.filter(b=>b.storyIndex===storyIndex-1&&b.kind==='column');
    const contacts=feet.map(f=>{
      if(storyIndex===0)return {memberId:f.id,lowerAssemblyIds:[],status:'foundation_unsized',transferRequired:false};
      const candidates=lower.filter(l=>footprintOverlap(f.bounds,l.bounds)),walls=candidates.filter(l=>l.kind==='bearing_wall'),beams=candidates.filter(l=>l.kind==='beam'),
        wallCovered=walls.some(l=>contains(l.bounds,f.bounds)),postCovered=a.kind==='beam_columns'&&beams.some(l=>contains(l.bounds,f.bounds)&&
          lowerColumns.some(p=>p.assemblyId===l.assemblyId&&contains(p.bounds,f.bounds)&&sameCenter(p.bounds,f.bounds))),
        status=wallCovered||postCovered?'aligned_conceptual_contact':beams.length?a.kind==='bearing_wall'?'wall_to_beam_transfer_unresolved':'beam_transfer_unresolved':
          candidates.length?'partial_transfer_unresolved':'floating_transfer_unresolved';
      return {memberId:f.id,lowerAssemblyIds:[...new Set(candidates.map(l=>l.assemblyId))].sort(),status,transferRequired:status!=='aligned_conceptual_contact'};
    });
    const verticalAlignment=storyIndex===0&&feet.length?'foundation_unsized':contacts.length&&contacts.every(c=>c.status==='aligned_conceptual_contact')?'aligned':
      contacts.some(c=>c.lowerAssemblyIds.length)?'partial':'floating_transfer',ownFlags=['bearing_unresolved','connections_unresolved','source_applicability_unresolved'],
      transfers=[...new Set(contacts.map(c=>c.status).filter(s=>['beam_transfer_unresolved','wall_to_beam_transfer_unresolved'].includes(s)))];
    if(transfers.length){ownFlags.push('transfer_required_not_designed',...transfers);transfers.forEach(type=>add(a,type,type==='wall_to_beam_transfer_unresolved'?
      `Wall ${a.id} lands over a lower beam; distributed wall-to-beam transfer is required and has not been designed.`:
      `Support ${a.id} has an upper post over a lower beam without a same-position lower post; beam transfer is required and has not been designed.`));}
    if(verticalAlignment==='foundation_unsized'){ownFlags.push('foundation_unsized');add(a,'foundation_unsized',`Support ${a.id} reaches the base datum; foundation location, size and capacity remain unresolved.`);}
    else if(verticalAlignment!=='aligned'){ownFlags.push('floating_transfer_unresolved');add(a,'floating_transfer_unresolved',`Support ${a.id} has ${verticalAlignment==='partial'?'partial':'no complete'} modeled lower support alignment; occupied-floor transfer remains unresolved.`);}
    else {ownFlags.push('aligned_contacts_unresolved');add(a,'aligned_contacts_unresolved',`Support ${a.id} aligns geometrically with lower supports across the slab; bearing and load transfer remain unresolved.`);}
    if(a.kind==='beam_columns') {
      if(a.columns.length<2){ownFlags.push('beam_support_unresolved');add(a,'beam_support_unresolved',`Beam ${a.id} has ${a.columns.length} modeled column contacts; support, stability and transfer remain unresolved.`);}
      if(beamSpans(a).unsupportedEndLengthsIn.some(n=>n>EPS)){ownFlags.push('beam_end_transfer_unresolved');add(a,'beam_end_transfer_unresolved',`Beam ${a.id} extends beyond a modeled column face; end transfer/cantilever behavior is not evaluated.`);}
      if(targetKind(a)==='roof'&&bodies.filter(b=>b.assemblyId===a.id&&b.kind==='beam').length>1){ownFlags.push('roof_profile_transition_unresolved');add(a,'roof_profile_transition_unresolved',`Roof beam ${a.id} changes profile at ridge/hip face transitions; segment connection and member behavior remain unresolved.`);}
    }
    assemblies.push({...meta(a,state),verticalAlignment,lowerAssemblyIds:[...new Set(contacts.flatMap(c=>c.lowerAssemblyIds))].sort(),contacts,flags:ownFlags,
      transferRequired:transfers.length>0||['partial','floating_transfer'].includes(verticalAlignment),loadChainComplete:false});
  }
  return {assemblies,flags,foundationStatus:'unsized',bearingStatus:'unresolved',transferStatus:'unresolved',sourceApplicabilityStatus:'unresolved',
    loadChainComplete:false,structuralStatus:'NOT_EVALUATED',structuralApproval:false};
}
export function createSupportGeometry(state,context={}) {
  const layout=shape(state.supportLayout),active=layout.assemblies.length>0;
  if(!active&&!layout.keepOpenZones.length)return {active:false,wallDomains:[],members:[],bearingLines:[],bays:[],floorDomains:[],roofDomains:[],endSeams:[],partitionConnections:[],
    review:[],keepOpenZones:[],conflicts:[],loadPath:loadPaths(layout,[],state),structuralStatus:'NOT_EVALUATED',structuralApproval:false};
  const c=resolveContext(state,context),bodies=validateWithContext(layout,state,c),
    assemblies=[...layout.assemblies].sort((a,b)=>owner(a,state)-owner(b,state)||compareText(a.axis,b.axis)||a.position-b.position||a.start-b.start||compareText(a.id,b.id));
  bodies.sort((a,b)=>a.storyIndex-b.storyIndex||compareText(a.assemblyId,b.assemblyId)||compareText(a.id,b.id));
  const lines=bearingLines(state,c,assemblies),surfaces=active?surfaceBays(state,c,lines):{floorDomains:[],roofDomains:[],bays:[],endSeams:[],partitionConnections:[],review:[]},conflicts=[];
  const zones=[...layout.keepOpenZones].sort((a,b)=>a.story-b.story||compareText(a.id,b.id)).map(z=>({...z,storyIndex:z.story-1,ownerStoryIndex:z.story-1,
    baseZ:c.stories[z.story-1].baseZ,polygon:rectangle({x0:z.x,x1:z.x+z.width,y0:z.y,y1:z.y+z.depth},c.stories[z.story-1].baseZ),
    outlineOnly:true,physicalVolumeIn3:null,source:source()}));
  for(const z of zones) {
    const zb={x0:z.x,x1:z.x+z.width,y0:z.y,y1:z.y+z.depth};
    for(const body of bodies.filter(b=>b.storyIndex===z.storyIndex&&footprintOverlap(b.bounds,zb))) {
      const intersection=clipRectangle(body.polygon.map(p=>[p[0],p[1],0]),zb),
        footprintPoly=body.kind==='bearing_wall'?clipRectangle(rectangle(body.bounds,0),zb):intersection;
      if(area(footprintPoly)<=EPS)continue;
      const a=assemblies.find(a=>a.id===body.assemblyId),availableHeadroomIn=body.kind==='beam'&&a.supportedFloor==='roof'?
        Math.min(...footprintPoly.map(p=>height(c.roofPlanes,p[0],p[1])))-a.beam.depth-z.baseZ:body.bounds.z0-z.baseZ;
      if(body.kind==='beam'&&(z.minHeadroomIn===null||availableHeadroomIn>=z.minHeadroomIn-EPS))continue;
      const type=body.kind==='beam'?'headroom':'keep_open_obstruction';
      conflicts.push({id:`zone-${z.id}-${body.id}`,type,zoneId:z.id,assemblyId:a.id,memberId:body.id,storyIndex:z.storyIndex,
        ...(type==='headroom'?{requiredHeadroomIn:z.minHeadroomIn,availableHeadroomIn}:{}),
        message:type==='headroom'?`Beam ${a.id} leaves ${availableHeadroomIn} inches beneath it in zone ${z.id}, below the chosen ${z.minHeadroomIn}-inch headroom.`:
          `${body.kind==='bearing_wall'?'Bearing wall':'Column'} ${body.id} overlaps the keep-open footprint of zone ${z.id}.`,structuralStatus:'NOT_EVALUATED'});
    }
    const topStory=z.storyIndex===state.storyHeights.length-1,headroom=topStory?roofExtrema(c.roofPlanes,zb).min-z.baseZ:c.stories[z.storyIndex].clearTopZ-z.baseZ;
    if(z.minHeadroomIn!==null&&z.minHeadroomIn>headroom+EPS)conflicts.push({id:`zone-${z.id}-surface-headroom`,type:'headroom',zoneId:z.id,assemblyId:null,memberId:null,
      storyIndex:z.storyIndex,requiredHeadroomIn:z.minHeadroomIn,availableHeadroomIn:headroom,
      message:`Zone ${z.id} requests ${z.minHeadroomIn} inches of headroom, exceeding the modeled ${headroom}-inch ${topStory?'roof':'slab'} underside clearance.`,structuralStatus:'NOT_EVALUATED'});
  }
  const paths=loadPaths({...layout,assemblies},bodies,state),review=active?[
    'Supports use the actual occupied floor/recess interior and roof face geometry. Chosen sections and manual bay target carry no strength or procurement catalog.',
    'Only complete transverse coverage of an actual connected floor region shortens that region. Partial/parallel floor members and isolated posts do not shorten global panel spans.',
    'Roof bearing splits wholly covered width strips; a beam running wall to wall also splits the strips over the end walls and their rake overhangs. Recess roof strips retain their connected grain spans and unresolved bearing/cantilever questions.',
    'Roof beam depth is vertical. Raked/beveled profiles are conceptual shapes, without a standard rectangular member strength or transition-connection approval.',
    'Panel face spacing, slope/projected roof distances, required cut dimensions and actual catalog stock lengths are separate. Core cut dimensions include roof bevel allowances.',
    'Surface edges and balcony/partition interfaces do not establish bearing. Butt end seams and all exterior floor seats, roof edges, transfers and connections remain unresolved.',
    ...surfaces.review,...paths.flags.map(f=>f.message),...conflicts.map(f=>f.message),
  ]:conflicts.map(f=>f.message);
  return {active,wallDomains:bodies.filter(b=>b.kind==='bearing_wall'),members:bodies.filter(b=>b.kind!=='bearing_wall'),bearingLines:lines,
    floorDomains:surfaces.floorDomains,roofDomains:surfaces.roofDomains,bays:surfaces.bays,endSeams:surfaces.endSeams,partitionConnections:surfaces.partitionConnections,
    review,keepOpenZones:zones,conflicts,loadPath:paths,structuralStatus:'NOT_EVALUATED',structuralApproval:false};
}
