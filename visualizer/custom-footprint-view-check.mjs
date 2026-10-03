// Independent proposal/view evidence. Run from any directory with Node.
// Geometry, quantities and canonical state remain unchanged by view construction.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build,cloneState,defaults} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {footprintPreset,effectiveEnclosure,enclosureEdges,footprintAreaIn2,pushEnclosureWall} from './footprint.mjs';
import {comparisonPlanGeometry,supportPlanSvg} from './comparison-preview.mjs';
import {viewerWallHandleSpecs,viewerWallGestureRebase,viewerExteriorSegmentMetadata,viewerSelectionDetails,sectionCap} from './viewer.mjs';
import {independentMeshAudit,projectedArea,sectionBoundaryArea,capTriangleArea} from './support-view-qa.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const destination=new URL('../qa/rebuild/',import.meta.url);
const css=fs.readFileSync(new URL('./comparison-ui.css',import.meta.url),'utf8');
const result={completed:false,errors:[],checks:[],gestures:[],artifacts:[]};
fs.mkdirSync(destination,{recursive:true});

function fixture(kind,roof,axis){
 const state=footprintPreset(cloneState(defaults),kind);
 Object.assign(state,{storyHeights:[108,96],joint:'butt',roof,pitch:roof==='flat'?0:6,wallPly:'TL300S',floorAxis:'length'});
 // Both beam directions fit the actual occupied wing, rather than its envelope.
 const position=axis==='width'?72:36,end=axis==='width'?state.width-4.125:state.length-4.125;
 state.supportLayout.assemblies=[
  {id:'interior-wall',kind:'bearing_wall',supportedFloor:2,axis:'width',position:72,start:4.125,end:state.width-4.125,layup:'TL300S'},
  {id:'roof-beam',kind:'beam_columns',supportedFloor:'roof',axis,position,start:4.125,end,
   beam:{material:'glulam',width:8,depth:16},columns:[
    {id:'roof-post-a',at:24,material:'generic_timber',width:6,depth:6},
    {id:'roof-post-b',at:end-20,material:'generic_timber',width:6,depth:6}]}];
 state.supportLayout.keepOpenZones=[{id:'reserved',story:2,x:100,y:30,width:24,depth:24,minHeadroomIn:null}];
 const model=build(state,catalog,joints),solids=buildSolids(model);
 return {state,model,solids,quantities:materialQuantities(model,solids)};
}

for(const kind of ['l','step'])for(const roof of ['gable','shed','flat','hip'])for(const axis of ['length','width']){
 const label=`${kind}-${roof}-${axis}`;
 try{
  const fixtureValue=fixture(kind,roof,axis),{state,model,solids,quantities}=fixtureValue,before=JSON.stringify(fixtureValue);
  const plan=comparisonPlanGeometry({...fixtureValue,supportedFloor:'roof'}),outline=effectiveEnclosure(state),edges=enclosureEdges(state),handles=viewerWallHandleSpecs(model);
  assert.deepEqual(plan.exteriorOutline,outline);
  assert.ok(projectedArea(outline)<state.length*state.width);
  assert.equal(projectedArea(outline),footprintAreaIn2(state));
  assert.equal(handles.filter(h=>h.kind==='exterior_wall').length,edges.length);
  assert.equal(handles.filter(h=>h.kind==='interior_wall').length,1);
  for(const edge of edges){
   const handle=handles.find(h=>h.segmentId===edge.id);
   assert.deepEqual(handle.p.slice(0,2),edge.start.map((v,i)=>(v+edge.end[i])/2));
   assert.deepEqual(handle.axis.slice(0,2),edge.inwardNormal);
  }
  const physicalMembers=solids.parts.filter(p=>p.supportedFloor==='roof'&&['beam','column','bearing_wall'].includes(p.application));
  assert.equal(plan.members.length,physicalMembers.length);
  assert.equal(new Set(physicalMembers.map(p=>p.id)).size,physicalMembers.length);
  for(const member of plan.members){
   const source=physicalMembers.find(p=>(p.pieceId??p.id)===member.id);
   assert.ok(source);assert.deepEqual(member.polygon,source.footprintPolygon);
  }
  const picks=model.pieces.filter(p=>p.application==='wall').map(piece=>{
   const part=solids.parts.find(p=>p.pieceId===piece.id);
   const detail=viewerSelectionDetails({ownerId:piece.id,part:{...part,...viewerExteriorSegmentMetadata({...part,...piece},state)}});
   assert.equal(detail.exteriorSegmentId,piece.exteriorSegmentId);
   assert.equal(detail.exteriorSegmentLengthIn,piece.exteriorSegmentLengthIn);
   return detail;
  });
  let capCount=0,triangleCount=0;
  for(const part of solids.parts){
   const audit=independentMeshAudit(part);assert.deepEqual(audit.errors,[],part.id);triangleCount+=part.triangles.length;
   const xs=part.vertices.map(p=>p[0]),minimum=Math.min(...xs),maximum=Math.max(...xs);
   for(const fraction of [.237,.371]){
    const plane=minimum+(maximum-minimum)*fraction,cap=sectionCap(part,plane);
    if(!cap)continue;
    const expected=sectionBoundaryArea(part,plane),actual=capTriangleArea(cap);
    assert.ok(Math.abs(actual-expected)<Math.max(1e-5,expected*1e-5),`${part.id} cap ${fraction}`);cap.dispose();capCount++;
   }
  }
  assert.equal(JSON.stringify(fixtureValue),before);
  const svg=supportPlanSvg({plan,selectedExteriorSegmentId:edges[0].id});
  assert.ok(svg.includes('data-exterior-outline="true"'));assert.ok(svg.includes('data-structural-approval="false"'));
  // Representative, standalone vectors use the same actual geometry as cards.
  if(roof==='hip'&&axis==='width'){
   const name=`custom-footprint-proposal-${kind==='l'?'l':'stepped'}.svg`;
   const standalone=svg.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" ').replace('<g>',`<style>${css}.comparison-plan{height:auto;font-family:system-ui}</style><g>`);
   fs.writeFileSync(new URL(name,destination),standalone);result.artifacts.push(fileURLToPath(new URL(name,destination)));
  }
  result.checks.push({case:label,outline,actualAreaIn2:footprintAreaIn2(state),envelopeAreaIn2:state.length*state.width,
   occupiedCells:plan.occupied.length,memberIds:plan.members.map(p=>p.id),wallHandleCount:edges.length,exteriorPickCount:picks.length,
   closedParts:solids.parts.length,triangleCount,capCount,quantities,canonicalDataUnchanged:true,structuralApproval:false});
 }catch(error){result.errors.push({case:label,message:error.message,stack:error.stack});}
}
try{
 const state=footprintPreset(cloneState(defaults),'step'),edges=enclosureEdges(state),before=JSON.stringify(state);
 const cases=[['west',edges.find(e=>e.perpendicularAxis==='x'&&e.position===0)],['south',edges.find(e=>e.perpendicularAxis==='y'&&e.position===0)],['east',edges.find(e=>e.perpendicularAxis==='x'&&e.position===state.length)],['niche',edges.find(e=>e.perpendicularAxis==='x'&&e.position>0&&e.position<state.length)]];
 for(const [name,edge] of cases)for(const offsetIn of [6,-6]){
  assert.ok(edge);const spec=viewerWallHandleSpecs({state}).find(h=>h.segmentId===edge.id),next=pushEnclosureWall(state,edge.id,offsetIn),displayRebase=viewerWallGestureRebase(spec,{offsetIn},next),nextEdge=enclosureEdges(next).find(e=>e.id===edge.id),coordinate=edge.perpendicularAxis==='x'?0:1;
  assert.equal(nextEdge.position+displayRebase[coordinate],edge.position+offsetIn*edge.inwardNormal[coordinate]);
  for(let i=0;i<state.footprint.vertices.length;i++){
   const pushed=i===edge.index||i===(edge.index+1)%state.footprint.vertices.length;
   assert.deepEqual(next.footprint.vertices[i].map((v,j)=>v+displayRebase[j]),state.footprint.vertices[i].map((v,j)=>v+(pushed?offsetIn*edge.inwardNormal[j]:0)));
  }
  result.gestures.push({wall:name,segmentId:edge.id,offsetIn,displayRebase,canonicalOriginPreserved:true,allUnmovedVerticesStationaryInGestureCoordinates:true});
 }
 assert.equal(JSON.stringify(state),before);
}catch(error){result.errors.push({case:'origin-rebase-gestures',message:error.message,stack:error.stack});}
result.completed=result.errors.length===0;
fs.writeFileSync(new URL('viewer-custom-footprint-evidence.json',destination),JSON.stringify(result,null,2));
console.log(JSON.stringify({completed:result.completed,caseCount:result.checks.length,errors:result.errors.map(({case:label,message})=>({case:label,message})),artifacts:result.artifacts}));
if(!result.completed)process.exitCode=1;
