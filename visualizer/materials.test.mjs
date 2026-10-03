import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('joints.json',import.meta.url)));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} differs from ${b}`);
function quantities(state){const m=build(state,catalog,rules),s=buildSolids(m);return {m,s,q:materialQuantities(m,s)};}
test('closed-solid volume reconciles purchased stock, shape trimming, profiles and potential offcuts',()=>{
  for(const joint of ['butt','half_lap','recessed_spline']) {
    const {m,s,q}=quantities({...defaults,joint});assert.equal(q.warnings.length,0);
    near(q.demandedCltVolumeIn3,s.totals.cltVolumeIn3);
    near(q.grossBlankVolumeIn3,q.demandedCltVolumeIn3+q.shapeTrimVolumeIn3+q.machiningRemovedVolumeIn3);
    near(q.purchasedCltVolumeIn3,q.assignedCltVolumeIn3+q.potentialOffcutVolumeIn3+q.assignedScrapVolumeIn3);
    assert.ok(q.shapeTrimVolumeIn3>=-1e-6);assert.ok(q.assignedScrapVolumeIn3>=0);
    assert.equal(q.structuralApproval,false);assert.equal(q.price,null);assert.equal(q.hardwareCount,null);
    assert.equal(m.bad.length,0);
  }
});
test('physical spline volume stays unknown until explicitly provided and never changes CLT purchases',()=>{
  const unknown=quantities({...defaults,splineThickness:null}),known=quantities({...defaults,splineThickness:.5});
  assert.equal(unknown.q.splineVolumeIn3,null);assert.ok(unknown.q.unresolvedSplinePieces>0);
  assert.equal(known.q.unresolvedSplinePieces,0);assert.ok(known.q.physicalSplinePieces>0);
  near(known.q.splineVolumeIn3,known.s.parts.filter(p=>p.material==='plywood').reduce((n,p)=>n+p.volumeIn3,0));
  near(known.q.purchasedCltVolumeIn3,unknown.q.purchasedCltVolumeIn3);
  assert.deepEqual(known.m.stocks,unknown.m.stocks);
});
test('incomplete stock fit withholds complete material metrics and retains explicitly partial accounting',()=>{
  const {m,q}=quantities({...defaults,width:600,storyHeights:[240]});
  assert.ok(m.bad.length>0);assert.equal(q.volumeUtilization,null);assert.equal(q.purchasedCltVolumeIn3,null);
  assert.equal(q.potentialOffcutVolumeIn3,null);assert.equal(q.assignedScrapVolumeIn3,null);
  assert.ok(q.unassignedCltVolumeIn3>0);assert.ok(q.partialPurchasedCltVolumeIn3>=0);
});
