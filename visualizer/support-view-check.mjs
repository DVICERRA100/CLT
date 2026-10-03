import fs from 'node:fs';
import path from 'node:path';
import {build,defaults,cloneState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {sectionCap,viewerPieceVisible,viewerSupportDisplayOffset,viewerSupportOverlays,viewerOwnerFloorNumber,viewerMaterialColor} from './viewer.mjs';
import {inspectSupportGeometry,meshBounds,sectionBoundaryArea,capTriangleArea} from './support-view-qa.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const scenarios=[],errors=[];let capChecks=0,viewChecks=0;
const boundsOf=parts => ({min:[0,1,2].map(i=>Math.min(...parts.flatMap(p=>p.vertices.map(v=>v[i])))),max:[0,1,2].map(i=>Math.max(...parts.flatMap(p=>p.vertices.map(v=>v[i]))))});
function makeState(roof,floorAxis,joint,kind) {
  const state=cloneState(defaults);Object.assign(state,{roof,pitch:roof==='flat'?0:6,floorAxis,ridge:floorAxis,joint,storyHeights:[108,96,84],wallPly:floorAxis==='length'?'TL300S':'TL500S',floorPly:joint==='butt'?'TL300S':joint==='half_lap'?'TL500S':'TL700S'});
  const t=catalog.find(p=>p.layup===state.wallPly).thickness_in,axis=floorAxis==='length'?'width':'length',span=axis==='length'?state.length:state.width,position=(floorAxis==='length'?state.length:state.width)/2;
  state.supportLayout={assemblies:[2,3].map(supportedFloor=>({id:`support-${supportedFloor}`,supportedFloor,kind,axis,position,start:t,end:span-t,...(kind==='bearing_wall'?{layup:state.wallPly}:{beam:{material:'glulam',width:8,depth:16},columns:[{id:`post-${supportedFloor}-a`,at:t+24,material:'generic_timber',width:6,depth:6},{id:`post-${supportedFloor}-b`,at:span-t-24,material:'generic_timber',width:6,depth:6}]})})),keepOpenZones:[{id:'zone-lower',story:1,x:12,y:12,width:24,depth:24,minHeadroomIn:84},{id:'zone-upper',story:2,x:12,y:12,width:24,depth:24,minHeadroomIn:null}],manualTargetBayIn:96,loads:{...state.supportLayout.loads,livePsf:null,superimposedDeadPsf:null}};
  return state;
}
for (const roof of ['gable','flat','shed','hip']) for (const floorAxis of ['length','width']) for (const joint of ['butt','half_lap','recessed_spline']) for (const kind of ['bearing_wall','beam_columns']) {
  const label=`${roof}/${floorAxis}/${joint}/${kind}`;
  try {
    const state=makeState(roof,floorAxis,joint,kind),model=build(state,catalog,joints),solids=buildSolids(model),before=JSON.stringify({state,model,solids});
    const audit=inspectSupportGeometry(model,solids),supportParts=solids.parts.filter(p=>['bearing_wall','beam','column'].includes(p.application)),bounds=boundsOf(solids.parts);
    errors.push(...audit.errors.map(error=>`${label}: ${error}`));
    for (const part of supportParts) {
      const b=meshBounds(part);
      for (const fraction of [.237,.481,.613]) {
        const plane=b.min[0]+(b.max[0]-b.min[0])*fraction,cap=sectionCap(part,plane),actual=capTriangleArea(cap),expected=sectionBoundaryArea(part,plane);capChecks++;
        if (Math.abs(actual-expected)>Math.max(.02,expected*1e-5)) errors.push(`${label}/${part.id}: cap ${actual} differs from boundary integral ${expected}`);
        cap?.dispose();
      }
      for (const options of [{floorMode:'all'},{floorMode:'only',floorLevel:0},{floorMode:'only',floorLevel:1},{floorMode:'through',floorLevel:-1},{floorMode:'through',floorLevel:0},{floorMode:'through',floorLevel:1}]) {
        const visible=viewerPieceVisible(part,options),owner=viewerOwnerFloorNumber(part),expected=options.floorMode==='all'||options.floorMode==='through'&&owner<=options.floorLevel+2;viewChecks++;
        if (visible!==expected) errors.push(`${label}/${part.id}: occupied floor visibility mismatch`);
        viewerMaterialColor(part);viewerSupportDisplayOffset(part,solids.parts,bounds);
      }
    }
    const overlays=viewerSupportOverlays(model);
    if (overlays.length!==state.supportLayout.keepOpenZones.length||overlays.some(o=>o.volumeIn3!==null||!o.outlineOnly)) errors.push(`${label}: keep-open overlay acquired physical quantity`);
    if (JSON.stringify({state,model,solids})!==before) errors.push(`${label}: view calculation modified model or physical quantities`);
    scenarios.push({label,supportPartCount:audit.supportPartCount,supportSlabContacts:audit.supportSlabContacts,postBeamContacts:audit.postBeamContacts,postBaseContacts:audit.postBaseContacts,bearingSeams:audit.bearingSeams,bearingLines:audit.bearingLines,panelBays:audit.panelBays,alignedPairs:audit.alignedPairs,knownTimberVolumeIn3:(solids.totals.glulamVolumeIn3??0)+(solids.totals.genericTimberVolumeIn3??0),valid:audit.valid});
  } catch(error) { errors.push(`${label}: ${error.message}`); }
}
const report={method:'Independent directed-edge topology and outward tetrahedral volume; raw mesh bounds for slab/beam/post contacts and repeated footprints; section boundary integral versus viewer cap triangle area; pure viewer ownership and quantity-invariance matrix.',scenarioCount:scenarios.length,capChecks,viewChecks,errorCount:errors.length,scenarios,errors};
const output=process.argv[2]||new URL('../qa/rebuild/viewer-support-geometry-evidence.json',import.meta.url);fs.mkdirSync(path.dirname(output instanceof URL?output.pathname:output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({scenarioCount:report.scenarioCount,capChecks,viewChecks,errorCount:errors.length,errors:errors.slice(0,12)},null,2));if(errors.length)process.exitCode=1;
