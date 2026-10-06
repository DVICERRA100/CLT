import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build,defaults,cloneState} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {applySliderPatch,withSupportsFrom} from './builder-sliders.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {starterProject} from './builder-starters.mjs';
import {handlePreviewMessage} from './builder-preview-worker.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const shell=patch=>({...cloneState(defaults),...patch});
const maxX=p=>Math.max(...p.polygon.map(v=>v[0]));

test('both roof slopes lay panels from the front, so each keeps its partial panel at the back',()=>{
  for(const roof of ['gable','hip','shed']){
    const m=build(shell({roof}),catalog,joints),faces=new Map();
    for(const p of m.pieces.filter(p=>p.application==='roof'&&p.regionId?.startsWith('roof-')))(faces.get(p.regionId)??faces.set(p.regionId,[]).get(p.regionId)).push(p);
    for(const [face,pieces] of faces){
      const partial=pieces.filter(p=>p.cutWidth<91.9);if(!partial.length||Math.abs(pieces[0].widthAxis[0])<.5)continue;
      assert.ok(partial.every(p=>maxX(p)>=Math.max(...pieces.map(maxX))-1e-6),`${roof} ${face}: the partial panel is the backmost`);
    }
  }
});

test('growing the house reshapes only the panels at the back; the rest are identical or just slide',()=>{
  const sig=p=>JSON.stringify([p.application,p.cutWidth.toFixed(3),p.cutLength.toFixed(3),p.polygon.map(v=>v.map(x=>x.toFixed(3)))]);
  const shape=p=>{const m=[0,1,2].map(i=>Math.min(...p.polygon.map(v=>v[i])));return JSON.stringify([p.application,p.cutWidth.toFixed(3),p.cutLength.toFixed(3),p.polygon.map(v=>v.map((x,i)=>(x-m[i]).toFixed(3)))]);};
  const a=build(shell({}),catalog,joints),b=build(shell({length:defaults.length+6}),catalog,joints);
  const exact=new Set(a.pieces.map(sig)),shapes=a.pieces.map(shape);
  const reshaped=b.pieces.filter(p=>!exact.has(sig(p))&&!shapes.includes(shape(p)));
  assert.ok(reshaped.length<=4,`${reshaped.length} reshaped: ${reshaped.map(p=>p.id).join(' ')}`);
  assert.ok(reshaped.every(p=>p.cutWidth<92),'only partial panels change');
});

test('a held seam layout is used as given; the full search may pick either',()=>{
  const p=starterProject('cabin');
  for(const mode of ['full','even'])assert.equal(buildBuilderProject(p,catalog,joints,{seamModes:[mode]}).model.mode,mode);
  assert.ok(['full','even'].includes(buildBuilderProject(p,catalog,joints).model.mode));
});

test('rebuilding an unchanged house is byte-identical, cached or not',()=>{
  const s=shell({roof:'hip'}),one=build(s,catalog,joints),first=JSON.stringify(buildSolids(one)),again=JSON.stringify(buildSolids(build(s,catalog,joints)));
  assert.equal(again,first);
});

test('preview solids of pieces that only moved match a fresh build to a millionth of an inch',()=>{
  const p=autoBuild(starterProject('family'),catalog,joints,spans).project,moved=applySliderPatch(p,{length:p.shell.length+12}).project,q=withSupportsFrom(p,moved);
  buildBuilderProject(p,catalog,joints,{preview:true});
  const preview=buildBuilderProject(q,catalog,joints,{preview:true}),fresh=buildBuilderProject(q,catalog,joints);
  assert.equal(preview.solids.parts.length,fresh.solids.parts.length);
  const byId=new Map(fresh.solids.parts.map(x=>[x.id,x]));
  for(const part of preview.solids.parts){
    const f=byId.get(part.id);assert.ok(f,part.id);assert.equal(part.vertices.length,f.vertices.length,part.id);
    for(let i=0;i<part.vertices.length;i++)for(let k=0;k<3;k++)assert.ok(Math.abs(part.vertices[i][k]-f.vertices[i][k])<1e-6,part.id);
    assert.ok(Math.abs(part.volumeIn3-f.volumeIn3)<1e-3,part.id);
  }
  assert.equal(preview.quantities.clt.stockCount,fresh.quantities.clt.stockCount);
});

test('the preview worker builds the newest value with the supports placed last',()=>{
  const p=autoBuild(starterProject('cabin'),catalog,joints,spans).project;
  assert.equal(handlePreviewMessage({type:'preview',id:1,base:p,patch:{length:300}}).error,'Preview worker is not ready');
  handlePreviewMessage({type:'init',catalog,joints});
  const r=handlePreviewMessage({type:'preview',id:2,epoch:7,base:p,patch:{length:p.shell.length+24},seamModes:['full']});
  assert.equal(r.error,undefined);assert.equal(r.epoch,7);assert.equal(r.project.shell.length,p.shell.length+24);
  assert.ok(r.built.quantities.clt.stockCount>0);assert.equal(r.built.model.mode,'full');
  assert.ok(r.shown.shell.supportLayout.assemblies.length>=p.shell.supportLayout.assemblies.length,'the app’s supports stay with the house');
});
