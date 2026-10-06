import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createBuilderProject,builderSignature,applyBuilderCommand} from './builder-model.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {defaults} from './model.mjs';
import {compareBuilderProjects} from './builder-assist.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const session=()=>createBuilderSession(createBuilderProject(),catalog,joints);
test('an invalid edit leaves project, physical quantities, and history unchanged',()=>{
 const s=session(),before=s.getState();
 assert.throws(()=>s.command({type:'addRoom',level:1,a:[24,24],b:[500,300]}));
 assert.equal(builderSignature(s.getState().project),builderSignature(before.project));
 assert.deepEqual(s.getState().built.quantities,before.built.quantities);
 assert.equal(s.getState().canUndo,false);
});
test('one room command is one undoable change and redo restores its physical result',()=>{
 const s=session(),den=st=>st.project.architecture.floors[0].rooms.find(r=>r.name==='Den');s.command({type:'addRoom',level:1,a:[24,24],b:[120,120],name:'Den'});
 const added=s.getState();assert.ok(den(added));
 assert.equal(added.built.quantities.framing.partitionAreaFt2,288);
 s.undo();assert.equal(den(s.getState()),undefined);
 s.redo();assert.deepEqual(s.getState().project,added.project);
 s.undo();s.command({type:'addColumn',level:1,point:[72,72]});assert.equal(s.getState().canRedo,false);
});
test('stale alternatives reject and current alternative application undoes atomically',()=>{
 const s=session(),base=s.getState().project,candidate=structuredClone(base);candidate.shell.length=372;
 // Shell edits must synchronize exterior identities through the model API.
 s.command({type:'setShell',shell:candidate.shell});const next=s.getState().project;s.undo();
 const proposal={signature:builderSignature(base),project:next};s.applyProposal(proposal);
 assert.equal(s.getState().project.shell.length,372);s.undo();assert.deepEqual(s.getState().project,base);
 s.command({type:'addColumn',level:1,point:[72,72]});const before=s.getState().project;
 assert.throws(()=>s.applyProposal(proposal),/changed|stale/i);assert.deepEqual(s.getState().project,before);
});

test('combined building settings validate the final area and apply newly enabled locks afterwards',()=>{
 const s=session(),shell=structuredClone(s.getState().project.shell);shell.length=480;
 s.configure(shell,{minAreaFt2:700,lockLength:true});
 assert.equal(s.getState().project.shell.length,480);assert.equal(s.getState().project.requirements.minAreaFt2,700);
 assert.equal(s.getState().project.requirements.lockLength,true);
 s.undo();assert.equal(s.getState().project.shell.length,360);assert.equal(s.getState().project.requirements.minAreaFt2,0);
});
test('combined building settings preserve existing locks unless explicitly unlocked',()=>{
 const s=session();s.command({type:'setRequirements',patch:{lockLength:true}});
 const shell=structuredClone(s.getState().project.shell);shell.length=480;
 assert.throws(()=>s.configure(shell,{minAreaFt2:700}),/lock/i);
 assert.equal(s.getState().project.shell.length,360);
 s.configure(shell,{minAreaFt2:700,lockLength:false});assert.equal(s.getState().project.shell.length,480);
});

const orientationProject=(patch={})=>createBuilderProject({...structuredClone(defaults),storyHeights:[108,108],floorAxis:'length',...patch});
const orientationSession=(project=orientationProject(),panels=catalog)=>createBuilderSession(project,panels,joints);
const axisProposal=(project,axis=project.shell.floorAxis==='length'?'width':'length')=>{const candidate=structuredClone(project);candidate.shell.floorAxis=axis;return {id:'auto-axis-fixture',signature:builderSignature(project),project:candidate,descriptor:{kind:'orientation',axis,levels:project.architecture.floors.filter(f=>f.level>1).map(f=>f.level)},deltas:{unassignedCount:-999,stockCount:-999},autoSafety:{forged:true},structuralApproval:false,structural:{loadChainComplete:false,spanScreeningActive:false}};};
const correctionOptions=state=>({expectedSignature:builderSignature(state.project),mergeWithPrevious:state.autoCorrectionTransaction});
const stateFingerprint=s=>JSON.stringify({project:s.getState().project,quantities:s.getState().built.quantities,canUndo:s.getState().canUndo,canRedo:s.getState().canRedo,revision:s.getState().revision,transaction:s.getState().autoCorrectionTransaction});

test('a verified floor-axis repair folds into the initiating edit and one Undo/Redo recovers each exact physical result',()=>{
  const initial=applyBuilderCommand(orientationProject(),{type:'setRequirements',patch:{lockFootprint:true,minAreaFt2:540}}),s=orientationSession(initial),edited=s.command({type:'addRoom',level:1,a:[24,24],b:[144,96]}),proposal=axisProposal(edited.project),comparison=compareBuilderProjects(edited.project,proposal.project,catalog,joints);
  assert.equal(comparison.deltas.before.unassignedCount,3);assert.equal(comparison.deltas.after.unassignedCount,0);assert.ok(comparison.deltas.cutCount>0,'completed assignments expose additional real cuts');assert.ok(comparison.deltas.maxFloorPanelCutLengthIn<0);assert.ok(edited.autoCorrectionTransaction);assert.equal(edited.autoCorrectionTransaction.signature,builderSignature(edited.project));
  const corrected=s.applyAutoCorrection(proposal,correctionOptions(edited));assert.equal(corrected.project.shell.floorAxis,'width');assert.deepEqual(corrected.project.architecture,edited.project.architecture);assert.deepEqual(corrected.project.requirements,initial.requirements);assert.equal(corrected.built.model.bad.length,0);assert.equal(corrected.autoCorrectionTransaction,null);assert.ok(corrected.revision>edited.revision);assert.equal(corrected.canUndo,true);
  s.undo();assert.deepEqual(s.getState().project,initial);assert.equal(s.getState().canUndo,false);assert.equal(s.getState().canRedo,true);s.redo();assert.deepEqual(s.getState().project,corrected.project);assert.deepEqual(s.getState().built.quantities,corrected.built.quantities);assert.equal(s.getState().autoCorrectionTransaction,null);
});

test('automatic direction correction preserves exact per-floor locks, rooms, columns, zones and source support records',()=>{
  let p=orientationProject();p=applyBuilderCommand(p,{type:'addRoom',level:2,a:[24,24],b:[144,96]});const r=p.architecture.floors[1].rooms[0];p=applyBuilderCommand(p,{type:'setRoom',level:2,id:r.id,patch:{locked:true,minAreaFt2:60}});p=applyBuilderCommand(p,{type:'addZone',level:1,a:[216,48],b:[300,96]});p.shell.supportLayout.assemblies=[{id:'retained-assembly',supportedFloor:2,kind:'beam_columns',axis:'width',position:180,start:24,end:192,beam:{material:'glulam',width:6,depth:12},columns:[{id:'source-a',at:30,material:'glulam',width:6,depth:6},{id:'source-b',at:186,material:'generic_timber',width:6,depth:6}]}];p.legacyMetadata={design:{id:'source-record',name:'Source design',parentId:null}};
  const s=orientationSession(p),edited=s.command({type:'addColumn',level:1,point:[72,72]}),proposal=axisProposal(edited.project),expected=structuredClone(edited.project);expected.shell.floorAxis='width';s.applyAutoCorrection(proposal,correctionOptions(edited));assert.equal(JSON.stringify(s.getState().project),JSON.stringify(expected));s.undo();assert.deepEqual(s.getState().project,p);
});

test('stale signatures and initiating transaction tokens cannot merge across successive or repeated physical states',()=>{
  const s=orientationSession(),first=s.command({type:'addColumn',level:1,point:[72,72]}),proposal=axisProposal(first.project);s.command({type:'moveColumn',level:1,id:first.project.architecture.floors[0].columns[0].id,point:[96,72]});let before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(proposal,correctionOptions(first)),/changed|stale|transaction/i);assert.equal(stateFingerprint(s),before);
  s.command({type:'moveColumn',level:1,id:first.project.architecture.floors[0].columns[0].id,point:[72,72]});assert.equal(builderSignature(s.getState().project),builderSignature(first.project));before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(proposal,correctionOptions(first)),/transaction|history|stale/i);assert.equal(stateFingerprint(s),before);
  const current=s.getState(),forged={...first.autoCorrectionTransaction,signature:builderSignature(current.project)};assert.throws(()=>s.applyAutoCorrection(proposal,{expectedSignature:builderSignature(current.project),mergeWithPrevious:forged}),/transaction|history|stale/i);assert.throws(()=>s.applyAutoCorrection(proposal,{expectedSignature:builderSignature(current.project),mergeWithPrevious:true}),/token|transaction/i);assert.equal(stateFingerprint(s),before);
});

test('Undo/Redo, recovery replace, proposals and explicit orientation changes invalidate automatic merge eligibility',()=>{
  for(const action of ['undo-redo','replace','proposal','axis','configure-axis']){const s=orientationSession(),edited=s.command({type:'addColumn',level:1,point:[72,72]}),proposal=axisProposal(edited.project);if(action==='undo-redo'){s.undo();s.redo();}if(action==='replace')s.replace(structuredClone(edited.project));if(action==='proposal')s.applyProposal(proposal);if(action==='axis')s.command({type:'setShell',shell:proposal.project.shell});if(action==='configure-axis')s.configure(proposal.project.shell,{});assert.equal(s.getState().autoCorrectionTransaction,null);const before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(axisProposal(s.getState().project),{expectedSignature:builderSignature(s.getState().project),mergeWithPrevious:edited.autoCorrectionTransaction}),/transaction|history|stale/i);assert.equal(stateFingerprint(s),before);}
  const startup=orientationSession();assert.equal(startup.getState().autoCorrectionTransaction,null);assert.throws(()=>startup.applyAutoCorrection(axisProposal(startup.getState().project),{expectedSignature:builderSignature(startup.getState().project),mergeWithPrevious:true}),/token|transaction/i);
});

test('fresh configuration geometry can initiate a merge, but unrelated constraint-only and no-op edits cannot',()=>{
  const s=orientationSession(),shell=structuredClone(s.getState().project.shell);shell.length=384;const edited=s.configure(shell,{lockLength:true});assert.ok(edited.autoCorrectionTransaction);const corrected=s.applyAutoCorrection(axisProposal(edited.project),correctionOptions(edited));s.undo();assert.equal(s.getState().project.shell.length,360);assert.equal(s.getState().project.requirements.lockLength,undefined);s.redo();assert.deepEqual(s.getState().project,corrected.project);
  const other=orientationSession(),first=other.command({type:'addColumn',level:1,point:[72,72]});other.command({type:'setRequirements',patch:{minAreaFt2:100}});assert.equal(other.getState().autoCorrectionTransaction,null);other.command({type:'moveColumn',level:1,id:first.project.architecture.floors[0].columns[0].id,point:[72,72]});assert.equal(other.getState().autoCorrectionTransaction,null);
});

test('automatic corrections reject architectural, source and requirement mutations despite forged benefit evidence',()=>{
  const s=orientationSession(),edited=s.command({type:'addRoom',level:1,a:[24,24],b:[144,96]});for(const mutation of [p=>p.architecture.floors[0].rooms[0].name='Renamed',p=>p.requirements.minAreaFt2=1,p=>p.shell.kerf=.25,p=>p.shell.supportLayout.manualTargetBayIn=80,p=>p.shell.roof='shed']){const proposal=axisProposal(edited.project);mutation(proposal.project);const before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(proposal,correctionOptions(edited)),/only|preserv|orientation|direction/i);assert.equal(stateFingerprint(s),before);}
  const malformed=axisProposal(edited.project);malformed.descriptor.kind='boundary';assert.throws(()=>s.applyAutoCorrection(malformed,correctionOptions(edited)),/orientation|direction/i);
});

test('a forged or nonbeneficial orientation never changes the project, model or history',()=>{
  for(const p of [orientationProject({storyHeights:[108]}),orientationProject({floorAxis:'width'}),orientationProject({length:420,width:240})]){const s=orientationSession(p),edited=s.command({type:'addColumn',level:1,point:[72,72]}),proposal=axisProposal(edited.project),before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(proposal,correctionOptions(edited)),/improv|benefit|material|stock/i);assert.equal(stateFingerprint(s),before);}
});

test('correction build failure preserves the initiating edit and token without adding history',()=>{
  const panels=structuredClone(catalog),s=orientationSession(orientationProject(),panels),edited=s.command({type:'addColumn',level:1,point:[72,72]}),before=stateFingerprint(s);assert.equal(typeof s.applyAutoCorrection,'function');panels.length=0;assert.throws(()=>s.applyAutoCorrection(axisProposal(edited.project),correctionOptions(edited)));assert.equal(stateFingerprint(s),before);panels.push(...catalog);s.undo();assert.equal(s.getState().project.architecture.floors[0].columns.length,0);assert.equal(s.getState().canUndo,false);
});

test('known sourced purchase improvement can commit a measured cut tradeoff without claiming unknown savings',()=>{
  const s=orientationSession(orientationProject({length:216,width:180})),edited=s.command({type:'addColumn',level:1,point:[72,72]}),proposal=axisProposal(edited.project),comparison=compareBuilderProjects(edited.project,proposal.project,catalog,joints);assert.equal(comparison.deltas.before.unassignedCount,0);assert.equal(comparison.deltas.after.unassignedCount,0);assert.ok(comparison.deltas.purchasedCltVolumeIn3<0);assert.ok(comparison.deltas.cutCount>0);assert.ok(comparison.deltas.floorCutLengthIn>0);assert.ok(comparison.deltas.maxFloorPanelCutLengthIn<0);
  const corrected=s.applyAutoCorrection(proposal,correctionOptions(edited));assert.equal(corrected.project.shell.floorAxis,'width');assert.deepEqual(corrected.built.quantities,comparison.candidate.quantities);s.undo();assert.equal(s.getState().project.architecture.floors[0].columns.length,0);
});

test('tokens are isolated from returned-state mutation, failed commands and other sessions',()=>{
  const s=orientationSession(),edited=s.command({type:'addColumn',level:1,point:[72,72]}),original=structuredClone(edited.autoCorrectionTransaction);edited.autoCorrectionTransaction.id='modified-by-caller';assert.deepEqual(s.getState().autoCorrectionTransaction,original);const before=stateFingerprint(s);assert.throws(()=>s.command({type:'addRoom',level:1,a:[24,24],b:[1000,1000]}));assert.equal(stateFingerprint(s),before);
  const other=orientationSession(),otherEdit=other.command({type:'addColumn',level:1,point:[72,72]});assert.equal(builderSignature(otherEdit.project),builderSignature(edited.project));assert.throws(()=>other.applyAutoCorrection(axisProposal(otherEdit.project),{expectedSignature:builderSignature(otherEdit.project),mergeWithPrevious:original}),/transaction|history|stale/i);assert.equal(other.getState().project.shell.floorAxis,'length');
});

test('an automatic result cannot introduce structural approval or active capacity claims',()=>{
  const s=orientationSession(),edited=s.command({type:'addColumn',level:1,point:[72,72]});for(const mutate of [p=>p.structuralApproval=true,p=>p.structural.loadChainComplete=true,p=>p.structural.spanScreeningActive=true]){const proposal=axisProposal(edited.project);mutate(proposal);const before=stateFingerprint(s);assert.throws(()=>s.applyAutoCorrection(proposal,correctionOptions(edited)),/improv|material/i);assert.equal(stateFingerprint(s),before);}
});
