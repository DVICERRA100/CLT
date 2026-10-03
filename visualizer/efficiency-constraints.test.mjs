import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {suggestEfficientDimensions,generateDimensionProposals} from './efficiency.mjs';
import {defaultEfficiencyIntent} from './efficiency-intent.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const intent=patch=>({...defaultEfficiencyIntent,...patch});

test('dimension study respects each fixed axis and verifies actual purchase and footprint deltas',()=>{
  for(const fixed of ['fixedLength','fixedWidth']) {
    const s=cloneState(defaults),accepted=intent({[fixed]:true,minFootprintAreaIn2:69000}),result=suggestEfficientDimensions(s,catalog,rules,{intent:accepted});
    assert.ok(result.candidates.length);assert.equal(result.search.maxAreaChangePct,null);
    for(const c of result.candidates){assert.equal(c[fixed==='fixedLength'?'length':'width'],s[fixed==='fixedLength'?'length':'width']);
      assert.ok(c.footprintAreaIn2>=69000);assert.ok(Math.abs(c.deltaLengthIn)<=24);assert.ok(Math.abs(c.deltaWidthIn)<=24);
      assert.equal(c.footprintDeltaIn2,c.length*c.width-s.length*s.width);assert.equal(c.minAreaSlackIn2,c.footprintAreaIn2-69000);
      const m=build(c.state,catalog,rules),q=materialQuantities(m,buildSolids(m));assert.equal(c.purchasedCltVolumeIn3,q.purchasedCltVolumeIn3);
      assert.equal(c.volumeUtilizationDelta,c.volumeUtilization-result.baseline.volumeUtilization);}
  }
});

test('minimum-area rescue may honestly increase purchasing and is not blocked by a hidden percent limit',()=>{
  const s=cloneState(defaults),accepted=intent({fixedLength:true,minFootprintAreaIn2:90000,maxDimensionChangeIn:60});
  const result=suggestEfficientDimensions(s,catalog,rules,{intent:accepted});assert.equal(result.status,'minimum_area_rescue');
  assert.ok(result.candidates.length);assert.equal(result.exactDimensions.applicable,false);
  for(const c of result.candidates){assert.ok(c.areaChangePct>10);assert.equal(c.length,s.length);assert.ok(c.width-s.width<=60);
    assert.equal(c.improvementType,'minimum_area_rescue');assert.ok(c.meetsMinimumArea);assert.ok(c.improvementReasons.some(r=>r.includes('minimum area')));}
  const explicitlyCapped=suggestEfficientDimensions(s,catalog,rules,{intent:accepted,maxAreaChangePct:10});
  assert.equal(explicitlyCapped.status,'constraints_unmet');assert.deepEqual(explicitlyCapped.candidates,[]);
});

test('zero and two locked axes produce explicit exact options without rounding original dimensions',()=>{
  const s={...cloneState(defaults),length:360.123456789,width:216.987654321};
  for(const accepted of [intent({maxDimensionChangeIn:0}),intent({fixedLength:true,fixedWidth:true})]) {
    const result=suggestEfficientDimensions(s,catalog,rules,{intent:accepted});assert.deepEqual(result.candidates,[]);
    assert.equal(result.search.evaluated,0);assert.deepEqual(result.exactDimensions.state,s);assert.equal(result.exactDimensions.requiresApply,false);
    assert.match(result.reason,/exact current dimensions/);
  }
});

test('constraint aliases are strict, snapshots include preference, and raw proposals reuse the exact baseline model',()=>{
  const s=cloneState(defaults),accepted=intent({maxDimensionChangeIn:0,supportPreference:'open_rooms'});
  const result=suggestEfficientDimensions(s,catalog,rules,{constraints:accepted});
  assert.deepEqual(result.snapshot,{state:s,intent:accepted});assert.deepEqual(result,suggestEfficientDimensions(s,catalog,rules,{constraint:accepted}));
  accepted.supportPreference='balanced';s.length+=1;assert.equal(result.snapshot.intent.supportPreference,'open_rooms');assert.notEqual(result.snapshot.state.length,s.length);
  for(const options of [{intent:intent(),constraints:intent()},{intent:intent(),maxDeltaIn:0},{intent:null},{maxDeltaIn:null},{maxCandidates:null},{maxAreaChangePct:null}])
    assert.throws(()=>suggestEfficientDimensions(cloneState(defaults),catalog,rules,options));
  const original=cloneState(defaults),m=build(original,catalog,rules),raw=generateDimensionProposals(original,catalog,rules,{intent:intent({fixedWidth:true})},m);
  assert.ok(raw.candidates.length);assert.ok(raw.candidates.every(c=>c.state.width===original.width));
  assert.ok(raw.candidates.every(c=>!Object.hasOwn(c,'purchaseSavingsVolumeIn3')));
});
