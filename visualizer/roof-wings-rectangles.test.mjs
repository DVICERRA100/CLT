// Compound roofs change only drawn outlines with wings. These digests pin what rectangular houses built before
// compound roofs existed (re-pinned on the integration branch with openings cut-outs, starter looks and pricing, after checking roofs add no change): pieces, quantities, totals and the app's construction must stay identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {defaults,build} from './model.mjs';
import {footprintPreset} from './footprint.mjs';
import {createBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {starterProject} from './builder-starters.mjs';
import {autoConstruct} from './builder-autobuild.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const r6=v=>typeof v==='number'?Number(v.toFixed(6)):v;
const round=v=>Array.isArray(v)?v.map(round):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,round(v[k])])):r6(v);
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(round(v))).digest('hex').slice(0,16);
export function modelDigest(m){
 return hash({pieces:m.pieces.map(p=>[p.id,p.application,p.layup,p.regionId,p.cutWidth,p.cutLength,p.area,p.stockId,p.sku,p.polygon]),totals:m.totals,
  stocks:m.stocks.map(s=>[s.id,s.sku,s.assignments.length]),seams:m.seams.map(s=>[s.id,s.length]),members:(m.supports?.members??[]).map(x=>[x.id,x.volumeIn3]),bad:m.bad});
}
export function builtDigest(b){return hash({model:modelDigest(b.model),quantities:b.quantities.totals,clt:b.quantities.clt.stockCount,parts:b.solids.parts.length});}
// The build with the hip framing members (hip-framing.mjs) taken out of the members, parts and timber totals.
function withoutHipFraming(b){
 const hip=b.solids.parts.filter(p=>p.hipRole),beams=hip.filter(p=>p.application==='beam').length,t=b.quantities.totals;
 return {model:{...b.model,supports:{...b.model.supports,members:b.model.supports.members.filter(m=>!m.hipRole)}},solids:{...b.solids,parts:b.solids.parts.filter(p=>!p.hipRole)},
  quantities:{...b.quantities,totals:{...t,timberVolumeIn3:t.timberVolumeIn3-hip.reduce((n,p)=>n+p.volumeIn3,0),beamCount:t.beamCount-beams,postCount:t.postCount-(hip.length-beams)}}};
}
const shell=patch=>({...structuredClone(defaults),...patch});
export const rectangleCases=()=>{
 const out=[];
 for(const roof of ['gable','hip','shed','flat'])for(const ridge of ['length','width'])for(const storyHeights of [[108],[108,99]])
  out.push([`${roof}-${ridge}-${storyHeights.length}`,shell({roof,ridge,storyHeights,pitch:roof==='flat'?0:7})]);
 out.push(['gable-porch',shell({recess:{front:{depth:72,segment:null,balconyFloor:null,accessRequired:true},back:null}})]);
 out.push(['hip-custom-rectangle',footprintPreset(shell({roof:'hip',pitch:6}),'rectangle')]);
 out.push(['gable-custom-rectangle',footprintPreset(shell({roof:'gable',pitch:8,storyHeights:[108,96]}),'rectangle')]);
 return out;
};
const expected={
 model:{'gable-length-1':'101c6582be169790','gable-length-2':'69ce0c4048fb83c6','gable-width-1':'db310c497accac32','gable-width-2':'ad5a256a029dc4e0','hip-length-1':'97494fa298e79393','hip-length-2':'4aef6392103953b6','hip-width-1':'36baa6aaa62b34fb','hip-width-2':'02045a01ce78631c','shed-length-1':'e2d956033b684b38','shed-length-2':'e04c790ec325d673','shed-width-1':'a233cc0b7155d8e2','shed-width-2':'37f3bde15c264558','flat-length-1':'ccf5ca454a225acf','flat-length-2':'bc9b5a9658a979af','flat-width-1':'8cbca9f0e9af9bac','flat-width-2':'7f3ffaff87c0c0b8','gable-porch':'17b31fc113cfba9b','hip-custom-rectangle':'a64209c22c7d2756','gable-custom-rectangle':'6a508ba4066139c3'},
 builder:{'gable-length-1':'58e3a9c57be37d72','gable-length-2':'2ec235ee7b29c244','gable-width-1':'335d9cb4d6f88d54','gable-width-2':'d40aec0368dfc329','hip-length-1':'b650500838b2e5a4','hip-length-2':'c7e3a44789725138','hip-width-1':'3697440f1ad17d0a','hip-width-2':'49e5140d209375cc','shed-length-1':'d247cca64472ec2b','shed-length-2':'31891622f58f4d98','shed-width-1':'9d959cc229307cc0','shed-width-2':'e5cfd8a67f8c4352','flat-length-1':'417c5a881ec8b520','flat-length-2':'1844b9c9a39c16c0','flat-width-1':'25c584d8898e6ef9','flat-width-2':'21d701ad3bfa2a34','gable-porch':'4df1f5513a45e719','hip-custom-rectangle':'54e263b422478a7e','gable-custom-rectangle':'a1be073ee0bf54cb'},
 // Hip houses gained their hip and ridge beams and posts (hip-framing.mjs), so their builder digests were re-pinned (hip
 // cases only). beforeHipFraming keeps the digests from before: with the hip members taken out, each hip house still
 // matches them exactly, so the hip framing is the only change; every other house keeps its digest.
 beforeHipFraming:{'hip-length-1':'e420f9fae1027396','hip-length-2':'796cb067ade21c64','hip-width-1':'42a9c083ec29a327','hip-width-2':'b5d3a6d174443d21','hip-custom-rectangle':'9c2ea70b12ebeb9c'},
 starters:{'cabin':'75b5a8859f0f9772','adu':'80e8728d80b81e8b','family':'3b21332718f6371a','carriage':'0f9f293ba70e59bc','blank':'bb39571295f6320a'},
 solved:{'cabin':'ba0092c88a0130c8','family':'7ec24d3d2af91a91'},
};
test('rectangular houses build exactly as before compound roofs',()=>{
 for(const [name,s] of rectangleCases()){
  assert.equal(modelDigest(build(s,catalog,joints)),expected.model[name],'model '+name);
  const b=buildBuilderProject(createBuilderProject(s),catalog,joints);
  assert.equal(builtDigest(b),expected.builder[name],'builder '+name);
  assert.equal(Boolean(b.quantities.timber.hipFraming),name in expected.beforeHipFraming,'only hip houses have hip framing: '+name);
  if(name in expected.beforeHipFraming)assert.equal(builtDigest(withoutHipFraming(b)),expected.beforeHipFraming[name],'without its hip framing '+name+' is the house as before');
 }
 for(const id of ['cabin','adu','family','carriage','blank'])assert.equal(builtDigest(buildBuilderProject(starterProject(id),catalog,joints)),expected.starters[id],'starter '+id);
});
test('rectangular starters get the same construction from the app as before compound roofs',()=>{
 for(const id of ['cabin','family']){const r=autoConstruct(starterProject(id),catalog,joints,spans,{maxBuilds:24});
  assert.equal(hash({built:builtDigest(r.built),supports:r.project.shell.supportLayout.assemblies,shell:{...r.project.shell,supportLayout:null},buildable:r.buildable}),expected.solved[id],'solved '+id);}
});
