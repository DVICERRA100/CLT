import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,validate,build,saveState,loadState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {cloneSupportLayout,emptySupportLayout,createSupportGeometry} from './support-geometry.mjs';
import {recommendSupports} from './support-recommendations.mjs';
import {createSupportContext} from './support-context.mjs';
import {evaluateSupportPolicy} from './support-policy.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const state=patch=>cloneState({...defaults,storyHeights:[108,108,108],...patch});
const evaluateState=s=>{const model=build(s,catalog,joints),solids=buildSolids(model);return {model,solids};};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const candidateById=(candidates,id)=>candidates.find(c=>c.id===id);

test('three same-envelope alternatives are deterministic, isolated and explicitly reviewable',()=>{
  const s=state(),before=JSON.stringify(s),a=recommendSupports(s),b=recommendSupports(s);
  assert.deepEqual(a,b);assert.equal(JSON.stringify(s),before);assert.equal(a.length,3);
  assert.deepEqual(a.map(c=>c.rank),[1,2,3]);assert.equal(new Set(a.map(c=>c.id)).size,3);
  for(const candidate of a) {
    validate(candidate.state);
    assert.equal(candidate.state.length,s.length);assert.equal(candidate.state.width,s.width);
    const withoutLayout=({supportLayout,...value})=>value;
    assert.deepEqual(withoutLayout(candidate.state),withoutLayout(s));
    assert.equal(candidate.structural.status,'NOT_EVALUATED');assert.equal(candidate.structuralApproval,false);
    assert.equal(candidate.applicable,true);assert.deepEqual(candidate.conflicts,[]);
    assert.equal(candidate.geometry.manualTargetBayIn,96);assert.equal(candidate.geometry.manualTargetBasis,'chosen_assumption');
    assert.equal(candidate.quantities.completeStockFit,null);assert.equal(candidate.quantities.purchasedCltVolumeIn3,null);
    assert.deepEqual(loadState(saveState(candidate.state)),candidate.state);
  }
  a[0].state.storyHeights[0]=200;a[0].state.supportLayout.loads.livePsf=100;
  assert.equal(JSON.stringify(s),before);assert.equal(b[0].state.storyHeights[0],108);
});

test('lower-floor patterns repeat through the selected target with aligned contacts and unsized foundation',()=>{
  const s=state({storyHeights:[108,96,120,100]});
  for(const supportedFloor of [2,3,4]) for(const candidate of recommendSupports(s,{supportedFloor})) {
    const floors=[...new Set(candidate.state.supportLayout.assemblies.map(a=>a.supportedFloor))];
    assert.deepEqual(floors,Array.from({length:supportedFloor-1},(_,index)=>index+2));
    for(const assembly of candidate.geometry.loadPath.assemblies) {
      assert.equal(assembly.verticalAlignment,assembly.supportedFloor===2?'foundation_unsized':'aligned');
      assert.equal(assembly.loadChainComplete,false);
    }
    assert.equal(candidate.geometry.loadPath.foundationStatus,'unsized');
  }
});

test('both floor axes use transverse bearing lines and bounded beams/posts',()=>{
  for(const floorAxis of ['length','width']) for(const dimensions of [[360,216],[1200,1200],[48,48]]) {
    const s=state({floorAxis,length:dimensions[0],width:dimensions[1]});s.supportLayout.manualTargetBayIn=1;
    for(const candidate of recommendSupports(s,{supportedFloor:3})) {
      assert.equal(candidate.applicable,true);
      for(const line of candidate.geometry.bearingLines) {assert.notEqual(line.axis,floorAxis);assert.equal(line.eligibleForPanelBays,true);}
      const selected=candidate.state.supportLayout.assemblies.filter(a=>a.supportedFloor===3);
      assert.ok(selected.length<=3);assert.ok(selected.every(a=>(a.columns?.length??0)<=6));
      const ids=candidate.state.supportLayout.assemblies.flatMap(a=>[a.id,...(a.columns??[]).map(c=>c.id)]);
      assert.equal(new Set(ids).size,ids.length);
      assert.ok(candidate.geometry.maxPanelClearSpanIn<candidate.geometry.maxPanelStockLengthIn);
    }
  }
});

test('actual stock fit and closed-solid volumes match fresh independent model builds',()=>{
  const s=state(),before=JSON.stringify(s),candidates=recommendSupports(s,{evaluateState});
  for(const candidate of candidates) {
    const {model,solids}=evaluateState(candidate.state),q=materialQuantities(model,solids);
    assert.equal(candidate.applicable,true);assert.equal(candidate.quantities.evaluated,true);
    assert.equal(candidate.quantities.completeStockFit,model.bad.length===0);
    assert.equal(candidate.quantities.unassignedCount,model.bad.length);
    near(candidate.quantities.demandedCltVolumeIn3,q.demandedCltVolumeIn3);
    near(candidate.quantities.purchasedCltVolumeIn3,q.purchasedCltVolumeIn3);
    near(candidate.quantities.supportMemberVolumeIn3,q.supportMemberVolumeIn3);
    near(candidate.quantities.bearingWallCltVolumeIn3,q.bearingWallCltVolumeIn3);
    assert.equal(candidate.quantities.structuralApproval,false);
  }
  assert.equal(JSON.stringify(s),before);
  assert.ok(candidateById(candidates,'central-wall').quantities.bearingWallCltVolumeIn3>0);
  assert.equal(candidateById(candidates,'central-beam').quantities.bearingWallCltVolumeIn3,0);
  assert.ok(candidateById(candidates,'central-beam').quantities.glulamVolumeIn3>0);
});

test('small envelopes with every sourced wall thickness keep chosen columns disjoint',()=>{
  for(const wallPly of ['TL300S','TL500S','TL700S']) for(const floorAxis of ['length','width']) {
    const s=state({length:48,width:48,wallPly,floorAxis});s.supportLayout.manualTargetBayIn=1;
    for(const candidate of recommendSupports(s)) {assert.equal(candidate.applicable,true);validate(candidate.state);}
  }
});

test('physical evaluator is injected once per pattern and cannot mutate reviewable states',()=>{
  const s=state(),before=JSON.stringify(s);let calls=0;
  const candidates=recommendSupports(s,{evaluateState:copy=>{
    calls++;const result=evaluateState(copy);copy.length=999;copy.supportLayout.assemblies=[];return result;
  }});
  assert.equal(calls,3);assert.equal(JSON.stringify(s),before);
  for(const candidate of candidates) {assert.equal(candidate.state.length,s.length);assert.ok(candidate.state.supportLayout.assemblies.length);}
});

test('a model-only evaluator reports stock fit without claiming physical volume evaluation',()=>{
  const candidates=recommendSupports(state(),{evaluateState:s=>build(s,catalog,joints)});
  for(const candidate of candidates) {
    assert.equal(candidate.quantities.evaluated,true);assert.equal(candidate.quantities.volumesEvaluated,false);
    assert.equal(candidate.quantities.completeStockFit,true);assert.equal(candidate.quantities.demandedCltVolumeIn3,null);
    assert.ok(candidate.rankBasis.stockAndVolumeBasis.includes('physical volume not evaluated'));
    assert.ok(candidate.unresolved.some(u=>u.includes('closed-solid material quantities were not provided')));
  }
});

test('stock-incomplete models preserve actual unassigned counts and withhold complete purchase volumes',()=>{
  const candidates=recommendSupports(state({storyHeights:[250,108]}),{evaluateState});
  for(const candidate of candidates) {
    assert.equal(candidate.quantities.completeStockFit,false);assert.ok(candidate.quantities.unassignedCount>0);
    assert.equal(candidate.quantities.purchasedCltVolumeIn3,null);assert.equal(candidate.quantities.stockCount,null);
    assert.equal(candidate.structural.status,'NOT_EVALUATED');
  }
});

test('wall/post footprint conflicts are retained while an overhead beam may cross an open zone',()=>{
  const s=state({storyHeights:[108,108]});
  s.supportLayout.keepOpenZones=[{id:'passage',story:1,x:40,y:105,width:20,depth:6,minHeadroomIn:null}];
  const candidates=recommendSupports(s);
  const wall=candidateById(candidates,'central-wall'),beam=candidateById(candidates,'central-beam');
  assert.equal(wall.applicable,false);assert.ok(wall.conflicts.some(c=>c.type==='keep_open_obstruction'));
  assert.equal(beam.applicable,true);assert.deepEqual(beam.conflicts,[]);
  assert.deepEqual(wall.state.supportLayout.keepOpenZones,s.supportLayout.keepOpenZones);
  assert.ok(candidates.indexOf(beam)<candidates.indexOf(wall));
  s.supportLayout.keepOpenZones[0].x=4.125;
  const post=candidateById(recommendSupports(s),'central-beam');
  assert.equal(post.applicable,false);assert.ok(post.conflicts.some(c=>c.type==='keep_open_obstruction'));
});

test('headroom conflicts include available and requested heights; every conflicting option stays inspectable',()=>{
  const s=state({storyHeights:[108,108]});
  s.supportLayout.keepOpenZones=[{id:'whole-room',story:1,x:0,y:0,width:s.length,depth:s.width,minHeadroomIn:100}];
  const candidates=recommendSupports(s);
  assert.equal(candidates.length,3);assert.ok(candidates.every(c=>!c.applicable));
  const beam=candidateById(candidates,'central-beam');
  const headroom=beam.conflicts.find(c=>c.type==='headroom');
  assert.equal(headroom.availableHeadroomIn,96);assert.equal(headroom.requiredHeadroomIn,100);
  for(const candidate of candidates) {
    assert.ok(candidate.state.supportLayout.assemblies.length);
    assert.ok(candidate.unresolved.some(u=>u.includes('No compared alternative is applicable')));
  }
});

test('upper manual members remain inspectable and expose floating transfer after lower-pattern changes',()=>{
  const s=state({storyHeights:[108,108,108,108]});
  s.supportLayout.assemblies=[{id:'upper-offset',supportedFloor:4,kind:'bearing_wall',axis:'length',position:30,start:4.125,end:355.875,layup:'TL300S'}];
  const candidates=recommendSupports(s,{supportedFloor:3});
  for(const candidate of candidates) {
    assert.deepEqual(candidate.state.supportLayout.assemblies.find(a=>a.id==='upper-offset'),s.supportLayout.assemblies[0]);
    const upper=candidate.geometry.loadPath.assemblies.find(a=>a.assemblyId==='upper-offset');
    assert.equal(upper.verticalAlignment,'floating_transfer');assert.equal(upper.loadChainComplete,false);
    assert.ok(candidate.unresolved.some(u=>u.includes('upper-offset')&&u.includes('transfer')));
  }
});

test('legacy absence migrates; malformed explicit support data never silently normalizes',()=>{
  const legacy=state();delete legacy.supportLayout;
  assert.equal(recommendSupports(legacy).length,3);assert.equal(Object.hasOwn(legacy,'supportLayout'),false);
  for(const supportLayout of [null,{}, {...cloneSupportLayout(emptySupportLayout),engineerApproved:true}])
    assert.throws(()=>recommendSupports({...state(),supportLayout}));
  const malformed=state();malformed.supportLayout.assemblies.extra=true;
  assert.throws(()=>recommendSupports(malformed),/dense array/);
});

test('single-story offers roof while existing interstory target selection remains strict',()=>{
  const s=state({storyHeights:[108]}),before=JSON.stringify(s),candidates=recommendSupports(s);
  assert.equal(candidates.length,3);assert.ok(candidates.every(c=>c.geometry.targetKind==='roof'));
  assert.ok(candidates.every(c=>c.state.supportLayout.assemblies.some(a=>a.supportedFloor==='roof')));
  assert.equal(JSON.stringify(s),before);
  assert.throws(()=>recommendSupports(state(),{supportedFloor:1}),/existing supported upper floor/);
});

test('manual target influences only geometric ranking and columns never establish a bearing line alone',()=>{
  const s=state(),small=recommendSupports(s),largeState=state();largeState.supportLayout.manualTargetBayIn=200;
  const large=recommendSupports(largeState);
  assert.equal(small[0].id,'beam-grid');assert.equal(large[0].geometry.targetExcessIn,0);
  for(const candidate of [...small,...large]) {
    assert.equal(candidate.structural.status,'NOT_EVALUATED');
    assert.ok(candidate.assumptions.some(a=>a.includes('chosen geometric comparison')));
    assert.ok(candidate.geometry.bearingLines.every(line=>line.kind!=='column'));
  }
  const beam=candidateById(small,'central-beam'),withoutColumns=cloneState(beam.state);
  withoutColumns.supportLayout.assemblies.forEach(a=>{a.columns=[];});
  const geometry=createSupportGeometry(withoutColumns);
  assert.equal(geometry.bearingLines.length,withoutColumns.supportLayout.assemblies.length);
  assert.ok(geometry.loadPath.flags.some(f=>f.type==='beam_support_unresolved'));
});

test('IDs remain unique when retained zones or upper assemblies use a proposed deterministic name',()=>{
  const s=state();s.supportLayout.keepOpenZones=[{id:'recommend-central-beam-f2-l1',story:1,x:1,y:1,width:1,depth:1,minHeadroomIn:null}];
  const candidates=recommendSupports(s),beam=candidateById(candidates,'central-beam');
  assert.equal(beam.applicable,true);
  const ids=[...beam.state.supportLayout.keepOpenZones.map(z=>z.id),...beam.state.supportLayout.assemblies.flatMap(a=>[a.id,...a.columns.map(c=>c.id)])];
  assert.equal(new Set(ids).size,ids.length);assert.deepEqual(candidates,recommendSupports(s));
});

test('failed or asynchronous evaluators produce retained inapplicable alternatives with explanations',()=>{
  for(const evaluateState of [()=>{throw Error('geometry integration unavailable');},()=>Promise.resolve({})]) {
    const candidates=recommendSupports(state(),{evaluateState});
    assert.equal(candidates.length,3);assert.ok(candidates.every(c=>!c.applicable));
    assert.ok(candidates.every(c=>c.conflicts.some(conflict=>conflict.type==='not_applicable')));
    assert.ok(candidates.every(c=>c.structural.status==='NOT_EVALUATED'));
  }
});

const recessSpec=patch=>({depth:36,segment:null,balconyFloor:null,accessRequired:true,...patch});
const nonAssemblyState=s=>({...s,supportLayout:{...s.supportLayout,assemblies:[]}});
const projectedArea=polygon=>Math.abs(polygon.reduce((sum,p,index)=>{
  const q=polygon[(index+1)%polygon.length];return sum+p[0]*q[1]-q[0]*p[1];
},0))/2;
function assertPhysicalQuantity(candidate) {
  const {model,solids}=evaluateState(candidate.state),q=materialQuantities(model,solids);
  assert.equal(candidate.quantities.evaluated,true);assert.equal(candidate.quantities.volumesEvaluated,true);
  near(candidate.quantities.demandedCltVolumeIn3,q.demandedCltVolumeIn3);
  near(candidate.quantities.supportMemberVolumeIn3,q.supportMemberVolumeIn3);
  assert.equal(candidate.quantities.completeStockFit,model.bad.length===0);
  assert.equal(candidate.quantities.purchasedCltVolumeIn3,q.purchasedCltVolumeIn3);
  assert.equal(candidate.structural.status,'NOT_EVALUATED');assert.equal(candidate.structuralApproval,false);
  return {model,solids,q};
}
function assertOccupiedFootprints(candidate) {
  const context=createSupportContext(candidate.state);
  for(const a of candidate.state.supportLayout.assemblies) {
    const storyIndex=a.supportedFloor==='roof'?candidate.state.storyHeights.length-1:a.supportedFloor-2;
    const occupied=context.occupiedDomains.filter(r=>r.storyIndex===storyIndex);
    const w=a.kind==='bearing_wall'?context.layupThickness[a.layup]:a.beam.width;
    const bounds=a.axis==='length'?{x0:a.start,x1:a.end,y0:a.position-w/2,y1:a.position+w/2}:
      {x0:a.position-w/2,x1:a.position+w/2,y0:a.start,y1:a.end};
    for(const xf of [.07,.31,.5,.83,.97])for(const yf of [.07,.31,.5,.83,.97]) {
      const x=bounds.x0+(bounds.x1-bounds.x0)*xf,y=bounds.y0+(bounds.y1-bounds.y0)*yf;
      assert.ok(occupied.some(r=>x>=r.x0-1e-7&&x<=r.x1+1e-7&&y>=r.y0-1e-7&&y<=r.y1+1e-7),`${a.id} stands in a recess or balcony void at ${x},${y}`);
    }
  }
}

test('all roofs, both axes and whole/partial/both recesses produce stable occupied-domain alternatives',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const floorAxis of ['length','width'])for(const shape of ['whole','partial','both']) {
    const V=ridge==='length'?216:360;
    const recess=shape==='whole'?{front:recessSpec({balconyFloor:2}),back:null}:
      shape==='partial'?{front:null,back:recessSpec({segment:{start:24,width:V-48},balconyFloor:3})}:
      {front:recessSpec({segment:{start:0,width:V*.35},balconyFloor:2}),back:recessSpec({segment:{start:V*.65,width:V*.35},balconyFloor:3})};
    const s=state({roof,ridge,floorAxis,pitch:roof==='flat'?0:6,recess}),before=JSON.stringify(s);
    for(const target of [3,'roof']) {
      const candidates=recommendSupports(s,{supportedFloor:target});assert.equal(candidates.length,3);
      assert.deepEqual(candidates,recommendSupports(s,{supportedFloor:target}));
      assert.ok(candidates.some(c=>c.applicable),`${roof}/${ridge}/${floorAxis}/${shape}/${target} has no applicable pattern: ${JSON.stringify(candidates.map(c=>c.conflicts))}`);
      for(const candidate of candidates) {
        assert.deepEqual(nonAssemblyState(candidate.state),nonAssemblyState(s));
        assertOccupiedFootprints(candidate);
        assert.equal(candidate.structural.status,'NOT_EVALUATED');
        assert.ok(candidate.search.maxLinesPerBaseDomain<=3);assert.equal(candidate.search.maxColumnsPerAssembly,6);
        if(candidate.applicable)validate(candidate.state);
      }
    }
    assert.equal(JSON.stringify(s),before);
  }
});

test('integrated recess floor alternatives preserve actual floor/balcony domains and physical quantities',()=>{
  for(const [roof,ridge,floorAxis] of [['gable','length','width'],['shed','width','length'],['flat','length','length'],['hip','width','width']]) {
    const V=ridge==='length'?216:360;
    const s=state({roof,ridge,floorAxis,pitch:roof==='flat'?0:6,joint:'butt',
      recess:{front:recessSpec({segment:{start:24,width:V-48},balconyFloor:2}),back:recessSpec({depth:24,segment:{start:0,width:20},balconyFloor:3})}});
    const base=build(s,catalog,joints),candidates=recommendSupports(s,{supportedFloor:3,evaluateState});
    for(const candidate of candidates) {
      assert.equal(candidate.applicable,true,JSON.stringify(candidate.conflicts));
      const {model}=assertPhysicalQuantity(candidate);
      near(model.totals.floorFt2,base.totals.floorFt2);near(model.totals.balconyFt2,base.totals.balconyFt2);
      const rawArea=model.regions.filter(r=>r.application==='floor').reduce((sum,r)=>sum+projectedArea(r.polygon),0);
      const baseArea=base.regions.filter(r=>r.application==='floor').reduce((sum,r)=>sum+projectedArea(r.polygon),0);
      near(rawArea,baseArea);
      assert.ok(model.supports.bearingLines.every(l=>l.kind!=='column'));
      assert.ok(model.pieces.filter(p=>p.application==='floor').every(p=>p.strongAxis===floorAxis));
      assert.deepEqual(model.pieces.filter(p=>p.application==='balcony').map(p=>p.polygon),base.pieces.filter(p=>p.application==='balcony').map(p=>p.polygon));
    }
  }
});

test('integrated roof alternatives use actual solids, surface contacts, grain and distinct roof span metrics',()=>{
  for(const [roof,count,ridge] of [['gable',1,'length'],['shed',3,'width'],['flat',2,'length'],['hip',3,'width']]) {
    const V=ridge==='length'?216:360;
    const s=state({roof,ridge,storyHeights:[108,96,120].slice(0,count),pitch:roof==='flat'?0:6,joint:'butt',
      recess:{front:recessSpec({segment:{start:24,width:V-48},balconyFloor:count>1?2:null}),back:null}});
    s.supportLayout.loads.livePsf=40;s.supportLayout.loads.snowPsf=null;s.supportLayout.loads.superimposedDeadPsf=20;
    const base=build(s,catalog,joints),candidates=recommendSupports(s,{supportedFloor:'roof',evaluateState});
    assert.ok(candidates.some(c=>c.applicable));
    for(const candidate of candidates.filter(c=>c.applicable)) {
      const {model}=assertPhysicalQuantity(candidate),roofPieces=model.pieces.filter(p=>p.application==='roof');
      assert.ok(roofPieces.length);assert.equal(candidate.geometry.ownerStoryIndex,count-1);
      assert.equal(candidate.geometry.maxRoofRequiredPanelCutLengthIn,Math.max(...roofPieces.map(p=>p.cutLength)));
      assert.equal(candidate.geometry.maxRoofSlopeClearSpanIn,candidate.geometry.maxPanelClearSpanIn);
      if(candidate.geometry.maxRoofProjectedClearSpanIn!==null)
        assert.ok(candidate.geometry.maxRoofProjectedClearSpanIn<=candidate.geometry.maxRoofSlopeClearSpanIn+1e-6);
      assert.ok(candidate.geometry.maxRoofProjectedIntervalIn<=candidate.geometry.maxRoofSlopeIntervalIn+1e-6);
      assert.ok(candidate.geometry.targetComparisonSpanIn>=candidate.geometry.maxRoofSlopeIntervalIn);
      const roofBays=candidate.geometry.bays.filter(b=>b.supportedFloor==='roof');
      assert.equal(candidate.geometry.unsupportedRoofStripCount,roofBays.filter(b=>b.unsupportedStrip).length);
      assert.equal(candidate.geometry.missingRoofBearingBayCount,roofBays.filter(b=>b.missingBearing).length);
      assert.ok(candidate.geometry.missingRoofBearingBayCount>0);
      assert.ok(candidate.unresolved.some(r=>r.includes('Roof snow load')));
      const area=model.regions.filter(r=>r.application==='roof').reduce((sum,r)=>sum+projectedArea(r.polygon),0);
      const baseArea=base.regions.filter(r=>r.application==='roof').reduce((sum,r)=>sum+projectedArea(r.polygon),0);near(area,baseArea);
      for(const piece of roofPieces) {
        const source=model.roofPlanes.find(p=>p.id===piece.source.geometry.surfaceId||p.id===piece.source.geometry.faceId||p.id===piece.source.geometry.baseDomainId||piece.regionId.startsWith(p.id));
        assert.ok(source,`missing roof face identity for ${piece.id}`);
      }
      assertOccupiedFootprints(candidate);
      assert.equal(candidate.geometry.loadPath.foundationStatus,'unsized');
      assert.ok(candidate.geometry.loadPath.assemblies.every(a=>a.loadChainComplete===false));
    }
  }
});

test('floor comparison preserves roof assemblies; roof Apply reports all replaced assemblies and preserves every input',()=>{
  const s=state(),roofCandidate=candidateById(recommendSupports(s,{supportedFloor:'roof'}),'central-beam');
  s.supportLayout.assemblies=roofCandidate.state.supportLayout.assemblies;
  const original=JSON.stringify(s),roofAssemblies=s.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof');
  for(const candidate of recommendSupports(s,{supportedFloor:2})) {
    assert.deepEqual(candidate.state.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof'),roofAssemblies);
    assert.ok(candidate.replacementScope.preservedAssemblyIds.includes(roofAssemblies[0].id));
    assert.ok(candidate.replacementScope.description.includes('roof support assemblies are preserved'));
    assert.deepEqual(nonAssemblyState(candidate.state),nonAssemblyState(s));
  }
  for(const candidate of recommendSupports(s,{supportedFloor:'roof'})) {
    assert.deepEqual(candidate.replacementScope.replacedAssemblyIds,s.supportLayout.assemblies.map(a=>a.id));
    assert.deepEqual(candidate.replacementScope.preservedAssemblyIds,[]);
    assert.deepEqual(nonAssemblyState(candidate.state),nonAssemblyState(s));
  }
  assert.equal(JSON.stringify(s),original);
});

test('actual source-key floor bay and matching published cell still establish no support approval',()=>{
  const s=state({width:206.25,joint:'butt',storyHeights:[108,108]});
  s.supportLayout.loads.livePsf=40;s.supportLayout.loads.superimposedDeadPsf=20;
  const candidate=candidateById(recommendSupports(s,{supportedFloor:2,evaluateState}),'central-beam');
  assert.equal(candidate.applicable,true);assertPhysicalQuantity(candidate);
  const spanIn=candidate.geometry.bays.find(b=>b.supportedFloor===2).panelClearSpanIn;assert.equal(spanIn,96);
  const conditions=JSON.parse(fs.readFileSync(new URL('../data/conditions.json',import.meta.url)));
  const tableData=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
  const structural=evaluateSupportPolicy({...s.supportLayout.loads,application:'floor',spanIn,layup:s.floorPly,
    openings:false,modifiedPanel:false,tableData,conditions,engineerApproved:true});
  assert.equal(structural.reference.status,'exact_published_cell');assert.equal(structural.status,'NOT_EVALUATED');
  assert.equal(structural.gates.sourceBearingLengthIn,null);assert.equal(structural.structuralApproval,false);
  assert.equal(candidate.structural.status,'NOT_EVALUATED');
});

test('actual roof bay, snow cell and closed quantities remain reference-only with unknown roof edges',()=>{
  const s=state({width:422.25,length:210,roof:'flat',pitch:0,joint:'butt',storyHeights:[108],eaveOverhang:0,rakeOverhang:0});
  s.supportLayout.loads={livePsf:40,snowPsf:30,superimposedDeadPsf:10};
  const candidate=candidateById(recommendSupports(s,{supportedFloor:'roof',evaluateState}),'beam-grid');
  assert.equal(candidate.applicable,true);assertPhysicalQuantity(candidate);
  const bay=candidate.geometry.bays.find(b=>b.supportedFloor==='roof'&&!b.unsupportedStrip&&b.panelClearSpanIn===96);
  assert.ok(bay);assert.equal(bay.missingBearing,false);assert.equal(bay.supportCondition,'between_modeled_bearings');
  const conditions=JSON.parse(fs.readFileSync(new URL('../data/conditions.json',import.meta.url)));
  const tableData=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
  const structural=evaluateSupportPolicy({...s.supportLayout.loads,application:'roof',spanIn:bay.panelClearSpanIn,layup:s.roofPly,
    openings:false,modifiedPanel:false,tableData,conditions,engineerVerified:true});
  assert.equal(structural.reference.status,'exact_published_cell');assert.match(structural.reference.recordId,/^roof_snow_30_d10_/);
  assert.equal(structural.status,'NOT_EVALUATED');assert.equal(structural.structuralApproval,false);
  // Roof edges remain unresolved bearings, but wall-to-wall beams now split every strip, including those over the end walls.
  assert.ok(candidate.geometry.missingRoofBearingBayCount>0);assert.equal(candidate.geometry.unsupportedRoofStripCount,0);
});

test('legacy two-load saves migrate unknown snow before comparison while malformed load fields reject',()=>{
  const saved=JSON.parse(saveState(state()));delete saved.state.supportLayout.loads.snowPsf;
  saved.state.supportLayout.loads.livePsf=40;saved.state.supportLayout.loads.superimposedDeadPsf=20;
  const notices=[],s=loadState(JSON.stringify(saved),{onMigration:message=>notices.push(message)});
  assert.equal(s.supportLayout.loads.snowPsf,null);assert.ok(notices.some(m=>m.includes('roof snow remains unknown')));
  for(const candidate of recommendSupports(s,{supportedFloor:'roof'})) {
    assert.deepEqual(candidate.state.supportLayout.loads,s.supportLayout.loads);
    assert.ok(candidate.unresolved.some(m=>m.includes('Roof snow load')));
  }
  for(const patch of [{snowPsf:-1},{snowPsf:'30'},{snowPsf:null,roofLivePsf:40}]) {
    const invalid=state();Object.assign(invalid.supportLayout.loads,patch);
    assert.throws(()=>recommendSupports(invalid,{supportedFloor:'roof'}));
  }
});

test('roof cut/stock length stays unknown without evaluator while geometric slope and surface intervals remain inspectable',()=>{
  for(const candidate of recommendSupports(state(),{supportedFloor:'roof'})) {
    assert.equal(candidate.applicable,true);assert.equal(candidate.geometry.maxRoofRequiredPanelCutLengthIn,null);
    assert.equal(candidate.geometry.maxPanelCutLengthIn,null);assert.equal(candidate.geometry.maxPanelStockLengthIn,null);
    assert.ok(candidate.geometry.maxRoofSurfaceIntervalIn>0);assert.ok(candidate.geometry.maxRoofSlopeIntervalIn>0);
    assert.equal(candidate.quantities.completeStockFit,null);assert.equal(candidate.quantities.volumesEvaluated,false);
    for(const bay of candidate.geometry.bays.filter(b=>b.supportedFloor==='roof'&&b.missingBearing)) {
      assert.equal(bay.panelClearSpanIn,null);assert.equal(bay.panelProjectedClearSpanIn,null);
      assert.ok(bay.panelSurfaceLengthIn>0);
    }
  }
});

test('top-story zones retain roof wall/post obstructions and roof-beam headroom conflicts',()=>{
  const s=state({storyHeights:[108],roof:'flat',pitch:0});
  s.supportLayout.keepOpenZones=[{id:'top-room',story:1,x:0,y:0,width:s.length,depth:s.width,minHeadroomIn:100}];
  const candidates=recommendSupports(s,{supportedFloor:'roof'});
  assert.ok(candidates.every(c=>!c.applicable));
  const beam=candidateById(candidates,'central-beam');assert.ok(beam.conflicts.some(c=>c.type==='headroom'));
  assert.ok(candidates.every(c=>c.structural.status==='NOT_EVALUATED'));
});
