import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build,cloneState,defaults,loadState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {footprintPreset,effectiveEnclosure,enclosureEdges,footprintAreaIn2,pushEnclosureWall} from './footprint.mjs';
import {viewerWallHandleSpecs,viewerWallGestureRebase,viewerSelectedWallHandleSize,viewerExteriorSegmentMetadata,viewerSelectionDetails,viewerMaterialColor,sectionCap} from './viewer.mjs';
import {comparisonPlanGeometry,supportPlanSvg} from './comparison-preview.mjs';
import {comparisonCandidateSummary} from './comparison-ui.mjs';
import {projectedArea,independentMeshAudit,sectionBoundaryArea,capTriangleArea} from './support-view-qa.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));

function fixture(kind,roof='gable'){
 let state=footprintPreset(cloneState(defaults),kind);Object.assign(state,{storyHeights:[108,96],joint:'butt',roof,pitch:roof==='flat'?0:6,wallPly:'TL300S',floorAxis:'length'});
 state.supportLayout.assemblies=[{id:'interior-wall',kind:'bearing_wall',supportedFloor:2,axis:'width',position:72,start:4.125,end:state.width-4.125,layup:'TL300S'},
  {id:'roof-beam',kind:'beam_columns',supportedFloor:'roof',axis:'width',position:72,start:4.125,end:state.width-4.125,beam:{material:'glulam',width:8,depth:16},columns:[{id:'roof-post-a',at:24,material:'generic_timber',width:6,depth:6},{id:'roof-post-b',at:state.width-24,material:'generic_timber',width:6,depth:6}]}];
 state.supportLayout.keepOpenZones=[{id:'reserved',story:2,x:100,y:30,width:24,depth:24,minHeadroomIn:null}];
 const model=build(state,catalog,joints),solids=buildSolids(model);return {state,model,solids,quantities:materialQuantities(model,solids)};
}

test('L and stepped support cards show actual enclosure, occupied cells and raw member footprints across all roofs',()=>{
 for(const kind of ['l','step'])for(const roof of ['gable','shed','flat','hip']){
  const f=fixture(kind,roof),before=JSON.stringify(f),plan=comparisonPlanGeometry({...f,supportedFloor:'roof'}),outline=effectiveEnclosure(f.state),edges=enclosureEdges(f.state);
  assert.deepEqual(plan.exteriorOutline,outline);assert.equal(plan.exteriorEdges.length,edges.length);assert.ok(projectedArea(outline)<f.state.length*f.state.width);
  assert.equal(plan.keepOpen.length,1);assert.ok(plan.occupied.length>1);const physical=f.solids.parts.filter(p=>p.supportedFloor==='roof'&&['beam','column','bearing_wall'].includes(p.application));assert.equal(plan.members.length,physical.length);
  for(const member of plan.members){const original=physical.find(p=>(p.pieceId??p.id)===member.id);assert.ok(original);assert.ok(Math.abs(projectedArea(member.polygon)-projectedArea(original.footprintPolygon??member.polygon))<1e-7);}
  const svg=supportPlanSvg({plan,selectedExteriorSegmentId:edges[0].id});assert.ok(svg.includes('data-exterior-outline="true"'));assert.ok(svg.includes(`data-exterior-segment-id="${edges[0].id}"`));assert.ok(svg.includes('data-structural-approval="false"'));assert.equal(JSON.stringify(f),before);
 }
});

test('shape wall handles and physical picks identify the actual stable segment without changing quantities',()=>{
 const f=fixture('l'),before=JSON.stringify(f),edges=enclosureEdges(f.state),handles=viewerWallHandleSpecs(f.model),exterior=handles.filter(h=>h.kind==='exterior_wall');
 assert.equal(exterior.length,edges.length);assert.equal(handles.filter(h=>h.kind==='interior_wall').length,1);
 for(const edge of edges){const handle=exterior.find(h=>h.segmentId===edge.id);assert.deepEqual(handle.p.slice(0,2),edge.start.map((value,i)=>(value+edge.end[i])/2));assert.deepEqual(handle.axis.slice(0,2),edge.inwardNormal);assert.equal(handle.length,edge.length);}
 for(const piece of f.model.pieces.filter(p=>p.application==='wall')){
  const part=f.solids.parts.find(p=>(p.pieceId??p.id)===piece.id),metadata=viewerExteriorSegmentMetadata({...part,...piece},f.state),detail=viewerSelectionDetails({ownerId:piece.id,part:{...part,...metadata}});
  assert.equal(detail.id,piece.id);assert.equal(detail.exteriorSegmentId,piece.exteriorSegmentId);assert.equal(detail.exteriorSegmentLengthIn,piece.exteriorSegmentLengthIn);
  assert.equal(viewerMaterialColor({...part,...metadata},{selectedExteriorSegmentId:detail.exteriorSegmentId}),0xe5a571);
 }
 assert.equal(JSON.stringify(f),before);
});

test('composed setback wall handles contain real facades and returns rather than removed outer walls',()=>{
 const f=fixture('step');f.state.recess.front={depth:24,segment:{start:54,width:54},balconyFloor:null,accessRequired:true};
 const model=build(f.state,catalog,joints),edges=enclosureEdges(f.state),handles=viewerWallHandleSpecs(model).filter(h=>h.kind==='exterior_wall');
 assert.equal(handles.length,edges.length);const facade=edges.find(e=>e.recessEnd==='front'&&e.recessPart==='facade'),lowReturn=edges.find(e=>e.recessEnd==='front'&&e.recessField==='segment.start');assert.ok(facade);assert.ok(lowReturn);assert.ok(handles.some(h=>h.segmentId===facade.id));assert.ok(handles.some(h=>h.segmentId===lowReturn.id));
 for(const handle of handles){const edge=edges.find(e=>e.id===handle.segmentId&&e.index===handle.index);assert.ok(edge);assert.deepEqual(handle.p.slice(0,2),edge.start.map((value,i)=>(value+edge.end[i])/2));}
 const edited=pushEnclosureWall(f.state,facade.id,6);assert.notEqual(edited.recess.front.depth,f.state.recess.front.depth);
});

test('west, south, east and niche wall gestures follow the cursor across canonical origin rebases',()=>{
 const state=footprintPreset(cloneState(defaults),'step'),edges=enclosureEdges(state),before=JSON.stringify(state);
 const selected=[edges.find(e=>e.perpendicularAxis==='x'&&e.position===0),edges.find(e=>e.perpendicularAxis==='y'&&e.position===0),edges.find(e=>e.perpendicularAxis==='x'&&e.position===state.length),edges.find(e=>e.perpendicularAxis==='x'&&e.position>0&&e.position<state.length)];
 assert.equal(selected.length,4);assert.ok(selected.every(Boolean));
 for(const edge of selected)for(const offsetIn of [6,-6]){
  const spec=viewerWallHandleSpecs({state}).find(h=>h.segmentId===edge.id),next=pushEnclosureWall(state,edge.id,offsetIn),rebase=viewerWallGestureRebase(spec,{offsetIn},next),nextEdge=enclosureEdges(next).find(e=>e.id===edge.id),coordinate=edge.perpendicularAxis==='x'?0:1;
  assert.equal(nextEdge.position+rebase[coordinate],edge.position+offsetIn*edge.inwardNormal[coordinate]);
  for(let index=0;index<state.footprint.vertices.length;index++){
   const pushed=index===edge.index||index===(edge.index+1)%state.footprint.vertices.length;
   assert.deepEqual(next.footprint.vertices[index].map((v,i)=>v+rebase[i]),state.footprint.vertices[index].map((v,i)=>v+(pushed?offsetIn*edge.inwardNormal[i]:0)));
  }
 }
 assert.equal(JSON.stringify(state),before);
});

test('legacy inset returns map their physical source regions to actual selected walls without changing legacy geometry',()=>{
 const state=loadState(fs.readFileSync(new URL('../qa/rebuild/design-before-guided-refresh.json',import.meta.url),'utf8')),model=build(state,catalog,joints),solids=buildSolids(model),before=JSON.stringify({state,model,solids});
 for(const piece of model.pieces.filter(p=>/^story-\d+-return-/.test(p.regionId))){
  const part=solids.parts.find(p=>p.pieceId===piece.id),match=/^story-\d+-return-(front|back)-(low|high)$/.exec(piece.regionId),edge=enclosureEdges(state).find(e=>e.recessEnd===match[1]&&e.recessField===(match[2]==='low'?'segment.start':'segment.width'));
  assert.equal(piece.exteriorSegmentId,undefined);const metadata=viewerExteriorSegmentMetadata(part,state);assert.equal(metadata.exteriorSegmentId,edge.id);assert.equal(metadata.exteriorSegmentLengthIn,edge.length);assert.equal(metadata.recessPart,'return');assert.equal(metadata.recessField,edge.recessField);
  assert.equal(viewerSelectionDetails({ownerId:piece.id,part:{...part,...metadata}}).id,piece.id);
 }
 assert.equal(JSON.stringify({state,model,solids}),before);
});

test('selected wall handles stay legible on 200-pixel canvases and remain bounded on desktop zooms',()=>{
 for(const canvasHeight of [200,844,1200])for(const zoom of [.08,1,24]){
  const size=viewerSelectedWallHandleSize({baseRadius:4.32,frustumHeight:600,zoom,canvasHeight});
  assert.ok(size.markerRadiusCss>=10&&size.markerRadiusCss<=14);assert.ok(size.labelWidthCss>=72&&size.labelWidthCss<=96);assert.ok(size.labelHeightCss>=36&&size.labelHeightCss<=48);
  assert.ok(Math.abs(size.markerRadius/size.worldPerCssPixel-size.markerRadiusCss)<1e-8);assert.ok(Math.abs(size.labelWidth/size.worldPerCssPixel-size.labelWidthCss)<1e-8);
 }
});

test('summary area is the polygon area and custom closed-solid caps preserve physical data',()=>{
 const baseline=fixture('l'),candidate=fixture('step'),summary=comparisonCandidateSummary(candidate,{kind:'combined',baseline});
 assert.equal(summary.facts.find(f=>f.label==='Footprint change').value,`${Math.round((footprintAreaIn2(candidate.state)-footprintAreaIn2(baseline.state))/144)>0?'+':''}${Math.round((footprintAreaIn2(candidate.state)-footprintAreaIn2(baseline.state))/144)} ft²`);
 const before=JSON.stringify(candidate);let caps=0;
 // A noncentral plane avoids coinciding with production face-center vertices;
 // the independent boundary integral intentionally integrates transverse edges.
 for(const part of candidate.solids.parts){assert.equal(independentMeshAudit(part).valid,true);const xs=part.vertices.map(p=>p[0]),cut=Math.min(...xs)+(Math.max(...xs)-Math.min(...xs))*.371,cap=sectionCap(part,cut);if(!cap)continue;const expected=sectionBoundaryArea(part,cut);assert.ok(Math.abs(capTriangleArea(cap)-expected)<Math.max(1e-5,expected*1e-5),part.id);cap.dispose();caps++;}
 assert.ok(caps>10);assert.equal(JSON.stringify(candidate),before);
});
