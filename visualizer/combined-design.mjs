/** Finite whole-house comparison. All purchasing metrics follow the FINAL
 * dimension/support state through the canonical packing and closed solids. */
import {build,validate,cloneState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {generateDimensionProposals} from './efficiency.mjs';
import {validateEfficiencyIntent,defaultEfficiencyIntent} from './efficiency-intent.mjs';
import {recommendSupports} from './support-recommendations.mjs';
import {footprintAreaIn2,isCustomFootprint} from './footprint.mjs';

const MAX_DIMENSION_STATES=6,MAX_EVALUATIONS=24,EPS=1e-6;
const clone=value=>structuredClone(value);
const max=values=>values.length?Math.max(...values):null;
const numbers=values=>values.filter(value=>typeof value==='number'&&Number.isFinite(value));
const area=footprintAreaIn2;
const movement=(a,b)=>Math.abs(a.length-b.length)+Math.abs(a.width-b.width);
const minimumMet=(state,intent)=>intent.minFootprintAreaIn2===null||area(state)>=intent.minFootprintAreaIn2;
const desiredDifference=(state,intent)=>intent.desiredFootprintAreaIn2===null?0:Math.abs(area(state)-intent.desiredFootprintAreaIn2);
// recommendSupports plans geometry before this module runs the physical model.
// These two preliminary quantity notes cease to describe a completed evaluation.
// Match exact notes so source scope, bearing and engineering questions stay intact.
const preliminaryQuantityNotes=new Set([
  'Catalog stock fit and physical material volume have not been evaluated; inject the actual model evaluator to compare them.',
  'Stock fit was evaluated, but closed-solid material quantities were not provided.',
]);
const finalReviewNotes=notes=>notes.filter(note=>!preliminaryQuantityNotes.has(note));
function optionsChecked(options) {
  const allowed=['intent','maxCandidates','signal','onProgress','yieldControl','evaluateState'];
  if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(key=>!allowed.includes(key)))throw Error('Unsupported combined-design options');
  const supplied=Object.hasOwn(options,'intent')?options.intent:defaultEfficiencyIntent;
  const constraints=validateEfficiencyIntent(supplied),intent={...constraints,supportPreference:supplied.supportPreference??'balanced'};
  const maxCandidates=Object.hasOwn(options,'maxCandidates')?options.maxCandidates:3;
  if(!Number.isInteger(maxCandidates)||maxCandidates<1||maxCandidates>3)throw Error('maxCandidates: select one to three supported house concepts');
  for(const key of ['onProgress','yieldControl','evaluateState'])if(Object.hasOwn(options,key)&&typeof options[key]!=='function')throw Error(`${key}: provide a function`);
  if(Object.hasOwn(options,'signal')&&(!options.signal||typeof options.signal.aborted!=='boolean'))throw Error('signal: provide an AbortSignal');
  return {...options,intent,constraints,maxCandidates};
}
function abortIfNeeded(signal) {
  if(signal?.aborted){const error=Error('House layout comparison was cancelled');error.name='AbortError';throw error;}
}
function dimensionShortlist(state,generated,intent) {
  const selected=[{state:cloneState(state),basis:['exact current dimensions']}],seen=new Set([`${state.length}:${state.width}`]);
  const add=candidate=>{
    const id=`${candidate.state.length}:${candidate.state.width}`;
    if(!seen.has(id)&&selected.length<MAX_DIMENSION_STATES){seen.add(id);selected.push(candidate);}
  };
  const candidates=generated.candidates;
  // Retain area targets and both single-axis and coupled stock thresholds rather
  // than running the legacy 80-model dimension search before this comparison.
  const target=candidates.filter(c=>c.basis.some(b=>b.includes('minimum footprint')||b.includes('desired footprint')))
    .sort((a,b)=>desiredDifference(a.state,intent)-desiredDifference(b.state,intent)||movement(a.state,state)-movement(b.state,state));
  if(target.length)add(target[0]);
  for(const axis of ['length','width']) {
    const other=axis==='length'?'width':'length';
    const single=candidates.find(c=>c.state[other]===state[other]);if(single)add(single);
  }
  const coupled=candidates.find(c=>c.state.length!==state.length&&c.state.width!==state.width);if(coupled)add(coupled);
  for(const candidate of candidates)add(candidate);
  return selected;
}
function geometrySummary(model,state,sourceGeometry) {
  const supports=model.supports??{},bays=[...(supports.bays??[]),...(supports.roofBays??[])];
  const unique=bays.filter((bay,index)=>bays.findIndex(other=>other.id===bay.id)===index);
  const targets=[...Array.from({length:state.storyHeights.length-1},(_,index)=>index+2),'roof'];
  const targetSummaries=targets.map(supportedFloor=>{
    const selected=unique.filter(bay=>bay.supportedFloor===supportedFloor);
    const pieces=model.pieces.filter(piece=>supportedFloor==='roof'?piece.application==='roof':piece.application==='floor'&&piece.floorNumber===supportedFloor);
    return {supportedFloor,targetKind:supportedFloor==='roof'?'roof':'floor',bayCount:selected.length,
      maxPanelClearSpanIn:max(numbers(selected.map(bay=>bay.panelClearSpanIn??bay.clearPanelSpanIn))),
      maxPanelCutLengthIn:max(numbers(pieces.map(piece=>piece.cutLength))),
      maxProjectedIntervalIn:max(numbers(selected.map(bay=>bay.projectedIntervalIn))),
      maxSlopeIntervalIn:max(numbers(selected.map(bay=>bay.slopeIntervalIn))),
      missingBearingBayCount:selected.filter(bay=>bay.missingBearing).length,
      unsupportedStripCount:selected.filter(bay=>bay.unsupportedStrip).length,
      bearingStatus:'NOT_EVALUATED'};
  });
  const footprintArea=body=>{
    const polygon=body.footprintPolygon;
    if(!Array.isArray(polygon)||polygon.length<3)throw Error(`Missing physical support footprint for ${body.id}`);
    return Math.abs(polygon.reduce((sum,p,index)=>{const next=polygon[(index+1)%polygon.length];return sum+p[0]*next[1]-next[0]*p[1];},0))/2;
  };
  const wallAreaIn2=(supports.wallDomains??[]).reduce((sum,body)=>sum+footprintArea(body),0);
  const columnAreaIn2=(supports.members??[]).filter(member=>member.application==='column').reduce((sum,body)=>sum+footprintArea(body),0);
  return {...(sourceGeometry??supports),...supports,supportedFloor:'roof',targetKind:'roof',targetSummaries,
    totalOccupiedAreaIn2:wallAreaIn2+columnAreaIn2,totalWallAreaIn2:wallAreaIn2,totalColumnAreaIn2:columnAreaIn2,
    totalColumnCount:state.supportLayout.assemblies.reduce((sum,a)=>sum+(a.columns?.length??0),0),
    totalAssemblyCount:state.supportLayout.assemblies.length,
    footprintBasis:'Sum of physical wall and post footprints across all stories; beams are overhead and headroom is checked separately',
    manualTargetBayIn:state.supportLayout.manualTargetBayIn,manualTargetBasis:'chosen_assumption',
    structuralApproval:false,structuralStatus:'NOT_EVALUATED'};
}
function candidateMetrics(evaluated,state,intent,baseline,concept) {
  const {model,solids,materials}=evaluated,completeStockFit=model.bad.length===0;
  const geometry=geometrySummary(model,state,concept?.geometry),quantities={...clone(materials),evaluated:true,volumesEvaluated:true,
    completeStockFit,stockCount:completeStockFit?model.stocks.length:null,partialStockCount:model.stocks.length,unassignedCount:model.bad.length};
  const conflicts=clone(model.supports?.conflicts??concept?.conflicts??[]);
  const isExisting=!concept,bearingWallCount=state.supportLayout.assemblies.filter(a=>a.kind==='bearing_wall').length;
  const structural={status:'NOT_EVALUATED',reasons:[...new Set(finalReviewNotes([...(concept?.structural?.reasons??[]),...(model.supports?.review??[]),
    'Loads, panel and member adequacy, bearing, connections, transfers and foundations require engineering review.']))]};
  const unresolved=[...new Set(finalReviewNotes([...(concept?.unresolved??[]),...structural.reasons,...(materials.warnings??[])]))];
  const footprintAreaIn2=area(state),min=intent.minFootprintAreaIn2;
  const metric={id:isExisting?'existing':concept.id,label:isExisting?'Keep current support arrangement':concept.id==='central-wall'?'House with CLT support walls':
    concept.id==='central-beam'?'House with beams and posts':'House with a beam and post grid',state:cloneState(state),model,solids,materials,
    geometry,quantities,conflicts,structural,unresolved,
    supportedFloor:'roof',planTarget:'roof',supportMode:isExisting?'existing':concept.id,noNewSupports:isExisting,
    replacementScope:concept?clone(concept.replacementScope):{targetKind:'existing',supportedFloor:'roof',replacedAssemblyIds:[],
      preservedAssemblyIds:state.supportLayout.assemblies.map(a=>a.id),description:'The current support assemblies and every support condition remain unchanged.'},
    assumptions:clone(concept?.assumptions??[]),length:state.length,width:state.width,
    footprintAreaIn2,footprintAreaFt2:footprintAreaIn2/144,minFootprintAreaIn2:min,minAreaSlackIn2:min===null?null:footprintAreaIn2-min,
    footprintAreaBasis:isCustomFootprint(state)?'composed_gross_enclosure_before_wall_inset':'legacy_length_times_width',
    footprintAreaDescription:isCustomFootprint(state)?'Actual outline area after existing setbacks, before wall inset':'Exact rectangular study footprint',
    meetsMinimumArea:minimumMet(state,intent),desiredFootprintAreaIn2:intent.desiredFootprintAreaIn2,
    desiredAreaDifferenceIn2:intent.desiredFootprintAreaIn2===null?null:desiredDifference(state,intent),
    fixedLength:intent.fixedLength,fixedWidth:intent.fixedWidth,maxDimensionChangeIn:intent.maxDimensionChangeIn,
    footprintTransform:isCustomFootprint(state)?{method:'independent_orthogonal_axis_scaling',
      description:'The stepped outline follows the permitted global-axis changes; vertex order and wall IDs are preserved.'}:null,
    completeStockFit,unassignedCount:model.bad.length,stockCount:quantities.stockCount,
    purchasedCltVolumeIn3:materials.purchasedCltVolumeIn3,purchasedAreaFt2:model.totals.purchasedFt2,
    volumeUtilization:materials.volumeUtilization,wasteVolumeIn3:materials.assignedScrapVolumeIn3,
    potentialOffcutVolumeIn3:materials.potentialOffcutVolumeIn3,installedCltVolumeIn3:materials.demandedCltVolumeIn3,
    glulamVolumeIn3:materials.glulamVolumeIn3,genericTimberVolumeIn3:materials.genericTimberVolumeIn3,
    bearingWallCltVolumeIn3:materials.bearingWallCltVolumeIn3,supportMemberVolumeIn3:materials.supportMemberVolumeIn3,
    bearingWallCount,beamCount:(model.supports?.members??[]).filter(member=>member.application==='beam').length,
    columnCount:geometry.totalColumnCount,occupiedAreaIn2:geometry.totalOccupiedAreaIn2,rank:0,recommended:false,
    applicable:completeStockFit&&minimumMet(state,intent)&&conflicts.length===0&&(isExisting||concept.applicable),
    structuralApproval:false,requiresApply:true,improvementReasons:[]};
  if(baseline) {
    metric.deltaLengthIn=state.length-baseline.length;metric.deltaWidthIn=state.width-baseline.width;
    metric.footprintDeltaIn2=footprintAreaIn2-baseline.footprintAreaIn2;metric.footprintDeltaFt2=metric.footprintDeltaIn2/144;
    metric.areaChangePct=100*(footprintAreaIn2/baseline.footprintAreaIn2-1);
    const comparable=baseline.completeStockFit&&completeStockFit;
    metric.purchaseSavingsVolumeIn3=comparable?baseline.purchasedCltVolumeIn3-materials.purchasedCltVolumeIn3:null;
    metric.purchaseSavingsAreaFt2=comparable?baseline.purchasedAreaFt2-metric.purchasedAreaFt2:null;
    metric.stockCountDelta=comparable?metric.stockCount-baseline.stockCount:null;
    metric.stockCountSaved=comparable?-metric.stockCountDelta:null;
    metric.volumeUtilizationDelta=comparable&&baseline.volumeUtilization!==null&&metric.volumeUtilization!==null?metric.volumeUtilization-baseline.volumeUtilization:null;
    metric.addedGlulamVolumeIn3=materials.glulamVolumeIn3-baseline.glulamVolumeIn3;
    metric.addedGenericTimberVolumeIn3=materials.genericTimberVolumeIn3-baseline.genericTimberVolumeIn3;
    metric.addedBearingWallCltVolumeIn3=materials.bearingWallCltVolumeIn3-baseline.bearingWallCltVolumeIn3;
    metric.addedSupportMemberVolumeIn3=materials.supportMemberVolumeIn3-baseline.supportMemberVolumeIn3;
    metric.addedOccupiedAreaIn2=metric.occupiedAreaIn2-baseline.occupiedAreaIn2;
    metric.addedOccupiedAreaFt2=metric.addedOccupiedAreaIn2/144;
    metric.addedColumnCount=metric.columnCount-baseline.columnCount;
    metric.addedBeamCount=metric.beamCount-baseline.beamCount;
    metric.addedBearingWallCount=metric.bearingWallCount-baseline.bearingWallCount;
    metric.improvementReasons=[!comparable?'Complete purchase savings are unavailable because one design has unassigned CLT demand.':
      metric.purchaseSavingsVolumeIn3>EPS?`Final supported CLT purchasing decreases by ${(metric.purchaseSavingsVolumeIn3/1728).toFixed(2)} ft³.`:
      metric.purchaseSavingsVolumeIn3< -EPS?`Final supported CLT purchasing increases by ${(-metric.purchaseSavingsVolumeIn3/1728).toFixed(2)} ft³.`:'Final CLT purchasing is unchanged.',
      ...(isExisting?['The current support arrangement is retained.']:[`Adds or replaces support assemblies across ${state.storyHeights.length} occupied ${state.storyHeights.length===1?'story':'stories'} and the roof.`,
        'Added walls, beams and posts have separate material and room impacts; prices and adequacy are unknown.']),
      'Best found within your limits from a finite comparison; this is not a global optimum.'];
  }
  return metric;
}
function rank(a,b,intent,original) {
  return Number(b.applicable)-Number(a.applicable)||(a.purchasedCltVolumeIn3??Infinity)-(b.purchasedCltVolumeIn3??Infinity)||
    (a.stockCount??Infinity)-(b.stockCount??Infinity)||desiredDifference(a.state,intent)-desiredDifference(b.state,intent)||
    (intent.supportPreference==='open_rooms'?a.occupiedAreaIn2-b.occupiedAreaIn2:0)||
    (a.geometry.targetExcessIn??Infinity)-(b.geometry.targetExcessIn??Infinity)||
    a.supportMemberVolumeIn3-b.supportMemberVolumeIn3||a.occupiedAreaIn2-b.occupiedAreaIn2||movement(a.state,original)-movement(b.state,original)||
    a.length-b.length||a.width-b.width||a.id.localeCompare(b.id,'en');
}
function* compareSteps(state,catalog,rules,options) {
  validate(state);const o=optionsChecked(options),original=cloneState(state),cache=new Map();
  const search={method:'Finite dimension thresholds crossed once with existing supports and three roof-to-foundation concepts; best found within your limits',
    maxDimensionStates:MAX_DIMENSION_STATES,maxEvaluations:MAX_EVALUATIONS,evaluated:0,dimensionStates:0,generated:0,
    rejectedInvalid:0,rejectedConflicts:0,rejectedStockFit:0,structuralApproval:false,globalOptimum:false};
  const evaluate=candidateState=>{
    abortIfNeeded(o.signal);const key=JSON.stringify(candidateState);if(cache.has(key))return cache.get(key);
    if(search.evaluated>=MAX_EVALUATIONS)throw Error('Combined model evaluation budget exceeded');
    search.evaluated++;
    const result=o.evaluateState?o.evaluateState(cloneState(candidateState)):{model:build(cloneState(candidateState),catalog,rules)};
    if(result?.then){Promise.resolve(result).catch(()=>{});throw Error('Combined evaluateState must be synchronous');}
    const model=result?.model??result;
    if(!model||!Array.isArray(model.bad)||!Array.isArray(model.stocks)||JSON.stringify(model.state)!==JSON.stringify(candidateState))
      throw Error('Combined evaluateState must return the actual candidate model or {model,solids}');
    const solids=result?.solids??buildSolids(model),materials=materialQuantities(model,solids),evaluated={model,solids,materials};
    abortIfNeeded(o.signal);cache.set(key,evaluated);return evaluated;
  };
  const baselineEvaluation=evaluate(original),baseline=candidateMetrics(baselineEvaluation,original,o.intent,null,null);
  baseline.requiresApply=false;baseline.label='Current exact house';baseline.id='baseline';
  yield {completed:search.evaluated,total:MAX_EVALUATIONS,phase:'baseline'};
  // The joint study may replace all supports. Construct its shape thresholds
  // with those replaceable members cleared before the editor's placement check.
  // Reuse the original packing model; this introduces no physical prepass.
  const proposalInput=cloneState(original);proposalInput.supportLayout.assemblies=[];
  const generated=generateDimensionProposals(proposalInput,catalog,rules,{intent:o.intent},baselineEvaluation.model);
  const dimensions=dimensionShortlist(original,generated,o.intent);search.dimensionStates=dimensions.length;search.generated=dimensions.length*4;
  const existing=[],supported=[],blocked=[];
  for(let index=0;index<dimensions.length;index++) {
    abortIfNeeded(o.signal);const dimension=dimensions[index];
    if(!minimumMet(dimension.state,o.intent))continue;
    const currentArrangementState=cloneState(dimension.state);
    currentArrangementState.supportLayout.assemblies=clone(original.supportLayout.assemblies);
    try {
      const metric=candidateMetrics(evaluate(currentArrangementState),currentArrangementState,o.intent,baseline,null);
      metric.id=`existing-d${index}`;metric.geometryBasis=[...dimension.basis];
      if(metric.applicable)existing.push(metric);else blocked.push(metric);
    }catch(error){
      if(error.name==='AbortError')throw error;search.rejectedInvalid++;
      blocked.push({id:`existing-d${index}`,label:'Keep current support arrangement',state:cloneState(currentArrangementState),
        noNewSupports:true,supportMode:'existing',applicable:false,status:'not_applicable',
        conflicts:[{type:'not_applicable',message:error.message}],unresolved:[error.message],
        quantities:{evaluated:false,volumesEvaluated:false},geometryBasis:[...dimension.basis],
        structural:{status:'NOT_EVALUATED',reasons:['The unchanged support arrangement does not fit this dimension proposal.']},structuralApproval:false});
    }
    yield {completed:search.evaluated,total:search.generated,phase:'existing',dimensionIndex:index};
    let concepts;
    // Whole-house support proposals explicitly replace every existing assembly.
    // Validate the new footprint with retained conditions, not with members that
    // belong to the old envelope and will be replaced by this proposal.
    const replacementInput=cloneState(dimension.state);
    replacementInput.supportLayout.assemblies=[];
    try{concepts=recommendSupports(replacementInput,{supportedFloor:'roof'});}catch(error){search.rejectedInvalid++;continue;}
    for(const concept of concepts) {
      abortIfNeeded(o.signal);
      concept.replacementScope={...concept.replacementScope,
        replacedAssemblyIds:original.supportLayout.assemblies.map(assembly=>assembly.id)};
      if(!concept.applicable){search.rejectedConflicts++;blocked.push({...concept,id:`${concept.id}-d${index}`,dimensionBasis:[...dimension.basis]});continue;}
      try {
        const metric=candidateMetrics(evaluate(concept.state),concept.state,o.intent,baseline,concept);
        metric.id=`${concept.id}-d${index}`;metric.patternId=concept.id;metric.geometryBasis=[...dimension.basis];
        if(metric.applicable)supported.push(metric);else{search.rejectedStockFit++;blocked.push(metric);}
      }catch(error){if(error.name==='AbortError')throw error;search.rejectedInvalid++;blocked.push({...concept,id:`${concept.id}-d${index}`,
        applicable:false,conflicts:[...concept.conflicts,{type:'not_applicable',message:error.message}]});}
      yield {completed:search.evaluated,total:search.generated,phase:'supported',dimensionIndex:index,pattern:concept.id};
    }
  }
  supported.sort((a,b)=>rank(a,b,o.intent,original));existing.sort((a,b)=>rank(a,b,o.intent,original));
  // One best final state from each finite support family keeps the alternatives
  // spatially useful instead of filling every card with nearly identical walls.
  const candidates=[];
  for(const candidate of supported)if(!candidates.some(other=>other.patternId===candidate.patternId)&&candidates.length<o.maxCandidates)candidates.push(candidate);
  candidates.forEach((candidate,index)=>{candidate.rank=index+1;candidate.recommended=index===0;
    candidate.rankBasis={method:'Actual final CLT stock purchases among supported concepts, then desired area and user room priority',
      structuralBasis:'NOT_EVALUATED',supportPreference:o.intent.supportPreference};});
  const exactDimensions=candidateMetrics(baselineEvaluation,original,o.intent,baseline,null);
  exactDimensions.id='exact-existing';exactDimensions.label='Keep my exact house';exactDimensions.requiresApply=false;
  const existingAlternative=existing[0]??exactDimensions;
  existingAlternative.recommended=false;existingAlternative.rank=0;
  existingAlternative.requiresApply=JSON.stringify(existingAlternative.state)!==JSON.stringify(original);
  const status=candidates.length?'concepts_found':!baseline.meetsMinimumArea?'constraints_unmet':'no_applicable_support_concept';
  const reason=candidates.length?'Best found within your limits using final panel packing and closed material quantities. Support concepts still require engineering review.':
    !baseline.meetsMinimumArea?'No compared complete house meets the accepted minimum area within your fixed dimensions and flexibility.':
    'No compared support concept fits the occupied geometry, keep-open conditions and catalog stock. Keeping the existing house is available where its current constraints are met.';
  abortIfNeeded(o.signal);
  return {status,reason,baseline,candidates,existingAlternative,exactDimensions,blockedCandidates:blocked,
    snapshot:{state:cloneState(original),intent:clone(o.intent)},intentSnapshot:clone(o.intent),constraints:clone(o.constraints),
    search:{...search,supportedFeasible:supported.length,existingFeasible:existing.length,
      manualTargetBayIn:original.supportLayout.manualTargetBayIn,manualTargetBasis:'chosen_assumption',
      recommendationBasis:'Ranked among supported concepts; the current arrangement is a separate alternative. No prices or adequacy ranking.'},structuralApproval:false};
}

export function compareCombinedDesignSync(state,catalog,rules,options={}) {
  const steps=compareSteps(state,catalog,rules,options);let step;
  do{step=steps.next();if(!step.done)options.onProgress?.(step.value);}while(!step.done);
  return step.value;
}

/** Yields after each physical evaluation. Cancelling discards the entire study;
 * neither partial results nor the input design are ever applied. */
export async function compareCombinedDesign(state,catalog,rules,options={}) {
  const o=optionsChecked(options);
  // Pass only public options to the common strictly checked engine.
  const publicOptions={...options};
  const actualSteps=compareSteps(state,catalog,rules,publicOptions);
  for(;;) {
    abortIfNeeded(o.signal);const step=actualSteps.next();abortIfNeeded(o.signal);
    if(step.done)return step.value;
    o.onProgress?.(step.value);
    await (o.yieldControl?o.yieldControl(step.value):new Promise(resolve=>setTimeout(resolve,0)));
    abortIfNeeded(o.signal);
  }
}
