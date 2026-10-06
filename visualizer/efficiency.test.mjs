import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,saveState,loadState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {suggestEfficientDimensions} from './efficiency.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const state=patch=>({...defaults,storyHeights:[...defaults.storyHeights],...patch});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} ≠ ${b}`);
function checkResult(r,s,options={}){
  const o={maxDeltaIn:24,maxAreaChangePct:10,maxCandidates:3,...options};
  assert.equal(r.structuralApproval,false);assert.deepEqual(r.baseline.state,s);
  assert.equal(r.baseline.deltaLengthIn,0);assert.equal(r.baseline.deltaWidthIn,0);near(r.baseline.areaChangePct,0);
  assert.ok(r.candidates.length<=o.maxCandidates);assert.ok(r.search.evaluated<=r.search.maxEvaluations);
  assert.ok(r.search.method.includes('not a global optimum'));
  for(const c of r.candidates){
    assert.ok(Math.abs(c.deltaLengthIn)<=o.maxDeltaIn+1e-7);assert.ok(Math.abs(c.deltaWidthIn)<=o.maxDeltaIn+1e-7);
    assert.ok(Math.abs(c.areaChangePct)<=o.maxAreaChangePct+1e-7);assert.equal(c.completeStockFit,true);assert.equal(c.unassignedCount,0);
    const keep=({length,width,...x})=>x;assert.deepEqual(keep(c.state),keep(s));
    assert.equal(c.length,c.state.length);assert.equal(c.width,c.state.width);assert.equal(c.structuralApproval,false);
    assert.deepEqual(loadState(saveState(c.state)),c.state);assert.ok(c.improvementReasons.length);
    assert.ok(Number.isFinite(c.purchasedCltVolumeIn3)&&Number.isFinite(c.volumeUtilization)&&Number.isFinite(c.wasteVolumeIn3));
  }
  for(let i=1;i<r.candidates.length;i++){
    const a=r.candidates[i-1],b=r.candidates[i];
    assert.ok(a.purchasedCltVolumeIn3<=b.purchasedCltVolumeIn3);
    if(a.purchasedCltVolumeIn3===b.purchasedCltVolumeIn3)assert.ok(a.stockCount<=b.stockCount);
  }
}

test('default nearby dimensions produce independently verified purchase reduction without mutation',()=>{
  const s=state(),before=JSON.stringify([s,catalog,rules]);
  const r=suggestEfficientDimensions(s,catalog,rules);checkResult(r,s);
  assert.equal(r.status,'purchase_reduction');assert.ok(r.candidates.length);
  const c=r.candidates[0];assert.ok(c.purchasedCltVolumeIn3<r.baseline.purchasedCltVolumeIn3);assert.ok(c.stockCount<r.baseline.stockCount);
  const m=build(c.state,catalog,rules),q=materialQuantities(m,buildSolids(m));
  near(c.purchasedAreaFt2,m.totals.purchasedFt2);near(c.purchasedCltVolumeIn3,q.purchasedCltVolumeIn3);
  near(c.volumeUtilization,q.volumeUtilization);near(c.wasteVolumeIn3,q.assignedScrapVolumeIn3);near(c.potentialOffcutVolumeIn3,q.potentialOffcutVolumeIn3);
  near(c.purchaseSavingsVolumeIn3,r.baseline.purchasedCltVolumeIn3-c.purchasedCltVolumeIn3);
  assert.equal(c.stockCountDelta,c.stockCount-r.baseline.stockCount);assert.equal(JSON.stringify([s,catalog,rules]),before);
  assert.ok(r.search.basis.some(s=>s.includes('rake overhang')));assert.ok(c.geometryBasis.length);
});

test('half-lap coverage is sourced and candidates preserve all joint and spline settings',()=>{
  const s=state({joint:'half_lap',splineThickness:null}),r=suggestEfficientDimensions(s,catalog,rules);checkResult(r,s);
  assert.ok(r.search.coverageConvention.includes('4 in'));assert.ok(r.search.basis.some(s=>s.includes('4 in lap overlap')));
  assert.equal(r.search.nominalOverlapIn,4);assert.equal(r.search.effectiveOverlapIn,build(s,catalog,rules).joint.effectiveOverlapIn);
  near(r.search.effectiveOverlapIn,3.75);
  const custom=structuredClone(rules);custom.records.find(r=>r.id==='half_lap').nominal_overlap_in=6;
  const other=suggestEfficientDimensions(s,catalog,custom,{maxDeltaIn:12,maxAreaChangePct:5,maxCandidates:1});checkResult(other,s,{maxDeltaIn:12,maxAreaChangePct:5,maxCandidates:1});
  assert.ok(other.search.coverageConvention.includes('6 in'));
  near(other.search.effectiveOverlapIn,5.75);
});

test('chosen spline gaps change assembled coverage while remaining fixed in every exact candidate state',()=>{
  for(const splinePanelGap of [0,.125,.25]){
    const s=state({splinePanelGap}),o={maxDeltaIn:6,maxAreaChangePct:5,maxCandidates:1};
    const r=suggestEfficientDimensions(s,catalog,rules,o);checkResult(r,s,o);
    assert.equal(r.search.panelGapIn,splinePanelGap);assert.equal(r.search.effectiveOverlapIn,-splinePanelGap);
    assert.ok(r.search.coverageConvention.includes(`${splinePanelGap} in conceptual assembled panel gap`));
    for(const c of r.candidates){const m=build(c.state,catalog,rules);assert.equal(m.joint.panelGapIn,splinePanelGap);assert.equal(m.joint.effectiveOverlapIn,-splinePanelGap);}
  }
});

test('both ridge axes, pitch, kerf and zero overhangs use actual unchanged model settings',()=>{
  for(const ridge of ['length','width'])for(const [pitch,kerf] of [[3,0],[12,.25]]){
    const s=state({ridge,pitch,kerf,eaveOverhang:0,rakeOverhang:0});
    const r=suggestEfficientDimensions(s,catalog,rules,{maxDeltaIn:12,maxAreaChangePct:5,maxCandidates:2});
    checkResult(r,s,{maxDeltaIn:12,maxAreaChangePct:5,maxCandidates:2});
    assert.equal(r.search.kerfIn,kerf);assert.equal(r.search.pitch,pitch);
  }
});

test('all roof types and one/multiple stories preserve grain, inset floors, thickness and roof choices',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const storyHeights of [[108],[96,108]]){
    const s=state({roof,pitch:roof==='flat'?0:6,storyHeights,floorAxis:'width',floorPly:'TL700S'});
    const r=suggestEfficientDimensions(s,catalog,rules,{maxDeltaIn:6,maxAreaChangePct:5,maxCandidates:1});
    checkResult(r,s,{maxDeltaIn:6,maxAreaChangePct:5,maxCandidates:1});
    if(storyHeights.length>1)assert.ok(r.search.basis.some(s=>s.includes('interstory-floor'))||r.search.basis.some(s=>s.includes('Same TL700S'))||r.search.basis.length===0);
  }
});

test('no-improvement and infeasible baseline are explicit; partial purchases never imply savings',()=>{
  const s=state(),no=suggestEfficientDimensions(s,catalog,rules,{maxDeltaIn:0,maxAreaChangePct:0});
  assert.equal(no.status,'no_improvement');assert.deepEqual(no.candidates,[]);assert.equal(no.search.evaluated,0);assert.equal(no.baseline.completeStockFit,true);
  const bad=state({width:600,storyHeights:[240]}),r=suggestEfficientDimensions(bad,catalog,rules,{maxDeltaIn:6,maxAreaChangePct:5,maxCandidates:1});
  assert.equal(r.status,'current_infeasible');assert.equal(r.baseline.completeStockFit,false);assert.ok(r.baseline.unassignedCount>0);
  assert.equal(r.baseline.purchasedCltVolumeIn3,null);assert.equal(r.baseline.purchasedAreaFt2,null);assert.equal(r.baseline.stockCount,null);
  assert.equal(r.baseline.volumeUtilization,null);assert.equal(r.baseline.wasteVolumeIn3,null);assert.ok(r.baseline.partialPurchasedCltVolumeIn3>=0);
  assert.deepEqual(r.candidates,[]);assert.equal(r.search.feasible,0);
  assert.equal(r.search.evaluated,r.search.rejectedInfeasible+r.search.rejectedInvalid);
});

test('same-purchase options explicitly promise less scrap without reduced buying',()=>{
  // Tight bounds retain the same stock count while a source-derived infill threshold reduces scrap.
  // Two inches of freedom: usable panel lengths keep Sterling's 1/4 in length tolerance in reserve.
  const s=state(),r=suggestEfficientDimensions(s,catalog,rules,{maxDeltaIn:2,maxAreaChangePct:1,maxCandidates:3});checkResult(r,s,{maxDeltaIn:2,maxAreaChangePct:1,maxCandidates:3});
  assert.equal(r.status,'same_purchase_less_scrap');assert.ok(r.candidates.length);
  for(const c of r.candidates){assert.equal(c.improvementType,'same_purchase_less_scrap');near(c.purchasedCltVolumeIn3,r.baseline.purchasedCltVolumeIn3);assert.equal(c.stockCount,r.baseline.stockCount);assert.ok(c.wasteVolumeIn3<r.baseline.wasteVolumeIn3);assert.ok(c.improvementReasons.some(s=>s.includes('does not reduce buying')));}
  assert.ok(r.search.wasteDefinition.includes('potential reusable offcuts are separate'));
});

test('a feasible floor-span rescue never advertises savings against partial purchases',()=>{
  const s=state({width:225,storyHeights:[96,108]}),o={maxDeltaIn:12,maxAreaChangePct:5,maxCandidates:1};
  const r=suggestEfficientDimensions(s,catalog,rules,o);checkResult(r,s,o);
  assert.equal(r.status,'current_infeasible');assert.equal(r.baseline.completeStockFit,false);assert.ok(r.candidates.length);
  for(const c of r.candidates){
    assert.equal(c.improvementType,'feasible_rescue');assert.equal(c.purchaseSavingsVolumeIn3,null);assert.equal(c.purchaseSavingsAreaFt2,null);assert.equal(c.stockCountDelta,null);
    assert.ok(c.geometryBasis.some(s=>s.includes('interstory-floor clear strong-axis')));
    assert.ok(c.improvementReasons.some(s=>s.includes('Savings against an incomplete purchase baseline are unavailable')));
  }
});

test('selected lengthwise floor grain is preserved and every suggested span fits stock without rotation',()=>{
  const s=state({length:184,storyHeights:[96,108],floorAxis:'length',floorPly:'TL300S'}),o={maxDeltaIn:12,maxAreaChangePct:10,maxCandidates:2};
  const r=suggestEfficientDimensions(s,catalog,rules,o);checkResult(r,s,o);assert.equal(r.baseline.completeStockFit,true);
  for(const c of r.candidates){
    const m=build(c.state,catalog,rules),floors=m.pieces.filter(p=>p.application==='floor');assert.ok(floors.length);
    for(const p of floors){assert.equal(p.strongAxis,'length');near(p.cutLength,c.length-2*m.t);assert.ok(p.stockId);}
  }
});

test('options and design validation are strict; results deterministic and saved candidates exact',()=>{
  for(const options of [{maxDeltaIn:-1},{maxDeltaIn:NaN},{maxAreaChangePct:101},{maxCandidates:0},{maxCandidates:1.5},{foo:1},null])assert.throws(()=>suggestEfficientDimensions(state(),catalog,rules,options));
  assert.throws(()=>suggestEfficientDimensions(state({length:NaN}),catalog,rules));
  assert.throws(()=>suggestEfficientDimensions(state(),catalog));
  const s=loadState(saveState(state({roof:'hip',eaveOverhang:0,rakeOverhang:0}))),o={maxDeltaIn:6,maxAreaChangePct:5,maxCandidates:1};
  const a=suggestEfficientDimensions(s,catalog,rules,o),b=suggestEfficientDimensions(s,catalog,rules,o);assert.deepEqual(a,b);checkResult(a,s,o);
});
