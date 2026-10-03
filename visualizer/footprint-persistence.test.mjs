import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaults,cloneState,validate,saveState,loadState} from './model.mjs';
import {footprintPreset,pushFootprintWall} from './footprint.mjs';
import {defaultIntent,defaultWorkflow,createProjectStore,readProject,serializeProject} from './project-state.mjs';

const key='sterling-shell-project-v1',serializers={savePhysical:saveState,loadPhysical:loadState};
const clone=value=>structuredClone(value);
function memory(){const values=new Map();return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};}
function project(state=cloneState(defaults)){return {state,intent:{...defaultIntent},design:{name:'Original house',id:'original-house',parentId:null}};}
function store(storage){let clock=100,id=0;return createProjectStore({storage,...serializers,validatePhysical:validate,clock:()=>++clock,createId:()=>`variant-${++id}`});}

test('missing legacy footprint becomes null without inferring an outline or changing other physical fields',()=>{
  const original=cloneState(defaults),document=JSON.parse(saveState(original));delete document.state.footprint;
  const notices=[],restored=loadState(JSON.stringify(document),{onMigration:value=>notices.push(value)});
  assert.equal(restored.footprint,null);assert.deepEqual(restored,original);
  assert.ok(notices.some(value=>/footprint|outline/i.test(value)));
});

test('portable L-shaped recipe retains exact vertices, wall identities and user intent',()=>{
  const p=project(footprintPreset(cloneState(defaults),'l'));
  p.intent={...p.intent,fixedLength:true,maxDimensionChangeIn:0,supportPreference:'open_rooms'};
  const text=serializeProject(p,serializers),restored=readProject(text,serializers);
  assert.deepEqual(restored,p);assert.deepEqual(JSON.parse(text).state.footprint,p.state.footprint);
  assert.equal(JSON.parse(text).units,'inches');
  restored.state.footprint.vertices[0][0]=10;
  assert.notDeepEqual(restored.state.footprint,p.state.footprint,'returned outline has no mutable alias');
});

test('malformed, diagonal and duplicate-ID outlines are rejected rather than rectangularized',()=>{
  const document=JSON.parse(saveState(footprintPreset(cloneState(defaults),'l')));
  const mutations=[
    value=>value.update={approved:true},
    value=>value.vertices[1][1]+=3,
    value=>value.wallIds[1]=value.wallIds[0],
    value=>value.wallIds.pop(),
    value=>value.vertices[1][0]='360',
    value=>value.version=2,
  ];
  for(const mutate of mutations){const broken=clone(document);mutate(broken.state.footprint);assert.throws(()=>loadState(JSON.stringify(broken)));}
});

test('named custom variant, refresh and restore preserve the original and exact edited wall coordinates',()=>{
  const storage=memory(),first=store(storage),original=project();
  const variant=first.createVariant(original,'L-shaped house');assert.equal(variant.ok,true);
  const p=variant.project;p.state=footprintPreset(p.state,'l');
  const wall=p.state.footprint.wallIds[0];p.state=pushFootprintWall(p.state,wall,6);
  assert.equal(first.saveNamed(p,p.design.name).ok,true);
  const refreshed=store(storage).recover();assert.deepEqual(refreshed.project,p);
  const old=store(storage).restoreDesign(original.design.id);assert.equal(old.ok,true);assert.deepEqual(old.project,original);
  const changed=store(storage).restoreDesign(p.design.id);assert.equal(changed.ok,true);assert.deepEqual(changed.project,p);
  assert.equal(changed.project.design.parentId,original.design.id);
});

test('invalid custom outline never overwrites the saved draft or its valid backup',()=>{
  const storage=memory(),first=store(storage),p=project(footprintPreset(cloneState(defaults),'l'));
  assert.equal(first.saveDraft(p).ok,true);const before=new Map(storage.values),invalid=clone(p);
  invalid.state.footprint.wallIds[1]=invalid.state.footprint.wallIds[0];
  const rejected=first.saveDraft(invalid);assert.equal(rejected.ok,false);assert.equal(rejected.status,'invalid');assert.deepEqual(storage.values,before);
  assert.deepEqual(store(storage).recover().project,p);
});

test('legacy local acceptance signatures migrate only for the unchanged null-footprint recipe',()=>{
  const storage=memory(),first=store(storage),p=project(),accepted=JSON.stringify({state:p.state,intent:p.intent});
  const workflow={...clone(defaultWorkflow),step:5,briefConfirmed:true,shapeConfirmed:true,layoutAcceptedSignature:accepted};
  workflow.supportAcceptedSignatures.roof=accepted;assert.equal(first.saveDraft(p,{workflow}).ok,true);
  const old=JSON.parse(storage.getItem(key)),portable=JSON.parse(old.current.document);
  delete portable.state.footprint;old.current.document=JSON.stringify(portable);
  const legacySignature=JSON.stringify({state:portable.state,intent:p.intent});
  old.current.workflow.layoutAcceptedSignature=legacySignature;old.current.workflow.supportAcceptedSignatures.roof=legacySignature;
  storage.setItem(key,JSON.stringify(old));const recovered=store(storage).recover();
  assert.equal(recovered.workflow.layoutAcceptedSignature,accepted);assert.equal(recovered.workflow.supportAcceptedSignatures.roof,accepted);
  const stale=JSON.parse(storage.getItem(key)),wrong=JSON.parse(legacySignature);wrong.state.length+=1;
  stale.current.workflow.layoutAcceptedSignature=JSON.stringify(wrong);storage.setItem(key,JSON.stringify(stale));
  assert.equal(store(storage).recover().workflow.layoutAcceptedSignature,JSON.stringify(wrong),'a real physical change stays unaccepted');
});
