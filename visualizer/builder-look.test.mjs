import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createBuilderProject,applyBuilderCommand,builderSignature,serializeBuilderProject,parseBuilderProject,validateBuilderProject} from './builder-model.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {createBuilderStore} from './builder-store.mjs';
import {starters,starterProject} from './builder-starters.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {DEFAULT_LOOK,CLADDING,ROOFING,POSTS,RAILS,PALETTES,validateLook,lookOf,lookWith,describeLook,wallPalette,starterLook} from './builder-look.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};

test('a look is validated, filled in from the default and never accepts unknown choices',()=>{
 assert.deepEqual(validateLook({}),DEFAULT_LOOK);
 assert.deepEqual(validateLook({wall:{kind:'stucco'}}).wall,{kind:'stucco',color:DEFAULT_LOOK.wall.color});
 assert.equal(validateLook({trim:'#ABCDEF'}).trim,'#abcdef','colours are stored lowercase');
 for(const bad of [{wall:{kind:'brick'}},{roof:{kind:'slate'}},{post:'twisted'},{rail:'glass'},{trim:'white'},{trim:'#fff'},{door:7},{extra:1},{wall:{kind:'wood',extra:1}},[],null])assert.throws(()=>validateLook(bad),/Look/,JSON.stringify(bad));
 for(const list of [CLADDING,ROOFING,POSTS,RAILS])assert.ok(list.length>=3&&list.every(x=>x.id&&x.name));
 for(const [name,list] of Object.entries(PALETTES))assert.ok(list.length>=5&&list.every(c=>/^#[0-9a-f]{6}$/.test(c.hex)&&c.name),name);
 assert.equal(JSON.stringify(DEFAULT_LOOK).includes('null'),false);
});

test('look choices read in homeowner words, never ids or construction terms',()=>{
 const words=JSON.stringify([CLADDING,ROOFING,POSTS,RAILS,PALETTES]).match(/"name":"[^"]*"/g).join(' ');
 assert.doesNotMatch(words,/\b(ply|psf|sku|layup|span|clt|null|undefined)\b/i);
});

test('picking a tile or swatch changes only that part of the look',()=>{
 const base=validateLook({});
 const batten=lookWith(base,'wall.kind:batten');
 assert.equal(batten.wall.kind,'batten');assert.notEqual(batten.wall.color,base.wall.color,'a stain is not offered as paint, so the first paint colour is used');
 assert.ok(wallPalette('batten').some(c=>c.hex===batten.wall.color));
 const sage=lookWith(batten,'wall.color:#a9b8a0');assert.equal(lookWith(sage,'wall.kind:stucco').wall.color,'#a9b8a0','a paint colour carries between painted claddings');
 assert.equal(lookWith(sage,'wall.kind:wood').wall.color,wallPalette('wood')[0].hex);
 for(const [spec,path] of [['roof.kind:shingle',['roof','kind']],['roof.color:#3f464a',['roof','color']],['trim:#3a3f44',['trim']],['door:#244a63',['door']],['windowFrame:#222222',['windowFrame']],['post:round',['post']],['rail:simple',['rail']],['porchRail:picket',['porchRail']]]){
  const next=lookWith(base,spec),was=structuredClone(base);let a=next,b=was;for(const k of path.slice(0,-1)){a=a[k];b=b[k];}a[path.at(-1)]=b[path.at(-1)];
  assert.deepEqual(next,was,spec+' touches only '+path.join('.'));
 }
 assert.throws(()=>lookWith(base,'wall.kind:brick'),/Look/);assert.throws(()=>lookWith(base,'nothing:1'),/Unknown/);
 assert.equal(describeLook(base,lookWith(base,'wall.kind:batten')),'Walls → Board and batten');
 assert.equal(describeLook(base,lookWith(base,'roof.color:#3f464a')),'Roof colour → Charcoal');
 assert.equal(describeLook(base,lookWith(base,'rail:picket')),'Balcony railing → Picket');
 assert.equal(describeLook(base,lookWith(base,'porchRail:simple')),'Porch railing → Simple');
 assert.equal(base.porchRail,'none','a porch at the ground starts without a railing');
 assert.equal(describeLook(base,lookWith(base,'post:tapered')),'Porch posts → Tapered');
});

test('the look is part of the saved project, optional, and old files open with the default',()=>{
 const p=createBuilderProject();
 assert.equal(p.look,undefined,'a new project has no look until one is picked');assert.deepEqual(lookOf(p),DEFAULT_LOOK);
 const styled=applyBuilderCommand(p,{type:'setLook',look:lookWith(lookOf(p),'rail:cable')});
 assert.equal(styled.look.rail,'cable');assert.equal(p.look,undefined,'the command never edits its input');
 const text=serializeBuilderProject(styled),back=parseBuilderProject(text);
 assert.deepEqual(back.look,styled.look);assert.deepEqual(JSON.parse(text).project.look,styled.look);
 const old=JSON.parse(serializeBuilderProject(p));assert.equal(Object.hasOwn(old.project,'look'),false);
 assert.deepEqual(lookOf(parseBuilderProject(JSON.stringify(old))),DEFAULT_LOOK);
 const broken=structuredClone(styled);broken.look.rail='glass';assert.throws(()=>validateBuilderProject(broken),/Look/);
 assert.throws(()=>applyBuilderCommand(p,{type:'setLook',look:{rail:'glass'}}),/Look/);
 assert.throws(()=>applyBuilderCommand(p,{type:'setLook',look:{},extra:1}),/Look/);
});

test('a look never enters the signature, so panels, supports and guidance are unaffected',()=>{
 const p=createBuilderProject();
 const q=applyBuilderCommand(p,{type:'setLook',look:lookWith(lookOf(p),'wall.kind:stucco')});
 assert.equal(builderSignature(q),builderSignature(p));
});

test('one look edit is one Undo step, with the construction untouched',()=>{
 const base=autoBuild(starterProject('cabin'),catalog,joints,spans).project,session=createBuilderSession(base,catalog,joints);
 const before=session.getState(),construction=JSON.stringify(before.built.quantities);
 session.replace(applyBuilderCommand(session.getState().project,{type:'setLook',look:lookWith(lookOf(session.getState().project),'wall.kind:smooth')}));
 const after=session.getState();
 assert.equal(after.historyDepth,before.historyDepth+1);assert.equal(after.project.look.wall.kind,'smooth');
 assert.equal(JSON.stringify(after.built.quantities),construction,'panel and material takeoff unchanged');
 assert.equal(JSON.stringify(after.project.shell),JSON.stringify(before.project.shell));
 session.undo();assert.equal(session.getState().project.look.wall.kind,starterLook('cabin').wall.kind);
 session.redo();assert.equal(session.getState().project.look.wall.kind,'smooth');
 // The same look again is not a new step.
 const depth=session.getState().historyDepth;session.replace(structuredClone(session.getState().project));assert.equal(session.getState().historyDepth,depth);
});

test('the browser store and named versions keep the look',()=>{
 const store=createBuilderStore({storage:memory()});
 const p=applyBuilderCommand(starterProject('family'),{type:'setLook',look:lookWith(lookOf(starterProject('family')),'post:round')});
 store.saveDraft(p);assert.equal(store.load().project.look.post,'round');
 const saved=store.saveVariant('Round posts',p);assert.equal(store.restoreVariant(saved.id).look.post,'round');
});

test('every starter has a valid, distinct, tasteful look and the blank start uses the default',()=>{
 const seen=new Set();
 for(const s of starters){
  const p=starterProject(s.id);validateBuilderProject(p);
  if(s.id==='blank'){assert.equal(p.look,undefined);continue;}
  assert.ok(p.look,s.id+' has a look');assert.deepEqual(validateLook(p.look),p.look,s.id+' stores a complete look');
  assert.ok(wallPalette(p.look.wall.kind).some(c=>c.hex===p.look.wall.color),s.id+' wall colour belongs to its cladding');
  // Every colour is one the panel offers, so the step never has to say "Custom" for a starter.
  for(const [list,hex] of [[PALETTES.roof,p.look.roof.color],[PALETTES.trim,p.look.trim],[PALETTES.door,p.look.door],[PALETTES.frame,p.look.windowFrame]])assert.ok(list.some(c=>c.hex===hex),s.id+' '+hex);
  seen.add(JSON.stringify([p.look.wall,p.look.roof]));
 }
 assert.equal(seen.size,starters.length-1,'each starter looks different');
});

test('automatic construction keeps the look it was given',()=>{
 const p=starterProject('ranch'),solved=autoBuild(p,catalog,joints,spans).project;
 assert.deepEqual(solved.look,p.look);
});
