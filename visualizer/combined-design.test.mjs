import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,cloneState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {defaultEfficiencyIntent} from './efficiency-intent.mjs';
import {compareCombinedDesign,compareCombinedDesignSync} from './combined-design.mjs';
import {recommendSupports} from './support-recommendations.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const state=patch=>({...cloneState(defaults),...patch});
const intent=patch=>({...defaultEfficiencyIntent,supportPreference:'balanced',...patch});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} != ${b}`);
function preserved(s){const {length,width,supportLayout,...other}=s;const {assemblies,...conditions}=supportLayout;return {...other,supportLayout:conditions};}
function verifyCandidate(candidate,original,accepted) {
  assert.equal(candidate.applicable,true);assert.equal(candidate.structural.status,'NOT_EVALUATED');assert.equal(candidate.structuralApproval,false);
  assert.deepEqual(preserved(candidate.state),preserved(original));
  if(accepted.fixedLength||accepted.maxDimensionChangeIn===0)assert.equal(candidate.length,original.length);
  if(accepted.fixedWidth||accepted.maxDimensionChangeIn===0)assert.equal(candidate.width,original.width);
  assert.ok(Math.abs(candidate.length-original.length)<=accepted.maxDimensionChangeIn+1e-8);
  assert.ok(Math.abs(candidate.width-original.width)<=accepted.maxDimensionChangeIn+1e-8);
  if(accepted.minFootprintAreaIn2!==null)assert.ok(candidate.footprintAreaIn2>=accepted.minFootprintAreaIn2);
  const m=build(candidate.state,catalog,rules),q=materialQuantities(m,buildSolids(m));
  assert.equal(m.bad.length,0);assert.deepEqual(m.supports.conflicts,[]);
  assert.deepEqual(candidate.materials,q);assert.equal(candidate.stockCount,m.stocks.length);
  near(candidate.purchasedCltVolumeIn3,q.purchasedCltVolumeIn3);near(candidate.volumeUtilization,q.volumeUtilization);
  near(candidate.bearingWallCltVolumeIn3,q.bearingWallCltVolumeIn3);near(candidate.supportMemberVolumeIn3,q.supportMemberVolumeIn3);
  assert.ok(Number.isFinite(candidate.occupiedAreaIn2));assert.ok(candidate.occupiedAreaIn2>=0);
  assert.ok(Number.isFinite(candidate.addedOccupiedAreaIn2));
  if(candidate.bearingWallCltVolumeIn3>0)assert.ok(candidate.geometry.totalWallAreaIn2>0);
  assert.ok(candidate.geometry.targetSummaries.some(t=>t.supportedFloor==='roof'));
  for(let floor=2;floor<=original.storyHeights.length;floor++)assert.ok(candidate.geometry.targetSummaries.some(t=>t.supportedFloor===floor));
}

test('combined concepts compare FINAL supported packing, with a separate current-arrangement alternative and truthful model budget',()=>{
  const s=state(),i=intent();const before=JSON.stringify([s,i,catalog,rules]);let evaluations=0;
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i,evaluateState:c=>{evaluations++;const model=build(c,catalog,rules);return {model,solids:buildSolids(model)};}});
  assert.equal(result.status,'concepts_found');assert.equal(result.candidates.length,3);
  assert.equal(result.search.evaluated,evaluations);assert.ok(evaluations<=24);assert.ok(result.search.dimensionStates<=6);
  assert.equal(result.search.globalOptimum,false);assert.equal(result.existingAlternative.noNewSupports,true);
  assert.deepEqual(result.existingAlternative.state.supportLayout.assemblies,s.supportLayout.assemblies);
  assert.deepEqual(result.exactDimensions.state,s);assert.equal(result.exactDimensions.requiresApply,false);
  assert.ok(result.candidates.some(c=>c.bearingWallCltVolumeIn3>0));assert.ok(result.candidates.some(c=>c.supportMemberVolumeIn3>0));
  for(const c of result.candidates){verifyCandidate(c,s,i);near(c.purchaseSavingsVolumeIn3,result.baseline.purchasedCltVolumeIn3-c.purchasedCltVolumeIn3);
    near(c.addedSupportMemberVolumeIn3,c.supportMemberVolumeIn3-result.baseline.supportMemberVolumeIn3);
    assert.ok(c.improvementReasons.some(reason=>reason.includes('prices and adequacy are unknown')));}
  assert.equal(JSON.stringify([s,i,catalog,rules]),before);
});

test('zero flexibility keeps exact nonrounded dimensions while still comparing roof and lower-story supports',()=>{
  const s=state({length:360.123456789,width:216.987654321,storyHeights:[96,108]}),i=intent({maxDimensionChangeIn:0});
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i});
  assert.equal(result.search.dimensionStates,1);assert.ok(result.search.evaluated<=4);assert.ok(result.candidates.length);
  for(const c of result.candidates){verifyCandidate(c,s,i);assert.ok(c.state.supportLayout.assemblies.some(a=>a.supportedFloor===2));
    assert.ok(c.state.supportLayout.assemblies.some(a=>a.supportedFloor==='roof'));}
});

test('completed physical quantities replace preliminary evaluator warnings while retaining source, bearing and engineering review',()=>{
  const s=state({storyHeights:[96,108]}),result=compareCombinedDesignSync(s,catalog,rules,{intent:intent({maxDimensionChangeIn:0})});
  assert.ok(result.candidates.length);
  for(const c of [result.baseline,result.existingAlternative,...result.candidates]) {
    assert.equal(c.quantities.evaluated,true);assert.equal(c.quantities.volumesEvaluated,true);
    assert.ok(Number.isFinite(c.materials.demandedCltVolumeIn3));
    const notes=[...c.unresolved,...c.structural.reasons].join('\n');
    assert.doesNotMatch(notes,/inject the actual model evaluator|physical material volume have not been evaluated|closed-solid material quantities were not provided/i);
    assert.match(notes,/engineering review|engineer of record/i);
    assert.match(notes,/bearing/i);assert.equal(c.structural.status,'NOT_EVALUATED');assert.equal(c.structuralApproval,false);
  }
  for(const c of result.candidates) {
    const notes=c.unresolved.join('\n');
    assert.match(notes,/span guidance.*support boundary/i);
    assert.match(notes,/roof.*missing-bearing|cantilever/i);
    assert.ok(c.unresolved.includes(c.replacementScope.description));
    for(const warning of c.materials.warnings)assert.ok(c.unresolved.includes(warning));
  }
});

test('fixed axes and hard area permit a minimum-area rescue beyond the legacy ten-percent study cap',()=>{
  const s=state(),i=intent({fixedLength:true,minFootprintAreaIn2:90000,desiredFootprintAreaIn2:92000,maxDimensionChangeIn:60});
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i});
  assert.equal(result.baseline.meetsMinimumArea,false);assert.ok(result.candidates.length);
  for(const c of result.candidates){verifyCandidate(c,s,i);assert.equal(c.length,s.length);assert.ok(c.areaChangePct>10);}
  assert.equal(result.snapshot.intent.minFootprintAreaIn2,90000);
});

test('all existing roof types, recessed occupied domains, user zones and physical conditions are retained in supported final states',()=>{
  for(const roof of ['gable','shed','flat','hip']) {
    const s=state({roof,pitch:roof==='flat'?0:6,width:156,storyHeights:[96,108],
      recess:{front:{depth:36,segment:{start:24,width:108},balconyFloor:2,accessRequired:true},back:null}});
    s.supportLayout.keepOpenZones=[{id:'entry',story:1,x:10,y:10,width:18,depth:18,minHeadroomIn:80}];
    s.supportLayout.loads={...s.supportLayout.loads,superimposedDeadPsf:12,livePsf:30,snowPsf:25};
    const i=intent({fixedLength:true,fixedWidth:true,maxDimensionChangeIn:24}),result=compareCombinedDesignSync(s,catalog,rules,{intent:i});
    assert.ok(result.candidates.length,`${roof}: ${result.reason}`);
    for(const c of result.candidates){verifyCandidate(c,s,i);assert.equal(c.replacementScope.preservedAssemblyIds.length,0);
      assert.ok(c.geometry.targetSummaries.find(t=>t.supportedFloor==='roof').maxPanelCutLengthIn>0);}
  }
});

test('an occupied keep-open room can block every support concept without deleting zones or applying any design',()=>{
  const s=state();s.supportLayout.keepOpenZones=[{id:'whole-room',story:1,x:0,y:0,width:s.length,depth:s.width,minHeadroomIn:100}];
  const before=JSON.stringify(s),result=compareCombinedDesignSync(s,catalog,rules,{intent:intent({maxDimensionChangeIn:0})});
  assert.equal(result.status,'no_applicable_support_concept');assert.deepEqual(result.candidates,[]);
  assert.equal(result.existingAlternative.noNewSupports,true);assert.ok(result.existingAlternative.applicable);
  assert.equal(result.blockedCandidates.length,3);assert.ok(result.blockedCandidates.every(c=>c.conflicts.length));
  assert.equal(result.search.evaluated,1);assert.equal(JSON.stringify(s),before);
});

test('below-minimum locked dimensions explain an unmet constraint and withhold applicable alternatives',()=>{
  const s=state(),result=compareCombinedDesignSync(s,catalog,rules,{intent:intent({fixedLength:true,fixedWidth:true,minFootprintAreaIn2:1e6})});
  assert.equal(result.status,'constraints_unmet');assert.deepEqual(result.candidates,[]);assert.equal(result.existingAlternative.applicable,false);
  assert.equal(result.search.evaluated,1);assert.match(result.reason,/minimum area/);
});

test('whole-house replacement preserves conditions and reports every existing assembly being replaced',()=>{
  const seed=compareCombinedDesignSync(state({storyHeights:[96,108]}),catalog,rules,{intent:intent({maxDimensionChangeIn:0})});
  const s=cloneState(seed.candidates.find(c=>c.patternId==='central-beam').state),i=intent({maxDimensionChangeIn:0,supportPreference:'open_rooms'});
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i});assert.ok(result.candidates.length);
  for(const c of result.candidates){verifyCandidate(c,s,i);assert.deepEqual(c.replacementScope.replacedAssemblyIds,s.supportLayout.assemblies.map(a=>a.id));}
  assert.deepEqual(result.existingAlternative.state.supportLayout.assemblies,s.supportLayout.assemblies);
});

test('a smaller combined footprint rebuilds replaced border supports while unchanged outside assemblies stay blocked',()=>{
  const base=state({storyHeights:[96,108]}),grid=recommendSupports(base,{supportedFloor:'roof'}).find(c=>c.id==='beam-grid');
  const s=cloneState(grid.state);s.supportLayout.manualTargetBayIn=88;
  s.supportLayout.loads={livePsf:30,superimposedDeadPsf:12,snowPsf:25};
  s.supportLayout.keepOpenZones=[{id:'corner-room',story:1,x:12,y:12,width:18,depth:18,minHeadroomIn:80}];
  const before=JSON.stringify(s),i=intent({fixedWidth:true,maxDimensionChangeIn:24,minFootprintAreaIn2:70000});let evaluations=0;
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i,evaluateState:c=>{evaluations++;const model=build(c,catalog,rules);return {model,solids:buildSolids(model)};}});
  const shrunk=result.candidates.filter(c=>c.length<s.length);
  assert.ok(shrunk.length,'At least one permitted shrink must rebuild the replaced border members.');
  const oldEnd=Math.max(...s.supportLayout.assemblies.map(a=>a.end));
  for(const c of shrunk){assert.ok(oldEnd>c.length-4.125);verifyCandidate(c,s,i);
    assert.deepEqual(c.replacementScope.replacedAssemblyIds,s.supportLayout.assemblies.map(a=>a.id));
    assert.deepEqual(c.replacementScope.preservedAssemblyIds,[]);}
  const unchangedOutside=result.blockedCandidates.filter(c=>c.noNewSupports&&c.state.length<s.length);
  assert.ok(unchangedOutside.length);assert.ok(unchangedOutside.every(c=>!c.applicable));
  for(const c of unchangedOutside){assert.deepEqual(c.state.supportLayout.assemblies,s.supportLayout.assemblies);assert.match(c.conflicts.map(c=>c.message).join('\n'),/outside.*occupied|setback\/return/);}
  assert.ok(result.existingAlternative.applicable);assert.deepEqual(result.existingAlternative.state.supportLayout.assemblies,s.supportLayout.assemblies);
  assert.equal(result.search.evaluated,evaluations);assert.ok(evaluations<=24);assert.equal(JSON.stringify(s),before);
});

test('open-room priority ranks equal actual purchases by finite physical wall/post footprints',()=>{
  const s=state({width:156,eaveOverhang:0,rakeOverhang:0}),i=intent({maxDimensionChangeIn:0,supportPreference:'open_rooms'});
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:i}),beam=result.candidates.find(c=>c.patternId==='central-beam'),grid=result.candidates.find(c=>c.patternId==='beam-grid');
  assert.ok(beam&&grid);assert.equal(beam.purchasedCltVolumeIn3,grid.purchasedCltVolumeIn3);assert.equal(beam.stockCount,grid.stockCount);
  assert.ok(beam.occupiedAreaIn2<grid.occupiedAreaIn2);assert.ok(beam.rank<grid.rank);
  const wall=result.candidates.find(c=>c.patternId==='central-wall');assert.ok(wall.geometry.totalWallAreaIn2>0);
  const wallFootprint=wall.state.supportLayout.assemblies.filter(a=>a.kind==='bearing_wall').reduce((sum,a)=>sum+(a.end-a.start)*4.125,0);
  near(wall.geometry.totalWallAreaIn2,wallFootprint);near(wall.addedOccupiedAreaIn2,wall.occupiedAreaIn2-result.baseline.occupiedAreaIn2);
  assert.equal(beam.rankBasis.supportPreference,'open_rooms');
});

test('async comparison yields, aborts before another physical evaluation and never mutates the recipe',async()=>{
  const controller=new AbortController(),s=state(),before=JSON.stringify(s);let calls=0,yields=0;
  await assert.rejects(compareCombinedDesign(s,catalog,rules,{intent:intent(),signal:controller.signal,
    evaluateState:c=>{calls++;return build(c,catalog,rules);},yieldControl:()=>{yields++;controller.abort();}}),{name:'AbortError'});
  assert.equal(calls,1);assert.equal(yields,1);assert.equal(JSON.stringify(s),before);
  await assert.rejects(compareCombinedDesign(s,catalog,rules,{signal:controller.signal}),{name:'AbortError'});
});

test('snapshots include independent physical state and intent; synchronous and yielded results are deterministic',async()=>{
  const s=state(),i=intent({maxDimensionChangeIn:0,supportPreference:'open_rooms'});
  const sync=compareCombinedDesignSync(s,catalog,rules,{intent:i}),asyncResult=await compareCombinedDesign(s,catalog,rules,{intent:i,yieldControl:()=>Promise.resolve()});
  assert.deepEqual(sync,asyncResult);assert.deepEqual(sync.snapshot,{state:s,intent:i});
  s.length+=1;i.minFootprintAreaIn2=90000;
  assert.notEqual(sync.snapshot.state.length,s.length);assert.equal(sync.snapshot.intent.minFootprintAreaIn2,null);
  const altered=compareCombinedDesignSync(state(),catalog,rules,{intent:intent({maxDimensionChangeIn:0,supportPreference:'balanced'})});
  assert.notDeepEqual(sync.snapshot.intent,altered.snapshot.intent);
});

test('combined options and evaluators reject ambiguous or noncanonical inputs',()=>{
  for(const options of [null,{unknown:true},{maxCandidates:0},{maxCandidates:4},{intent:{...intent(),unknown:true}},{signal:{}},{yieldControl:null}])
    assert.throws(()=>compareCombinedDesignSync(state(),catalog,rules,options));
  assert.throws(()=>compareCombinedDesignSync(state(),catalog,rules,{evaluateState:()=>({})}));
  assert.throws(()=>compareCombinedDesignSync(state(),catalog,rules,{evaluateState:async()=>({})}));
});
