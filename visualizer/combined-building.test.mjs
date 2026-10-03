import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build,defaults,cloneState,saveState,loadState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {recommendSupports} from './support-recommendations.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const EPS=1e-5;
const area=polygon=>Math.abs(polygon.reduce((n,p,i)=>{const q=polygon[(i+1)%polygon.length];return n+p[0]*q[1]-q[0]*p[1];},0))/2;
const overlap=(a,b)=>Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
function rawPlan(state){
  const t=catalog.find(p=>p.layup===state.wallPly).thickness_in;
  const U=state.ridge==='length'?state.length:state.width,V=state.ridge==='length'?state.width:state.length;
  const outer={x0:t,x1:U-t,y0:t,y1:V-t};
  const removals=[];
  for(const end of ['front','back']){
    const r=state.recess[end];if(!r)continue;
    const a=r.segment?.start??0,b=r.segment?a+r.segment.width:V;
    removals.push({x0:end==='front'?t:U-r.depth-t,x1:end==='front'?r.depth+t:U-t,y0:Math.max(t,a),y1:Math.min(V-t,b)});
  }
  const removed=removals.reduce((n,r)=>n+overlap(outer,r),0)-(removals.length===2?overlap(removals[0],removals[1]):0);
  return {t,outer,removals,expectedArea:(U-2*t)*(V-2*t)-removed};
}
function fixture(roof,ridge,floorAxis,shape){
  const state=cloneState(defaults);
  Object.assign(state,{roof,pitch:roof==='flat'?0:6,ridge,floorAxis,storyHeights:[108,96,84]});
  const V=ridge==='length'?state.width:state.length;
  const spec=(depth,segment,balconyFloor)=>({depth,segment,balconyFloor,accessRequired:true});
  state.recess={front:spec(36,shape==='whole'?null:{start:24,width:V*.45},2),back:shape==='both'?spec(24,{start:V*.55,width:V*.3},3):null};
  return state;
}
function evaluate(state){const model=build(state,catalog,joints),solids=buildSolids(model);return {model,solids,materials:materialQuantities(model,solids)};}
function assertFloorPlan(state,model,label){
  const expected=rawPlan(state).expectedArea;
  for(let story=0;story<state.storyHeights.length-1;story++){
    const regions=model.regions.filter(r=>r.application==='floor'&&r.storyIndex===story);
    const actual=regions.reduce((n,r)=>n+area(r.polygon),0);
    assert.ok(Math.abs(actual-expected)<EPS,`${label}: occupied floor ${story+2} area ${actual} != ${expected}; duplicate or void infill`);
    for(const region of regions){
      const local=region.polygon.map(p=>state.ridge==='length'?[p[0],p[1]]:[p[1],p[0]]);
      const rect={x0:Math.min(...local.map(p=>p[0])),x1:Math.max(...local.map(p=>p[0])),y0:Math.min(...local.map(p=>p[1])),y1:Math.max(...local.map(p=>p[1]))};
      for(const hole of rawPlan(state).removals)assert.ok(overlap(rect,hole)<EPS,`${label}: floor fills a facade/return/balcony exclusion`);
    }
  }
}
const unchangedInputs=state=>({...state,supportLayout:{...state.supportLayout,assemblies:[]}});

test('combined recessed multistory floor and roof recommendations preserve actual floor polygons and all user inputs across every roof and both axes',()=>{
  let scenarios=0,applied=0;
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const floorAxis of ['length','width'])for(const shape of ['whole','partial','both']){
    const initial=fixture(roof,ridge,floorAxis,shape),label=`${roof}/${ridge}/${floorAxis}/${shape}`;
    const baseline=evaluate(initial);assertFloorPlan(initial,baseline.model,label);
    const initialJson=JSON.stringify(initial);
    const floorOptions=recommendSupports(initial,{supportedFloor:3,evaluateState:evaluate});
    assert.equal(floorOptions.length,3);assert.equal(JSON.stringify(initial),initialJson,'Compare mutated caller');
    const floor=floorOptions.find(c=>c.applicable);
    assert.ok(floor,`${label}: no applicable floor alternative: ${floorOptions.flatMap(c=>c.conflicts.map(x=>x.message)).join('; ')}`);
    assert.deepEqual(unchangedInputs(floor.state),unchangedInputs(initial));
    const floorModel=evaluate(floor.state);assertFloorPlan(floor.state,floorModel.model,label+'/floor');
    const roofOptions=recommendSupports(floor.state,{supportedFloor:'roof',evaluateState:evaluate});
    assert.equal(roofOptions.length,3);
    const selected=roofOptions.find(c=>c.applicable);
    assert.ok(selected,`${label}: no applicable roof alternative: ${roofOptions.flatMap(c=>c.conflicts.map(x=>x.message)).join('; ')}`);
    assert.deepEqual(unchangedInputs(selected.state),unchangedInputs(initial));
    assert.ok(selected.state.supportLayout.assemblies.some(a=>a.supportedFloor==='roof'));
    const result=evaluate(selected.state);assertFloorPlan(selected.state,result.model,label+'/roof');
    assert.ok(Math.abs(result.model.balconyArea-baseline.model.balconyArea)<EPS,`${label}: changed balcony geometry`);
    assert.ok(result.model.regions.some(r=>r.application==='roof'));
    assert.equal(result.model.supports.structuralApproval,false);
    assert.equal(selected.structural.status,'NOT_EVALUATED');
    assert.equal(selected.quantities.evaluated,true);
    assert.deepEqual(loadState(saveState(selected.state)),selected.state);
    applied++;scenarios++;
  }
  assert.equal(scenarios,48);assert.equal(applied,48);
});

test('roof patterns work on a single occupied story and beams without post contacts retain explicit missing-support flags',()=>{
  for(const roof of ['gable','shed','flat','hip']){
    const state=fixture(roof,'length','width','partial');state.storyHeights=[108];state.recess.front.balconyFloor=null;
    const options=recommendSupports(state,{supportedFloor:'roof',evaluateState:evaluate});
    const chosen=options.find(c=>c.applicable&&c.state.supportLayout.assemblies.some(a=>a.kind==='beam_columns'));
    assert.ok(chosen,`${roof}: no one-story roof beam option`);
    const zeroColumns=cloneState(chosen.state);zeroColumns.supportLayout.assemblies.forEach(a=>{if(a.kind==='beam_columns')a.columns=[];});
    const unsupported=evaluate(zeroColumns);
    assert.ok(unsupported.model.supports.loadPath.flags.some(f=>/beam_support|unsupported|missing|floating/.test(f.type)),`${roof}: missing posts hidden`);
    assert.equal(unsupported.model.supports.structuralApproval,false);
  }
});
