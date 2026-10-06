import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand,getFloor,wallFinish} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {autoBuild,designOnly} from './builder-autobuild.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {drywallDisplayParts} from './builder-canvas.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const inside=p=>getFloor(p,1).walls.find(w=>w.source!=='exterior'&&!w.open);
const outside=p=>getFloor(p,1).walls.find(w=>w.source==='exterior');

test('inside walls default to painted and outside walls to wood; any other finish is refused',()=>{
  const p=starterProject('family');assert.equal(wallFinish(inside(p)),'painted');assert.equal(wallFinish(outside(p)),'wood');
  assert.throws(()=>applyBuilderCommand(p,{type:'setWall',level:1,id:inside(p).id,patch:{finish:'brick'}}),/painted or wood/);
});

test('a wood wall is exposed CLT, and stays CLT through the automatic construction',()=>{
  const p=starterProject('family'),w=inside(p),q=applyBuilderCommand(p,{type:'setWall',level:1,id:w.id,patch:{finish:'wood'}});
  assert.equal(getFloor(q,1).walls.find(x=>x.id===w.id).construction,'clt');
  assert.equal(getFloor(designOnly(q),1).walls.find(x=>x.id===w.id).construction,'clt');
  const solved=autoBuild(q,catalog,joints,spans).project,after=getFloor(solved,1).walls.find(x=>x.id===w.id);
  assert.equal(after.finish,'wood');assert.equal(after.construction,'clt');
  const back=applyBuilderCommand(solved,{type:'setWall',level:1,id:w.id,patch:{finish:'painted'}}),wall=getFloor(back,1).walls.find(x=>x.id===w.id);
  assert.equal(wall.construction,'framed','painted is studs, whether or not it carries load');
});

test('homeowners see studs as drywall, painted CLT as painted, and a painted outside wall with a drywall face',()=>{
  const p=autoBuild(starterProject('family'),catalog,joints,spans).project,b=buildBuilderProject(p,catalog,joints);
  const shown=drywallDisplayParts(b.solids,{project:p,pieces:b.model.pieces});
  assert.ok(!shown.parts.some(x=>x.memberRole==='stud'||x.memberRole==='plate'),'no studs or plates');
  assert.ok(shown.parts.some(x=>x.material==='drywall'&&x.application==='partition'),'stud walls become drywall walls');
  // Paint one room's stretch of an outside wall; the panels run the whole side, the drywall only that stretch.
  const ext=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[1]===w.b[1]&&w.a[1]>0&&Math.abs(w.a[0]-w.b[0])<200),painted=applyBuilderCommand(p,{type:'setWall',level:1,id:ext.id,patch:{finish:'painted'}}),pb=buildBuilderProject(painted,catalog,joints);
  const faces=drywallDisplayParts(pb.solids,{project:painted,pieces:pb.model.pieces}).parts.filter(x=>x.material==='drywall'&&x.architecturalId===ext.id);
  assert.ok(faces.length>0,'the painted outside wall has a drywall layer');
  const [lo,hi]=[Math.min(ext.a[0],ext.b[0]),Math.max(ext.a[0],ext.b[0])];
  for(const f of faces){assert.equal(f.vertices.length%2,0);assert.ok(f.triangles.length>=4);assert.ok(f.vertices.every(v=>v[0]>=lo-1e-6&&v[0]<=hi+1e-6),'cut to the painted stretch');assert.ok(f.vertices.every(v=>v[1]<ext.a[1]),'on the inside');}
});

test('a painted wall that carries load is a load-bearing stud wall: panels rest on it and no CLT is added for it',async()=>{
  const {applySliderPatch}=await import('./builder-sliders.mjs');
  let p=starterProject('blank');p=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});p=applySliderPatch(p,{length:480,width:300}).project;
  const base=autoBuild(p,catalog,joints,spans).project,cltWall=b=>b.model.pieces.filter(x=>x.application==='bearing_wall').length;
  const studs=autoBuild(applyBuilderCommand(base,{type:'addWall',level:1,a:[200,0],b:[200,300]}),catalog,joints,spans).project,w=getFloor(studs,1).walls.find(x=>x.a[0]===200&&x.b[0]===200);
  assert.equal(w.bearing,'candidate');assert.equal(w.construction,'framed','built as studs');
  const b=buildBuilderProject(studs,catalog,joints);
  assert.ok(b.model.supports.bearingLines.some(l=>l.eligibleForPanelBays&&l.axis==='width'&&Math.abs(l.position-200)<1),'the panels above rest on it');
  assert.ok(b.model.pieces.filter(x=>x.application==='floor').every(x=>!x.polygon.some(v=>v[0]>200.5)||!x.polygon.some(v=>v[0]<199.5)),'no floor panel spans across it');
  // The same wall in wood is CLT: one more set of CLT wall panels than as studs.
  const wood=autoBuild(applyBuilderCommand(applyBuilderCommand(base,{type:'addWall',level:1,a:[200,0],b:[200,300]}),{type:'setWall',level:1,id:w.id,patch:{finish:'wood'}}),catalog,joints,spans).project;
  assert.equal(getFloor(wood,1).walls.find(x=>x.id===w.id).construction,'clt');
  assert.equal(cltWall(b),0,'studs add no CLT wall panels');assert.ok(cltWall(buildBuilderProject(wood,catalog,joints))>0,'wood does');
  assert.ok(b.quantities.framing.studCount>0,'its studs are in the parts list');
  assert.ok(b.solids.parts.some(x=>x.architecturalIds?.includes(w.id)),'and it is drawn');
});
