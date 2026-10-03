import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultEfficiencyIntent,validateEfficiencyIntent} from './efficiency-intent.mjs';

test('accepted footprint intent is cloned, canonical and preserves exact zero flexibility',()=>{
  assert.ok(Object.isFrozen(defaultEfficiencyIntent));
  const input={...defaultEfficiencyIntent,fixedLength:true,maxDimensionChangeIn:0,supportPreference:'open_rooms'};
  const result=validateEfficiencyIntent(input);
  assert.deepEqual(result,{fixedLength:true,fixedWidth:false,minFootprintAreaIn2:null,desiredFootprintAreaIn2:null,maxDimensionChangeIn:0});
  result.fixedWidth=true;assert.equal(input.fixedWidth,false);
  const {desiredFootprintAreaIn2,...optional}=input;assert.equal(validateEfficiencyIntent(optional).desiredFootprintAreaIn2,null);
  assert.equal(validateEfficiencyIntent({...input,minFootprintAreaIn2:2e6}).minFootprintAreaIn2,2e6);
});

test('intent rejects ambiguous, unknown and malformed explicit fields',()=>{
  for(const input of [null,[],{}, {...defaultEfficiencyIntent,fixedLength:1},{...defaultEfficiencyIntent,fixedWidth:'false'},
    {...defaultEfficiencyIntent,maxDimensionChangeIn:-1},{...defaultEfficiencyIntent,maxDimensionChangeIn:1201},
    {...defaultEfficiencyIntent,maxDimensionChangeIn:NaN},{...defaultEfficiencyIntent,minFootprintAreaIn2:0},
    {...defaultEfficiencyIntent,desiredFootprintAreaIn2:undefined},{...defaultEfficiencyIntent,desiredFootprintAreaIn2:Infinity},
    {...defaultEfficiencyIntent,supportPreference:'safe'},{...defaultEfficiencyIntent,engineerApproved:true}])
    assert.throws(()=>validateEfficiencyIntent(input));
});
