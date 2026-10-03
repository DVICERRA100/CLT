import {createSupportContext} from './support-context.mjs';
import {effectiveEnclosure,enclosureEdges} from './footprint.mjs';

const clone=value=>value===undefined?undefined:structuredClone(value);
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fingerprint=snapshot=>JSON.stringify({state:snapshot?.state,intent:snapshot?.intent});
const EPS=1e-8;
// Coordinates are geometry, not rounded summary dimensions.
const number=value=>Math.abs(value)<1e-12?0:Number(value.toPrecision(15));

/** A display-only transaction. Its callbacks never receive ownership of state.
 * Restore uses the current canonical model, with the original camera/options.
 * Invalidation cancels pending asynchronous evaluation before it can display.
 */
export function createComparisonPreview({getSnapshot,setDisplayModel,restoreDisplay,onApply,resolveModels=c=>c}={}){
 if(typeof getSnapshot!=='function'||typeof setDisplayModel!=='function'||typeof restoreDisplay!=='function')throw Error('Comparison preview needs snapshot, display and restore callbacks.');
 let transaction=null,revision=0;
 function restoration(saved){const current=getSnapshot();return {...current,view:clone(saved.view),viewState:clone(saved.viewState),viewOptions:clone(saved.viewOptions),selection:clone(saved.selection)};}
 function end(reason='return'){
  revision++;const previous=transaction;transaction=null;
  if(previous)restoreDisplay(restoration(previous.snapshot),reason);
  return Boolean(previous);
 }
 async function begin(candidate){
  if(!candidate||candidate.applicable===false)return false;
  const saved=transaction?.snapshot??getSnapshot();
  if(transaction&&fingerprint(getSnapshot())!==transaction.fingerprint){end('design_changed');return false;}
  const token=++revision;
  transaction={candidate,snapshot:{...saved,view:clone(saved.view),viewState:clone(saved.viewState),viewOptions:clone(saved.viewOptions),selection:clone(saved.selection)},fingerprint:fingerprint(saved),pending:true};
  try{
   const evaluated=await resolveModels(candidate);
   if(token!==revision||!transaction)return false;
   if(fingerprint(getSnapshot())!==transaction.fingerprint){end('design_changed');return false;}
   if(!evaluated?.model||!Array.isArray(evaluated?.solids?.parts))throw Error('A preview needs an evaluated model and closed solids.');
   setDisplayModel(evaluated.model,evaluated.solids,{candidate,preview:true});transaction.pending=false;return true;
  }catch(error){if(token===revision)end('preview_failed');throw error;}
 }
 async function apply(candidate=transaction?.candidate){
  if(!candidate||candidate.applicable===false)return false;
  if(transaction&&fingerprint(getSnapshot())!==transaction.fingerprint){end('design_changed');return false;}
  end('apply');return onApply?await onApply(candidate):false;
 }
 return {begin,returnToDesign:()=>end('return'),invalidate:reason=>end(reason||'invalidated'),apply,
  getState:()=>({active:Boolean(transaction),pending:transaction?.pending??false,candidateId:transaction?.candidate?.id??null}),dispose:()=>end('dispose')};
}

function hull(points){
 const values=[...new Map(points.filter(p=>p?.length>=2&&p.slice(0,2).every(Number.isFinite)).map(p=>[`${p[0]},${p[1]}`,[p[0],p[1]]])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 if(values.length<3)return values;
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const half=points=>{const out=[];for(const p of points){while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=EPS)out.pop();out.push(p);}return out;};
 return [...half(values).slice(0,-1),...half([...values].reverse()).slice(0,-1)];
}
function footprint(part){
 if(part.footprintPolygon?.length)return part.footprintPolygon.map(p=>p.slice(0,2));
 if(part.vertices?.length)return hull(part.vertices);
 if(part.polygon?.length){const ext=part.extrusion??[0,0,0];return hull([...part.polygon,...part.polygon.map(p=>p.map((v,i)=>v+(ext[i]??0)))]);}
 return [];
}
function rectangular(x0,y0,x1,y1){return [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];}
function area(polygon){return Math.abs(polygon.reduce((sum,p,i)=>sum+p[0]*polygon[(i+1)%polygon.length][1]-p[1]*polygon[(i+1)%polygon.length][0],0))/2;}
// Shared context supplies convex occupied-domain cells. Clip against their
// actual edges; accepting the cell's bounding rectangle would fill stepped voids.
export function comparisonProjectedIntersection(polygon,cell){
 if(polygon.length<3||cell.length<3)return [];
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const signedArea=cell.reduce((sum,p,i)=>sum+p[0]*cell[(i+1)%cell.length][1]-p[1]*cell[(i+1)%cell.length][0],0),sign=signedArea>=0?1:-1;
 if(cell.some((p,i)=>sign*cross(p,cell[(i+1)%cell.length],cell[(i+2)%cell.length])< -EPS))return [];
 let result=polygon;
 for(let edge=0;edge<cell.length;edge++){
  const c=cell[edge],d=cell[(edge+1)%cell.length],next=[];
  for(let i=0;i<result.length;i++){
   const a=result[i],b=result[(i+1)%result.length],da=sign*cross(c,d,a),db=sign*cross(c,d,b);
   if(da>=-EPS)next.push(a);
   if((da< -EPS&&db>EPS)||(da>EPS&&db< -EPS)){const fraction=da/(da-db);next.push(a.map((v,j)=>v+(b[j]-v)*fraction));}
  }result=next;if(result.length<3)return [];
 }return result;
}
function directionArrow(polygon,direction,size,attributes=''){
 if(polygon.length<3||Math.hypot(...direction)<EPS)return '';
 const d=direction.map(v=>v/Math.hypot(...direction)),c=polygon.reduce((sum,p)=>sum.map((v,i)=>v+p[i]/polygon.length),[0,0]),cross=(a,b)=>a[0]*b[1]-a[1]*b[0],roots=[];
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],edge=b.map((v,j)=>v-a[j]),delta=a.map((v,j)=>v-c[j]),denominator=cross(d,edge);
  if(Math.abs(denominator)<EPS)continue;const fraction=cross(delta,d)/denominator;
  if(fraction>=-EPS&&fraction<=1+EPS)roots.push(cross(delta,edge)/denominator);
 }
 if(roots.length<2)return '';
 const inside=point=>{let hit=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;};
 const ordered=[...new Set(roots.map(value=>Number(value.toPrecision(14))))].sort((a,b)=>a-b),intervals=[];
 for(let i=0;i<ordered.length-1;i++)if(inside(c.map((v,j)=>v+d[j]*(ordered[i]+ordered[i+1])/2)))intervals.push([ordered[i],ordered[i+1]]);
 intervals.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]));if(!intervals.length)return '';
 const [lo,hi]=intervals[0],center=c.map((v,i)=>v+d[i]*(lo+hi)/2),length=Math.min(size,(hi-lo)*.5),tip=center.map((v,i)=>v+d[i]*length/2),tail=center.map((v,i)=>v-d[i]*length/2),head=Math.min(length*.23,size*.16),side=[-d[1],d[0]];
 const left=tip.map((v,i)=>v-d[i]*head+side[i]*head*.5),right=tip.map((v,i)=>v-d[i]*head-side[i]*head*.5);
 return `<path class="comparison-plan-direction" d="M${tail.map(number).join(',')}L${tip.map(number).join(',')}M${left.map(number).join(',')}L${tip.map(number).join(',')}L${right.map(number).join(',')}" ${attributes}/>`;
}
function exactEnvelopeWalls(context,state,owner){
 if(state.footprint){
  const domains=context.wallDomains??context.exteriorWallDomains??[];
  const actual=domains.filter(p=>(p.ownerStoryIndex??p.storyIndex)===owner&&p.application==='wall').map(footprint).filter(p=>p.length>2);
  // Custom plans must never fall back to four bounding-envelope walls.
  return actual;
 }
 const t=context.wallThickness,U=context.U,V=context.V,toXY=p=>context.world(p[0],p[1],0).slice(0,2);
 const side=[rectangular(0,0,U,t),rectangular(0,V-t,U,V)].map(p=>p.map(toXY));
 if(!context.recessGeometry.active)return [...side,rectangular(0,t,t,V-t).map(toXY),rectangular(U-t,t,U,V-t).map(toXY)];
 return [...side,...context.recessGeometry.wallDomains.filter(p=>p.storyIndex===owner&&p.application==='wall').map(footprint).filter(p=>p.length>2)];
}

/** Actual shared-context occupied plan; member hulls are XY projections of the
 * closed geometry. No AABB replacement is used for segmented roof members.
 */
export function comparisonPlanGeometry({state,model,solids,geometry,supportedFloor}={}){
 if(!state)return null;
 const context=createSupportContext(state),assemblies=state.supportLayout?.assemblies??[],requested=supportedFloor??geometry?.supportedFloor;
 const validTarget=value=>value==='roof'||(Number.isInteger(value)&&value>=2&&value<=state.storyHeights.length);
 const target=validTarget(requested)?requested:assemblies.some(a=>a.supportedFloor==='roof')?'roof':Math.max(2,...assemblies.map(a=>a.supportedFloor).filter(Number.isInteger));
 const resolvedTarget=validTarget(target)?target:'roof';
 const owner=resolvedTarget==='roof'?state.storyHeights.length-1:resolvedTarget-2;
 const owned=p=>(p.ownerStoryIndex??p.storyIndex)===owner;
 const sources=solids?.parts??model?.pieces??[];
 const actualWalls=sources.filter(p=>p.application==='wall'&&owned(p)).map(footprint).filter(p=>p.length>2);
 const support=geometry??model?.supports??{};
 const members=solids?.parts?.filter(p=>['beam','column','bearing_wall'].includes(p.application)&&owned(p)&&p.supportedFloor===resolvedTarget)
  ??[...(support.wallDomains??[]),...(support.members??[])].filter(p=>owned(p)&&p.supportedFloor===resolvedTarget);
 const posts=state.supportLayout?.assemblies.filter(a=>a.supportedFloor===resolvedTarget).flatMap(a=>(a.columns??[]).map(column=>({id:column.id,assemblyId:a.id,application:'column',polygon:rectangular(a.axis==='length'?column.at-column.width/2:a.position-column.width/2,a.axis==='length'?a.position-column.depth/2:column.at-column.depth/2,a.axis==='length'?column.at+column.width/2:a.position+column.width/2,a.axis==='length'?a.position+column.depth/2:column.at+column.depth/2)})))??[];
 const projected=members.map(p=>({id:p.pieceId??p.id,assemblyId:p.supportAssemblyId??p.assemblyId,application:p.application??p.kind,polygon:footprint(p)})).filter(p=>p.polygon.length>2);
 if(!projected.some(p=>p.application==='column'))projected.push(...posts);
 const targetFloor=resolvedTarget==='roof'?owner+1:resolvedTarget;
 return {target:resolvedTarget,ownerStoryIndex:owner,ownerFloorNumber:owner+1,length:state.length,width:state.width,
  exteriorOutline:effectiveEnclosure(state).map(p=>p.slice(0,2)),exteriorEdges:enclosureEdges(state).map(edge=>({...edge,start:edge.start.slice(0,2),end:edge.end.slice(0,2)})),
  occupied:context.occupiedDomains.filter(owned).map(p=>({id:p.id,polygon:p.polygon.map(v=>v.slice(0,2))})),
  walls:actualWalls.length?actualWalls:exactEnvelopeWalls(context,state,owner),members:projected,
  keepOpen:(state.supportLayout?.keepOpenZones??[]).filter(z=>z.story===owner+1).map(z=>({...z,polygon:rectangular(z.x,z.y,z.x+z.width,z.y+z.depth)})),
  balconies:(context.recessGeometry?.balconyDomains??[]).filter(d=>d.floorNumber===targetFloor).map(d=>({id:d.regionId,polygon:d.polygon.map(p=>p.slice(0,2))})),
  roofFaces:resolvedTarget==='roof'?context.roofDomains.map(d=>({id:d.roofFaceId,polygon:d.polygon.map(p=>p.slice(0,2)),strongDirection:d.lengthAxis.slice(0,2),normal:d.undersidePlane.normal,structuralApproval:false,source:'conceptual_geometry'})):[],
  panelDirection:state.floorAxis,structuralApproval:false};
}

export function supportPlanSvg(options={}){
 const plan=options.plan??comparisonPlanGeometry(options);if(!plan)return '';
 const selected=options.selected!==false,margin=Math.max(plan.length,plan.width)*.065,minSize=Math.max(plan.length,plan.width)*.022;
 const points=polygon=>polygon.map(p=>`${number(p[0])},${number(p[1])}`).join(' ');
 const poly=(polygon,kind,extra='')=>`<polygon class="comparison-plan-${kind}" points="${points(polygon)}" ${extra}/>`;
 const members=plan.members.map(p=>poly(p.polygon,p.application,`data-member-id="${escape(p.id)}" data-assembly-id="${escape(p.assemblyId)}"`)).join('');
 const zones=plan.keepOpen.map(p=>poly(p.polygon,'keep-open',`data-zone-id="${escape(p.id)}"`)).join('');
 const roof=plan.roofFaces.map(face=>poly(face.polygon,'roof-face',`data-face-id="${escape(face.id)}"`)).join('');
 const outline=plan.exteriorOutline?.length?poly(plan.exteriorOutline,'outline','data-exterior-outline="true"'):'';
 const edges=(plan.exteriorEdges??[]).map(edge=>`<path class="comparison-plan-wall-edge${edge.id===options.selectedExteriorSegmentId?' is-selected':''}" d="M${edge.start.map(number).join(',')}L${edge.end.map(number).join(',')}" data-exterior-segment-id="${escape(edge.id)}" data-exterior-segment-length="${number(edge.length)}"/>`).join('');
 const size=Math.min(plan.length,plan.width)*.18;
 const directions=plan.roofFaces.length?plan.roofFaces.map(face=>{
  const polygon=plan.occupied.map(p=>comparisonProjectedIntersection(face.polygon,p.polygon)).sort((a,b)=>area(b)-area(a))[0]??[];
  return directionArrow(polygon,face.strongDirection,size,`data-direction-face="${escape(face.id)}" data-source="conceptual_geometry" data-roof-normal="${face.normal.map(number).join(',')}"`);
 }).join(''):directionArrow([...plan.occupied].sort((a,b)=>area(b.polygon)-area(a.polygon))[0]?.polygon??[],plan.panelDirection==='length'?[1,0]:[0,1],size,'data-panel-direction="'+escape(plan.panelDirection)+'"');
 const title=`${plan.target==='roof'?'Roof supports':`Supports under Floor ${plan.target}`} · occupied Floor ${plan.ownerFloorNumber}`;
 return `<svg class="comparison-plan${selected?' is-selected':''}" viewBox="${-margin} ${-margin} ${plan.length+2*margin} ${plan.width+2*margin}" role="img" aria-label="${escape(title)}" data-owner-floor="${plan.ownerFloorNumber}" data-support-target="${escape(plan.target)}" data-structural-approval="false"><title>${escape(title)}. Length runs left to right. Arrows show modeled panel direction. Solid wall, overhead beam and post footprints; dashed reserved spaces and balcony boundary. Engineering review needed.</title><g>${plan.occupied.map(p=>poly(p.polygon,'occupied',`data-domain-id="${escape(p.id)}"`)).join('')}${plan.balconies.map(p=>poly(p.polygon,'balcony',`data-balcony-id="${escape(p.id)}"`)).join('')}${roof}${directions}${plan.walls.map(p=>poly(p,'envelope')).join('')}${outline}${edges}${zones}${members}</g><text x="${plan.length/2}" y="${-margin*.28}" text-anchor="middle" font-size="${minSize}">Length →</text></svg>`;
}

export function roofShapeSvg(type){
 const profiles={gable:'M15 53 L60 18 L105 53 L105 80 L15 80 Z',shed:'M15 35 L105 58 L105 80 L15 80 Z',flat:'M15 42 L105 42 L105 80 L15 80 Z',hip:'M15 53 L38 24 L83 24 L105 53 L105 80 L15 80 Z'};
 if(!profiles[type])throw Error('Unknown roof illustration.');
 return `<svg class="comparison-roof-shape" viewBox="0 0 120 94" role="img" aria-label="${escape(type)} roof"><path d="${profiles[type]}"/><path class="roof-base" d="M15 80H105"/></svg>`;
}
