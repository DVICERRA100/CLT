import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {createBuilderProject,applyBuilderCommand,builderSignature,getFloor,validateBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {analyzeBuilderProject,compareBuilderProjects,validateBuilderAlternative,createRecommendationSession,isBuilderProposalCurrent} from './builder-assist.mjs';
import {handleBuilderAnalysisMessage} from './builder-assist-worker.mjs';
import * as assistance from './builder-assist.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const copy=value=>structuredClone(value);
const analyze=project=>analyzeBuilderProject(project,catalog,joints);
const roomProject=()=>{
  let project=createBuilderProject({...copy(defaults),storyHeights:[108,108],floorAxis:'length'});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[0,0],b:[360,108],name:'Studio'});
  return applyBuilderCommand(project,{type:'setRequirements',patch:{lockFootprint:true}});
};
const interior=project=>getFloor(project,1).walls.find(wall=>wall.source!=='exterior');
const beamProposal=result=>result.proposals.find(proposal=>proposal.title.startsWith('Beam and posts'));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);

test('joint panel direction and existing room support alternatives use actual builds and leave intent unchanged',()=>{
  const project=roomProject(),original=copy(project),baseline=buildBuilderProject(project,catalog,joints);
  const result=analyzeBuilderProject(project,catalog,joints,{baselineBuild:baseline});
  assert.equal(result.signature,builderSignature(project));assert.ok(result.search.builds<=12);assert.equal(result.proposals.length,3);
  assert.deepEqual(project,original);assert.deepEqual(result,analyze(project));
  const proposal=beamProposal(result);assert.ok(proposal);validateBuilderAlternative(project,proposal.project);
  assert.equal(proposal.project.shell.floorAxis,'width');assert.equal(proposal.signature,result.signature);assert.equal(proposal.requiresApply,true);
  assert.deepEqual(proposal.project.architecture.floors[0].rooms,project.architecture.floors[0].rooms);
  assert.equal(interior(proposal.project).id,interior(project).id);assert.deepEqual(interior(proposal.project).a,interior(project).a);
  // The beam is the owner's "Open, beam above": the wall opens and a beam on posts takes its place.
  const opened=interior(proposal.project),beam=proposal.project.shell.supportLayout.assemblies.find(a=>a.id==='wallbeam-'+opened.id);
  assert.equal(opened.open,true);assert.equal(beam.kind,'beam_columns');assert.equal(beam.columns.length,2);
  const comparison=compareBuilderProjects(project,proposal.project,catalog,joints),d=comparison.deltas;
  assert.deepEqual(proposal.deltas,d);assert.deepEqual(proposal.changedIds,comparison.changedIds);
  assert.ok(d.bayCount>0);assert.ok(d.maxFloorPanelCutLengthIn<0);assert.equal(d.beamCount,1);assert.equal(d.postCount,2);
  assert.equal(d.roomAreaFt2,0);assert.equal(d.footprintAreaFt2,0);assert.ok(d.supportMemberVolumeIn3>0);
  assert.equal(d.panelCount,comparison.candidate.model.pieces.length-comparison.baseline.model.pieces.length);
  assert.equal(d.cutCount,comparison.candidate.quantities.clt.cutCount-comparison.baseline.quantities.clt.cutCount);
  near(d.installedCltVolumeIn3,comparison.candidate.solids.totals.cltVolumeIn3-comparison.baseline.solids.totals.cltVolumeIn3);
  assert.equal(d.structuralStatus,'NOT_EVALUATED');assert.equal(proposal.structural.loadChainComplete,false);assert.equal(proposal.structural.spanScreeningActive,false);
  assert.ok(proposal.evidence.some(text=>text.includes('purchased volume')||text.includes('purchase savings are unavailable')));assert.ok(proposal.tradeoffs.some(text=>text.includes('prices are unresolved')));
  assert.ok(proposal.changedIds.includes(interior(project).id));
});

test('connected split room boundaries are proposed together with stable identities and one beam assembly',()=>{
  let project=roomProject();const first=interior(project).id;
  project=applyBuilderCommand(project,{type:'splitWall',level:1,id:first,t:.5});
  const walls=getFloor(project,1).walls.filter(wall=>wall.source!=='exterior'),proposal=beamProposal(analyze(project));
  assert.equal(walls.length,2);assert.ok(proposal);assert.equal(proposal.deltas.beamCount,1);assert.equal(proposal.deltas.postCount,2);
  for(const wall of walls){assert.ok(proposal.changedIds.includes(wall.id));assert.equal(getFloor(proposal.project,1).walls.find(item=>item.id===wall.id).open,true);}
  assert.deepEqual(proposal.project.shell.supportLayout.assemblies.map(a=>a.id),['wallbeam-'+walls.map(w=>w.id).sort()[0]]);
  assert.deepEqual(getFloor(proposal.project,1).rooms,getFloor(project,1).rooms);
});

test('keep-open areas keep posts out of the open area; a beam may pass over it',()=>{
  let project=roomProject();project=applyBuilderCommand(project,{type:'addZone',level:1,a:[80,110.5],b:[150,160],name:'Clear circulation'});
  // A beam is a beam assembly, so like every beam it may pass over an open area while its posts stay out of it.
  const result=analyze(project),beam=beamProposal(result);assert.ok(beam);
  for(const c of beam.project.shell.supportLayout.assemblies.flatMap(a=>a.columns))assert.ok(c.at<80-3||c.at>150+3);
  assert.ok(result.proposals.some(proposal=>proposal.title.startsWith('CLT boundary')));
  for(const proposal of result.proposals){validateBuilderProject(proposal.project);assert.deepEqual(getFloor(proposal.project,1).zones,getFloor(project,1).zones);}
  const unsafe=copy(project);getFloor(unsafe,1).columns.push({id:'column-900',point:[100,130],width:6,depth:6,locked:false});unsafe.architecture.nextId=901;
  assert.throws(()=>compareBuilderProjects(project,unsafe,[],{}),/keep-open/,'constraint rejection happens before invalid catalog/joint evaluation');
});

test('baseline locks, footprint requirements, room minimums and zone identity cannot be weakened for savings',()=>{
  let project=roomProject();const wall=interior(project),room=getFloor(project,1).rooms[0];
  project=applyBuilderCommand(project,{type:'setWall',level:1,id:wall.id,patch:{locked:true}});
  project=applyBuilderCommand(project,{type:'setRoom',level:1,id:room.id,patch:{minAreaFt2:270}});
  assert.ok(analyze(project).proposals.every(proposal=>getFloor(proposal.project,1).walls.find(item=>item.id===wall.id).construction==='framed'));
  const unlocked=copy(project);interior(unlocked).locked=false;interior(unlocked).construction='clt';validateBuilderProject(unlocked);
  assert.throws(()=>compareBuilderProjects(project,unlocked,[],{}),/locked/);
  const lowered=copy(project);getFloor(lowered,1).rooms[0].minAreaFt2=0;validateBuilderProject(lowered);
  assert.throws(()=>validateBuilderAlternative(project,lowered),/minimum area/);
  const relaxed=copy(project);relaxed.requirements.lockFootprint=false;
  assert.throws(()=>validateBuilderAlternative(project,relaxed),/relax/);
  let zoneProject=applyBuilderCommand(roomProject(),{type:'addZone',level:2,a:[24,24],b:[72,72],name:'Keep clear'});
  const removed=copy(zoneProject);getFloor(removed,2).zones=[];validateBuilderProject(removed);
  assert.throws(()=>validateBuilderAlternative(zoneProject,removed),/keep-open/);
});

test('all measured dimension alternatives meet exact house and room minimum areas',()=>{
  let project=applyBuilderCommand(roomProject(),{type:'setRequirements',patch:{lockFootprint:false,minAreaFt2:540}});
  const room=getFloor(project,1).rooms[0];project=applyBuilderCommand(project,{type:'setRoom',level:1,id:room.id,patch:{minAreaFt2:270}});
  for(const proposal of analyze(project).proposals){validateBuilderAlternative(project,proposal.project);assert.ok(proposal.deltas.after.footprintAreaFt2>=540);assert.equal(proposal.deltas.roomAreaFt2,0);}
});

test('imported individual dimension locks and legacy area requirements survive comparison',()=>{
  let project=createBuilderProject();project=applyBuilderCommand(project,{type:'setRequirements',patch:{lockLength:true,minLegacyFootprintAreaFt2:540}});
  for(const proposal of analyze(project).proposals){assert.equal(proposal.project.shell.length,360);assert.ok(proposal.project.shell.length*proposal.project.shell.width/144>=540);}
  const changed=copy(project);changed.requirements.lockLength=false;validateBuilderProject(changed);
  assert.throws(()=>validateBuilderAlternative(project,changed),/length is locked/);
  const lowered=copy(project);lowered.requirements.minLegacyFootprintAreaFt2=0;validateBuilderProject(lowered);
  assert.throws(()=>validateBuilderAlternative(project,lowered),/legacy minimum/);
  const previous=copy(project);delete previous.requirements.lockLength;delete previous.requirements.minLegacyFootprintAreaFt2;
  previous.legacyMetadata={intent:{fixedLength:true,fixedWidth:false,minFootprintAreaIn2:540*144,desiredFootprintAreaIn2:null,maxDimensionChangeIn:24,supportPreference:'balanced'}};
  validateBuilderProject(previous);const candidate=copy(previous);candidate.requirements.lockLength=false;
  assert.throws(()=>validateBuilderAlternative(previous,candidate),/length is locked/,'older project metadata retains the active imported constraint');
});

test('dismiss survives unrelated architecture and names but any changed project invalidates old apply signatures',()=>{
  const project=roomProject(),result=analyze(project),proposal=beamProposal(result),session=createRecommendationSession();
  session.update(result);assert.equal(session.dismiss(proposal.id),true);assert.ok(!session.visible().some(item=>item.id===proposal.id));
  let remote=applyBuilderCommand(project,{type:'addColumn',level:2,point:[30,30]});
  remote=applyBuilderCommand(remote,{type:'addColumn',level:1,point:[30,30]});
  const room=getFloor(remote,1).rooms[0];remote=applyBuilderCommand(remote,{type:'setRoom',level:1,id:room.id,patch:{name:'Renamed studio'}});
  const fresh=analyze(remote),next=fresh.proposals.find(item=>item.id===proposal.id);assert.ok(next);
  assert.equal(next.attentionKey,proposal.attentionKey);assert.equal(isBuilderProposalCurrent(remote,proposal),false);assert.equal(isBuilderProposalCurrent(remote,next),true);
  session.update(fresh);assert.ok(!session.visible().some(item=>item.id===proposal.id));
  assert.equal(session.review().proposals.length,fresh.proposals.length);assert.deepEqual(session.review().findings,fresh.findings);
});

test('a relevant boundary change invalidates dismissal without losing required or unverified findings',()=>{
  const project=roomProject(),first=analyze(project),proposal=beamProposal(first),session=createRecommendationSession();session.update(first);session.dismiss(proposal.id);
  const changed=applyBuilderCommand(project,{type:'moveWall',level:1,id:interior(project).id,delta:[0,12]}),next=analyze(changed),replacement=next.proposals.find(item=>item.id===proposal.id);
  assert.ok(replacement);assert.notEqual(replacement.attentionKey,proposal.attentionKey);session.update(next);
  assert.ok(session.visible().some(item=>item.id===proposal.id));assert.ok(session.review().findings.some(finding=>finding.severity==='unverified'&&finding.objectIds.length));
  const stale={...next,proposals:[proposal]};assert.throws(()=>session.update(stale),/Stale/);assert.equal(session.review().signature,next.signature);
  const built=buildBuilderProject(project,catalog,joints);assert.throws(()=>analyzeBuilderProject(changed,catalog,joints,{baselineBuild:built}),/stale/);
});

test('snooze is temporary popup attention only; unresolved finding spatial IDs remain intact',()=>{
  let time=1000;const session=createRecommendationSession({clock:()=>time}),result=analyze(roomProject()),proposal=beamProposal(result);
  result.findings.push({id:'fixture-required',severity:'required',title:'Unresolved connection',message:'Connection design is required',objectIds:['wall-fixture'],provenance:[]});
  session.update(result);session.snooze(proposal.id,500);assert.ok(!session.visible().some(item=>item.id===proposal.id));
  assert.deepEqual(session.review().findings,result.findings);time=1499;assert.ok(!session.visible().some(item=>item.id===proposal.id));
  time=1500;assert.ok(session.visible().some(item=>item.id===proposal.id));session.dismiss(proposal.id);assert.deepEqual(session.review().findings,result.findings);
  const review=session.review();review.findings[0].objectIds=[];review.proposals[0].project.shell.length=999;assert.notDeepEqual(session.review(),review);
  assert.throws(()=>session.snooze(proposal.id,-1),/nonnegative/);assert.equal(session.dismiss('missing'),false);
});

test('incomplete stock fit withholds complete purchasing deltas and keeps required spatial findings',()=>{
  const project=createBuilderProject({...copy(defaults),storyHeights:[300],length:1000,width:900,roof:'flat',pitch:0});
  const result=analyze(project);assert.ok(result.findings.some(finding=>finding.severity==='required'&&finding.objectIds.length));
  const comparison=compareBuilderProjects(project,project,catalog,joints);assert.equal(comparison.deltas.stockCount,null);assert.equal(comparison.deltas.purchasedCltVolumeIn3,null);
  assert.equal(comparison.deltas.before.completeStockFit,false);assert.equal(comparison.deltas.after.completeStockFit,false);
});

test('module-worker protocol carries identity, a current complete result, and actionable failures',()=>{
  const project=roomProject(),message={id:17,project,catalog,joints},before=copy(message),reply=handleBuilderAnalysisMessage(message);
  assert.equal(reply.id,17);assert.equal(reply.result.signature,builderSignature(project));assert.ok(reply.result.proposals.length);assert.deepEqual(message,before);
  const failure=handleBuilderAnalysisMessage({id:18,project:{}});assert.equal(failure.id,18);assert.equal(typeof failure.error,'string');assert.equal(failure.result,undefined);
});

test('dismissed exact dependency fingerprints survive reload and unrelated edits while stale applies stay rejected',()=>{
  const project=roomProject(),result=analyze(project),proposal=beamProposal(result),first=createRecommendationSession();
  first.update(result);first.dismiss(proposal.id);
  const state=JSON.parse(JSON.stringify(first.exportState()));
  assert.equal(state.format,'sterling-house-builder-attention-v1');assert.equal(state.dismissed[0].key,proposal.attentionKey);
  const restored=createRecommendationSession({state});restored.update(result);
  assert.ok(!restored.visible().some(item=>item.id===proposal.id));assert.deepEqual(restored.review().findings,result.findings);
  const remote=applyBuilderCommand(project,{type:'addColumn',level:2,point:[30,30]}),fresh=analyze(remote);
  restored.update(fresh);assert.ok(!restored.visible().some(item=>item.id===proposal.id));
  assert.equal(isBuilderProposalCurrent(remote,proposal),false);
  const moved=applyBuilderCommand(remote,{type:'moveWall',level:1,id:interior(remote).id,delta:[0,12]}),changed=analyze(moved);
  restored.update(changed);assert.ok(restored.visible().some(item=>item.id===proposal.id));
  assert.equal(restored.exportState().dismissed.length,1,'relevant changes show fresh attention while retaining the original fingerprint');
  restored.dismiss(proposal.id);assert.equal(restored.exportState().dismissed.length,2);
  const reloaded=createRecommendationSession({state:restored.exportState()});reloaded.update(result);
  assert.ok(!reloaded.visible().some(item=>item.id===proposal.id),'Undo or restoring the unchanged original honors its earlier dismissal');
});

test('restored snoozes retain their original deadline and wake only current attention without hiding concerns',()=>{
  let now=1000;const result=analyze(roomProject()),first=createRecommendationSession({clock:()=>now});first.update(result);
  first.snooze(result.proposals[0].id,500);first.snooze(result.proposals[1].id,900);
  const state=first.exportState();assert.equal(first.nextWakeAt(),1500);
  now=1200;const restored=createRecommendationSession({state,clock:()=>now});restored.update(result);
  assert.equal(restored.nextWakeAt(),1500);assert.equal(restored.visible().length,result.proposals.length-2);
  assert.deepEqual(restored.review().findings,result.findings);
  now=1500;assert.ok(restored.visible().some(item=>item.id===result.proposals[0].id));assert.equal(restored.nextWakeAt(),1900);
  restored.dismiss(result.proposals[1].id);assert.equal(restored.nextWakeAt(),null);
  const snapshot=restored.exportState();snapshot.dismissed[0].key='changed';assert.notDeepEqual(restored.exportState(),snapshot);
  restored.update({...result,proposals:[]});assert.equal(restored.nextWakeAt(),null);
});

test('persisted attention is validated, bounded and keeps exact fingerprints instead of truncated hashes',()=>{
  const result=analyze(roomProject()),proposal=result.proposals[0];
  const valid={format:'sterling-house-builder-attention-v1',dismissed:[{id:proposal.id,key:proposal.attentionKey}],snoozed:[]};
  const session=createRecommendationSession({state:valid});session.update(result);assert.equal(session.visible().length,result.proposals.length-1);
  for(const invalid of [
    {...valid,format:'unknown'},
    {...valid,dismissed:[{id:proposal.id,key:'not canonical JSON'}]},
    {...valid,snoozed:[{id:'other',key:proposal.attentionKey,until:Infinity}]},
    {...valid,snoozed:[{id:proposal.id,key:proposal.attentionKey,until:1000}]},
    {...valid,dismissed:Array.from({length:129},(_,i)=>({id:`fixture-${i}`,key:proposal.attentionKey}))},
    {...valid,dismissed:[{id:'too-large',key:JSON.stringify({value:'x'.repeat(262144)})}]},
  ])assert.throws(()=>createRecommendationSession({state:invalid}),/attention/i);
});

test('attention history stays bounded while remembering recently restored exact fingerprints',()=>{
  const session=createRecommendationSession(),result=index=>({signature:'fixture-current',findings:[{id:'concern',objectIds:['wall-fixture']}],
    proposals:[{id:'assist-history',signature:'fixture-current',attentionKey:JSON.stringify({revision:index})}]});
  for(let index=0;index<140;index++){session.update(result(index));session.dismiss('assist-history');}
  const state=session.exportState();assert.equal(state.dismissed.length,128);assert.ok(JSON.stringify(state).length<=1048576);
  const restored=createRecommendationSession({state});restored.update(result(12));assert.equal(restored.visible().length,0);
  restored.update(result(0));assert.equal(restored.visible().length,1,'old history is evicted rather than kept unbounded');
  assert.deepEqual(restored.review().findings,result(0).findings);
});

test('a temporarily absent or edited snoozed proposal resumes its original deadline when restored',()=>{
  let now=1000;const result=revision=>({signature:'fixture-current',findings:[{id:'required',objectIds:['wall-fixture']}],
    proposals:[{id:'assist-history',signature:'fixture-current',attentionKey:JSON.stringify({revision})}]});
  const session=createRecommendationSession({clock:()=>now});session.update(result(1));session.snooze('assist-history',500);
  session.update(result(2));assert.equal(session.visible().length,1);assert.equal(session.nextWakeAt(),null);
  session.update({...result(2),proposals:[]});assert.equal(session.nextWakeAt(),null);
  now=1400;const restored=createRecommendationSession({state:session.exportState(),clock:()=>now});restored.update(result(1));
  assert.equal(restored.nextWakeAt(),1500);assert.equal(restored.visible().length,0);
  now=1500;assert.equal(restored.visible().length,1);assert.equal(restored.nextWakeAt(),null);assert.deepEqual(restored.review().findings,result(1).findings);
});

test('stock footprint proposals explain actual dimensions, moving edges and measured purchasing benefit before comparison',()=>{
  const project=createBuilderProject(),proposal=analyze(project).proposals.find(item=>item.id.startsWith('assist-dimensions-'));
  assert.ok(proposal);const d=proposal.deltas;
  assert.ok(proposal.reason.includes(String(d.after.lengthIn)),proposal.reason);
  assert.ok(proposal.reason.includes(String(d.after.widthIn)),proposal.reason);
  assert.match(proposal.reason,/exterior|edge/i);assert.match(proposal.reason,/X|Y/);
  assert.match(proposal.reason,/stock|purchas/i);assert.ok(proposal.affectedIds.length);
  // The outside walls move, and with them the rooms the walls enclose.
  for(const id of proposal.affectedIds)assert.ok(project.architecture.floors.some(floor=>floor.walls.some(wall=>wall.id===id)||floor.rooms.some(room=>room.id===id)));
});

test('room boundary proposals locate the change, disclose added members and no cut benefit without repeated warnings or status enums',()=>{
  let project=createBuilderProject({...copy(defaults),storyHeights:[108,108]});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[24,24],b:[180,120],name:'Living'});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[180,24],b:[336,120],name:'Bedroom'});
  project=applyBuilderCommand(project,{type:'setRequirements',patch:{lockFootprint:true}});
  const result=analyze(project),proposal=beamProposal(result);assert.ok(proposal);
  assert.match(proposal.reason,/Floor 1/);assert.match(proposal.reason,/Living|Bedroom/);
  assert.match(proposal.reason,/beam|post/);assert.match(proposal.reason,/no .*cut|cuts .*unchanged|cut.*stay/i);
  assert.equal(new Set(proposal.tradeoffs).size,proposal.tradeoffs.length);
  assert.ok(proposal.affectedIds.every(id=>getFloor(project,1).walls.some(wall=>wall.id===id)));
  assert.doesNotMatch([proposal.reason,...proposal.evidence,...proposal.tradeoffs,...result.findings.map(finding=>finding.message)].join('\n'),/NOT_EVALUATED|applicable transverse bearing line/);
  assert.equal(proposal.structuralStatus,'NOT_EVALUATED');assert.equal(proposal.structuralApproval,false);
});

const autoProject=(length=360,width=216)=>{
  let project=createBuilderProject({...copy(defaults),length,width,storyHeights:[108,108],floorAxis:'length'});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[24,24],b:[144,96],name:'Studio'});
  return applyBuilderCommand(project,{type:'setRequirements',patch:{lockFootprint:true}});
};

test('live proposals provide short presentation metadata while detailed evidence and exact descriptors remain available',()=>{
  for(const proposal of [...analyze(roomProject()).proposals,...analyze(createBuilderProject()).proposals]){
    assert.ok(['boundary','orientation','dimensions'].includes(proposal.descriptor?.kind));
    assert.ok(proposal.presentation.title.length<=80);assert.ok(proposal.presentation.summary.length<=220);
    assert.ok(proposal.presentation.actionLabel);assert.ok(proposal.presentation.location);assert.ok(proposal.presentation.benefit);
    assert.ok(proposal.evidence.length);assert.ok(proposal.provenance.length);
    if(proposal.descriptor.kind==='boundary')assert.deepEqual(proposal.affectedIds,proposal.descriptor.wallIds);
    if(proposal.descriptor.kind==='dimensions'){assert.match(proposal.presentation.summary,/′|″/);assert.doesNotMatch(proposal.presentation.summary,/348\.5625|212\.1875/);}
  }
});

test('whole-building uncertainty and complete bearing information do not become spatial problems; genuine transfers stay local',()=>{
  const first=analyze(roomProject()),general=first.findings.find(finding=>finding.id==='builder-engineering');
  assert.equal(general.scope,'global');assert.equal(general.spatial,false);assert.equal(general.actionable,false);
  assert.ok(!first.findings.some(finding=>finding.id.startsWith('builder-engineering-floor-')));
  assert.equal(first.findings.find(finding=>finding.id==='builder-framing').scope,'global');
  const complete=beamProposal(first),completeFinding=analyze(complete.project).findings.find(finding=>finding.title==='Retained support needs engineering review');
  assert.equal(completeFinding.scope,'informational');assert.equal(completeFinding.spatial,false);
  let partial=autoProject();const wall=interior(partial);partial=applyBuilderCommand(partial,{type:'setWall',level:1,id:wall.id,patch:{construction:'beam_posts',bearing:'candidate'}});
  const local=analyze(partial).findings.find(finding=>finding.objectIds.includes(wall.id)&&finding.title==='Candidate support needs a transfer strategy');
  assert.equal(local.scope,'local');assert.equal(local.spatial,true);assert.equal(local.actionable,true);assert.match(local.presentation.summary,/Design needed/);
});

test('automatic orientation fixes actual source-stock assignment without changing architecture or claiming purchase savings from incomplete stock',()=>{
  const project=autoProject(),before=copy(project),result=analyze(project),snapshot=copy(result);
  assert.equal(typeof assistance.selectBuilderAutoCorrection,'function');
  const proposal=assistance.selectBuilderAutoCorrection(project,result);assert.ok(proposal);assert.deepEqual(proposal,result.autoCorrection);
  assert.equal(proposal.descriptor.kind,'orientation');assert.equal(proposal.project.shell.floorAxis,'width');
  assert.deepEqual(proposal.project.architecture,project.architecture);assert.deepEqual(proposal.project.shell.supportLayout,project.shell.supportLayout);
  const d=proposal.deltas;assert.equal(d.before.unassignedCount,3);assert.equal(d.after.unassignedCount,0);
  assert.equal(d.before.purchasedCltVolumeIn3,null);assert.equal(d.after.stockCount,39);assert.equal(d.cutCount,5);
  assert.equal(d.before.maxFloorPanelCutLengthIn,351.75);assert.equal(d.after.maxFloorPanelCutLengthIn,207.75);
  assert.match(proposal.presentation.summary,/3.*fit stock/i);assert.doesNotMatch(proposal.presentation.benefit,/sav|less purchased/i);
  assert.match(proposal.presentation.tradeoff,/5.*cut/);assert.equal(proposal.structuralApproval,false);assert.equal(proposal.structural.spanScreeningActive,false);
  assert.deepEqual(project,before);assert.deepEqual(result,snapshot);
});

test('automatic source purchase improvement remains honest about additional cuts and longer total blank lengths',()=>{
  const project=autoProject(216,180),result=analyze(project),proposal=assistance.selectBuilderAutoCorrection(project,result);assert.ok(proposal);
  assert.equal(proposal.deltas.before.purchasedCltVolumeIn3,2010844);assert.equal(proposal.deltas.after.purchasedCltVolumeIn3,1991869);
  assert.equal(proposal.deltas.before.maxFloorPanelCutLengthIn,207.75);assert.equal(proposal.deltas.after.maxFloorPanelCutLengthIn,171.75);
  assert.equal(proposal.deltas.cutCount,1);assert.equal(proposal.deltas.floorCutLengthIn,99.75);assert.match(proposal.presentation.tradeoff,/cut/);
  const actual=compareBuilderProjects(project,proposal.project,catalog,joints);assert.deepEqual(proposal.autoSafety,assistance.builderAutoCorrectionSafety(actual));
});

test('automatic orientation is evaluated independently from the three spatial proposal slots and survives module-worker transport',()=>{
  const project=roomProject(),result=analyze(project),proposal=assistance.selectBuilderAutoCorrection(project,result);
  // Both room-boundary alternatives keep their slots (the third, a beam on CLT ends, is no longer a construction).
  assert.equal(result.proposals.length,3);assert.ok(proposal);assert.equal(result.proposals.filter(item=>item.descriptor.kind==='boundary').length,2);assert.ok(result.search.builds<=12);
  const reply=handleBuilderAnalysisMessage({id:77,project,catalog,joints});assert.deepEqual(reply.result.autoCorrection,proposal);
});

test('automatic selection rejects stale, architectural, zero-benefit, longer-cut, extra-member and unresolved-conflict corrections',()=>{
  const project=autoProject(),result=analyze(project),proposal=assistance.selectBuilderAutoCorrection(project,result);assert.ok(proposal);
  const inspect=candidate=>assistance.selectBuilderAutoCorrection(project,{signature:result.signature,findings:result.findings,proposals:[candidate]});
  assert.equal(assistance.selectBuilderAutoCorrection(project,{...result,signature:'stale'}),null);
  const stale=copy(proposal);stale.signature='stale';assert.equal(inspect(stale),null);
  const architecture=copy(proposal);architecture.project.architecture.floors[0].rooms[0].name='Silently changed';assert.equal(inspect(architecture),null);
  const support=copy(proposal);support.project.shell.supportLayout.loads.livePsf=40;assert.equal(inspect(support),null);
  const constraints=copy(proposal);constraints.project.requirements.lockFootprint=false;assert.equal(inspect(constraints),null);
  const badKind=copy(proposal);badKind.descriptor.kind='boundary';assert.equal(inspect(badKind),null);
  const noProof=copy(proposal);delete noProof.autoSafety;assert.equal(inspect(noProof),null);
  for(const [metric,value] of [['maxFloorPanelCutLengthIn',400],['beamCount',1],['postCount',1],['supportMemberVolumeIn3',100],['unassignedCount',4]]){
    const bad=copy(proposal);bad.deltas.after[metric]=value;bad.deltas[metric]=value-bad.deltas.before[metric];assert.equal(inspect(bad),null,metric);
  }
  const noBenefit=copy(proposal);noBenefit.deltas.after=copy(noBenefit.deltas.before);for(const key of Object.keys(noBenefit.deltas.before))if(typeof noBenefit.deltas.before[key]==='number')noBenefit.deltas[key]=0;assert.equal(inspect(noBenefit),null);
  for(const collection of ['conflictsAfter','findingsAfter']){const bad=copy(proposal);bad.autoSafety[collection].push('{"id":"new-unresolved"}');assert.equal(inspect(bad),null,collection);}
  const wrongProof=copy(proposal);wrongProof.autoSafety.candidateSignature='unrelated';assert.equal(inspect(wrongProof),null);
  const claimedCapacity=copy(proposal);claimedCapacity.structural.status='APPROVED';assert.equal(inspect(claimedCapacity),null);
  const fabricatedSavings=copy(proposal);fabricatedSavings.deltas.purchasedCltVolumeIn3=-1;assert.equal(inspect(fabricatedSavings),null,'incomplete purchase deltas remain unknown');
  const missingMetric=copy(proposal);delete missingMetric.deltas.after.floorCutLengthIn;assert.equal(inspect(missingMetric),null);
});

test('panel orientation dismissal keeps lower-floor support dependencies despite upper-floor presentation levels',()=>{
  const project=autoProject(),result=analyze(project),first=result.autoCorrection,session=createRecommendationSession();
  session.update(result);session.dismiss(first.id);
  const changed=applyBuilderCommand(project,{type:'setWall',level:1,id:interior(project).id,patch:{bearing:'candidate'}}),next=analyze(changed);
  const orientation=next.autoCorrection??next.proposals.find(proposal=>proposal.descriptor.kind==='orientation');assert.ok(orientation);
  assert.equal(orientation.id,first.id);assert.notEqual(orientation.attentionKey,first.attentionKey);
  session.update(next);assert.ok(session.visible().some(proposal=>proposal.id===first.id));
});

test('a selected third boundary group receives actual bounded alternatives and worker context does not change the project signature',()=>{
  let project=createBuilderProject({...copy(defaults),storyHeights:[108,108],floorAxis:'length'});
  for(const [y,end] of [[48,120],[96,168],[144,72]])project=applyBuilderCommand(project,{type:'addWall',level:1,a:[24,y],b:[end,y]});
  project=applyBuilderCommand(project,{type:'setRequirements',patch:{lockFootprint:true}});
  const third=getFloor(project,1).walls.find(wall=>wall.source==='drawn'&&wall.a[1]===144),before=copy(project);
  assert.ok(!analyze(project).proposals.some(proposal=>proposal.descriptor.wallIds?.includes(third.id)),'the default bounded search does not include this short third line');
  const context={level:1,objectIds:[third.id]},focused=analyzeBuilderProject(project,catalog,joints,{context});
  assert.ok(focused.proposals.some(proposal=>proposal.descriptor.wallIds?.includes(third.id)),'selected line gets a real construction alternative');
  assert.equal(focused.proposals[0].descriptor.kind,'boundary');assert.ok(focused.proposals[0].descriptor.wallIds.includes(third.id));
  assert.equal(focused.signature,builderSignature(project));assert.ok(focused.search.builds<=12);assert.ok(focused.autoCorrection);
  const reply=handleBuilderAnalysisMessage({id:91,project,catalog,joints,context});assert.deepEqual(reply.result.proposals,focused.proposals);
  assert.deepEqual(project,before);assert.deepEqual(context,{level:1,objectIds:[third.id]});
});

test('selected vertical shared-room edge gets its own alternatives without a stock-worsening panel turn or an unrelated horizontal default',()=>{
  let project=createBuilderProject({...copy(defaults),storyHeights:[108,108],floorAxis:'width'});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[24,36],b:[144,156],name:'Living'});
  project=applyBuilderCommand(project,{type:'addRoom',level:1,a:[144,36],b:[264,156],name:'Bedroom'});
  project=applyBuilderCommand(project,{type:'setRequirements',patch:{lockFootprint:true}});
  const wall=getFloor(project,1).walls.find(wall=>wall.roomIds.length===2),result=analyzeBuilderProject(project,catalog,joints,{context:{level:1,objectIds:[wall.id]}});
  assert.ok(result.proposals.length);assert.ok(result.proposals[0].descriptor.wallIds.includes(wall.id));
  assert.equal(result.proposals[0].descriptor.construction,'clt');assert.equal(result.proposals[0].presentation.contextMatch,true);
  assert.equal(result.proposals[0].project.shell.floorAxis,'width','a partial room edge cannot improve bays by rotating into unavailable stock');
  for(const proposal of result.proposals.filter(proposal=>proposal.descriptor.wallIds?.includes(wall.id))){
    const materialOnly=proposal.deltas.stockCount>=0&&proposal.deltas.purchasedCltVolumeIn3>=0&&proposal.deltas.maxFloorPanelCutLengthIn>=0;
    if(materialOnly){assert.equal(proposal.presentation.significance,'construction_choice');assert.equal(proposal.presentation.liveEligible,false);}
  }
});

test('framing-only opening swaps stay demand-only and disclose room opening while genuine stock/cut improvements qualify for live assistance',()=>{
  const project=createBuilderProject({...copy(defaults),storyHeights:[108,108],floorAxis:'width'});
  const room=applyBuilderCommand(project,{type:'addRoom',level:1,a:[24,24],b:[144,96],name:'Studio'}),wall=interior(room),result=analyzeBuilderProject(room,catalog,joints,{context:{level:1,objectIds:[wall.id]}}),beam=beamProposal(result);assert.ok(beam);
  assert.equal(beam.presentation.opensRoom,true);assert.equal(beam.presentation.liveEligible,false);assert.equal(beam.presentation.significance,'construction_choice');
  assert.match(beam.presentation.tradeoff,/Opens.*room edge/);
  const correction=analyze(autoProject()).autoCorrection;assert.equal(correction.presentation.liveEligible,true);assert.equal(correction.presentation.significance,'stock_fit');
});

test('panel correction can use an existing complete physical support while retaining all member identities and no capacity claim',()=>{
  let project=roomProject();const wall=interior(project);
  project=applyBuilderCommand(project,{type:'setWall',level:1,id:wall.id,patch:{construction:'beam_posts',bearing:'candidate'}});
  const result=analyze(project),proposal=assistance.selectBuilderAutoCorrection(project,result);assert.ok(proposal);
  assert.deepEqual(proposal.project.architecture,project.architecture);assert.deepEqual(proposal.project.shell.supportLayout,project.shell.supportLayout);
  assert.equal(proposal.deltas.beamCount,0);assert.equal(proposal.deltas.postCount,0);assert.equal(proposal.deltas.supportMemberVolumeIn3,0);
  assert.equal(proposal.deltas.after.unassignedCount,0);assert.equal(proposal.structuralApproval,false);
  const after=analyze(proposal.project).findings.find(finding=>finding.objectIds.includes(wall.id)&&finding.scope==='informational');
  assert.ok(after);assert.equal(after.spatial,false);assert.equal(after.actionable,false);assert.equal(after.structuralApproval,false);
});
