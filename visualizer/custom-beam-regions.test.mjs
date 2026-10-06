import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,build} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {footprintPreset} from './footprint.mjs';
import {viewerSelectionDetails} from './viewer.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} != ${b}`);

test('custom roof cells generate distinct closed beam segments with logical face lineage, physical quantities and picking metadata',()=>{
  let sharedHipFaces=0;
  for(const kind of ['l','step'])for(const roof of ['gable','shed','flat','hip'])for(const axis of ['length','width']) {
    const state=footprintPreset(cloneState(defaults),kind);
    Object.assign(state,{storyHeights:[108,96],roof,pitch:roof==='flat'?0:6,floorAxis:'width'});
    const extent=axis==='length'?state.length:state.width;
    state.supportLayout.assemblies=[{id:'roof-beam',kind:'beam_columns',supportedFloor:'roof',axis,
      position:axis==='length'?36:72,start:4.125,end:extent-4.125,beam:{material:'glulam',width:8,depth:16},
      columns:[{id:'roof-post-a',at:24,material:'generic_timber',width:6,depth:6},
        {id:'roof-post-b',at:extent-24,material:'generic_timber',width:6,depth:6}]}];
    const before=JSON.stringify(state),model=build(state,catalog,rules),solids=buildSolids(model),q=materialQuantities(model,solids);
    const beams=model.supports.members.filter(member=>member.application==='beam');assert.ok(beams.length);
    assert.equal(new Set(model.supports.members.map(member=>member.id)).size,model.supports.members.length);
    assert.equal(new Set(beams.map(member=>member.segmentId)).size,beams.length);
    assert.equal(new Set(solids.parts.map(part=>part.id)).size,solids.parts.length);
    for(const member of beams) {
      const domain=model.baseRoofDomains.find(d=>d.surfaceId===member.surfaceId);assert.ok(domain);
      assert.equal(member.faceId,domain.faceId);assert.equal(member.roofFaceId,domain.faceId);
      assert.equal(member.baseDomainId,domain.baseDomainId);assert.equal(member.supportAssemblyId,'roof-beam');
      assert.ok(member.id.endsWith(domain.regionId));assert.ok(member.segmentId.endsWith(domain.regionId));
      assert.equal(member.source.structuralStatus,'NOT_EVALUATED');assert.equal(member.source.structuralApproval,false);
      const part=solids.parts.find(part=>part.id===member.id);assert.ok(part);assert.equal(validateSolid(part).valid,true);
      const quantity=q.memberQuantities.find(quantity=>quantity.id===member.id);assert.ok(quantity);
      near(quantity.actualVolumeIn3,part.volumeIn3);assert.equal(quantity.segmentId,member.segmentId);
      assert.equal(quantity.faceId,domain.faceId);assert.equal(quantity.surfaceId,domain.surfaceId);assert.equal(quantity.structuralStatus,'NOT_EVALUATED');
      const picked=viewerSelectionDetails({ownerId:part.id,part});
      assert.equal(picked.id,member.id);assert.equal(picked.kind,'support_part');assert.equal(picked.assemblyId,'roof-beam');
      assert.equal(picked.segmentId,member.segmentId);assert.equal(picked.faceId,member.faceId);assert.equal(picked.surfaceId,member.surfaceId);
    }
    // A compound roof (roof-wings.mjs) gives the beam one segment per wing face it crosses, each with its own id.
    if(roof==='hip'&&axis==='width'&&model.roofWings){assert.ok(beams.length>1);assert.equal(new Set(beams.map(member=>member.id)).size,beams.length);sharedHipFaces++;}
    else if(roof==='hip'&&axis==='width') {
      const sameFace=beams.filter(member=>member.faceId.endsWith('hip-u-low'));assert.ok(sameFace.length>1);
      assert.equal(new Set(sameFace.map(member=>member.id)).size,sameFace.length);sharedHipFaces++;
    }
    near(q.glulamVolumeIn3,solids.parts.filter(part=>part.material==='glulam').reduce((sum,part)=>sum+part.volumeIn3,0));
    assert.equal(JSON.stringify(state),before);
  }
  assert.equal(sharedHipFaces,2);
});
