import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evaluateSupportPolicy,lookupPublishedSupportCell,supportSourceFacts,supportConceptAssumptions} from './support-policy.mjs';

const conditions=JSON.parse(fs.readFileSync(new URL('../data/conditions.json',import.meta.url)));
const tableData=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const exact={application:'floor',livePsf:40,superimposedDeadPsf:20,spanIn:96,layup:'TL300S',openings:false,modifiedPanel:false};

test('exact published cell stays a reference with unspecified support and null bearing',()=>{
  const before=JSON.stringify([conditions,tableData]);
  const result=evaluateSupportPolicy({...exact,conditions,tableData});
  assert.equal(result.status,'NOT_EVALUATED');assert.equal(result.structuralApproval,false);
  assert.equal(result.reference.status,'exact_published_cell');assert.equal(result.reference.recordId,'floor_live_40_d20_c1');
  assert.equal(result.reference.publishedCellStatus,'compliant');assert.equal(result.reference.referenceOnly,true);
  assert.equal(result.gates.sourceSupportCondition,'not_explicitly_defined_in_table_notes');
  assert.equal(result.gates.sourceBearingLengthIn,null);assert.equal(result.gates.completeBoundaryModel,'unspecified_in_retrieved_guidance');
  assert.ok(result.reasons.some(reason=>reason.includes('source reference only')));
  assert.equal(JSON.stringify([conditions,tableData]),before);
});

test('no assertion or engineer checkbox can grant a structural OK',()=>{
  for(const flags of [{engineerVerified:true},{engineerApproved:true,requiredBearingIn:3,supportModel:'simply_supported'},
    {engineeringComplete:true,supportCondition:'continuous',bearingLengthIn:24},
    {conditions:{id:'spec_span_guidance',support_condition:'engineer_asserted',bearing_length_in:3}}]) {
    const result=evaluateSupportPolicy({...exact,conditions,tableData,...flags});
    assert.equal(result.status,'NOT_EVALUATED');assert.equal(result.structuralApproval,false);
    assert.equal(result.gates.equations,false);assert.equal(result.gates.factorsApplied,false);
    assert.equal(result.gates.memberStrengths,false);assert.equal(result.gates.foundation,'unsized');
    assert.ok(result.reasons.some(reason=>reason.includes('complete support boundary model')));
  }
});

test('exact matching never interpolates, extrapolates, or borrows another load/layup cell',()=>{
  for(const patch of [{spanIn:97},{spanIn:95.999999999},{spanIn:250},{livePsf:41},{superimposedDeadPsf:21},{layup:'TL900S'}]) {
    const result=evaluateSupportPolicy({...exact,...patch,conditions,tableData});
    assert.equal(result.reference.status,'no_exact_published_cell');assert.equal(result.reference.recordId,null);
    assert.equal(result.status,'NOT_EVALUATED');assert.equal(result.gates.interpolation,false);assert.equal(result.gates.extrapolation,false);
  }
});

test('application, axis, species and modification gates do not cross source scope',()=>{
  for(const patch of [{application:'balcony'},{application:null},{loadKind:null},{loadKind:'roof_snow'},{application:'roof',loadKind:'floor_live'},
    {axis:'minor'},{axis:null},{species:'SPF-S'},{species:null},{grade:'V1'},
    {openings:true},{openings:null},{openings:'false'},{openings:undefined},
    {modifiedPanel:true},{modifiedPanel:null},{modifiedPanel:'false'},{modifiedPanel:undefined}]) {
    const reference=lookupPublishedSupportCell({...exact,...patch},tableData);
    assert.equal(reference.status,'outside_source_scope',JSON.stringify(patch));
    assert.equal(reference.recordId,null);assert.equal(reference.structuralApproval,false);
  }
  assert.equal(lookupPublishedSupportCell({...exact,application:'roof',snowPsf:30,superimposedDeadPsf:10},tableData).status,'exact_published_cell');
});

test('roof references use distinct snow demand and never reinterpret floor live load',()=>{
  const roof={...exact,application:'roof',superimposedDeadPsf:10};
  assert.equal(lookupPublishedSupportCell({...roof,livePsf:30},tableData).status,'no_exact_published_cell');
  const reference=lookupPublishedSupportCell({...roof,livePsf:40,snowPsf:30},tableData);
  assert.equal(reference.status,'exact_published_cell');assert.equal(reference.recordId,'roof_snow_30_d10_c1');
  const result=evaluateSupportPolicy({...roof,livePsf:30,snowPsf:null,conditions,tableData});
  assert.equal(result.status,'NOT_EVALUATED');assert.ok(result.reasons.some(r=>r.includes('Roof snow load')));
  assert.ok(result.assumptions.some(a=>a.includes('never used as roof snow demand')));
});

test('manual target and member sections are explicit chosen assumptions without a beam catalog',()=>{
  assert.equal(supportConceptAssumptions.manualTargetBayIn,96);
  assert.equal(supportConceptAssumptions.memberCatalog,null);
  const result=evaluateSupportPolicy({manualTargetBayIn:84});
  assert.ok(result.assumptions.some(a=>a.includes('84 inches')&&a.includes('chosen')));
  assert.ok(result.assumptions.some(a=>a.includes('without a beam catalog')));
  assert.equal(supportSourceFacts.hybridFrame.cltManufacturer,'Sterling');
  assert.equal(supportSourceFacts.hybridFrame.glulamProcurement,'trusted US partners');
  assert.equal(supportSourceFacts.hybridFrame.beamCatalogAvailable,false);
});

test('balcony/backspan/three-edge support stay unevaluated; roof note supplies no balcony allowance',()=>{
  const result=evaluateSupportPolicy({application:'balcony',roofOverhang:true,engineerVerified:true});
  assert.equal(result.status,'NOT_EVALUATED');
  assert.ok(result.reasons.some(a=>a.includes('three-edge-support')&&a.includes('not a balcony allowance')));
  assert.equal(supportSourceFacts.balcony.backspanTableAvailable,false);
  assert.equal(supportSourceFacts.balcony.threeEdgeSupportTableAvailable,false);
  assert.equal(supportSourceFacts.roofOverhang.application,'roof_only');
  assert.equal(supportSourceFacts.roofOverhang.balconyAllowance,false);
});

test('dry-service threshold is strictly below 16 percent and roof cover is insufficient',()=>{
  for(const patch of [{roofCovered:true},{dryService:true,equilibriumMoisturePct:16},
    {dryService:true,equilibriumMoisturePct:17},{dryService:false,equilibriumMoisturePct:12}]) {
    const result=evaluateSupportPolicy({application:'balcony',...patch});
    assert.ok(result.reasons.some(a=>a.includes('below 16%')&&a.includes('roof cover alone')));
    assert.equal(result.status,'NOT_EVALUATED');
  }
  const result=evaluateSupportPolicy({application:'balcony',dryService:true,equilibriumMoisturePct:15.999});
  assert.ok(result.reasons.some(a=>a.includes('does not establish complete exterior detailing')));
  assert.equal(result.structuralApproval,false);
});
