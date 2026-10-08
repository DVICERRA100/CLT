/** Bounded support-pattern comparison. A candidate is applied only by its caller. */
import {emptySupportLayout,cloneSupportLayout,validateSupportLayout,createSupportGeometry} from './support-geometry.mjs';
import {materialQuantities} from './materials.mjs';
import {evaluateSupportPolicy,supportConceptAssumptions} from './support-policy.mjs';
import {createSupportContext} from './support-context.mjs';

const EPS=1e-8;
const PATTERNS = Object.freeze([
  {id:'central-wall',label:'Central CLT bearing wall'},
  {id:'central-beam',label:'Central beam and columns'},
  {id:'beam-grid',label:'Parallel beam and column grid'},
]);
const clone = value => Array.isArray(value) ? value.map(clone) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).map(([key,item])=>[key,clone(item)])) : value;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const max = values => values.length ? Math.max(...values) : null;

const textCompare=(a,b)=>a<b?-1:a>b?1:0;
const axisIndex=axis=>axis==='length'?0:1;
const perpendicular=axis=>axis==='length'?'width':'length';
const boundsAlong=(rect,axis)=>axis==='length'?[rect.x0,rect.x1]:[rect.y0,rect.y1];
function mergeIntervals(intervals) {
  const merged=[];
  for(const [start,end] of [...intervals].sort((a,b)=>a[0]-b[0]||a[1]-b[1])) {
    if(end-start<=EPS)continue;
    if(merged.length&&start<=merged.at(-1)[1]+EPS)merged.at(-1)[1]=Math.max(end,merged.at(-1)[1]);
    else merged.push([start,end]);
  }
  return merged;
}
function intersectIntervals(left,right) {
  return mergeIntervals(left.flatMap(([a,b])=>right.map(([c,d])=>[Math.max(a,c),Math.min(b,d)])));
}
function subtractInterval(intervals,start,end) {
  return intervals.flatMap(([a,b])=>end<=a+EPS||start>=b-EPS?[[a,b]]:
    [[a,Math.min(b,start)],[Math.max(a,end),b]].filter(([lo,hi])=>hi-lo>EPS));
}
// Intersection across every band of the physical member footprint, rather than
// accepting a centerline that happens to pass through an occupied rectangle.
function occupiedIntervals(rectangles,axis,position,width) {
  const cross=perpendicular(axis),lo=position-width/2,hi=position+width/2;
  const breaks=[...new Set([lo,hi,...rectangles.flatMap(r=>boundsAlong(r,cross)).filter(v=>v>lo+EPS&&v<hi-EPS)])].sort((a,b)=>a-b);
  let result=null;
  for(let i=0;i<breaks.length-1;i++) {
    const middle=(breaks[i]+breaks[i+1])/2;
    const intervals=mergeIntervals(rectangles.filter(r=>{
      const [a,b]=boundsAlong(r,cross);return middle>a-EPS&&middle<b+EPS;
    }).map(r=>boundsAlong(r,axis)));
    result=result===null?intervals:intersectIntervals(result,intervals);
  }
  return result??[];
}
function faceLineInterval(polygon,spanAxis,position) {
  const s=axisIndex(spanAxis),c=1-s,points=[];
  for(let i=0;i<polygon.length;i++) {
    const a=polygon[i],b=polygon[(i+1)%polygon.length],da=a[s]-position,db=b[s]-position;
    if(Math.abs(da)<=EPS)points.push(a[c]);
    if(da*db< -EPS*EPS)points.push(a[c]+(b[c]-a[c])*(-da)/(db-da));
  }
  return points.length>=2?[Math.min(...points),Math.max(...points)]:null;
}
function segmentFootprint(segment) {
  const {axis,position,start,end,width}=segment;
  return axis==='length'?{x0:start,x1:end,y0:position-width/2,y1:position+width/2}:
    {x0:position-width/2,x1:position+width/2,y0:start,y1:end};
}
function occupiedArea(rectangles) {
  const breaks=[...new Set(rectangles.flatMap(r=>[r.x0,r.x1]))].sort((a,b)=>a-b);
  let area=0;
  for(let i=0;i<breaks.length-1;i++) {
    const middle=(breaks[i]+breaks[i+1])/2;
    area+=(breaks[i+1]-breaks[i])*mergeIntervals(rectangles.filter(r=>middle>r.x0-EPS&&middle<r.x1+EPS).map(r=>[r.y0,r.y1])).reduce((sum,[lo,hi])=>sum+hi-lo,0);
  }
  return area;
}
function planningSegments(state,supportedFloor,pattern,context) {
  const roof=supportedFloor==='roof',storyIndex=roof?state.storyHeights.length-1:supportedFloor-2;
  const occupied=context.occupiedDomains.filter(r=>r.storyIndex===storyIndex&&!r.openBelow);
  const width=pattern.id==='central-wall'?context.layupThickness[state.wallPly]:supportConceptAssumptions.beam.width;
  const target=state.supportLayout.manualTargetBayIn;
  const domains=roof?context.roofDomains:context.floorDomains.filter(d=>d.storyIndex===storyIndex);
  const raw=[],issues=[];
  for(const domain of domains) {
    const spanAxis=roof?(Math.abs(domain.lengthAxis[0])>EPS?'length':'width'):state.floorAxis;
    const axis=perpendicular(spanAxis),[a,b]=boundsAlong(domain,spanAxis);
    const occupiedLo=Math.min(...occupied.map(r=>boundsAlong(r,spanAxis)[0]));
    const occupiedHi=Math.max(...occupied.map(r=>boundsAlong(r,spanAxis)[1]));
    const lo=Math.max(a,occupiedLo)+width/2,hi=Math.min(b,occupiedHi)-width/2;
    if(hi-lo<=EPS){issues.push(`Surface ${domain.baseDomainId??domain.regionId} has no occupied interval wide enough for the chosen member section.`);continue;}
    const count=pattern.id==='beam-grid'?Math.min(3,Math.max(2,Math.ceil((b-a)/target)-1)):1;
    for(let line=0;line<count;line++) {
      const position=lo+(hi-lo)*(line+1)/(count+1);
      const requested=roof?faceLineInterval(domain.polygon,spanAxis,position):boundsAlong(domain,axis);
      if(!requested)continue;
      const intervals=intersectIntervals(occupiedIntervals(occupied,axis,position,width),[requested]);
      if(!intervals.length)issues.push(`Surface ${domain.baseDomainId??domain.regionId} has no occupied footprint at one of the compared bearing positions; that branch remains unavailable.`);
      for(const [start,end] of intervals)raw.push({axis,position,start,end,width,sourceId:domain.baseDomainId??domain.regionId});
    }
  }
  // Equal-position lines from adjacent actual domains may be joined. Different
  // positions and separated wings stay distinct even when their AABBs overlap.
  const merged=[];
  for(const segment of raw.sort((a,b)=>textCompare(a.axis,b.axis)||a.position-b.position||a.start-b.start||a.end-b.end||textCompare(a.sourceId,b.sourceId))) {
    const previous=merged.at(-1);
    if(previous&&previous.axis===segment.axis&&Math.abs(previous.position-segment.position)<=EPS&&segment.start<=previous.end+EPS)
      previous.end=Math.max(previous.end,segment.end);
    else merged.push({...segment});
  }
  const segments=[],footprints=[];
  for(const segment of merged) {
    let intervals=[[segment.start,segment.end]];
    for(const footprint of footprints) {
      const [lo,hi]=boundsAlong(footprint,perpendicular(segment.axis));
      if(Math.min(hi,segment.position+width/2)-Math.max(lo,segment.position-width/2)>EPS) {
        const [a,b]=boundsAlong(footprint,segment.axis);intervals=subtractInterval(intervals,a,b);
      }
    }
    if(intervals.length!==1||Math.abs(intervals[0]?.[0]-segment.start)>EPS||Math.abs(intervals[0]?.[1]-segment.end)>EPS)
      issues.push(`Surface ${segment.sourceId} uses trimmed member intervals to avoid a positive-volume intersection; the touching member-end junction and transfer remain unresolved.`);
    for(const [start,end] of intervals) {
      if(pattern.id!=='central-wall'&&end-start<12-EPS) {
        issues.push(`Surface ${segment.sourceId} has a beam segment shorter than two disjoint chosen column sections; that branch is unavailable.`);continue;
      }
      const next={...segment,start,end};segments.push(next);footprints.push(segmentFootprint(next));
    }
  }
  return {segments,issues,domainCount:domains.length};
}

function chosenPattern(state,supportedFloor,pattern,context) {
  const roof=supportedFloor==='roof';
  const retained=state.supportLayout.assemblies.filter(a=>!roof&&(a.supportedFloor==='roof'||a.supportedFloor>supportedFloor)).map(clone);
  const planning=planningSegments(state,supportedFloor,pattern,context);
  const usedIds=new Set([...state.supportLayout.keepOpenZones.map(z=>z.id),
    ...retained.flatMap(a=>[a.id,...(a.columns??[]).map(c=>c.id)])]);
  const uniqueId=base=>{let result=base,index=1;while(usedIds.has(result))result=`${base}-${index++}`;usedIds.add(result);return result;};
  const assemblies=[];
  const floors=[...Array.from({length:roof?state.storyHeights.length-1:supportedFloor-1},(_,index)=>index+2),...(roof?['roof']:[])];
  for(const floor of floors)for(let line=0;line<planning.segments.length;line++) {
    const {axis,position,start,end}=planning.segments[line];
    const id=uniqueId(`recommend-${pattern.id}-f${floor}-l${line+1}`);
    const common={id,supportedFloor:floor,axis,position,start,end};
    if(pattern.id==='central-wall') assemblies.push({...common,kind:'bearing_wall',layup:state.wallPly});
    else {
      const beam={...supportConceptAssumptions.beam},section=supportConceptAssumptions.column;
      const columnHalf=(axis==='length'?section.width:section.depth)/2;
      const lo=start+columnHalf,hi=end-columnHalf;
      const gapCount=Math.min(5,Math.max(1,Math.floor((hi-lo)/(2*columnHalf))),Math.max(1,Math.ceil((hi-lo)/state.supportLayout.manualTargetBayIn)));
      const columns=Array.from({length:gapCount+1},(_,index)=>({id:uniqueId(`${id}-c${index+1}`),
        at:lo+(hi-lo)*index/gapCount,material:section.material,width:section.width,depth:section.depth}));
      assemblies.push({...common,kind:'beam_columns',beam,columns});
    }
  }
  return {assemblies:[...assemblies,...retained],issues:planning.issues,domainCount:planning.domainCount,
    replacementScope:{targetKind:roof?'roof':'floor',supportedFloor,
      replacedAssemblyIds:state.supportLayout.assemblies.filter(a=>roof||(a.supportedFloor!=='roof'&&a.supportedFloor<=supportedFloor)).map(a=>a.id),
      preservedAssemblyIds:retained.map(a=>a.id),
      description:roof?'Apply replaces all existing floor and roof support assemblies with this roof pattern and its aligned lower-story chain.':
        `Apply replaces support assemblies under Floors 2–${supportedFloor}; higher-floor and roof support assemblies are preserved.`}};
}

function geometricSummary(state,geometry,supportedFloor,context,model) {
  const roof=supportedFloor==='roof',storyIndex=roof?state.storyHeights.length-1:supportedFloor-2;
  const selected=state.supportLayout.assemblies.filter(a=>a.supportedFloor===supportedFloor);
  const footprint=a=>a.kind==='bearing_wall'?(a.end-a.start)*context.layupThickness[a.layup]
    :a.columns.reduce((area,column)=>area+column.width*column.depth,0);
  const wallAreaIn2=selected.filter(a=>a.kind==='bearing_wall').reduce((area,a)=>area+footprint(a),0);
  const occupiedAreaIn2=selected.reduce((area,a)=>area+footprint(a),0);
  const interiorAreaIn2=occupiedArea(context.occupiedDomains.filter(r=>r.storyIndex===storyIndex));
  const bays=[...(geometry.bays??[]),...(geometry.roofBays??[])].filter((b,index,all)=>b.supportedFloor===supportedFloor&&all.findIndex(other=>other.id===b.id)===index);
  const maxPanelClearSpanIn=max(bays.map(b=>b.panelClearSpanIn??b.clearPanelSpanIn).filter(finite));
  const modelPieces=roof?(model?.pieces??[]).filter(p=>p.application==='roof'):[];
  const maxPanelCutLengthIn=roof?max(modelPieces.map(p=>p.cutLength).filter(finite)):
    max(bays.map(b=>b.panelCutLengthIn??b.requiredPanelLengthIn??b.panelStockLengthIn).filter(finite));
  const manualTargetBayIn=state.supportLayout.manualTargetBayIn;
  const maxRoofProjectedIntervalIn=roof?max(bays.map(b=>b.projectedIntervalIn).filter(finite)):null;
  const maxRoofSlopeIntervalIn=roof?max(bays.map(b=>b.slopeIntervalIn??b.panelSurfaceLengthIn).filter(finite)):null;
  const targetComparisonSpanIn=roof?max([maxRoofSlopeIntervalIn,maxPanelCutLengthIn,
    ...bays.map(b=>b.requiredPanelLengthIn)].filter(finite)):maxPanelClearSpanIn;
  return {...geometry,supportedFloor,targetKind:roof?'roof':'floor',ownerStoryIndex:storyIndex,manualTargetBayIn,manualTargetBasis:'chosen_assumption',
    maxPanelClearSpanIn,maxPanelCutLengthIn,maxRequiredPanelLengthIn:maxPanelCutLengthIn,
    maxPanelStockLengthIn:maxPanelCutLengthIn,
    maxRoofProjectedClearSpanIn:roof?max(bays.map(b=>b.panelProjectedClearSpanIn).filter(finite)):null,
    maxRoofSlopeClearSpanIn:roof?maxPanelClearSpanIn:null,
    maxRoofProjectedIntervalIn,maxRoofSlopeIntervalIn,
    maxRoofSurfaceIntervalIn:roof?max(bays.map(b=>b.panelSurfaceLengthIn).filter(finite)):null,
    maxRoofRequiredPanelCutLengthIn:roof?maxPanelCutLengthIn:null,
    unsupportedRoofStripCount:roof?bays.filter(b=>b.unsupportedStrip).length:0,
    missingRoofBearingBayCount:roof?bays.filter(b=>b.missingBearing).length:0,
    roofBearingStatus:roof?(bays.some(b=>b.unsupportedStrip)?'partial_interior_bearing_unresolved':
      bays.some(b=>b.missingBearing)?'interior_bearing_with_unresolved_edges':'modeled_contacts_unresolved'):null,
    targetComparisonSpanIn,targetComparisonBasis:roof?'all_actual_surface_intervals_and_required_panel_lengths_including_unsplit_strips':'geometric_panel_bearing_face_spacing',
    meetsManualTarget:targetComparisonSpanIn===null?null:targetComparisonSpanIn<=manualTargetBayIn,
    targetExcessIn:targetComparisonSpanIn===null?null:Math.max(0,targetComparisonSpanIn-manualTargetBayIn),
    columnCount:selected.reduce((count,a)=>count+(a.columns?.length??0),0),
    totalColumnCount:state.supportLayout.assemblies.reduce((count,a)=>count+(a.columns?.length??0),0),
    wallAreaIn2,occupiedAreaIn2,interiorAreaIn2,
    openAreaIn2:interiorAreaIn2-occupiedAreaIn2,
    openAreaRatio:interiorAreaIn2?(interiorAreaIn2-occupiedAreaIn2)/interiorAreaIn2:null,
    footprintBasis:'physical wall and column footprints; overhead beams are checked separately for headroom',
    totalOccupiedAreaIn2:state.supportLayout.assemblies.reduce((area,a)=>area+footprint(a),0)};
}

function physicalEvaluation(candidateState,evaluateState) {
  const unknown={evaluated:false,volumesEvaluated:false,completeStockFit:null,unassignedCount:null,stockCount:null,
    demandedCltVolumeIn3:null,purchasedCltVolumeIn3:null,supportMemberVolumeIn3:null,
    grossMemberVolumeIn3:null,glulamVolumeIn3:null,genericTimberVolumeIn3:null,bearingWallCltVolumeIn3:null};
  if(!evaluateState) return {quantities:unknown,model:null};
  // The evaluator receives its own copy. A comparison callback cannot edit the
  // reviewable candidate or the caller's design, even if it mutates its input.
  const result=evaluateState(clone(candidateState));
  if(result && typeof result.then==='function') {
    Promise.resolve(result).catch(()=>{});
    throw Error('Support evaluator must be synchronous');
  }
  const model=result?.model??result;
  if(!model || !Array.isArray(model.bad) || !Array.isArray(model.stocks))
    throw Error('Support evaluator must return a model or {model,solids,materials}');
  const physical=result?.materials??result?.quantities??(result?.solids?materialQuantities(model,result.solids):null);
  const quantities={...unknown,...(physical?clone(physical):{}),evaluated:true,
    volumesEvaluated:Boolean(physical),completeStockFit:model.bad.length===0,
    unassignedCount:model.bad.length,stockCount:model.bad.length?null:model.stocks.length,
    partialStockCount:model.stocks.length,structuralApproval:false};
  return {quantities,model};
}

function rankCandidates(candidates) {
  const score=c=>[c.applicable?0:1,c.geometry.targetExcessIn??Infinity,
    c.quantities.completeStockFit===true?0:c.quantities.completeStockFit===false?1:2,
    c.quantities.unassignedCount??0,c.quantities.purchasedCltVolumeIn3??Infinity,
    c.quantities.supportMemberVolumeIn3??c.quantities.grossMemberVolumeIn3??Infinity,
    c.geometry.columnCount??Infinity,c.geometry.occupiedAreaIn2??Infinity];
  candidates.sort((a,b)=>{
    const as=score(a),bs=score(b);
    for(let i=0;i<as.length;i++) if(as[i]!==bs[i]) return as[i]<bs[i]?-1:1;
    return PATTERNS.findIndex(p=>p.id===a.id)-PATTERNS.findIndex(p=>p.id===b.id);
  });
  candidates.forEach((candidate,index)=>{
    candidate.rank=index+1;
    candidate.rankBasis={method:'bounded deterministic geometric and physical comparison; no capacity ranking',
      manualTargetBasis:'chosen_assumption',targetExcessIn:candidate.geometry.targetExcessIn,
      targetComparisonSpanIn:candidate.geometry.targetComparisonSpanIn,targetComparisonBasis:candidate.geometry.targetComparisonBasis,
      targetKind:candidate.geometry.targetKind,unsupportedRoofStripCount:candidate.geometry.unsupportedRoofStripCount,
      roofBearingStatus:candidate.geometry.roofBearingStatus,
      completeStockFit:candidate.quantities.completeStockFit,
      purchasedCltVolumeIn3:candidate.quantities.purchasedCltVolumeIn3,
      columnCount:candidate.geometry.columnCount,occupiedAreaIn2:candidate.geometry.occupiedAreaIn2,
      stockAndVolumeBasis:candidate.quantities.volumesEvaluated?'injected model and physical material quantities':
        candidate.quantities.evaluated?'injected model stock fit; physical volume not evaluated':'not evaluated without an injected model evaluator'};
  });
  return candidates;
}

/** Return exactly three reviewable alternatives (blocked alternatives remain inspectable).
 * Root geometry is unchanged; supplied state is never mutated. No model import.
 */
export function recommendSupports(state,{supportedFloor,evaluateState}={}) {
  if(!state || typeof state!=='object' || !Array.isArray(state.storyHeights) ||
    !['length','width'].includes(state.floorAxis) || !finite(state.length) || !finite(state.width) ||
    typeof state.wallPly!=='string' || typeof state.floorPly!=='string' || typeof state.roofPly!=='string')
    throw Error('Support recommendations require a valid design state');
  if(evaluateState!==undefined && typeof evaluateState!=='function') throw Error('Support evaluateState must be a function');
  if(Object.hasOwn(state,'supportLayout')) validateSupportLayout(state.supportLayout,state);
  const input=clone(state);
  input.supportLayout=cloneSupportLayout(Object.hasOwn(input,'supportLayout')?input.supportLayout:emptySupportLayout);
  validateSupportLayout(input.supportLayout,input);
  if(supportedFloor===undefined) supportedFloor=input.storyHeights.length>1?input.storyHeights.length:'roof';
  else if(supportedFloor!=='roof'&&(!Number.isInteger(supportedFloor) || supportedFloor<2 || supportedFloor>input.storyHeights.length))
    throw Error('Select an existing supported upper floor or roof');
  const roof=supportedFloor==='roof',context=createSupportContext(input),candidates=[];
  for(const pattern of PATTERNS) {
    const candidateState=clone(input);
    const planning=chosenPattern(input,supportedFloor,pattern,context);
    candidateState.supportLayout.assemblies=planning.assemblies;
    const selectedAssemblies=planning.assemblies.filter(a=>a.supportedFloor===supportedFloor);
    const blocked=selectedAssemblies.length?null:'No occupied connected interval accepts this chosen support pattern; inspect the retained unavailable branches.';
    const structural=evaluateSupportPolicy({...input.supportLayout.loads,application:roof?'roof':'floor',
      manualTargetBayIn:input.supportLayout.manualTargetBayIn});
    let geometry={bearingLines:[],bays:[],roofBays:[],members:[],wallDomains:[],conflicts:[],review:[],loadPath:null};
    let quantities=physicalEvaluation(candidateState,undefined).quantities;
    let evaluatedModel=null,conflicts=[],unresolved=[...structural.reasons,...planning.issues];
    if(blocked) conflicts.push({id:`${pattern.id}-unavailable`,type:'not_applicable',message:blocked});
    else try {
      validateSupportLayout(candidateState.supportLayout,candidateState);
      geometry=createSupportGeometry(candidateState,context);
      conflicts=(geometry.conflicts??[]).map(clone);
      unresolved.push(...(geometry.review??[]));
      const evaluated=physicalEvaluation(candidateState,evaluateState);
      quantities=evaluated.quantities;evaluatedModel=evaluated.model;
      if(evaluated.model?.supports) {
        geometry=evaluated.model.supports;
        conflicts=(geometry.conflicts??conflicts).map(clone);
        unresolved.push(...(geometry.review??[]));
      }
      if(!evaluateState) unresolved.push('Catalog stock fit and physical material volume have not been evaluated; inject the actual model evaluator to compare them.');
      else if(!quantities.volumesEvaluated) unresolved.push('Stock fit was evaluated, but closed-solid material quantities were not provided.');
    } catch(error) {
      conflicts.push({id:`${pattern.id}-invalid`,type:'not_applicable',message:error.message});
      unresolved.push(error.message);
    }
    geometry=blocked?{...geometry,supportedFloor,targetKind:roof?'roof':'floor',manualTargetBayIn:input.supportLayout.manualTargetBayIn,
      maxPanelClearSpanIn:null,maxPanelCutLengthIn:null,maxRequiredPanelLengthIn:null,maxPanelStockLengthIn:null,targetExcessIn:null,
      maxRoofProjectedClearSpanIn:null,maxRoofSlopeClearSpanIn:null,maxRoofSurfaceIntervalIn:null,maxRoofRequiredPanelCutLengthIn:null,
      maxRoofProjectedIntervalIn:null,maxRoofSlopeIntervalIn:null,targetComparisonSpanIn:null,
      columnCount:0,occupiedAreaIn2:0,openAreaIn2:null,openAreaRatio:null}
      :geometricSummary(candidateState,geometry,supportedFloor,context,evaluatedModel);
    const applicable=conflicts.length===0;
    unresolved.push('Foundation sizes, beam-end/column connections and exterior floor-seat bearing remain unresolved.');
    unresolved.push(planning.replacementScope.description);
    if(roof)unresolved.push('Roof areas over recess voids, balcony footprints and exterior overhangs retain missing-bearing or cantilever questions; roof edges and face transitions establish no bearing approval.');
    candidates.push({id:pattern.id,label:roof?({
      'central-wall':'Roof CLT bearing wall layout','central-beam':'Roof beam and column layout','beam-grid':'Roof beam and column grid',
    })[pattern.id]:context.recessGeometry.active?({
      'central-wall':'CLT bearing wall layout','central-beam':'Beam and column layout','beam-grid':'Beam and column grid',
    })[pattern.id]:pattern.label,state:candidateState,rank:0,geometry,quantities,replacementScope:planning.replacementScope,
      conflicts,unresolved:[...new Set(unresolved)],structural,applicable,
      status:applicable?'concept_alternative':'not_applicable',structuralApproval:false,
      search:{families:3,baseDomainCount:planning.domainCount,maxLinesPerBaseDomain:3,maxColumnsPerAssembly:6,
        generatedAssemblyCount:planning.assemblies.length-planning.replacementScope.preservedAssemblyIds.length,method:'bounded actual-domain comparison; not a global optimum'},
      assumptions:[...structural.assumptions,'The selected pattern follows actual occupied intervals and repeats down through the lower stories to the foundation datum.',
        'Up to three transverse lines per actual base domain and six columns per line are compared; this bounded search is not an optimization guarantee.',
        'Panel clear span is measured between bearing faces; actual catalog stock length and beam clear span are separate quantities.',
        'A beam establishes the modeled bearing line. Isolated columns never shorten panel bays.']});
  }
  if(candidates.every(c=>!c.applicable)) for(const candidate of candidates)
    candidate.unresolved.push('No compared alternative is applicable with the current envelope and keep-open constraints; inspect the retained conflicts or edit the layout.');
  return rankCandidates(candidates);
}
