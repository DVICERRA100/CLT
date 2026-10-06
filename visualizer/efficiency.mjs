import {build, validate, cloneState, PANEL_LENGTH_TOLERANCE_IN} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {validateEfficiencyIntent,defaultEfficiencyIntent} from './efficiency-intent.mjs';
import {footprintAreaIn2,resizeFootprint,isCustomFootprint} from './footprint.mjs';

const EPS=1e-6;
const DEFAULT_OPTIONS={maxDeltaIn:24,maxAreaChangePct:10,maxCandidates:3};
const MAX_EVALUATIONS=80;
const copyState=cloneState;
const key=(l,w)=>`${l.toFixed(6)}:${w.toFixed(6)}`;
const stockVolume=m=>m.stocks.reduce((n,s)=>n+s.width*s.length*s.thickness,0);
const movement=(s,b)=>Math.abs(s.length-b.length)+Math.abs(s.width-b.width);
const areaChange=(s,b)=>100*(footprintAreaIn2(s)/footprintAreaIn2(b)-1);
function optionsChecked(options){
  const allowed=[...Object.keys(DEFAULT_OPTIONS),'intent','constraints','constraint'];
  if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!allowed.includes(k)))throw Error('Unsupported efficiency search options');
  const aliases=['intent','constraints','constraint'].filter(key=>Object.hasOwn(options,key));
  if(aliases.length>1)throw Error('Provide footprint intent through exactly one intent/constraints option');
  const supplied=aliases.length?options[aliases[0]]:null;
  const constraints=aliases.length?validateEfficiencyIntent(supplied):{...defaultEfficiencyIntent,maxDimensionChangeIn:Object.hasOwn(options,'maxDeltaIn')?options.maxDeltaIn:DEFAULT_OPTIONS.maxDeltaIn};
  if(aliases.length&&Object.hasOwn(options,'maxDeltaIn')&&options.maxDeltaIn!==constraints.maxDimensionChangeIn)
    throw Error('maxDeltaIn conflicts with maxDimensionChangeIn in the accepted footprint intent');
  const o={maxDeltaIn:aliases.length?constraints.maxDimensionChangeIn:Object.hasOwn(options,'maxDeltaIn')?options.maxDeltaIn:DEFAULT_OPTIONS.maxDeltaIn,
    maxAreaChangePct:Object.hasOwn(options,'maxAreaChangePct')?options.maxAreaChangePct:aliases.length?null:DEFAULT_OPTIONS.maxAreaChangePct,
    maxCandidates:Object.hasOwn(options,'maxCandidates')?options.maxCandidates:DEFAULT_OPTIONS.maxCandidates,constraints,intentEnabled:Boolean(aliases.length),
    intentSnapshot:{...constraints,...(supplied&&Object.hasOwn(supplied,'supportPreference')?{supportPreference:supplied.supportPreference}:{})}};
  if(Object.hasOwn(options,'maxAreaChangePct')&&options.maxAreaChangePct===null)throw Error('maxAreaChangePct: provide a finite number from 0 to 100');
  for(const [k,max] of [['maxDeltaIn',1200],['maxAreaChangePct',100]])if((k!=='maxAreaChangePct'||o[k]!==null)&&
    (typeof o[k]!=='number'||!Number.isFinite(o[k])||o[k]<0||o[k]>max))throw Error(`${k}: provide a finite number from 0 to ${max}`);
  if(!Number.isInteger(o.maxCandidates)||o.maxCandidates<1||o.maxCandidates>10)throw Error('maxCandidates: use an integer from 1 to 10');
  return o;
}
const desiredDifference=(state,o)=>o.constraints.desiredFootprintAreaIn2===null?0:
  Math.abs(footprintAreaIn2(state)-o.constraints.desiredFootprintAreaIn2);
const minimumMet=(state,o)=>o.constraints.minFootprintAreaIn2===null||footprintAreaIn2(state)>=o.constraints.minFootprintAreaIn2;
function withIntent(metric,base,o) {
  const area=footprintAreaIn2(metric.state),baseArea=footprintAreaIn2(base),minimum=o.constraints.minFootprintAreaIn2,desired=o.constraints.desiredFootprintAreaIn2;
  return Object.assign(metric,{footprintAreaIn2:area,footprintAreaFt2:area/144,
    footprintAreaBasis:isCustomFootprint(metric.state)?'composed_gross_enclosure_before_wall_inset':'legacy_length_times_width',
    footprintAreaDescription:isCustomFootprint(metric.state)?'Actual outline area after existing setbacks, before wall inset':'Exact rectangular study footprint',
    footprintDeltaIn2:area-baseArea,footprintDeltaFt2:(area-baseArea)/144,
    minFootprintAreaIn2:minimum,minAreaSlackIn2:minimum===null?null:area-minimum,
    meetsMinimumArea:minimum===null||area>=minimum,desiredFootprintAreaIn2:desired,
    desiredAreaDifferenceIn2:desired===null?null:Math.abs(area-desired),
    fixedLength:o.constraints.fixedLength,fixedWidth:o.constraints.fixedWidth,maxDimensionChangeIn:o.maxDeltaIn});
}
function summarize(m,q,base){
  const complete=m.bad.length===0;
  return {state:copyState(m.state),length:m.state.length,width:m.state.width,
    deltaLengthIn:m.state.length-base.length,deltaWidthIn:m.state.width-base.width,areaChangePct:areaChange(m.state,base),
    purchasedAreaFt2:m.totals.purchasedFt2,purchasedCltVolumeIn3:q.purchasedCltVolumeIn3,stockCount:complete?m.stocks.length:null,
    volumeUtilization:q.volumeUtilization,wasteVolumeIn3:q.assignedScrapVolumeIn3,potentialOffcutVolumeIn3:q.potentialOffcutVolumeIn3,
    installedCltVolumeIn3:q.demandedCltVolumeIn3,completeStockFit:complete,unassignedCount:m.bad.length,
    partialPurchasedAreaFt2:m.totals.partialPurchasedFt2,partialPurchasedCltVolumeIn3:q.partialPurchasedCltVolumeIn3,partialStockCount:m.stocks.length,
    improvementReasons:[],structuralApproval:false};
}
function physical(m,base){return summarize(m,materialQuantities(m,buildSolids(m)),base);}
function signedAreaCompare(a,b){return Math.abs(areaChange(a,b));}
function stockRank(a,b,base,options){
  return stockVolume(a.model)-stockVolume(b.model)||a.model.stocks.length-b.model.stocks.length||
    desiredDifference(a.state,options)-desiredDifference(b.state,options)||
    movement(a.state,base)-movement(b.state,base)||signedAreaCompare(a.state,base)-signedAreaCompare(b.state,base)||a.state.length-b.state.length||a.state.width-b.state.width;
}
function finalRank(a,b,base,options){
  return a.purchasedCltVolumeIn3-b.purchasedCltVolumeIn3||a.stockCount-b.stockCount||
    desiredDifference(a.state,options)-desiredDifference(b.state,options)||
    movement(a.state,base)-movement(b.state,base)||Math.abs(a.areaChangePct)-Math.abs(b.areaChangePct)||
    a.wasteVolumeIn3-b.wasteVolumeIn3||a.length-b.length||a.width-b.width;
}
function candidateGeometry(state,baseline,catalog,rules,options){
  const selected=rules.records.find(r=>r.id===state.joint);
  const nominalOverlap=state.joint==='half_lap'?selected.nominal_overlap_in:0;
  // Read the model's assembled coverage rule; its source-backed clearance geometry
  // owns this interpretation. The fallback also supports pre-clearance v2 models.
  const overlap=Number.isFinite(baseline.joint.effectiveOverlapIn)?baseline.joint.effectiveOverlapIn:
    state.joint==='recessed_spline'&&Number.isFinite(state.splinePanelGap)?-state.splinePanelGap:nominalOverlap;
  const panelGap=state.joint==='recessed_spline'?Math.max(0,-overlap):0;
  const coverageNote=state.joint==='half_lap'?`${nominalOverlap} in lap overlap; ${overlap} in effective coverage reduction`:
    state.joint==='recessed_spline'?`${panelGap} in conceptual assembled panel gap`:'conceptual zero-gap butt coverage';
  const ridgeAxis=state.ridge,acrossAxis=ridgeAxis==='length'?'width':'length';
  const t=baseline.t,rt=baseline.rt,k=state.pitch/12,cos=baseline.cos;
  const widths=layup=>[...new Set(catalog.filter(c=>c.layup===layup).map(c=>c.width_in))].sort((a,b)=>a-b);
  // Usable panel lengths keep Sterling's length tolerance in reserve, as stock packing does.
  const lengths=layup=>[...new Set(catalog.filter(c=>c.layup===layup).map(c=>c.length_in-PANEL_LENGTH_TOLERANCE_IN))].sort((a,b)=>a-b);
  const descriptors=[{axis:ridgeAxis,offset:0,layup:state.wallPly,basis:'side-wall raw panel coverage'},
    {axis:acrossAxis,offset:-2*t,layup:state.wallPly,basis:'end-wall inset raw panel coverage'},
    {axis:ridgeAxis,offset:2*state.rakeOverhang,layup:state.roofPly,basis:'roof width including rake overhang'}];
  if(state.roof==='hip')descriptors.push({axis:acrossAxis,offset:2*state.eaveOverhang,layup:state.roofPly,basis:'hip-face projected width including eave overhang'});
  if(state.storyHeights.length>1)descriptors.push({axis:state.floorAxis==='length'?'width':'length',offset:-2*t,layup:state.floorPly,basis:'interstory-floor inset width'});
  const axes={length:new Map(),width:new Map()},proposals=new Map();
  const fixed=axis=>options.constraints[axis==='length'?'fixedLength':'fixedWidth'];
  const withinAxis=(axis,value)=>fixed(axis)||options.maxDeltaIn===0?value===state[axis]:Math.abs(value-state[axis])<=options.maxDeltaIn+1e-9;
  function areaAxisTarget(axis,targetArea) {
    if(fixed(axis))return footprintAreaIn2(state)>=targetArea?state[axis]:null;
    if(!isCustomFootprint(state))return Math.ceil(targetArea/footprintAreaIn2(state)*state[axis]*1e6)/1e6;
    // Fixed legacy recess cuts do not scale with the requested outline. Sample
    // exact composed geometric area, then bracket a crossing without assuming
    // proportional area or any structural monotonicity. The upper endpoint is
    // retained only after its exact area meets the requested target.
    const lo=Math.max(48,state[axis]-options.maxDeltaIn),hi=Math.min(1200,state[axis]+options.maxDeltaIn);
    const measure=value=>{
      try{return footprintAreaIn2(resizeFootprint(copyState(state),{length:axis==='length'?value:state.length,width:axis==='width'?value:state.width}));}
      catch{return null;}
    };
    let previous=null;
    for(let sample=0;sample<=32;sample++) {
      const value=lo+(hi-lo)*sample/32,area=measure(value);
      if(area===null)continue;
      if(area>=targetArea) {
        let upper=value,lower=previous?.value??value;
        if(previous&&previous.area<targetArea)for(let iteration=0;iteration<40;iteration++) {
          const middle=(lower+upper)/2,measured=measure(middle);
          if(measured!==null&&measured>=targetArea)upper=middle;else lower=middle;
        }
        const rounded=Math.ceil(upper*1e6)/1e6;
        const roundedArea=measure(rounded);
        return rounded<=hi+1e-9&&roundedArea!==null&&roundedArea>=targetArea?rounded:value;
      }
      previous={value,area};
    }
    return null;
  }
  function axisTarget(axis,value,basis){
    if(!Number.isFinite(value)||value<48-EPS||value>1200+EPS||!withinAxis(axis,value))return;
    value=value===state[axis]?value:Math.round(value*1e6)/1e6;
    const id=value.toFixed(6),old=axes[axis].get(id);if(old){if(!old.basis.includes(basis))old.basis.push(basis);}else axes[axis].set(id,{value,basis:[basis]});
  }
  function proposal(length,width,basis){
    if(!Number.isFinite(length)||!Number.isFinite(width))return;
    if(!withinAxis('length',length)||!withinAxis('width',width))return;
    length=length===state.length?length:Math.round(length*1e6)/1e6;
    width=width===state.width?width:Math.round(width*1e6)/1e6;
    let candidateState;try{candidateState=resizeFootprint(copyState(state),{length,width});}catch{return;}
    if(!withinAxis('length',length)||!withinAxis('width',width)||!minimumMet(candidateState,options)||
      (options.maxAreaChangePct!==null&&Math.abs(areaChange(candidateState,state))>options.maxAreaChangePct+1e-9))return;
    if(Math.abs(length-state.length)<EPS&&Math.abs(width-state.width)<EPS)return;
    const id=key(length,width),old=proposals.get(id);
    const shapeBasis=isCustomFootprint(state)?['Custom outline scaled independently along permitted global axes; vertex order, steps and wall IDs are preserved']:[];
    if(old){for(const b of [...basis,...shapeBasis])if(!old.basis.includes(b))old.basis.push(b);}else proposals.set(id,{state:candidateState,basis:[...basis,...shapeBasis]});
  }
  for(const axis of ['length','width'])axisTarget(axis,state[axis],'current dimension');
  if(options.intentEnabled&&options.maxDeltaIn>0) {
    for(const axis of ['length','width']) {
      for(const delta of [-options.maxDeltaIn,options.maxDeltaIn])axisTarget(axis,state[axis]+delta,'accepted per-axis flexibility limit');
      for(const [area,label] of [[options.constraints.minFootprintAreaIn2,'accepted minimum footprint'],[options.constraints.desiredFootprintAreaIn2,'desired footprint target']])
        if(area!==null)axisTarget(axis,areaAxisTarget(axis,area),`${label} at the unchanged other dimension using exact composed area`);
    }
    const desired=options.constraints.desiredFootprintAreaIn2;
    if(desired!==null) {
      const scale=Math.sqrt(desired/footprintAreaIn2(state));
      proposal(state.length*scale,state.width*scale,['desired footprint at the current aspect ratio']);
    }
  }
  for(const d of descriptors)for(const W of widths(d.layup)){
    const effective=W-overlap;if(effective<=0)continue;
    const current=state[d.axis]+d.offset;
    const n=Math.max(1,Math.ceil((current-overlap-EPS)/effective));
    for(let count=Math.max(1,n-1);count<=n+1;count++){
      axisTarget(d.axis,count*effective+overlap-d.offset,`${d.basis}: ${count} sourced blanks, ${coverageNote}`);
      // Fit a residual panel into an existing same-layup guillotine strip.
      for(const st of baseline.stocks.filter(s=>s.layup===d.layup))for(const f of st.free){
        if(f.w>EPS&&f.w<W-EPS)axisTarget(d.axis,(count-1)*effective+f.w-d.offset,`${d.basis}: existing same-layup offcut width ${f.w.toFixed(3)} in`);
      }
    }
  }
  // Same-layup raw residual blanks can share stock width without rotating grain.
  // This coupled threshold is more useful than rounding the exterior footprint to 92 in.
  for(let i=0;i<descriptors.length;i++)for(let j=i+1;j<descriptors.length;j++){
    const a=descriptors[i],b=descriptors[j];if(a.axis===b.axis||a.layup!==b.layup)continue;
    for(const W of widths(a.layup)){
      const effective=W-overlap;if(effective<=0)continue;
      const na=Math.max(1,Math.ceil((state[a.axis]+a.offset-overlap-EPS)/effective));
      const nb=Math.max(1,Math.ceil((state[b.axis]+b.offset-overlap-EPS)/effective));
      const target=W+(na+nb-2)*effective-state.kerf-a.offset-b.offset;
      const change=target-state.length-state.width;
      for(const share of [0,.25,.5,.75,1]){
        const length=state.length+change*share,width=state.width+change*(1-share);
        proposal(length,width,[`Same ${a.layup} residual blanks share ${W} in stock width with ${state.kerf} in kerf; grain remains fixed`]);
      }
    }
  }
  // Stock lengths limit the strong direction; roof shear adds its true bevel allowance.
  for(const L of lengths(state.roofPly)){
    const run=(L-rt*k)*cos;
    if(state.roof==='gable')axisTarget(acrossAxis,2*(run-state.eaveOverhang),'roof down-slope blank fits a sourced stock length including bevel');
    else if(state.roof==='shed')axisTarget(acrossAxis,run-2*state.eaveOverhang,'shed full-slope blank fits a sourced stock length including bevel');
    else if(state.roof==='flat')axisTarget(acrossAxis,L-2*state.eaveOverhang,'flat roof strong-axis blank fits a sourced stock length');
    else for(const axis of ['length','width'])axisTarget(axis,2*(run-Math.max(state.eaveOverhang,state.rakeOverhang)),'hip maximum slope/compound blank approaches sourced stock length');
  }
  if(state.storyHeights.length>1)for(const L of lengths(state.floorPly))axisTarget(state.floorAxis,L+2*t,'interstory-floor clear strong-axis span fits sourced stock length; no cross-span splice');
  // Gable infill can share a wall-stock length remainder; pitch and kerf both matter.
  if(k>0&&(state.roof==='gable'||state.roof==='shed'))for(const L of lengths(state.wallPly))for(const p of baseline.pieces.filter(p=>p.application==='wall')){
    const remaining=L-p.cutLength-state.kerf;
    if(remaining>0)axisTarget(acrossAxis,(state.roof==='gable'?2:1)*remaining/k,'roof infill height fits wall-stock length remainder with kerf');
  }
  // Nearest individual thresholds and their paired combinations stay strictly inside both user bounds.
  const values={};
  for(const axis of ['length','width'])values[axis]=[...axes[axis].values()].sort((a,b)=>Math.abs(a.value-state[axis])-Math.abs(b.value-state[axis])||a.value-b.value).slice(0,9);
  for(const l of values.length)for(const w of values.width)proposal(l.value,w.value,[...l.basis,...w.basis].filter(x=>x!=='current dimension'));
  const candidates=[...proposals.values()].sort((a,b)=>{
    const coupledA=a.basis.some(s=>s.startsWith('Same ')),coupledB=b.basis.some(s=>s.startsWith('Same '));
    return Number(coupledB)-Number(coupledA)||movement(a.state,state)-movement(b.state,state)||Math.abs(areaChange(a.state,state))-Math.abs(areaChange(b.state,state))||a.state.length-b.state.length||a.state.width-b.state.width;
  });
  return {candidates,basis:[...new Set(candidates.flatMap(c=>c.basis))],overlap,nominalOverlap,panelGap};
}
function proxyScrap(m){
  const potential=m.stocks.reduce((n,s)=>n+s.free.filter(f=>f.w>=12&&f.l>=12).reduce((v,f)=>v+f.w*f.l*s.thickness,0),0);
  const coverage=m.pieces.reduce((n,p)=>n+p.area*p.thickness,0);
  return stockVolume(m)-potential-coverage;
}

/** Raw bounded dimension thresholds for the combined study. No candidate model,
 * solid, packing result or savings is evaluated here. Reuse the caller's exact
 * baseline model to keep the combined physical-evaluation budget explicit.
 */
export function generateDimensionProposals(state,catalog,jointRules,options={},baselineModel){
  validate(state);const o=optionsChecked(options),original=copyState(state);
  const model=baselineModel??build(original,catalog,jointRules);
  const generated=candidateGeometry(original,model,catalog,jointRules,o);
  return {...generated,constraints:{...o.constraints},intentSnapshot:{...o.intentSnapshot},
    maxDeltaIn:o.maxDeltaIn,maxAreaChangePct:o.maxAreaChangePct};
}

/** Bounded best-found comparison. Returns choices; never applies a state change. */
export function suggestEfficientDimensions(state,catalog,jointRules,options={}){
  validate(state);const o=optionsChecked(options),original=copyState(state);
  const baselineModel=build(original,catalog,jointRules),baseline=withIntent(physical(baselineModel,original),original,o);
  const generated=candidateGeometry(original,baselineModel,catalog,jointRules,o);
  const search={...o,method:'bounded geometry-derived thresholds plus paired guillotine remainders; best found, not a global optimum',
    coverageConvention:original.joint==='half_lap'
      ? `Raw sourced widths less ${generated.overlap} in effective coverage per half-lap seam (${generated.nominalOverlap} in nominal overlap; clearance geometry follows the model)`
      : original.joint==='recessed_spline'
        ? `Raw sourced widths plus ${generated.panelGap} in conceptual assembled panel gap per recessed-spline seam`
        : 'Conceptual zero-gap butt coverage; no approved assembly tolerance',
    effectiveOverlapIn:generated.overlap,nominalOverlapIn:generated.nominalOverlap,panelGapIn:generated.panelGap,
    maxEvaluations:MAX_EVALUATIONS,generated:generated.candidates.length,evaluated:0,feasible:0,rejectedInfeasible:0,rejectedInvalid:0,physicalEvaluated:1,truncated:generated.candidates.length>MAX_EVALUATIONS,
    basis:generated.basis,kerfIn:original.kerf,pitch:original.pitch,units:'inches',wasteDefinition:'Assigned physical CLT scrap including shape trimming, machining and kerf; potential reusable offcuts are separate and uncredited',
    constraintBasis:o.intentEnabled?'Accepted user intent; fixed axes, per-axis flexibility and hard minimum area are enforced before model evaluation':'Legacy explicit study defaults: ±24 inches and ±10% footprint unless caller supplies other bounds',
    recommendationLabel:'Best found within your limits',structuralApproval:false};
  const feasible=[];
  for(const c of generated.candidates.slice(0,MAX_EVALUATIONS)){
    search.evaluated++;
    let m;try{m=build(c.state,catalog,jointRules);}catch{search.rejectedInvalid++;continue;}
    if(m.bad.length){search.rejectedInfeasible++;continue;}
    search.feasible++;feasible.push({...c,model:m});
  }
  feasible.sort((a,b)=>stockRank(a,b,original,o));
  const top=feasible.slice(0,Math.max(12,o.maxCandidates*4));
  if(baseline.completeStockFit){
    const same=feasible.filter(c=>Math.abs(stockVolume(c.model)-baseline.purchasedCltVolumeIn3)<=EPS&&c.model.stocks.length===baseline.stockCount);
    same.sort((a,b)=>proxyScrap(a.model)-proxyScrap(b.model)||stockRank(a,b,original,o));
    for(const c of same.slice(0,8))if(!top.includes(c))top.push(c);
  }
  const candidates=[];
  for(const c of top){
    const metric=withIntent(physical(c.model,original),original,o);search.physicalEvaluated++;
    const volumeSaving=baseline.completeStockFit?baseline.purchasedCltVolumeIn3-metric.purchasedCltVolumeIn3:null;
    const countDelta=baseline.completeStockFit?metric.stockCount-baseline.stockCount:null;
    const purchaseReduction=baseline.completeStockFit&&(volumeSaving>EPS||(Math.abs(volumeSaving)<=EPS&&countDelta<0));
    const samePurchase=baseline.completeStockFit&&Math.abs(volumeSaving)<=EPS&&countDelta===0;
    const lessScrap=samePurchase&&baseline.wasteVolumeIn3-metric.wasteVolumeIn3>EPS;
    const minimumRescue=!baseline.meetsMinimumArea&&metric.meetsMinimumArea;
    if(baseline.completeStockFit&&!purchaseReduction&&!lessScrap&&!minimumRescue)continue;
    metric.improvementType=minimumRescue?'minimum_area_rescue':baseline.completeStockFit?(purchaseReduction?'purchase_reduction':'same_purchase_less_scrap'):'feasible_rescue';
    metric.purchaseSavingsVolumeIn3=volumeSaving;
    metric.purchaseSavingsAreaFt2=baseline.completeStockFit?baseline.purchasedAreaFt2-metric.purchasedAreaFt2:null;
    metric.stockCountDelta=countDelta;
    metric.stockCountSaved=countDelta===null?null:-countDelta;
    metric.volumeUtilizationDelta=baseline.volumeUtilization===null||metric.volumeUtilization===null?null:metric.volumeUtilization-baseline.volumeUtilization;
    metric.scrapSavingsVolumeIn3=baseline.completeStockFit?baseline.wasteVolumeIn3-metric.wasteVolumeIn3:null;
    metric.geometryBasis=[...c.basis];
    if(minimumRescue)metric.improvementReasons=[
      'This footprint meets the accepted minimum area; the current dimensions fall below it.',
      ...(volumeSaving===null?['Savings against an incomplete purchase baseline are unavailable.']:
        volumeSaving< -EPS?[`Purchased CLT volume increases by ${(-volumeSaving/1728).toFixed(2)} ft³ while meeting the minimum area.`]:
        volumeSaving>EPS?[`Purchased CLT volume decreases by ${(volumeSaving/1728).toFixed(2)} ft³.`]:['Purchased CLT volume is unchanged.']),
    ];
    else if(!baseline.completeStockFit)metric.improvementReasons=['All CLT blanks fit source stock at these dimensions; the current design has unassigned demand. Savings against an incomplete purchase baseline are unavailable.'];
    else if(purchaseReduction)metric.improvementReasons=[
      ...(volumeSaving>EPS?[`Purchased CLT volume decreases by ${(volumeSaving/1728).toFixed(2)} ft³.`]:['Purchased CLT volume is unchanged.']),
      countDelta<0?`${-countDelta} fewer CLT stock panel${countDelta===-1?'':'s'}.`:countDelta>0?`${countDelta} more CLT stock panels, with less total purchased volume.`:'Purchased stock panel count is unchanged.',
    ];
    else metric.improvementReasons=['Purchased CLT volume and stock panel count are unchanged; this option does not reduce buying.',`Assigned physical scrap decreases by ${(metric.scrapSavingsVolumeIn3/1728).toFixed(2)} ft³; potential offcuts are separate.`];
    candidates.push(metric);
  }
  candidates.sort((a,b)=>finalRank(a,b,original,o));
  const selected=candidates.slice(0,o.maxCandidates);
  const status=!baseline.completeStockFit?'current_infeasible':selected.length?selected[0].improvementType:!baseline.meetsMinimumArea?'constraints_unmet':'no_improvement';
  let reason;
  if(o.maxDeltaIn===0)reason='Allowed dimension change is zero. Keep the exact current dimensions; no nearby footprint can be proposed.';
  else if(o.constraints.fixedLength&&o.constraints.fixedWidth)reason='Length and width are both fixed. Keep the exact current dimensions; no nearby footprint can be proposed.';
  else if(selected.length)reason=selected[0].improvementType==='minimum_area_rescue'?'These bounded options meet your minimum footprint area using the actual stock and material model.':
    !baseline.completeStockFit?'A permitted footprint resolves incomplete CLT stock fit; purchase savings against the incomplete baseline are unavailable.':
    'Best found within your limits using actual purchased CLT, footprint and material utilization; this bounded search is not a global optimum.';
  else if(!baseline.meetsMinimumArea)reason='No evaluated footprint meets the minimum area within the fixed dimensions and allowed flexibility. Adjust the shape or accepted constraints.';
  else if(search.feasible===0&&search.rejectedInvalid>0)reason='No evaluated improvement preserves the current roof, recess and support layout within your limits. Existing geometry and all support inputs remain unchanged.';
  else if(!baseline.completeStockFit)reason='No permitted footprint resolves the current incomplete stock fit. Partial purchases do not establish complete purchase savings.';
  else reason='No evaluated footprint improves CLT purchasing or physical scrap within your limits. Keeping the exact current dimensions is a valid choice.';
  if(!baseline.meetsMinimumArea&&(o.maxDeltaIn===0||o.constraints.fixedLength&&o.constraints.fixedWidth))
    reason+=' The exact current footprint is below the accepted minimum area.';
  const intentSnapshot={...o.intentSnapshot};
  const exactDimensions={...baseline,state:copyState(baseline.state),label:'Keep my exact dimensions',
    improvementType:'exact_dimensions',stockCountSaved:0,volumeUtilizationDelta:0,
    applicable:baseline.completeStockFit&&baseline.meetsMinimumArea,requiresApply:false,
    reason:baseline.meetsMinimumArea?'The current footprint and every physical input stay exact.':'The current footprint stays exact and is below the accepted minimum area.'};
  return {status,reason,baseline,candidates:selected,exactDimensions,constraints:{...o.constraints},intentSnapshot,
    snapshot:{state:copyState(original),intent:{...intentSnapshot}},search,structuralApproval:false};
}
