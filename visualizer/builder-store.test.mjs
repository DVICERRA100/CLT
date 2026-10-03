import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderStore} from './builder-store.mjs';
import {createBuilderProject,applyBuilderCommand,serializeBuilderProject} from './builder-model.mjs';
const memory=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};};
test('draft and named variants restore independently after a new store instance',()=>{
 const storage=memory(),store=createBuilderStore({storage,clock:()=>17}),original=createBuilderProject();
 store.saveDraft(original);const saved=store.saveVariant('Original',original);
 const modified=applyBuilderCommand(original,{type:'addRoom',level:1,a:[24,24],b:[120,120],name:'Study'});
 store.saveDraft(modified);const restored=createBuilderStore({storage});
 assert.equal(serializeBuilderProject(restored.load().project),serializeBuilderProject(modified));
 assert.equal(serializeBuilderProject(restored.restoreVariant(saved.id)),serializeBuilderProject(original));
 assert.equal(restored.listVariants().length,1);
});
test('corrupt newest draft recovers last valid record',()=>{
 const storage=memory(),store=createBuilderStore({storage}),p=createBuilderProject();
 store.saveDraft(p);store.saveDraft(p);storage.data.set('sterling-house-builder-v3','{broken');
 const r=createBuilderStore({storage}).load();assert.equal(r.status,'recovered');assert.deepEqual(r.project,p);
});
test('failed writes keep in-memory alternatives and previous record',()=>{
 const storage=memory(),store=createBuilderStore({storage}),p=createBuilderProject();store.saveDraft(p);store.saveVariant('Original',p);
 storage.setItem=()=>{throw Error('Quota exceeded');};
 assert.throws(()=>store.saveVariant('Cannot save',p),/Could not save locally/);assert.equal(store.listVariants().length,1);
});
test('variant names are plain data and invalid names are rejected',()=>{
 const storage=memory(),store=createBuilderStore({storage}),p=createBuilderProject();
 assert.throws(()=>store.saveVariant(' ',p),/Name/);assert.throws(()=>store.saveVariant('bad\nname',p),/Name/);
 const v=store.saveVariant('<house & studio>',p);assert.equal(v.name,'<house & studio>');
});

const attention=()=>({format:'sterling-house-builder-attention-v1',dismissed:[{id:'assist-fixture',key:'{"kind":"boundary","wallIds":["wall-1"]}'}],snoozed:[]});
test('attention saves preserve draft bytes, named alternatives and original snooze deadlines across reload',()=>{
 const storage=memory(),store=createBuilderStore({storage,clock:()=>17}),original=createBuilderProject();
 store.saveDraft(original);const variant=store.saveVariant('Original',original);
 const modified=applyBuilderCommand(original,{type:'addRoom',level:1,a:[24,24],b:[120,120],name:'Study'});store.saveDraft(modified);
 const before=JSON.parse(storage.getItem('sterling-house-builder-v3')),state=attention();
 state.snoozed.push({id:'assist-other',key:'{"kind":"orientation"}',until:1500});store.saveAttention(state);
 const saved=JSON.parse(storage.getItem('sterling-house-builder-v3'));
 assert.deepEqual(saved.draft,before.draft);assert.deepEqual(saved.variants,before.variants);assert.equal(saved.nextId,before.nextId);
 const recovered=createBuilderStore({storage}),loaded=recovered.load();assert.deepEqual(loaded.attention,state);
 assert.deepEqual(loaded.project,modified);assert.deepEqual(recovered.restoreVariant(variant.id),original);
 loaded.attention.dismissed.length=0;assert.deepEqual(recovered.load().attention,state,'restoration results do not alias storage state');
});
test('old storage records without attention remain readable and corrupt attention never discards a valid model',()=>{
 const storage=memory(),store=createBuilderStore({storage}),project=createBuilderProject();store.saveDraft(project);store.saveVariant('Original',project);
 const legacy=JSON.parse(storage.getItem('sterling-house-builder-v3'));delete legacy.attention;storage.data.set('sterling-house-builder-v3',JSON.stringify(legacy));
 assert.deepEqual(createBuilderStore({storage}).load().project,project);
 for(const malformed of [{format:'unknown'},null,{...attention(),dismissed:[{id:'bad',key:'broken'}]}, {...attention(),snoozed:[{id:'bad',key:'{}',until:-1}]},
  {...attention(),dismissed:[{id:'bad',key:JSON.stringify({value:'x'.repeat(262144)})}]}]){
  storage.data.set('sterling-house-builder-v3',JSON.stringify({...legacy,attention:malformed}));
  const restored=createBuilderStore({storage}),r=restored.load();assert.equal(r.status,'restored');assert.deepEqual(r.project,project);
  assert.equal(r.attention,undefined);assert.equal(restored.listVariants().length,1);
 }
});
test('invalid attention writes and quota failures leave draft, alternatives and attention intact',()=>{
 const storage=memory(),store=createBuilderStore({storage}),project=createBuilderProject();store.saveDraft(project);store.saveVariant('Original',project);store.saveAttention(attention());
 const snapshot=new Map(storage.data);
 assert.throws(()=>store.saveAttention({...attention(),snoozed:[{id:'bad',key:'{}',until:Infinity}]}),/attention/i);assert.deepEqual(storage.data,snapshot);
 storage.setItem=()=>{throw Error('Quota exceeded');};
 assert.throws(()=>store.saveAttention({...attention(),dismissed:[]}),/Could not save locally/);
 assert.deepEqual(store.load().attention,attention());assert.equal(store.listVariants().length,1);
});
test('attention commits retain a validated previous complete recovery record',()=>{
 const storage=memory(),store=createBuilderStore({storage}),project=createBuilderProject();store.saveDraft(project);store.saveVariant('Original',project);store.saveAttention(attention());
 store.saveAttention({...attention(),dismissed:[]});storage.data.set('sterling-house-builder-v3','{broken');
 const r=createBuilderStore({storage}).load();assert.equal(r.status,'recovered');assert.deepEqual(r.project,project);assert.deepEqual(r.attention,attention());assert.equal(r.variants.length,1);
});
test('a failed main attention write leaves the draft, alternative and prior attention recoverable',()=>{
 const storage=memory(),store=createBuilderStore({storage}),project=createBuilderProject();store.saveDraft(project);store.saveVariant('Original',project);store.saveAttention(attention());
 const saved=storage.setItem;storage.setItem=(key,value)=>{if(key==='sterling-house-builder-v3')throw Error('Main write refused');saved(key,value);};
 assert.throws(()=>store.saveAttention({...attention(),dismissed:[]}),/Could not save locally/);
 const r=createBuilderStore({storage}).load();assert.deepEqual(r.project,project);assert.deepEqual(r.attention,attention());assert.equal(r.variants.length,1);
 storage.data.set('sterling-house-builder-v3','{broken');const backup=createBuilderStore({storage}).load();
 assert.equal(backup.status,'recovered');assert.deepEqual(backup.project,project);assert.deepEqual(backup.attention,attention());assert.equal(backup.variants.length,1);
});
