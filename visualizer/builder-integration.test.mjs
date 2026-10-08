import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {defaults,build} from './model.mjs';
import {createBuilderProject,applyBuilderCommand,serializeBuilderProject,parseBuilderProject,getFloor,builderSignature} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {compareBuilderProjects,analyzeBuilderProject,createRecommendationSession} from './builder-assist.mjs';
import {createBuilderStore} from './builder-store.mjs';
import {openWithBeam} from './builder-wall-beams.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const clone=x=>structuredClone(x);
const shell=()=>({...clone(defaults),storyHeights:[108,108],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},back:null}});
function carriage(){let p=createBuilderProject(shell());for(const c of [
 {type:'addRoom',level:1,a:[48,24],b:[168,96],name:'Workshop'},
 {type:'addZone',level:1,a:[192,24],b:[312,180],name:'Open garage'},
 {type:'addRoom',level:2,a:[48,24],b:[168,108],name:'Living'},
 {type:'addRoom',level:2,a:[168,24],b:[288,108],name:'Bedroom'},
 ])p=applyBuilderCommand(p,c);return p;}
test('carriage house integrates distinct floors, one shared wall and construction quantities',()=>{
 let p=carriage();const f=getFloor(p,2),ids=['Living','Bedroom'].map(n=>f.rooms.find(r=>r.name===n).id),shared=f.walls.filter(w=>!w.open&&ids.every(id=>w.roomIds.includes(id)));assert.equal(shared.length,1);
 const before=clone(shared[0]),lower=JSON.stringify(getFloor(p,1));const values=[];
 // Stud, CLT, load-bearing CLT, and opened with a beam above (a beam is a beam assembly, never a wall construction).
 for(const construction of ['framed','clt','bearing','beam']){
  p=construction==='beam'?openWithBeam(p,2,[before.id]):applyBuilderCommand(p,{type:'setWall',level:2,id:before.id,patch:construction==='bearing'?{construction:'clt',bearing:'candidate'}:{construction}});
  const w=getFloor(p,2).walls.find(w=>w.id===before.id);assert.deepEqual(w.a,before.a);assert.deepEqual(w.b,before.b);assert.deepEqual(w.roomIds,before.roomIds);
  assert.equal(JSON.stringify(getFloor(p,1)),lower);
  const out=buildBuilderProject(p,catalog,joints);assert.equal(out.model.structuralApproval,false);assert.ok(out.solids.parts.length);assert.ok(out.model.totals.balconyFt2>0);values.push(JSON.stringify(out.quantities));
 }
 assert.ok(new Set(values).size>=3,'Construction changes actual material quantities');
});
test('actual v2.7 imports retain exact shell takeoff and original physical state',()=>{
 for(const name of ['footprint-handover-house.json','footprint-desktop-house.json','guided-phone-house.json']){
  const text=fs.readFileSync(new URL(`../qa/rebuild/${name}`,import.meta.url),'utf8'),old=JSON.parse(text),p=parseBuilderProject(text),out=buildBuilderProject(p,catalog,joints),legacy=build(p.shell,catalog,joints);
  assert.deepEqual(p.shell,old.state);for(const key of ['installedFt2','stockCount','purchasedFt2','floorFt2','balconyFt2'])assert.equal(out.model.totals[key],legacy.totals[key],`${name}: ${key}`);
  assert.deepEqual(parseBuilderProject(serializeBuilderProject(p)),p);
 }
});
test('comparison and local alternatives preserve exact carriage baseline',()=>{
 const baseline=carriage(),before=serializeBuilderProject(baseline),w=getFloor(baseline,2).walls.find(w=>w.roomIds.length===2);
 const candidate=applyBuilderCommand(baseline,{type:'setWall',level:2,id:w.id,patch:{construction:'clt',bearing:'candidate'}});
 const comparison=compareBuilderProjects(baseline,candidate,catalog,joints);assert.ok(comparison.deltas);assert.equal(serializeBuilderProject(baseline),before);
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},store=createBuilderStore({storage});
 const a=store.saveVariant('Original carriage house',baseline),b=store.saveVariant('CLT alternative',candidate);store.saveDraft(candidate);
 const fresh=createBuilderStore({storage});assert.equal(builderSignature(fresh.load().project),builderSignature(candidate));assert.equal(serializeBuilderProject(fresh.restoreVariant(a.id)),before);assert.deepEqual(fresh.restoreVariant(b.id),candidate);
});
test('protected source data and joint rules remain byte-identical',()=>{
 const hashes=JSON.parse(fs.readFileSync(new URL('../qa/builder-source-hashes.json',import.meta.url)));
 for(const [path,expected] of Object.entries(hashes)){const bytes=fs.readFileSync(new URL('../'+path,import.meta.url));assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),expected,path);}
});
