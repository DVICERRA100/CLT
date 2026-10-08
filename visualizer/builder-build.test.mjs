import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,loadState} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor,parseBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {openWithBeam} from './builder-wall-beams.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const state=patch=>({...structuredClone(defaults),...patch});
const run=p=>buildBuilderProject(p,catalog,joints);
const command=(p,c)=>applyBuilderCommand(p,c);
const switchWall=(p,id,construction,level=1,bearing='nonbearing')=>command(p,{type:'setWall',level,id,patch:{construction,bearing}});
const addWall=(p,a=[24,48],b=[216,48],level=1)=>{const next=command(p,{type:'addWall',level,a,b});return [next,getFloor(next,level).walls.find(w=>w.source==='drawn'&&w.a[1]===a[1]).id];};
// Hip roofs add their modelled hip and ridge framing (hip-framing.mjs) on top of the legacy members.
const hipVolume=b=>b.quantities.timber.hipFraming?.volumeIn3??0,hipBeams=b=>(b.quantities.timber.hipFraming?.hipCount??0)+(b.quantities.timber.hipFraming?.ridgeCount??0),hipPosts=b=>b.quantities.timber.hipFraming?.postCount??0;
const materialVolume=(b,material)=>b.solids.parts.filter(p=>p.material===material).reduce((n,p)=>n+p.volumeIn3,0);

test('unchanged architecture preserves the legacy shell, source seams, physical volume and packing for every roof',()=>{
  for(const roof of ['gable','shed','hip','flat'])for(const joint of ['half_lap','recessed_spline']){
    const s=state({roof,pitch:roof==='flat'?0:6,joint,storyHeights:[96,108]}),before=JSON.stringify(s),legacy=build(s,catalog,joints),actual=run(createBuilderProject(s)),oldSolids=buildSolids(legacy);
    assert.deepEqual(actual.model.stocks,legacy.stocks);assert.deepEqual(actual.model.seams,legacy.seams);assert.deepEqual(actual.model.bad,legacy.bad);
    near(actual.quantities.clt.physicalVolumeIn3,oldSolids.totals.cltVolumeIn3);assert.equal(actual.quantities.framing.partitionAreaFt2,0);near(actual.quantities.timber.volumeIn3,hipVolume(actual),1e-6);assert.equal(hipVolume(actual)>0,roof==='hip');assert.equal(JSON.stringify(s),before);
  }
});

test('real construction switches keep identity and floor ownership while separating CLT stock and generic members',()=>{
  const [p,id]=addWall(createBuilderProject(state({storyHeights:[108,108]}))),before=JSON.stringify(p),base=run(createBuilderProject(p.shell)),builds={};
  // A beam is never a wall construction: a wall opened with a beam above it is the same beam on posts the old wall-built beam was.
  for(const type of ['framed','clt','beam']){const q=type==='beam'?openWithBeam(p,1,[id]):switchWall(p,id,type),b=run(q);builds[type]=b;assert.deepEqual(getFloor(q,1).walls.find(w=>w.id===id).a,[24,48]);const own=b.solids.parts.filter(part=>type==='beam'?part.supportAssemblyId==='wallbeam-'+id:part.architecturalId===id);assert.ok(own.length);for(const part of own){assert.equal(part.storyIndex,0);assert.equal(part.floorLevel,1);assert.ok(validateSolid(part).valid);}assert.equal(b.model.structuralStatus,'NOT_EVALUATED');assert.equal(b.model.structuralApproval,false);}
  near(builds.framed.quantities.framing.partitionAreaFt2,144);assert.equal(builds.framed.quantities.clt.purchasedFt2,base.quantities.clt.purchasedFt2);assert.ok(builds.framed.quantities.framing.studCount>0);assert.equal(builds.framed.quantities.timber.volumeIn3,0);
  assert.ok(builds.clt.quantities.clt.physicalVolumeIn3>base.quantities.clt.physicalVolumeIn3);assert.equal(builds.clt.quantities.framing.volumeIn3,0);
  assert.equal(builds.beam.quantities.timber.beamCount,1);assert.equal(builds.beam.quantities.timber.postCount,2);near(builds.beam.quantities.timber.volumeIn3,192*6*12+2*6*6*96);assert.equal(builds.beam.quantities.clt.purchasedFt2,base.quantities.clt.purchasedFt2);
  assert.ok(builds.beam.solids.parts.filter(part=>part.supportAssemblyId==='wallbeam-'+id).every(part=>part.floorLevel===1&&part.storyIndex===0));assert.equal(JSON.stringify(p),before);
});

test('adjacent room boundary is purchased once and independent floors retain exact framing area',()=>{
  let p=createBuilderProject(state({storyHeights:[108,108]}));for(const [a,b] of [[[24,24],[120,120]],[[120,24],[216,120]]])p=command(p,{type:'addRoom',level:1,a,b,name:'Room'});
  const b=run(p);near(b.quantities.framing.wallLengthFt,672/12);near(b.quantities.framing.partitionAreaFt2,504);assert.equal(getFloor(p,2).rooms.length,1,'an empty floor is one open space');
  const drawn=getFloor(p,1).rooms.filter(r=>r.name==='Room').map(r=>r.id),shared=getFloor(p,1).walls.filter(w=>!w.open&&w.roomIds.length===2&&drawn.every(id=>w.roomIds.includes(id)));assert.equal(shared.length,1);assert.ok(b.solids.parts.some(part=>part.architecturalId===shared[0].id));
});

test('full transverse candidate wall drives real panel bays; type alone and partial walls never imply support',()=>{
  const [p,id]=addWall(createBuilderProject(state({storyHeights:[108,108]})),[4.125,108],[355.875,108]),baseline=run(p),originalCuts=baseline.model.pieces.filter(p=>p.application==='floor').map(p=>p.cutLength);
  for(const type of ['clt','framed']){const nonbearing=run(switchWall(p,id,type));assert.deepEqual(nonbearing.model.pieces.filter(p=>p.application==='floor').map(p=>p.cutLength),originalCuts);const b=run(switchWall(p,id,type,1,'candidate')),relationship=b.relationships.find(r=>r.architecturalId===id);assert.equal(relationship.eligibleForPanelBays,true);assert.equal(relationship.loadChainComplete,false);assert.ok(relationship.panelBayIds.length===2);assert.ok(b.model.pieces.filter(p=>p.application==='floor').every(p=>p.cutLength<Math.max(...originalCuts)));assert.ok(b.model.seams.some(s=>s.application==='floor'&&s.jointId==='butt'&&s.structuralStatus==='NOT_EVALUATED'));assert.equal(b.project.shell.supportLayout.assemblies.length,0);assert.equal(b.model.state.supportLayout.assemblies.length,1);}
  // A beam is always a support: across the whole floor it carries the panels above; part way it changes none.
  const beam=run(openWithBeam(p,1,[id])),line=beam.relationships.find(r=>r.id==='relationship-wallbeam-'+id);assert.equal(line.eligibleForPanelBays,true);assert.ok(line.panelBayIds.length===2);assert.ok(beam.model.pieces.filter(p=>p.application==='floor').every(p=>p.cutLength<Math.max(...originalCuts)));
  const [partial,partialId]=addWall(createBuilderProject(state({storyHeights:[108,108]})),[24,108],[216,108]),b=run(openWithBeam(partial,1,[partialId]));assert.equal(b.relationships.find(r=>r.id==='relationship-wallbeam-'+partialId).eligibleForPanelBays,false);assert.deepEqual(b.model.pieces.filter(p=>p.application==='floor').map(p=>p.cutLength),originalCuts);
});

test('split walls opened together with a beam above get one beam across the line',()=>{
  let [p,id]=addWall(createBuilderProject(state({storyHeights:[108,108]})),[4.125,108],[355.875,108]);p=command(p,{type:'splitWall',level:1,id,t:.5});const walls=getFloor(p,1).walls.filter(w=>w.source==='drawn');p=openWithBeam(p,1,walls.map(w=>w.id));const b=run(p);assert.equal(b.quantities.timber.beamCount,1);assert.equal(b.quantities.timber.postCount,2);
  assert.deepEqual(p.shell.supportLayout.assemblies.map(a=>a.id),['wallbeam-'+walls.map(w=>w.id).sort()[0]]);for(const w of walls)assert.equal(getFloor(p,1).walls.find(x=>x.id===w.id).open,true);assert.equal(b.relationships.find(r=>r.kind==='support').eligibleForPanelBays,true);
});

test('exterior replacement removes original wall purchases, preserves original gables and closed roof-seat infill',()=>{
  for(const roof of ['gable','shed','hip','flat']){const p=createBuilderProject(state({roof,pitch:roof==='flat'?0:6})),baseline=run(p),id=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[0]===0&&w.b[0]===0).id,b=run(switchWall(p,id,'framed'));
    assert.ok(b.quantities.clt.physicalVolumeIn3<baseline.quantities.clt.physicalVolumeIn3);const originalGables=baseline.solids.parts.filter(p=>p.application==='gable');for(const g of originalGables){const target=b.solids.parts.filter(p=>p.application==='gable'&&p.regionId===g.regionId);assert.ok(target.length);}
    assert.ok(!b.model.pieces.some(p=>p.architecturalId===id&&p.application==='wall'));assert.ok(b.findings.some(f=>f.id===`exterior-${id}`));assert.equal(b.quantities.timber.beamCount-hipBeams(b),0);assert.ok(b.quantities.framing.studCount>0);for(const part of b.solids.parts)assert.ok(validateSolid(part).valid);
    for(const seam of b.model.seams)for(const participant of seam.participants??[])assert.ok(b.model.pieces.some(p=>p.id===participant.pieceId));
  }
});

test('subdividing exterior construction replaces just selected interval without duplicate full wall',()=>{
  let p=createBuilderProject(state({roof:'flat',pitch:0})),w=getFloor(p,1).walls.find(w=>w.a[1]===0&&w.b[1]===0);p=command(p,{type:'splitWall',level:1,id:w.id,t:.5});p=switchWall(p,w.id,'framed');const b=run(p);near(b.quantities.framing.partitionAreaFt2,180*108/144);const exteriorParts=b.model.pieces.filter(x=>x.regionId.includes('story-1-side-low'));assert.ok(exteriorParts.length);assert.ok(exteriorParts.every(x=>Math.min(...x.polygon.map(p=>p[0]))>=180-EPS));assert.ok(b.solids.parts.some(p=>p.architecturalId===w.id&&p.memberRole==='stud'));
});
const EPS=1e-7;

test('columns use editable physical sections and their occupied floor, independent of CLT purchase',()=>{
  let p=createBuilderProject(state({storyHeights:[96,120]})),base=run(p);p=command(p,{type:'addColumn',level:2,point:[180,108]});const b=run(p),col=getFloor(p,2).columns[0],part=b.solids.parts.find(p=>p.architecturalId===col.id);assert.equal(part.storyIndex,1);near(part.volumeIn3,col.width*col.depth*120);assert.equal(b.quantities.clt.purchasedFt2,base.quantities.clt.purchasedFt2);assert.equal(b.quantities.timber.postCount,1);
});

test('incomplete sourced stock metrics remain withheld; framing never creates a CLT stock purchase',()=>{
  const [p,id]=addWall(createBuilderProject(state({length:720,width:600,storyHeights:[240]})),[24,48],[216,48]),b=run(switchWall(p,id,'framed'));assert.equal(b.model.takeoffComplete,false);assert.equal(b.quantities.clt.stockCount,null);assert.equal(b.quantities.clt.purchasedFt2,null);assert.ok(b.findings.some(f=>f.id==='builder-stock'&&f.severity==='required'));assert.ok(b.quantities.framing.volumeIn3>0);assert.equal(b.quantities.framing.stockCount,null);
});

test('actual imported v2.7 supports and recession remain physical and unchanged',()=>{
  const url=new URL('../qa/rebuild/design-support.json',import.meta.url);if(!fs.existsSync(url))return;const s=loadState(fs.readFileSync(url,'utf8')),legacy=build(s,catalog,joints),b=run(createBuilderProject(s));assert.deepEqual(b.model.stocks,legacy.stocks);assert.equal(b.model.supports.members.length,legacy.supports.members.length);near(materialVolume(b,'generic_timber')+materialVolume(b,'glulam'),buildSolids(legacy).totals.supportMemberVolumeIn3);
});

test('ordinary perpendicular framing junctions have no positive-volume member overlap',()=>{
  let p=createBuilderProject();for(const [a,b]of [[[24,24],[120,120]],[[120,24],[216,120]]])p=command(p,{type:'addRoom',level:1,a,b,name:'Room'});const built=run(p),parts=built.solids.parts.filter(p=>['stud','plate'].includes(p.memberRole));near(built.quantities.framing.partitionAreaFt2,504);for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){const overlaps=[0,1,2].map(k=>Math.min(...[parts[i],parts[j]].map(p=>Math.max(...p.vertices.map(v=>v[k]))))-Math.max(...[parts[i],parts[j]].map(p=>Math.min(...p.vertices.map(v=>v[k])))));assert.ok(overlaps.some(v=>v<=1e-7),`${parts[i].id} overlaps ${parts[j].id}`);}
});

const retainedSupportShell=(patch={})=>{const s=state({storyHeights:[108,108],...patch});s.supportLayout.assemblies=[{id:'source-support',supportedFloor:2,kind:'beam_columns',axis:'length',position:108,start:4.125,end:355.875,beam:{material:'glulam',width:6,depth:12},columns:[{id:'source-left',at:7.125,material:'glulam',width:6,depth:6},{id:'source-right',at:352.875,material:'generic_timber',width:6,depth:6}]}];return s;};

test('imported support physical metadata and relationships resolve exact source IDs and occupied floors',()=>{
  const s=loadState(fs.readFileSync(new URL('../qa/rebuild/design-support.json',import.meta.url),'utf8')),p=createBuilderProject(s),before=JSON.stringify(p.shell),b=run(p);
  for(const a of s.supportLayout.assemblies){const parts=b.solids.parts.filter(part=>part.supportAssemblyId===a.id),relation=b.relationships.find(r=>r.kind==='support'&&r.id===`relationship-${a.id}`);assert.equal(parts.length,1+a.columns.length);assert.ok(relation);assert.equal(relation.level,a.supportedFloor-1);assert.deepEqual(relation.objectIds,[a.id]);assert.deepEqual(new Set(relation.memberIds),new Set(parts.map(p=>p.id)));assert.equal(relation.structuralApproval,false);assert.equal(relation.loadChainComplete,false);assert.ok(b.findings.some(f=>f.objectIds.includes(a.id)));
    for(const part of parts){assert.equal(part.floorLevel,a.supportedFloor-1);assert.equal(part.ownerStoryIndex,a.supportedFloor-2);assert.equal(part.architecturalId,undefined);assert.equal(part.assemblyId,a.id);if(part.application==='column')assert.ok(a.columns.some(c=>c.id===part.columnId));}
  }
  assert.equal(JSON.stringify(p.shell),before);assert.equal(JSON.stringify(b.project.shell),before);assert.equal(b.quantities.timber.beamCount,4);assert.equal(b.quantities.timber.postCount,20);
});

test('edited retained support quantities equal the same exact legacy construction without approximate replacement',()=>{
  let p=createBuilderProject(retainedSupportShell());p=command(p,{type:'moveSupport',level:1,id:'source-support',delta:[0,12.375]});p=command(p,{type:'setSupport',level:1,id:'source-support',patch:{beam:{width:7.5,depth:18.25},columns:p.shell.supportLayout.assemblies[0].columns.map((c,i)=>({...c,at:c.at+(i?-1.5:1.5),width:8.25,depth:7.125}))}});
  const legacy=build(p.shell,catalog,joints),legacySolids=buildSolids(legacy),b=run(p);assert.deepEqual(b.model.stocks,legacy.stocks);assert.deepEqual(b.model.supports.members.map(m=>m.id),legacy.supports.members.map(m=>m.id));near(b.quantities.timber.volumeIn3,legacySolids.totals.supportMemberVolumeIn3);assert.equal(b.quantities.timber.beamCount,1);assert.equal(b.quantities.timber.postCount,2);assert.equal(b.quantities.structuralApproval,false);
  const removed=run(command(p,{type:'removeSupport',level:1,id:'source-support'}));assert.equal(removed.quantities.timber.volumeIn3,0);assert.equal(removed.quantities.timber.memberCount,0);
});

test('retained bearing-wall and roof supports keep physical owner levels, source contact geometry and accounting',()=>{
  for(const roof of ['gable','shed','hip','flat'])for(const kind of ['bearing_wall','beam_columns']){const s=retainedSupportShell({roof,pitch:roof==='flat'?0:6,storyHeights:[108]}),a=s.supportLayout.assemblies[0];a.supportedFloor='roof';if(kind==='bearing_wall'){delete a.beam;delete a.columns;a.kind=kind;a.layup='TL300S';}const legacy=build(s,catalog,joints),b=run(createBuilderProject(s)),parts=b.solids.parts.filter(p=>p.supportAssemblyId===a.id);assert.ok(parts.length);assert.deepEqual(b.model.stocks,legacy.stocks);near(b.quantities.clt.physicalVolumeIn3,buildSolids(legacy).totals.cltVolumeIn3);near(b.quantities.timber.volumeIn3-hipVolume(b),buildSolids(legacy).totals.supportMemberVolumeIn3,1e-6);for(const part of parts){assert.equal(part.floorLevel,1);assert.equal(part.ownerStoryIndex,0);assert.equal(part.supportedFloor,'roof');assert.equal(part.architecturalId,undefined);assert.ok(validateSolid(part).valid);}}
});

test('a saved beam wall exactly on a retained support reads as an open edge under that one support',()=>{
  const s=retainedSupportShell(),base=run(createBuilderProject(s));let [p,id]=addWall(createBuilderProject(s),[4.125,108],[355.875,108]);
  // An older document: the wall itself stored as a load-bearing beam on posts (builder-wall-beams.mjs converts it as it loads).
  const saved=structuredClone(p),w=getFloor(saved,1).walls.find(w=>w.id===id);Object.assign(w,{construction:'beam_posts',bearing:'candidate'});p=parseBuilderProject(JSON.stringify(saved));
  const b=run(p),parts=b.solids.parts.filter(p=>p.supportAssemblyId==='source-support');assert.equal(parts.length,3);near(b.quantities.timber.volumeIn3,base.quantities.timber.volumeIn3);assert.equal(b.quantities.timber.memberCount,3);assert.deepEqual(b.model.stocks,base.model.stocks);assert.ok(parts.every(p=>p.architecturalId===undefined));assert.equal(getFloor(p,1).walls.find(w=>w.id===id).open,true);assert.equal(b.relationships.filter(r=>r.kind==='support').length,1);assert.deepEqual(b.project.shell.supportLayout,s.supportLayout);
});
