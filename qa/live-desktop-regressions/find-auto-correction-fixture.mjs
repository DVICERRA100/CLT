import fs from 'node:fs';
import assert from 'node:assert/strict';
import {defaults} from '../../visualizer/model.mjs';
import {createBuilderProject,applyBuilderCommand,serializeBuilderProject} from '../../visualizer/builder-model.mjs';
import {compareBuilderProjects,analyzeBuilderProject} from '../../visualizer/builder-assist.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('../../visualizer/joints.json',import.meta.url)));
const out=new URL('./fixtures/',import.meta.url);fs.mkdirSync(out,{recursive:true});
const results=[];
for(const [name,length,width]of [['stock-repair',360,216],['purchase-improvement',216,180],['purchase-and-blank-improvement',216,144]]){
 let original=createBuilderProject({...structuredClone(defaults),length,width,storyHeights:[108,108],floorAxis:'length'});
 original=applyBuilderCommand(original,{type:'setRequirements',patch:{lockFootprint:true}});
 const commands=[{type:'addRoom',level:1,a:[24,24],b:[144,96]}];
 const edited=commands.reduce((p,c)=>applyBuilderCommand(p,c),original);
 const candidate=applyBuilderCommand(edited,{type:'setShell',shell:{...structuredClone(edited.shell),floorAxis:'width'}});
 const comparison=compareBuilderProjects(edited,candidate,catalog,joints),d=comparison.deltas;
 assert.deepEqual(candidate.architecture,edited.architecture);assert.deepEqual(candidate.requirements,edited.requirements);
 assert.equal(d.beamCount,0);assert.equal(d.postCount,0);assert.ok(d.maxFloorPanelCutLengthIn<=0);
 assert.ok(d.unassignedCount<0||d.purchasedCltVolumeIn3<0,'A real verified assignment or purchase improvement exists');
 const analysis=analyzeBuilderProject(edited,catalog,joints),result={created:new Date().toISOString(),name,original,commands,edited,candidate,deltas:d,analysis};
 fs.writeFileSync(new URL('positive-'+name+'.json',out),JSON.stringify(result,null,2));
 fs.writeFileSync(new URL(name+'-original.sterling.json',out),serializeBuilderProject(original));
 results.push({name,length,width,commands,deltas:d,orientationProposal:analysis.proposals.find(p=>p.descriptor?.kind==='orientation'||p.title.startsWith('Compare panels spanning'))?.id,autoCorrection:analysis.autoCorrection?.id??null});
}
fs.writeFileSync(new URL('search-results.json',out),JSON.stringify({created:new Date().toISOString(),sourceCatalog:'data/panels.json',sourceJoints:'visualizer/joints.json',results},null,2));
console.log(JSON.stringify(results,null,2));
