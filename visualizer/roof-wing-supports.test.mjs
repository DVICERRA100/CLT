import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {starterProject} from './builder-starters.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {refitForShell} from './builder-resize.mjs';
import {createSupportContext} from './support-context.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {roofWingLayout} from './roof-wings.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const ranch=starterProject('ranch'),wingId=roofWingLayout(ranch.shell).segments[1].id;
const variant=patch=>refitForShell(ranch,{...structuredClone(ranch.shell),...patch});
const solve=p=>autoBuild(p,catalog,joints,spans);

test('every gable wing gets a ridge beam under its ridge; a wing ridge rests on the main ridge beam it runs into',()=>{
 const r=solve(ranch),list=r.project.shell.supportLayout.assemblies,main=list.find(a=>a.id==='auto-ridge-1'),wing=list.find(a=>a.id===`auto-ridge-${wingId}-1`);
 assert.equal(r.buildable,true);assert.ok(main&&wing);
 assert.equal(main.axis,'width');assert.ok(Math.abs(main.position-172.8)<1e-6);assert.equal(main.columns.length,2);
 assert.equal(wing.axis,'length');assert.ok(Math.abs(wing.position-100.8)<1e-6);
 // The wing beam stops at the main ridge beam's side, so the two never overlap, with its only post at the gable wall.
 assert.ok(wing.start>=main.position+main.beam.width/2-1e-6&&wing.start<=main.position+3+1e-6);assert.equal(wing.columns.length,1);assert.ok(wing.columns[0].at>wing.end-12);
 // Each beam sits under its own ridge: the roof is highest along the beam's line.
 const c=createSupportContext(r.project.shell).compoundRoof;
 for(const [a,dx,dy] of [[main,24,0],[wing,0,24]]){const x=a.axis==='length'?(a.start+a.end)/2:a.position,y=a.axis==='length'?a.position:(a.start+a.end)/2;assert.ok(c.heightAt(x,y)>c.heightAt(x+dx,y+dy)&&c.heightAt(x,y)>c.heightAt(x-dx,y-dy));}
 assert.ok(r.sizing.every(x=>x.ok));assert.ok(r.decisions.some(d=>d.title==='Roof wings'&&/valley/i.test(d.note)));
 assert.ok(r.built.solids.parts.every(p=>validateSolid(p).valid));
});

test('a wide stepped house, with or without a porch under its eaves, gets roof lines around its main ridge, and each wing ridge rests on the nearest one',async()=>{
 const {fitShape}=await import('./builder-resize.mjs'),stepped=fitShape(ranch,'stepped').project;
 for(const storyHeights of [[108],[108,99]])for(const recess of [stepped.shell.recess,{front:{depth:72,segment:null,balconyFloor:null,accessRequired:true},back:null}]){const r=solve(refitForShell(stepped,{...structuredClone(stepped.shell),storyHeights,recess})),list=r.project.shell.supportLayout.assemblies;
  assert.equal(r.buildable,true,String(storyHeights.length));
  const lines=list.filter(a=>a.id.startsWith('auto-line-roof-')),wings=list.filter(a=>/^auto-ridge-wing-/.test(a.id));
  assert.ok(lines.length>=2&&lines.every(a=>a.axis==='width'));assert.equal(wings.length,2);
  // Each wing ridge stops against a roof line's side rather than crossing it.
  for(const w of wings)assert.ok(lines.some(l=>Math.abs(w.start-(l.position+l.beam.width/2))<1e-6||Math.abs(w.start-(l.position+3))<1e-6));
 }
});

test('hip and mixed wing roofs, porches and a second floor all build',()=>{
 const hip=solve(variant({roof:'hip'}));assert.equal(hip.buildable,true);assert.ok(!hip.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-ridge-')));
 const mixed=solve(variant({roofWings:{[wingId]:{roof:'hip',pitch:5,eaveOverhang:12,rakeOverhang:12}}}));assert.equal(mixed.buildable,true);
 assert.deepEqual(mixed.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-ridge-')).map(a=>a.id),['auto-ridge-1']);
 // A front porch under the main roof's eave gets one beam along the porch edge, across the panels.
 const porch=solve(variant({recess:{front:{depth:72,segment:null,balconyFloor:null,accessRequired:true},back:null}}));assert.equal(porch.buildable,true);
 const edge=porch.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-porch-front-edge'));
 assert.equal(edge.length,1);assert.equal(edge[0].axis,'width');assert.ok(edge[0].position<6&&edge[0].columns.length>=2);
 const two=solve(variant({storyHeights:[108,99]}));assert.equal(two.buildable,true);assert.ok(!two.problems.length);
 assert.ok(buildSolids(two.built.model).parts.every(p=>validateSolid(p).valid));
});
