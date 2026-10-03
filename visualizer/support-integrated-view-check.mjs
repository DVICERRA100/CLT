import fs from 'node:fs';
import {build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {sectionCap,viewerPieceVisible,viewerOwnerFloorNumber,viewerSupportDisplayOffset,viewerSupportOverlays} from './viewer.mjs';
import {inspectSupportGeometry,meshBounds,sectionBoundaryArea,capTriangleArea} from './support-view-qa.mjs';
import {integratedSupportState} from './support-view-fixtures.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const evidence={completed:false,method:'Independent directed edges and outward component volumes; coplanar triangle contact areas; analytical minimum roof planes checked at actual footprint vertices, triangle centroids and ridge/hip transition roots; cap triangle areas compared with oriented surface/plane boundary integrals; owner visibility and physical-data invariance.',scenarios:[],errors:[],capChecks:0,viewChecks:0,roofContactSamples:0,roofTransitionSamples:0};
function verify(options){
 const label=Object.entries(options).map(([key,value])=>`${key}=${value}`).join('/');
 try{
  const state=integratedSupportState(options),model=build(state,catalog,joints),solids=buildSolids(model),before=JSON.stringify({state,model,solids}),audit=inspectSupportGeometry(model,solids),supportParts=solids.parts.filter(p=>['beam','column','bearing_wall'].includes(p.application));
  evidence.errors.push(...audit.errors.map(error=>`${label}: ${error}`));evidence.roofContactSamples+=audit.roofContactSamples;evidence.roofTransitionSamples+=audit.roofTransitionSamples;
  const bounds={min:[0,1,2].map(i=>Math.min(...solids.parts.flatMap(p=>p.vertices.map(v=>v[i])))),max:[0,1,2].map(i=>Math.max(...solids.parts.flatMap(p=>p.vertices.map(v=>v[i]))))};
  for(const part of supportParts){const b=meshBounds(part);for(const fraction of [.237,.481,.613]){const cut=b.min[0]+(b.max[0]-b.min[0])*fraction,cap=sectionCap(part,cut),actual=capTriangleArea(cap),expected=sectionBoundaryArea(part,cut);if(Math.abs(actual-expected)>Math.max(.02,expected*1e-5))evidence.errors.push(`${label}/${part.id}: cap differs from independent surface integral`);cap?.dispose();evidence.capChecks++;}
   for(const view of [{floorMode:'all',roofVisible:true},{floorMode:'all',roofVisible:false},{floorMode:'only',floorLevel:state.storyHeights.length-2},{floorMode:'through',floorLevel:state.storyHeights.length-2},{floorMode:'through',floorLevel:state.storyHeights.length-3}]){const owner=viewerOwnerFloorNumber(part),expected=view.floorMode==='all'||view.floorMode==='through'&&owner<=view.floorLevel+2;if(viewerPieceVisible(part,view)!==expected)evidence.errors.push(`${label}/${part.id}: roof/floor occupied ownership mismatch`);evidence.viewChecks++;}viewerSupportDisplayOffset(part,solids.parts,bounds);
  }
  if(viewerSupportOverlays(model).some(p=>p.volumeIn3!==null))evidence.errors.push(`${label}: annotation gained physical volume`);
  if(JSON.stringify({state,model,solids})!==before)evidence.errors.push(`${label}: view calculation changed physical inputs or quantities`);
  const path=model.supports.loadPath;
  if(options.missingPosts&&(!(path.flags||[]).some(flag=>flag.assemblyId==='roof-support'&&flag.type==='beam_support_unresolved')||!model.supports.members.filter(member=>member.supportedFloor==='roof'&&member.application==='beam').every(member=>member.beamSupportStatus==='unsupported_beam')))evidence.errors.push(`${label}: zero roof posts lack explicit unresolved support flag and unsupported beam status`);
  if(options.transfer&&!JSON.stringify(path).includes('transfer'))evidence.errors.push(`${label}: shifted lower pattern lacks explicit transfer flag`);
  if(options.chain===false&&state.storyHeights.length>1&&!JSON.stringify(path).includes('floating'))evidence.errors.push(`${label}: missing lower pattern lacks explicit floating flag`);
  evidence.scenarios.push({label,valid:audit.valid,supportPartCount:audit.supportPartCount,roofContacts:audit.roofContacts,roofContactSamples:audit.roofContactSamples,roofTransitionSamples:audit.roofTransitionSamples,slabContacts:audit.supportSlabContacts,postBeamContacts:audit.postBeamContacts,occupiedFootprints:audit.occupiedFootprints,completeAssemblyFootprints:audit.completeAssemblyFootprints,bearingSeams:audit.bearingSeams,alignedPairs:audit.alignedPairs,checkedIntersections:audit.checkedIntersections,overlappingAABBContactPairs:audit.overlappingAABBContactPairs,nonconvexPairsSkipped:audit.nonconvexPairsSkipped,loadPath:path});
 }catch(error){evidence.errors.push(`${label}: ${error.message}`);}
}
for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const recessShape of ['partial','whole','both'])for(const kind of ['bearing_wall','beam_columns'])verify({roof,ridge,recessShape,kind});
for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width']){
 verify({roof,ridge,recessShape:'both',kind:'beam_columns',storyCount:1});
 verify({roof,ridge,recessShape:'partial',kind:'beam_columns',chain:false});
 verify({roof,ridge,recessShape:'whole',kind:'beam_columns',missingPosts:true});
 verify({roof,ridge,recessShape:'both',kind:'beam_columns',transfer:true});
}
evidence.completed=evidence.errors.length===0;evidence.scenarioCount=evidence.scenarios.length;fs.writeFileSync(new URL('../qa/rebuild/viewer-integrated-support-evidence.json',import.meta.url),JSON.stringify(evidence,null,2));console.log(JSON.stringify({completed:evidence.completed,scenarioCount:evidence.scenarioCount,capChecks:evidence.capChecks,viewChecks:evidence.viewChecks,roofContactSamples:evidence.roofContactSamples,roofTransitionSamples:evidence.roofTransitionSamples,errorCount:evidence.errors.length,errors:evidence.errors.slice(0,12)},null,2));if(!evidence.completed)process.exitCode=1;
