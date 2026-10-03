import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build,cloneState,defaults} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {inspectSupportGeometry,independentOccupiedRectangles,unoccupiedProjectionArea,coplanarContactArea,roofSurfaceResidual,independentMeshAudit,convexIntersectionVolume} from './support-view-qa.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
function fixture(kind='beam_columns',partial=false) {
  const state=cloneState(defaults);state.storyHeights=[108,96,84];state.floorAxis='width';
  state.supportLayout.assemblies=[2,3].map(supportedFloor=>({id:`A${supportedFloor}`,supportedFloor,kind,axis:'length',position:108,start:partial?24:4.125,end:partial?300:355.875,...(kind==='bearing_wall'?{layup:'TL300S'}:{beam:{material:'glulam',width:8,depth:16},columns:[{id:`P${supportedFloor}a`,at:32,material:'generic_timber',width:6,depth:6},{id:`P${supportedFloor}b`,at:280,material:'generic_timber',width:6,depth:6}]})}));
  const model=build(state,catalog,joints),solids=buildSolids(model);return {model,solids};
}

test('independent physical audit verifies full-wall and beam slab contacts, bearing ends and aligned floors',()=>{
  for (const kind of ['bearing_wall','beam_columns']) {
    const {model,solids}=fixture(kind),before=JSON.stringify({model,solids}),audit=inspectSupportGeometry(model,solids);
    assert.equal(audit.valid,true,audit.errors.join('\n'));assert.equal(audit.bearingLines,2);assert.equal(audit.bearingSeams,2);assert.equal(audit.panelBays,4);assert.equal(audit.alignedPairs,1);
    assert.equal(JSON.stringify({model,solids}),before);
    if(kind==='beam_columns'){assert.equal(audit.postBeamContacts,4);assert.equal(audit.postBaseContacts,4);}
  }
});

test('partial supports touch slabs while preserving one global panel bay per floor',()=>{
  const {model,solids}=fixture('beam_columns',true),audit=inspectSupportGeometry(model,solids);
  assert.equal(audit.valid,true,audit.errors.join('\n'));assert.equal(audit.bearingLines,2);assert.equal(audit.bearingSeams,0);assert.equal(audit.panelBays,2);
  assert.ok(model.supports.bearingLines.every(line=>line.eligibleForPanelBays===false));
});

test('independent audit detects moved posts, unborne seams and mislabeled clear spans',()=>{
  const original=fixture();
  const moved=structuredClone(original),post=moved.solids.parts.find(p=>p.application==='column');post.vertices=post.vertices.map(p=>[p[0],p[1],p[2]+4]);
  assert.ok(inspectSupportGeometry(moved.model,moved.solids).errors.some(error=>error.includes('post top misses')));
  const unborne=structuredClone(original),seam=unborne.model.seams.find(s=>s.kind==='bearing_end_seam');seam.points=seam.points.map(p=>[p[0],p[1]+2,p[2]]);
  assert.ok(inspectSupportGeometry(unborne.model,unborne.solids).errors.some(error=>error.includes('seam misses bearing')));
  const mislabeled=structuredClone(original);mislabeled.model.supports.bays[0].clearPanelSpanIn+=2;
  assert.ok(inspectSupportGeometry(mislabeled.model,mislabeled.solids).errors.some(error=>error.includes('clear bearing-face span')));
});

const meshBox=(id,min,max)=>{
  const [x0,y0,z0]=min,[x1,y1,z1]=max;return {id,vertices:[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],triangles:[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]],volumeIn3:(x1-x0)*(y1-y0)*(z1-z0)};
};
function meshUnion(a,b,reverse=false){const offset=a.vertices.length;return {...a,vertices:[...a.vertices,...b.vertices],triangles:[...a.triangles,...b.triangles.map(t=>(reverse?[t[0],t[2],t[1]]:t).map(i=>i+offset))],volumeIn3:a.volumeIn3+(reverse?-1:1)*b.volumeIn3};}

test('actual projection rejects a support spanning an inset void despite four legal corners',()=>{
  const state=cloneState(defaults);state.recess.front={depth:36,segment:{start:48,width:108},balconyFloor:null,accessRequired:true};
  const occupied=independentOccupiedRectangles(state,4.125),bridge=meshBox('bridge',[8,24,80],[32,180,96]);
  assert.ok(Math.abs(unoccupiedProjectionArea(bridge,occupied)-24*108)<1e-5);
  const floor=meshUnion(meshBox('floor',[4.125,4.125,96],[355.875,48,102.875]),meshBox('other',[4.125,156,96],[355.875,211.875,102.875])),voidSupport=meshBox('void',[8,60,80],[32,140,96]);
  assert.equal(coplanarContactArea(voidSupport,floor),0);
});

test('roof contact oracle checks inside ridge transitions as well as footprint vertices',()=>{
  const state=cloneState(defaults),chord=meshBox('flat-chord',[100,0,92],[108,216,108]),residual=roofSurfaceResidual(chord,state);
  assert.ok(residual.maxResidual>=54-1e-5);assert.ok(residual.transitionSamples>0);
  const prism={id:'raked',application:'beam',thickness:16/Math.sqrt(1.25),polygon:[[100,4,110],[108,4,110],[108,108,162],[100,108,162]],extrusion:[0,0,-16],widthAxis:[1,0,0],operations:[]},raked=buildSolids({pieces:[prism]}).parts[0];
  assert.ok(roofSurfaceResidual(raked,state).maxResidual<1e-5);
  const roof=buildSolids({pieces:[{...prism,id:'roof',application:'roof',thickness:10/Math.sqrt(1.25),polygon:prism.polygon.map(p=>[p[0],p[1],p[2]+10]),extrusion:[0,0,-10]}]}).parts[0];
  assert.ok(Math.abs(coplanarContactArea(raked,roof)-8*104)<1e-5);
});

test('independent mesh audit rejects an inward component even when total volume is positive',()=>{
  const a=meshBox('large',[0,0,0],[12,12,12]),b=meshBox('small',[20,0,0],[22,2,2]),bad=meshUnion(a,b,true);
  assert.ok(bad.volumeIn3>0);assert.ok(independentMeshAudit(bad).errors.some(error=>error.includes('component volume')));
});

test('actual convex intersection volume distinguishes overlap from sloped contact with overlapping bounds',()=>{
  const a=meshBox('a',[0,0,0],[10,10,10]),b=meshBox('b',[8,0,0],[12,10,10]);assert.ok(Math.abs(convexIntersectionVolume(a,b)-200)<1e-5);
  const prism={id:'raked-contact',application:'beam',thickness:16/Math.sqrt(1.25),polygon:[[0,0,100],[100,0,150],[100,8,150],[0,8,100]],extrusion:[0,0,-16],widthAxis:[0,1,0],operations:[]},beam=buildSolids({pieces:[prism]}).parts[0],post=buildSolids({pieces:[{id:'post',application:'column',thickness:112,polygon:[[47,1,112],[53,1,112],[53,7,112],[47,7,112]],extrusion:[0,0,-112],widthAxis:[1,0,0],clipPlanes:[{normal:[-.5,0,1],constant:84}],operations:[]}]}).parts[0];
  assert.ok(Math.max(...post.vertices.map(p=>p[2]))>Math.min(...beam.vertices.map(p=>p[2])));assert.ok(convexIntersectionVolume(post,beam)<1e-5);assert.ok(coplanarContactArea(post,beam)>35.99);
});
