import {test} from 'node:test';
import assert from 'node:assert/strict';
import {viewerOwnerFloorNumber,viewerPieceVisible,viewerMaterialColor,viewerPartSelected,viewerSelectionDetails,viewerSupportOverlays,viewerSupportDisplayOffset,sectionCap,supportStoryVisibilityNote} from './viewer.mjs';
import {independentMeshAudit,sectionBoundaryArea,capTriangleArea} from './support-view-qa.mjs';

const box = (id,min,max,extra={}) => {
  const [x0,y0,z0]=min,[x1,y1,z1]=max;
  return {id,vertices:[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],triangles:[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]],volumeIn3:(x1-x0)*(y1-y0)*(z1-z0),...extra};
};

test('support ownership is the occupied floor below the supported slab',()=>{
  for (const application of ['bearing_wall','beam','column','keep_open']) for (const storyIndex of [0,1,2]) {
    const item={application,storyIndex,supportedFloor:storyIndex+2};
    assert.equal(viewerOwnerFloorNumber(item),storyIndex+1);
    assert.equal(viewerPieceVisible(item,{floorMode:'all'}),true);
    assert.equal(viewerPieceVisible(item,{floorMode:'only',floorLevel:storyIndex}),false);
    assert.equal(viewerPieceVisible(item,{floorMode:'through',floorLevel:storyIndex-1}),true);
    assert.equal(viewerPieceVisible(item,{floorMode:'through',floorLevel:storyIndex-2}),false);
  }
  assert.match(supportStoryVisibilityNote,/Floor N−1/);
  assert.equal(viewerOwnerFloorNumber({application:'floor',storyIndex:0}),2);
  assert.equal(viewerPieceVisible({application:'floor',storyIndex:0},{floorMode:'only',floorLevel:0}),true);
  assert.equal(viewerPieceVisible({application:'roof'},{floorMode:'through',floorLevel:2}),false);
  assert.equal(viewerPieceVisible({application:'roof'},{floorMode:'all',roofVisible:false}),false);
});

test('material colors distinguish timber and separate part/assembly selection IDs',()=>{
  const glulam={id:'B',material:'glulam',application:'beam',supportAssemblyId:'A'},generic={...glulam,id:'P',material:'generic_timber',application:'column'};
  assert.notEqual(viewerMaterialColor(glulam),viewerMaterialColor(generic));
  assert.notEqual(viewerMaterialColor(glulam),viewerMaterialColor({id:'W',application:'wall',material:'clt'}));
  assert.equal(viewerMaterialColor(glulam,{cap:true}),viewerMaterialColor(glulam));
  assert.equal(viewerPartSelected(glulam,'B'),true);assert.equal(viewerPartSelected(glulam,'A'),false);assert.equal(viewerPartSelected(glulam,null,'A'),true);assert.equal(viewerPartSelected(glulam,null),false);
  assert.equal(viewerMaterialColor(glulam,{selectedSupportAssemblyId:'A'}),viewerMaterialColor(generic,{selectedSupportAssemblyId:'A'}));
  assert.equal(viewerPartSelected(glulam,'other'),false);
  assert.equal(viewerPartSelected({id:'A',application:'wall'},null,'A'),false);
  assert.equal(viewerPartSelected({...glulam,supportAssemblyId:'W001'},'W001'),false);
});

test('keep-open overlays clone the footprint, have no volume, and filter by occupied story',()=>{
  const zone={id:'Z',story:2,storyIndex:1,x:20,y:30,width:80,depth:40,minHeadroomIn:84,baseZ:114.875};
  const model={supports:{keepOpenZones:[zone]}};const before=JSON.stringify(model),[overlay]=viewerSupportOverlays(model);
  assert.equal(overlay.application,'keep_open');assert.equal(overlay.volumeIn3,null);assert.equal(overlay.outlineOnly,true);assert.equal(overlay.points.length,4);
  assert.deepEqual(overlay.points[2],[100,70,114.875]);
  assert.equal(viewerPieceVisible(overlay,{floorMode:'through',floorLevel:-1}),false);
  assert.equal(viewerPieceVisible(overlay,{floorMode:'through',floorLevel:0}),true);
  overlay.points[0][0]=99;assert.equal(JSON.stringify(model),before);
  assert.deepEqual(viewerSupportOverlays({supports:{keepOpenZones:[]}}),[]);
});

test('exploded supports move as one assembly without modifying solids or quantities',()=>{
  const beam=box('B',[10,50,90],[110,56,108],{application:'beam',supportAssemblyId:'A'}),post=box('P',[18,50,0],[24,56,90],{application:'column',supportAssemblyId:'A'}),other=box('Q',[210,50,0],[216,56,90],{application:'column',supportAssemblyId:'C'});
  const parts=[beam,post,other],bounds={min:[0,0,0],max:[300,200,220]},before=JSON.stringify(parts);
  assert.deepEqual(viewerSupportDisplayOffset(beam,parts,bounds),viewerSupportDisplayOffset(post,parts,bounds));
  assert.notDeepEqual(viewerSupportDisplayOffset(beam,parts,bounds),viewerSupportDisplayOffset(other,parts,bounds));
  assert.equal(viewerSupportDisplayOffset({...beam,application:'floor'},parts,bounds),null);
  assert.equal(JSON.stringify(parts),before);
});

test('support section caps match independently integrated mesh boundaries without quantity changes',()=>{
  for (const application of ['bearing_wall','beam','column']) {
    const part=box(application,[4.125,19.5,0],[132.125,26.375,108],{application,material:application==='bearing_wall'?'clt':'glulam'}),before=JSON.stringify(part);
    assert.equal(independentMeshAudit(part).valid,true);
    for (const fraction of [.237,.481,.613]) {
      const plane=4.125+128*fraction,cap=sectionCap(part,plane);
      assert.ok(cap);assert.ok(Math.abs(capTriangleArea(cap)-sectionBoundaryArea(part,plane))<1e-5);cap.dispose();
    }
    assert.equal(sectionCap(part,4.125),null);assert.equal(sectionCap(part,132.125),null);
    assert.equal(JSON.stringify(part),before);
    assert.equal(independentMeshAudit({...part,triangles:part.triangles.slice(1)}).valid,false);
    assert.equal(independentMeshAudit({...part,vertices:part.vertices.map((p,i)=>i===0?[NaN,p[1],p[2]]:p)}).valid,false);
  }
});

test('selection metadata distinguishes target and generated IDs',()=>{
  const zone=viewerSelectionDetails({ownerId:'W001',outline:{id:'W001',application:'keep_open'}}),panel=viewerSelectionDetails({ownerId:'W001',part:{id:'W001',application:'wall'}}),support=viewerSelectionDetails({ownerId:'beam-A',part:{id:'beam-A',application:'beam',supportAssemblyId:'W001',supportedFloor:'roof',targetKind:'roof',ownerStoryIndex:2,roofFaceId:'hip-low',roofSegmentIndex:1}});
  assert.equal(zone.kind,'support_zone');assert.equal(panel.kind,'piece');assert.equal(support.kind,'support_part');assert.equal(support.assemblyId,'W001');assert.equal(support.supportedFloor,'roof');assert.equal(support.ownerStoryIndex,2);assert.equal(support.roofFaceId,'hip-low');assert.equal(support.roofSegmentIndex,1);
  assert.equal(viewerSelectionDetails(null),null);
});

test('roof support ownership preserves roof display preference and slab-only semantics',()=>{
  for (const application of ['bearing_wall','beam','column']) {
    const support={application,supportedFloor:'roof',targetKind:'roof',ownerStoryIndex:2,storyIndex:2};
    assert.equal(viewerOwnerFloorNumber(support),3);
    assert.equal(viewerPieceVisible(support,{floorMode:'all',roofVisible:false}),true);
    assert.equal(viewerPieceVisible(support,{floorMode:'through',floorLevel:1,roofVisible:true}),true);
    assert.equal(viewerPieceVisible(support,{floorMode:'through',floorLevel:0}),false);
    assert.equal(viewerPieceVisible(support,{floorMode:'only',floorLevel:1}),false);
  }
  assert.equal(viewerPieceVisible({application:'roof'},{floorMode:'all',roofVisible:false}),false);
  assert.equal(viewerPieceVisible({application:'column',supportedFloor:'roof',ownerStoryIndex:0},{floorMode:'through',floorLevel:-1}),true);
});
