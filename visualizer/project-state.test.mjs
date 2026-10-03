import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,validate,build,saveState,loadState,csv} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {defaultIntent,defaultWorkflow,createDesign,readProject,serializeProject,createProjectStore} from './project-state.mjs';

const key='sterling-shell-project-v1',backupKey=`${key}:last-valid`;
const serializers={savePhysical:saveState,loadPhysical:loadState};
const clone=value=>structuredClone(value);
const handover=fs.readFileSync(new URL('../qa/rebuild/design-integrated-handover.json',import.meta.url),'utf8');
function memory(){const values=new Map();return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};}
function project(state=cloneState(defaults)){return {state,intent:{...defaultIntent},design:{name:'Courtyard concept',id:'house-original',parentId:null}};}
function makeStore(storage,options={}){
  let time=1000,id=0;
  return createProjectStore({storage,...serializers,validatePhysical:validate,clock:()=>++time,createId:()=>`house-variant-${++id}`,...options});
}
function portable(p){return serializeProject(p,serializers);}

test('refresh recovers the integrated recipe, intent, name and workflow without altering the physical design',()=>{
  const storage=memory(),p=project(loadState(handover));
  p.intent={...p.intent,fixedWidth:true,minFootprintAreaIn2:480*144,desiredFootprintAreaIn2:540*144,maxDimensionChangeIn:12,supportPreference:'open_rooms'};
  const workflow={...clone(defaultWorkflow),step:4,briefConfirmed:true,shapeConfirmed:true,layoutAcceptedSignature:JSON.stringify({state:p.state,intent:p.intent})};
  workflow.supportAcceptedSignatures.roof='roof-accepted';
  const before=saveState(p.state),first=makeStore(storage).saveDraft(p,{workflow});assert.equal(first.ok,true);
  const refreshed=makeStore(storage).recover();assert.equal(refreshed.status,'saved');assert.equal(refreshed.source,'primary');
  assert.deepEqual(refreshed.project,p);assert.deepEqual(refreshed.workflow,workflow);assert.equal(saveState(refreshed.project.state),before);
  refreshed.project.state.storyHeights[0]=120;refreshed.project.intent.fixedWidth=false;refreshed.workflow.step=1;
  assert.deepEqual(makeStore(storage).recover().project,p,'recovery results cannot mutate the stored recipe');
});

test('corrupt latest draft restores a validated previous recipe and discloses backup recovery',()=>{
  const storage=memory(),store=makeStore(storage),original=project(),changed=clone(original);changed.state.length=384;
  assert.equal(store.saveDraft(original).ok,true);assert.equal(store.saveDraft(changed).ok,true);
  const backup=storage.getItem(backupKey);storage.setItem(key,'{"broken":');
  const recovered=makeStore(storage).recover();assert.equal(recovered.status,'corrupt');assert.equal(recovered.source,'backup');assert.deepEqual(recovered.project,original);
  assert.equal(storage.getItem(backupKey),backup,'read-only recovery retains the valid backup');
  const replacement=makeStore(storage);replacement.recover();assert.equal(replacement.saveDraft(changed).ok,true);
  assert.deepEqual(makeStore(storage).recover().project,changed);
  storage.setItem(key,'bad');storage.setItem(backupKey,'bad');
  const lost=makeStore(storage).recover();assert.equal(lost.status,'corrupt');assert.equal(lost.project,null);assert.match(lost.message,/Import|start/);
});

test('partial invalid fields, malformed intent and workflow never overwrite either valid storage value',()=>{
  const storage=memory(),store=makeStore(storage),p=project();store.saveDraft(p);
  const before=new Map(storage.values);
  const invalid=[{...p,state:{...p.state,length:'abc'}},{...p,intent:{...p.intent,minFootprintAreaIn2:0}},
    {...p,intent:{...p.intent,maxDimensionChangeIn:-1}},{...p,design:{...p.design,name:'  '}}];
  for(const next of invalid){const result=store.saveDraft(next);assert.equal(result.ok,false);assert.equal(result.status,'invalid');assert.deepEqual(storage.values,before);}
  for(const workflow of [{...clone(defaultWorkflow),step:6},{...clone(defaultWorkflow),quantity:8},
    {...clone(defaultWorkflow),supportAcceptedSignatures:{roof:'accepted'}}]){
    assert.equal(store.saveDraft(p,{workflow}).ok,false);assert.deepEqual(storage.values,before);
  }
  assert.deepEqual(store.status().project,p);
});

test('quota failures before and during commit retain the previous portable recipe and preserve download',()=>{
  for(const failingKey of [backupKey,key]){
    const storage=memory(),store=makeStore(storage),p=project();store.saveDraft(p);
    const current=storage.getItem(key),changed=clone(p);changed.state.length=396;
    const set=storage.setItem;storage.setItem=(k,v)=>{if(k===failingKey)throw new DOMException('Quota exceeded','QuotaExceededError');set(k,v);};
    const failed=store.saveDraft(changed);assert.equal(failed.ok,false);assert.equal(failed.status,'unavailable');assert.match(failed.message,/download/i);
    assert.equal(storage.getItem(key),current);assert.deepEqual(makeStore(storage).recover().project,p);
    assert.deepEqual(readProject(portable(changed),serializers),changed,'portable export remains independent of browser storage');
  }
});

test('security-denied storage is explicit and never substitutes a starter design for a working recipe',()=>{
  const denied={getItem(){throw new DOMException('Denied','SecurityError');},setItem(){throw new DOMException('Denied','SecurityError');}};
  const store=makeStore(denied),p=project(loadState(handover));
  const recovered=store.recover();assert.equal(recovered.status,'unavailable');assert.equal(recovered.project,null);
  const failed=store.saveDraft(p);assert.equal(failed.status,'unavailable');assert.equal(failed.ok,false);
  assert.equal(saveState(readProject(portable(p),serializers).state),saveState(p.state));
});

test('creating and editing a named variant preserves the original inset/roof/support state and exact quantities',()=>{
  const storage=memory(),store=makeStore(storage),p=project(loadState(handover));
  p.intent.supportPreference='open_rooms';
  const baseline=portable(p),variant=store.createVariant(p,'Courtyard variant');assert.equal(variant.ok,true);
  assert.equal(variant.project.design.parentId,p.design.id);assert.notEqual(variant.project.design.id,p.design.id);
  assert.deepEqual(variant.project.state,p.state);assert.deepEqual(variant.project.intent,p.intent);assert.equal(store.listDesigns().length,2);
  variant.project.state.storyHeights[0]=114;variant.project.intent.desiredFootprintAreaIn2=500*144;
  assert.equal(store.saveDraft(variant.project).ok,true);
  const original=makeStore(storage).restoreDesign(p.design.id);assert.equal(original.ok,true);assert.equal(portable(original.project),baseline);
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
  const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
  const a=build(p.state,catalog,rules),b=build(original.project.state,catalog,rules);
  assert.equal(csv(a),csv(b));assert.deepEqual(materialQuantities(a,buildSolids(a)),materialQuantities(b,buildSolids(b)));
  assert.equal(a.structuralApproval,false);assert.equal(b.structuralApproval,false);
});

test('bounded variant history and denied variant commits do not partially save or overwrite the original',()=>{
  const storage=memory(),store=makeStore(storage,{maxDesigns:2}),p=project();
  assert.equal(store.createVariant(p,'Variant one').ok,true);const before=new Map(storage.values);
  const failed=store.createVariant(p,'Variant two');assert.equal(failed.ok,false);assert.equal(failed.status,'invalid');assert.match(failed.message,/limit/);assert.deepEqual(storage.values,before);
  assert.equal(store.listDesigns().length,2);assert.deepEqual(store.restoreDesign(p.design.id).project,p);
  const separate=memory(),denied=makeStore(separate);denied.saveDraft(p);const old=separate.getItem(key);
  separate.setItem=()=>{throw Error('Storage denied');};
  assert.equal(denied.createVariant(p,'Unsaved variant').ok,false);assert.equal(separate.getItem(key),old);assert.equal(denied.listDesigns().length,0);
});

test('metadata-aware import remains physical-only for legacy callers and rejects malformed or unknown fields',()=>{
  const p=project(),physical=saveState(p.state),document=portable(p),metadata=[];
  assert.deepEqual(loadState(document,{onMetadata:m=>metadata.push(m)}),p.state);assert.deepEqual(metadata[0],{intent:p.intent,design:p.design});
  assert.equal(saveState(loadState(document)),physical);assert.ok(!Object.hasOwn(JSON.parse(physical),'intent'));
  const bad=[{intent:null},{intent:{}},{intent:{...p.intent,extra:true}},{intent:{...p.intent,fixedLength:'true'}},
    {intent:{...p.intent,supportPreference:'safe'}},{intent:{...p.intent,desiredFootprintAreaIn2:-1}},
    {design:null},{design:{...p.design,parentId:p.design.id}},{design:{...p.design,name:'bad\nname'}},
    {design:{...p.design,name:'x'.repeat(121)}},{design:{...p.design,name:' trailing '}},
    {workflow:{step:5}},{lastSavedAt:1000}];
  for(const patch of bad)assert.throws(()=>loadState(JSON.stringify({...JSON.parse(document),...patch})));
  metadata[0].intent.fixedWidth=true;assert.equal(readProject(document,serializers).intent.fixedWidth,false);
});

test('old v1 and v2 files migrate without hidden intent changes or invented support/loading assumptions',()=>{
  const legacy={length:360,width:216,height:108,pitch:6,overhang:12,ridge:'length',roof:'gable',wallPly:'TL300S',roofPly:'TL500S',kerf:.125,joint:'butt'};
  const v1=JSON.stringify({format:'sterling-shell-v1',units:'inches',catalogVersion:'1.0.0',state:legacy});
  const old=JSON.parse(saveState(defaults));delete old.state.recess;delete old.state.supportLayout;delete old.state.splinePanelGap;
  for(const text of [v1,JSON.stringify(old)]){
    const expected=loadState(text),notes=[],imported=readProject(text,{...serializers,onMigration:n=>notes.push(n)});
    assert.deepEqual(imported.state,expected);assert.deepEqual(imported.intent,defaultIntent);assert.equal(imported.design,null);assert.ok(notes.length);
    assert.deepEqual(imported.state.supportLayout.assemblies,[]);assert.deepEqual(imported.state.supportLayout.loads,{livePsf:null,superimposedDeadPsf:null,snowPsf:null});
    const exported=portable(imported);assert.equal(JSON.parse(exported).format,'sterling-shell-v2');assert.deepEqual(readProject(exported,serializers),imported);
  }
});

test('automatic timestamps, workflow navigation and local naming leave physical serialization and stable export unchanged',()=>{
  const p=project(),physical=saveState(p.state),file=portable(p),storage=memory(),store=makeStore(storage);
  store.saveDraft(p);store.saveDraft(p,{workflow:{...clone(defaultWorkflow),step:5}});
  assert.equal(portable(p),file);assert.equal(saveState(p.state),physical);
  const named=store.saveNamed(p,'Repeatable house');assert.equal(named.ok,true);assert.equal(named.project.design.name,'Repeatable house');assert.equal(named.project.design.id,p.design.id);
  assert.equal(saveState(named.project.state),physical);assert.ok(!Object.hasOwn(JSON.parse(portable(named.project)),'savedAt'));
  const created=createDesign('Fresh design',{createId:()=> 'house-new'});assert.equal(created.parentId,null);
});
