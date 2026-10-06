import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {footprintAreaIn2,resizeFootprint,occupiedRectangles,expandedFootprintRectangles,rectangleUnion} from './footprint.mjs';
import {createSupportContext} from './support-context.mjs';
import {createSupportGeometry} from './support-geometry.mjs';
import {recommendSupports} from './support-recommendations.mjs';
import {generateDimensionProposals} from './efficiency.mjs';
import {compareCombinedDesignSync} from './combined-design.mjs';
import {defaultEfficiencyIntent} from './efficiency-intent.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const lShape=patch=>({...cloneState(defaults),storyHeights:[96,108],
  footprint:{version:1,vertices:[[0,0],[360,0],[360,120],[180,120],[180,216],[0,216]],wallIds:['outer-bottom','right-wing','notch-bottom','notch-return','outer-top','outer-left']},...patch});
const intent=patch=>({...defaultEfficiencyIntent,supportPreference:'balanced',...patch});
const area=polygon=>Math.abs(polygon.reduce((sum,p,index)=>{const q=polygon[(index+1)%polygon.length];return sum+p[0]*q[1]-q[0]*p[1];},0))/2;
const noAssemblies=state=>({...state,supportLayout:{...state.supportLayout,assemblies:[]}});

test('custom occupied floors and roof faces exclude missing wings across roof types and grain orientations',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const floorAxis of ['length','width'])for(const ridge of ['length','width']) {
    const s=lShape({roof,pitch:roof==='flat'?0:6,floorAxis,ridge,eaveOverhang:0,rakeOverhang:0}),context=createSupportContext(s);
    assert.equal(footprintAreaIn2(s),60480);
    const expected=occupiedRectangles(s,{wallInsetIn:4.125,axis:floorAxis}).reduce((sum,r)=>sum+(r.x1-r.x0)*(r.y1-r.y0),0);
    near(context.floorDomains.reduce((sum,d)=>sum+area(d.polygon),0),expected);
    near(context.roofDomains.reduce((sum,d)=>sum+area(d.polygon),0),60480);
    assert.equal(new Set(context.roofDomains.map(d=>d.regionId)).size,context.roofDomains.length);
    for(const d of [...context.floorDomains,...context.roofDomains]) {
      const x0=Math.min(...d.polygon.map(p=>p[0])),x1=Math.max(...d.polygon.map(p=>p[0]));
      const y0=Math.min(...d.polygon.map(p=>p[1])),y1=Math.max(...d.polygon.map(p=>p[1]));
      assert.ok(Math.max(0,Math.min(x1,360)-Math.max(x0,180))*Math.max(0,Math.min(y1,216)-Math.max(y0,120))<1e-6);
    }
  }
});

test('custom roof coverage fills a missing wing only inside the explicit anisotropic overhang margin',()=>{
  for(const ridge of ['length','width']) {
    const s=lShape({roof:'hip',ridge,eaveOverhang:12,rakeOverhang:6}),context=createSupportContext(s);
    let xOutsetIn=ridge==='length'?6:12,yOutsetIn=ridge==='length'?12:6;
    let expected=expandedFootprintRectangles(s,{xOutsetIn,yOutsetIn}).reduce((sum,r)=>sum+(r.x1-r.x0)*(r.y1-r.y0),0);
    // A compound roof covers each wing's own roof rectangle (its eaves and ends overhang by their own amounts), so the
    // missing wing is filled only inside the larger overhang.
    if(context.compoundRoof){expected=rectangleUnion(context.compoundRoof.summary.wings.map(w=>w.roofRect)).reduce((sum,r)=>sum+(r.x1-r.x0)*(r.y1-r.y0),0);xOutsetIn=yOutsetIn=12;}
    near(context.roofDomains.reduce((sum,d)=>sum+area(d.polygon),0),expected);
    for(const d of context.roofDomains) {
      const x0=Math.min(...d.polygon.map(p=>p[0])),x1=Math.max(...d.polygon.map(p=>p[0]));
      const y0=Math.min(...d.polygon.map(p=>p[1])),y1=Math.max(...d.polygon.map(p=>p[1]));
      assert.ok(Math.max(0,Math.min(x1,360+xOutsetIn)-Math.max(x0,180+xOutsetIn))*
        Math.max(0,Math.min(y1,216+yOutsetIn)-Math.max(y0,120+yOutsetIn))<1e-6);
    }
  }
});

test('support members cannot cross an L-shaped missing wing',()=>{
  const s=lShape();s.supportLayout.assemblies=[{id:'crosses-missing-wing',kind:'bearing_wall',supportedFloor:2,
    axis:'length',position:170,start:4.125,end:355.875,layup:'TL300S'}];
  assert.throws(()=>createSupportGeometry(s),/outside.*occupied|setback\/return/);
});

test('polygon hard minimum uses actual shape area and zero keeps the entire outline exact',()=>{
  const s=lShape(),before=JSON.stringify(s),result=compareCombinedDesignSync(s,catalog,rules,{intent:intent({maxDimensionChangeIn:0,minFootprintAreaIn2:70000})});
  assert.equal(s.length*s.width,77760);assert.equal(result.baseline.footprintAreaIn2,60480);
  assert.equal(result.status,'constraints_unmet');assert.deepEqual(result.candidates,[]);assert.equal(result.exactDimensions.applicable,false);
  assert.deepEqual(result.snapshot.state.footprint,s.footprint);assert.equal(JSON.stringify(s),before);assert.equal(result.search.evaluated,1);
});

test('dimension thresholds scale an outline and IDs, meeting minimum area without rectangularizing',()=>{
  const s=lShape(),accepted=intent({fixedWidth:true,maxDimensionChangeIn:24,minFootprintAreaIn2:62000,desiredFootprintAreaIn2:63000});
  const model=build(s,catalog,rules),raw=generateDimensionProposals(s,catalog,rules,{intent:accepted},model);
  assert.ok(raw.candidates.length);
  for(const c of raw.candidates) {
    assert.equal(c.state.width,s.width);assert.ok(footprintAreaIn2(c.state)>=62000);assert.ok(Math.abs(c.state.length-s.length)<=24);
    assert.deepEqual(c.state.footprint,resizeFootprint(s,{length:c.state.length,width:c.state.width}).footprint);
    assert.deepEqual(c.state.footprint.wallIds,s.footprint.wallIds);assert.equal(c.state.footprint.vertices.length,6);
    assert.ok(c.basis.some(note=>note.includes('Custom outline scaled')));
  }
});

test('bounded custom combined states grow the retained outline to a hard minimum and evaluate final supports and quantities',()=>{
  const s=lShape();s.supportLayout.loads={livePsf:30,superimposedDeadPsf:12,snowPsf:25};
  s.supportLayout.keepOpenZones=[{id:'entry',story:1,x:12,y:12,width:18,depth:18,minHeadroomIn:80}];
  const accepted=intent({fixedWidth:true,maxDimensionChangeIn:24,minFootprintAreaIn2:62000}),before=JSON.stringify(s);let calls=0;
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:accepted,evaluateState:state=>{calls++;const model=build(state,catalog,rules);return {model,solids:buildSolids(model)};}});
  assert.equal(result.baseline.meetsMinimumArea,false);assert.ok(result.candidates.length);
  for(const c of result.candidates) {
    assert.equal(c.width,s.width);assert.ok(c.length>s.length&&c.length-s.length<=24);assert.ok(c.footprintAreaIn2>=62000);
    assert.deepEqual(noAssemblies(c.state),noAssemblies(resizeFootprint(s,{length:c.length,width:c.width})));
    assert.equal(c.footprintTransform.method,'independent_orthogonal_axis_scaling');assert.equal(c.footprintAreaBasis,'composed_gross_enclosure_before_wall_inset');
    const model=build(c.state,catalog,rules),q=materialQuantities(model,buildSolids(model));
    assert.deepEqual(c.materials,q);assert.equal(c.stockCount,model.stocks.length);assert.equal(model.bad.length,0);
    near(c.footprintAreaIn2,footprintAreaIn2(c.state));near(c.footprintDeltaIn2,c.footprintAreaIn2-result.baseline.footprintAreaIn2);
    assert.equal(c.structural.status,'NOT_EVALUATED');assert.equal(c.structuralApproval,false);
  }
  assert.equal(result.search.evaluated,calls);assert.ok(calls<=24);assert.equal(JSON.stringify(s),before);
});

test('custom whole-house support comparisons preserve active setbacks, balconies and conditions with actual final quantities',()=>{
  const s=lShape({storyHeights:[108,96,84],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},
    back:{depth:18,segment:{start:48,width:72},balconyFloor:3,accessRequired:true}}});
  s.supportLayout.keepOpenZones=[{id:'entry',story:1,x:36,y:12,width:18,depth:18,minHeadroomIn:72}];
  s.supportLayout.loads={livePsf:30,superimposedDeadPsf:12,snowPsf:25};
  const initialModel=build(s,catalog,rules),before=JSON.stringify(s),options=recommendSupports(s,{supportedFloor:'roof'});
  assert.ok(options.some(c=>c.applicable));
  for(const option of options)assert.deepEqual(noAssemblies(option.state),noAssemblies(s));
  const result=compareCombinedDesignSync(s,catalog,rules,{intent:intent({maxDimensionChangeIn:0})});
  assert.ok(result.candidates.length);
  for(const c of result.candidates) {
    assert.deepEqual(noAssemblies(c.state),noAssemblies(s));
    const model=build(c.state,catalog,rules),solids=buildSolids(model),q=materialQuantities(model,solids);
    assert.deepEqual(c.materials,q);assert.equal(model.bad.length,0);assert.deepEqual(model.supports.conflicts,[]);
    near(model.balconyArea,initialModel.balconyArea);assert.ok(model.balconyArea>0);
    assert.equal(c.structural.status,'NOT_EVALUATED');assert.equal(c.structuralApproval,false);
    assert.equal(new Set(model.supports.bearingLines.map(line=>line.id)).size,model.supports.bearingLines.length);
  }
  assert.ok(result.search.evaluated<=24);assert.equal(JSON.stringify(s),before);
});

test('hard-minimum roots measure fixed legacy setback cuts exactly rather than scaling their removed area',()=>{
  const s=lShape({recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},
    back:{depth:18,segment:{start:48,width:72},balconyFloor:null,accessRequired:true}}});
  near(footprintAreaIn2(s),54000);
  const accepted=intent({fixedWidth:true,maxDimensionChangeIn:24,minFootprintAreaIn2:54500});
  const raw=generateDimensionProposals(s,catalog,rules,{intent:accepted},build(s,catalog,rules));
  const target=raw.candidates.find(c=>c.basis.some(note=>note.includes('accepted minimum footprint')));
  assert.ok(target);assert.ok(footprintAreaIn2(target.state)>=54500);assert.ok(footprintAreaIn2(target.state)-54500<.001);
  assert.deepEqual(target.state.recess,s.recess);assert.equal(target.state.width,s.width);
  assert.deepEqual(target.state.footprint.wallIds,s.footprint.wallIds);
});
