import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildSolids,validateSolid} from './solid.mjs';
import fs from 'node:fs';
import {defaults,build} from './model.mjs';

const thicknesses=[4.125,6.875,9.625];
const near=(actual,expected,tol=1e-7)=>assert.ok(Math.abs(actual-expected)<=tol*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const rect=(x0,x1,y0,y1,z=0)=>[[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z]];
const panel=(id,polygon,thickness,operations=[],extra={})=>({id,application:'wall',layup:'fixture',thickness,polygon,extrusion:[0,0,-thickness],widthAxis:[1,0,0],operations,source:{source_id:'manual',pdf_page:30},status:'conceptual',...extra});
const cut=(id,start,end,depthStart,depthEnd,kind='half_lap')=>({id,kind,start,end,depthStart,depthEnd,source:{source_id:'manual'},status:'conceptual'});
function assertHealthy(result){
  for(const part of result.parts){const diagnostics=validateSolid(part);assert.equal(diagnostics.valid,true,`${part.id}: ${diagnostics.errors.join('; ')}`);assert.equal(diagnostics.boundaryEdgeCount,0);assert.equal(diagnostics.nonManifoldEdgeCount,0);assert.equal(diagnostics.inconsistentEdgeCount,0);assert.ok(part.volumeIn3>0);}
}
function transformPoint(p,axis){return axis==='length'?p:[p[1],p[0],p[2]];}
function ridgeTransform(piece,axis){
  return {...piece,polygon:piece.polygon.map(p=>transformPoint(p,axis)),solidPolygon:piece.solidPolygon?.map(p=>transformPoint(p,axis)),extrusion:transformPoint(piece.extrusion,axis),widthAxis:transformPoint(piece.widthAxis,axis),clipPlanes:piece.clipPlanes?.map(p=>({...p,normal:transformPoint(p.normal,axis)}))};
}

test('closed oriented uncut prisms: all three catalog thicknesses and both ridge axes',()=>{
  for(const thickness of thicknesses)for(const axis of ['length','width']){
    const piece=ridgeTransform(panel('P',rect(-12,80,0,108),thickness),axis),result=buildSolids({pieces:[piece]});
    assertHealthy(result);near(result.totals.cltVolumeIn3,92*108*thickness);near(result.totals.removedVolumeIn3,0);assert.equal(result.parts[0].source.pdf_page,30);assert.equal(result.structuralApproval,false);
  }
});

test('ideal zero-clearance kernel fixture fills its overlap with no added volume',()=>{
  for(const thickness of thicknesses)for(const axis of ['length','width']){
    const a=panel('A',rect(0,92,0,108),thickness,[cut('A-right',88,92,0,.5)],{solidPolygon:rect(0,92,0,108)});
    const b=panel('B',rect(88,180,0,108),thickness,[cut('B-left',88,92,.5,1)],{solidPolygon:rect(88,180,0,108)});
    const result=buildSolids({pieces:[a,b].map(p=>ridgeTransform(p,axis))});assertHealthy(result);
    near(result.totals.cltVolumeIn3,180*108*thickness);near(result.totals.removedVolumeIn3,4*108*thickness);
    for(const part of result.parts)near(part.removedVolumeIn3,4*108*thickness/2);
    const leftBounds=result.parts[0].vertices.filter(p=>p[axis==='length'?0:1]>88+1e-7);
    const rightBounds=result.parts[1].vertices.filter(p=>p[axis==='length'?0:1]<92-1e-7);
    assert.ok(leftBounds.every(p=>p[2]<=-thickness/2+1e-7));assert.ok(rightBounds.every(p=>p[2]>=-thickness/2-1e-7));
  }
});

test('two edge recesses and overlapping cut operations count actual union volume once',()=>{
  for(const thickness of thicknesses){
    const operations=[cut('left',0,4,0,.75/thickness,'recess'),cut('right',88,92,0,.75/thickness,'recess')];
    const result=buildSolids({pieces:[panel('P',rect(0,92,0,108),thickness,operations)]});assertHealthy(result);
    near(result.totals.removedVolumeIn3,2*4*108*.75);
    const duplicate=buildSolids({pieces:[panel('P',rect(0,92,0,108),thickness,[...operations,cut('overlap',0,2,0,.75/thickness,'recess')])]});assertHealthy(duplicate);near(duplicate.totals.cltVolumeIn3,result.totals.cltVolumeIn3);
  }
});

test('convex gables and clipping through machined strips produce conforming closed surfaces',()=>{
  const polygon=[[0,0,0],[12,0,0],[12,10,0],[6,16,0],[0,10,0]];
  for(const thickness of thicknesses)for(const axis of ['length','width']){
    const piece=panel('G',polygon,thickness,[cut('left',0,4,0,.5),cut('recess',8,12,0,.75/thickness,'recess')],{application:'gable',clipPlanes:[{normal:[1,1,0],constant:18}]});
    const result=buildSolids({pieces:[ridgeTransform(piece,axis)]});assertHealthy(result);
    const part=result.parts[0];assert.ok(part.vertices.every(p=>p[0]+p[1]<=18+1e-7));assert.ok(part.baseVolumeIn3>part.volumeIn3);assert.ok(part.removedVolumeIn3>0);
  }
});

test('a source-shaped triangular raw blank excludes triangular waste from machining',()=>{
  const triangle=[[0,0,0],[12,0,0],[0,12,0]],thickness=4;
  const result=buildSolids({pieces:[panel('G',triangle,thickness,[cut('profile',0,4,0,.5)])]});assertHealthy(result);
  near(result.parts[0].baseVolumeIn3,72*4);near(result.parts[0].removedVolumeIn3,(12*4-4*4/2)*2);
});

test('sheared sloped roof has normal thickness and clips its ridge bevel',()=>{
  for(const thickness of thicknesses)for(const axis of ['length','width']){
    const k=.5,cos=1/Math.sqrt(1+k*k),polygon=[[0,0,10],[92,0,10],[92,120,70],[0,120,70]],extrusion=[0,0,-thickness/cos];
    const piece=panel('R',polygon,thickness,[cut('recess',0,4,0,.75/thickness,'recess')],{application:'roof',extrusion,clipPlanes:[{normal:[0,1,0],constant:118}]});
    const result=buildSolids({pieces:[ridgeTransform(piece,axis)]});assertHealthy(result);
    near(result.parts[0].baseVolumeIn3,92*118*thickness/cos);near(result.parts[0].removedVolumeIn3,4*118*.75/cos);
  }
});

test('multiple sloped planes and depth boundaries handle vertices exactly on clipping planes',()=>{
  const piece=panel('P',rect(0,10,0,10),4,[cut('notch',4,8,.25,.75)],{clipPlanes:[{normal:[1,1,0],constant:12},{normal:[-1,0,0],constant:-2},{normal:[0,0,-1],constant:3}]});
  const result=buildSolids({pieces:[piece]});assertHealthy(result);
  const part=result.parts[0];assert.ok(part.vertices.every(p=>p[0]+p[1]<=12+1e-7&&p[0]>=2-1e-7&&p[2]>=-3-1e-7));
  near(part.baseVolumeIn3,48*3);near(part.preMachiningVolumeIn3,48*3);near(part.rawExtrusionVolumeIn3,100*4);near(part.removedVolumeIn3,24*2);
});

test('separate conceptual spline solids and unresolved outlines never infer plywood thickness',()=>{
  const seam={id:'J1',participants:[{pieceId:'A'},{panelId:'B'}],source:{source_id:'manual',pdf_page:32},splineSpec:{id:'SP1',jointId:'J1',polygon:rect(0,7.75,0,108),extrusion:null,widthAxis:[1,0,0],thickness:null,status:'unresolved'}};
  const unresolved=buildSolids({pieces:[],seams:[seam]});assert.equal(unresolved.parts.length,0);assert.equal(unresolved.outlines.length,1);assert.equal(unresolved.totals.splineVolumeIn3,null);assert.equal(unresolved.totals.splineSheetCount,null);assert.equal(unresolved.outlines[0].volumeIn3,null);assert.deepEqual(unresolved.outlines[0].participantIds,['A','B']);assert.deepEqual(unresolved.outlines[0].points[0],unresolved.outlines[0].points.at(-1));
  const known={...seam,splineSpec:{...seam.splineSpec,thickness:.5,extrusion:[0,0,-.5],status:'conceptual'}};
  const result=buildSolids({pieces:[],seams:[known]});assertHealthy(result);assert.equal(result.parts[0].material,'plywood');assert.equal(result.parts[0].status,'conceptual');near(result.totals.cltVolumeIn3,0);near(result.totals.splineVolumeIn3,7.75*108*.5);
  const mixed=buildSolids({pieces:[],seams:[known,{...seam,id:'J2',splineSpec:{...seam.splineSpec,id:'SP2'}}]});assert.equal(mixed.totals.splineVolumeIn3,null);near(mixed.totals.knownSplineVolumeIn3,7.75*108*.5);
});

test('geometry is deterministic, input is unchanged, and invalid physical inputs fail explicitly',()=>{
  const fixture={pieces:[panel('P',rect(0,92,0,108),4.125,[cut('edge',88,92,0,.5)],{clipPlanes:[{normal:[1,1,0],constant:150}]})]},before=JSON.stringify(fixture),first=buildSolids(fixture);
  for(let i=0;i<8;i++)assert.deepEqual(buildSolids(fixture),first);assert.equal(JSON.stringify(fixture),before);
  for(const change of [{extrusion:[0,0,0]},{widthAxis:[2,0,0]},{operations:[cut('bad',0,4,0,2)]},{polygon:[[0,0,0],[10,0,0],[10,10,1],[0,10,0]]},{polygon:[[0,0,0],[10,0,0],[5,5,0],[10,10,0],[0,10,0]]}])assert.throws(()=>buildSolids({pieces:[{...fixture.pieces[0],...change}]}));
});

test('solid diagnostics reject open, reversed and degenerate triangle meshes',()=>{
  const part=buildSolids({pieces:[panel('P',rect(0,10,0,8),4)]}).parts[0];
  assert.equal(validateSolid({...part,triangles:part.triangles.slice(1)}).valid,false);
  assert.equal(validateSolid({...part,triangles:part.triangles.map(t=>[t[0],t[2],t[1]])}).valid,false);
  assert.equal(validateSolid({...part,triangles:[...part.triangles,[0,0,1]]}).valid,false);
  assert.equal(validateSolid({...part,volumeIn3:part.volumeIn3+10}).valid,false);
  const small=buildSolids({pieces:[panel('Q',rect(20,22,0,2),2)]}).parts[0],offset=part.vertices.length;
  const reversedComponent={...part,vertices:[...part.vertices,...small.vertices],triangles:[...part.triangles,...small.triangles.map(t=>[t[0]+offset,t[2]+offset,t[1]+offset])],volumeIn3:part.volumeIn3-small.volumeIn3};
  const diagnostic=validateSolid(reversedComponent);assert.equal(diagnostic.valid,false);assert.equal(diagnostic.inwardComponentCount,1);
});

test('arbitrary world-frame rotations and translations preserve cut volumes and closed topology',()=>{
  const angle=.731,c=Math.cos(angle),s=Math.sin(angle),translate=[450,-123,70];
  const rotate=p=>{const [x,y,z]=p;return [c*x-s*y,s*c*x+c*c*y-s*z,s*s*x+c*s*y+c*z];};
  const position=p=>rotate(p).map((v,i)=>v+translate[i]);
  const original=panel('P',[[0,0,0],[20,0,0],[20,14,0],[0,22,0]],6.875,[cut('lap',2,6,0,.5),cut('recess',16,20,0,.75/6.875,'recess')],{clipPlanes:[{normal:[1,1,0],constant:25},{normal:[0,0,-1],constant:5.5}]});
  const widthAxis=rotate(original.widthAxis),offset=widthAxis.reduce((n,x,i)=>n+x*translate[i],0);
  const moved={...original,polygon:original.polygon.map(position),extrusion:rotate(original.extrusion),widthAxis,operations:original.operations.map(o=>({...o,start:o.start+offset,end:o.end+offset})),clipPlanes:original.clipPlanes.map(p=>{const normal=rotate(p.normal);return {...p,normal,constant:p.constant+normal.reduce((n,x,i)=>n+x*translate[i],0)};})};
  const a=buildSolids({pieces:[original]}),b=buildSolids({pieces:[moved]});assertHealthy(a);assertHealthy(b);near(a.totals.cltVolumeIn3,b.totals.cltVolumeIn3);near(a.totals.removedVolumeIn3,b.totals.removedVolumeIn3);
});

test('deterministic varied clipping and strip intersections leave no open or degenerate surfaces',()=>{
  let seed=481516;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<72;i++){
    const w=8+random()*30,h0=8+random()*30,h1=8+random()*30,t=thicknesses[i%3],start=w*(.1+random()*.2),end=w*(.6+random()*.2);
    const piece=panel(`P${i}`,[[0,0,0],[w,0,0],[w,h0,0],[0,h1,0]],t,[cut('lap',start,end,0,.5),cut('recess',w*.8,w,0,.75/t,'recess')],{clipPlanes:[{normal:[1,.35,0],constant:w*.8+Math.max(h0,h1)*.15},{normal:[0,0,-1],constant:t*.85}]});
    const result=buildSolids({pieces:[piece]});assertHealthy(result);assert.ok(result.parts[0].volumeIn3<=result.parts[0].preMachiningVolumeIn3+1e-7);assert.ok(result.parts[0].preMachiningVolumeIn3<=result.parts[0].rawExtrusionVolumeIn3+1e-7);
  }
});

test('live model integration covers every roof, ridge axis, joint, layup and single/multiple storeys',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const ply of ['TL300S','TL500S','TL700S'])for(const storyHeights of [[108],[108,96]]){
    let buttVolume;
    for(const joint of ['butt','half_lap','recessed_spline']){
      const state={...defaults,roof,pitch:roof==='flat'?0:6,ridge,wallPly:ply,roofPly:ply,floorPly:ply,storyHeights,joint,splineThickness:joint==='recessed_spline'?.5:null},model=build(state,catalog,joints),result=buildSolids(model);
      assertHealthy(result);assert.equal(result.warnings.length,0);assert.equal(result.parts.filter(p=>p.material==='clt').length,model.pieces.length);assert.ok(result.totals.cltVolumeIn3>0);
      if(joint==='butt'){buttVolume=result.totals.cltVolumeIn3;near(result.totals.removedVolumeIn3,0);}
      if(joint==='half_lap')assert.ok(result.totals.cltVolumeIn3<buttVolume,'Source shoulder gaps must remove material from the ideal zero-clearance envelope');
      if(joint==='recessed_spline'){assert.ok(result.parts.some(p=>p.material==='plywood'));assert.ok(result.totals.splineVolumeIn3>0);assert.ok(result.totals.removedVolumeIn3>0);}
    }
  }
});

test('live default and ridge toggle retain physical recesses while unknown spline quantities stay null',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
  for(const ridge of ['length','width']){
    const model=build({...defaults,ridge,splineThickness:null},catalog,joints),result=buildSolids(model);assertHealthy(result);assert.equal(result.parts.length,model.pieces.length);assert.equal(result.outlines.length,model.seams.filter(s=>s.splineSpec).length);assert.equal(result.totals.splineVolumeIn3,null);assert.ok(result.totals.removedVolumeIn3>0);assert.ok(result.outlines.every(o=>o.volumeIn3===null&&o.thickness===null&&o.status==='unresolved'));
  }
});


test('default nominal plywood has physical volume, traceable fit metadata and a zero-clearance warning',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
  const m=build(defaults,catalog,joints),s=buildSolids(m);assertHealthy(s);assert.equal(s.geometryRevision,'source-clearance-1');
  const splines=s.parts.filter(p=>p.material==='plywood');assert.equal(splines.length,m.seams.length);assert.ok(s.totals.splineVolumeIn3>0);
  for(const p of splines){assert.equal(p.thicknessSource.kind,'nominal_assumption');assert.equal(p.plywoodActualThicknessStatus,'unverified');assert.equal(p.fabricationStatus,'unresolved');near(p.residualDepthClearanceIn,0);near(p.fit.horizontalClearanceIn,.1875);}
  assert.ok(s.warnings.some(w=>w.includes('zero nominal plywood/recess depth clearance')));near(s.totals.splineVolumeIn3,m.joint.plywoodSplineVolumeIn3);
});
