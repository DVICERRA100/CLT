import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseBuilderProject,serializeBuilderProject,getFloor,createBuilderProject,applyBuilderCommand} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {migrateWallBeams,openWithBeam,hasWallBeams,wallBeamId,LEGACY_BEAM_CONSTRUCTIONS} from './builder-wall-beams.mjs';
import {defaults} from './model.mjs';
import {createBuilderSession} from './builder-session.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const dir=new URL('../qa/live-desktop-regressions/fixtures/beam-walls/',import.meta.url);
const text=name=>fs.readFileSync(new URL(name+'.json',dir),'utf8');
const raw=name=>JSON.parse(text(name)).project;
const load=name=>parseBuilderProject(text(name));
const run=p=>buildBuilderProject(p,catalog,joints);
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),`${a} != ${b}`);
// What the old build (cc73d86, walls stored as beams) measured for each saved house: CLT stock count, purchased ft²,
// physical CLT in³, stud-wall area ft², studs, beams, posts, timber in³, openings.
const OLD={
  'carriage-garage-wall-posts':[40,4263.944444,2181883.774,522,48,1,2,18585,6],
  'door-on-beam-wall':[39,4209,2278847.336,0,0,1,2,20736,1],
  'exterior-posts':[20,2095.555556,1158996.766,0,0,1,2,21870,0],
  'family-kitchen-wall-posts':[52,5589,3014963.34,858.75,88,1,2,18729,10],
  'full-line-clt-ends-locked':[42,4400.666667,2297855.336,0,0,1,0,25326,0],
  'full-line-posts-locked':[39,4209,2278847.336,209.8125,20,1,2,19575,0],
  'mixed-full-line':[40,4313.777778,2340825.499,79.14375,8,1,2,14509.8,0],
  'mixed-partial-default':[40,4313.777778,2320921.774,0,0,1,2,13824,0],
  'nonbearing-full-line-posts':[39,4209,2278847.336,0,0,1,2,32238,0],
  'nonbearing-partial-clt-ends':[39,4209,2297855.336,0,0,1,0,13824,0],
  'partial-posts-unlocked':[39,4209,2278847.336,0,0,1,2,20736,0],
  'split-full-line-posts':[42,4400.666667,2278847.336,0,0,1,2,32238,0],
  'split-partial-line-posts':[39,4209,2278847.336,77.90625,8,2,4,27648,0],
};
const measured=b=>{const q=b.quantities;return [q.clt.stockCount,q.clt.purchasedFt2,q.clt.physicalVolumeIn3,q.framing.partitionAreaFt2,q.framing.studCount,q.timber.beamCount,q.timber.postCount,q.timber.volumeIn3,q.openings.count];};
const same=(name,b,skip=[])=>measured(b).forEach((v,i)=>{if(!skip.includes(i))near(v,OLD[name][i],1e-6);});
const corpus=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>f.replace(/\.json$/,'')).sort();

test('every saved beam wall is read as an open edge with a beam assembly; rooms and wall identities stay',()=>{
  assert.ok(corpus.length>=18);
  for(const name of corpus){
    const before=raw(name),p=load(name);
    assert.ok(hasWallBeams(before),name);assert.equal(hasWallBeams(p),false,name);
    for(const [i,f] of p.architecture.floors.entries()){
      assert.deepEqual(f.rooms,before.architecture.floors[i].rooms,name+': rooms are unchanged');
      for(const w of f.walls)assert.ok(!LEGACY_BEAM_CONSTRUCTIONS.includes(w.construction)&&!w.segments.length,name);
      // Every wall that was a whole beam wall keeps its identity, as an open edge (or, outside, as a CLT wall).
      for(const old of before.architecture.floors[i].walls.filter(w=>['beam_posts','beam_clt'].includes(w.construction))){
        const w=f.walls.find(x=>x.id===old.id);assert.ok(w,name);assert.deepEqual([w.a,w.b,w.roomIds],[old.a,old.b,old.roomIds]);
        if(old.source==='exterior')assert.equal(w.construction,'clt');else{assert.equal(w.open,true,name);assert.equal(w.locked,false);}
      }
    }
    // Reading it again changes nothing.
    assert.deepEqual(parseBuilderProject(serializeBuilderProject(p)),p,name);
  }
});

test('a converted house builds the same panels, framing, beams and posts as before',()=>{
  for(const name of ['carriage-garage-wall-posts','family-kitchen-wall-posts','full-line-posts-locked','partial-posts-unlocked','split-full-line-posts','split-partial-line-posts','mixed-full-line','mixed-partial-default'])same(name,run(load(name)));
  // The beams are the owner's beam assemblies now, with the old section and end posts.
  const p=load('partial-posts-unlocked'),a=p.shell.supportLayout.assemblies.find(a=>a.id===wallBeamId('wall-11'));
  assert.equal(a.kind,'beam_columns');assert.deepEqual(a.beam,{material:'generic_timber',width:6,depth:12});assert.equal(a.columns.length,2);assert.equal(a.supportedFloor,2);
  // Split walls on one full line keep their one beam; a stud wall that runs into an open edge with a beam stops at its face.
  assert.equal(load('split-full-line-posts').shell.supportLayout.assemblies.length,1);
  near(run(load('full-line-posts-locked')).quantities.framing.partitionAreaFt2,209.8125);
});

test('a wall built in pieces is split where its pieces meet, with lineage',()=>{
  const before=raw('mixed-full-line'),p=load('mixed-full-line'),old=getFloor(before,1).walls.find(w=>w.construction==='mixed'),pieces=getFloor(p,1).walls.filter(w=>w.id===old.id||w.lineage?.parentId===old.id);
  assert.deepEqual(pieces.map(w=>w.open?'open':w.construction),['clt','open','framed']);
  assert.deepEqual(pieces[0].a,old.a);assert.deepEqual(pieces.at(-1).b,old.b);assert.deepEqual(pieces[1].lineage,{parentId:old.id,t0:.4,t1:.7});
  assert.ok(pieces.every(w=>w.bearing==='nonbearing'),'the old build never made a mixed wall a support line');
  assert.ok(p.shell.supportLayout.assemblies.some(a=>a.id===wallBeamId(pieces[1].id)));
});

test('what cannot be kept exactly is converted the nearest way, and said so',()=>{
  // A door in a wall that becomes an open edge goes, as when the owner opens a wall.
  const door=run(load('door-on-beam-wall'));same('door-on-beam-wall',door,[8]);assert.equal(door.quantities.openings.count,0);
  // An outside wall cannot be open: it is a CLT outside wall again, as on the plain house.
  const outside=load('exterior-posts'),plain=run(createBuilderProject({...structuredClone(defaults)}));
  assert.equal(run(outside).quantities.clt.stockCount,plain.quantities.clt.stockCount);assert.equal(run(outside).quantities.timber.volumeIn3,plain.quantities.timber.volumeIn3);
  // Short CLT ends are not a construction any more: the beam stays (no posts) and only their CLT goes.
  const ends=run(load('full-line-clt-ends-locked'));same('full-line-clt-ends-locked',ends,[2]);near(OLD['full-line-clt-ends-locked'][2]-ends.quantities.clt.physicalVolumeIn3,2*24*4.125*96);
  // A beam is always a support: a non-load-bearing beam wall across the floor now carries the panels above it.
  const across=run(load('nonbearing-full-line-posts'));assert.equal(across.quantities.timber.volumeIn3,OLD['nonbearing-full-line-posts'][7]);assert.ok(across.model.supports.bays.length>run(load('partial-posts-unlocked')).model.supports.bays.length);
  // A top-floor beam holds up the roof, so it reaches up to it.
  const roof=load('roof-partial-posts').shell.supportLayout.assemblies.find(a=>a.id.startsWith('wallbeam-'));assert.equal(roof.supportedFloor,'roof');
  for(const name of ['door-on-beam-wall','exterior-posts','full-line-clt-ends-locked','mixed-full-line'])assert.ok(load(name).migrationNotes.length>raw(name).migrationNotes?.length||!raw(name).migrationNotes,name);
});

test('a project without beam walls is read exactly as before',()=>{
  const p=createBuilderProject({...structuredClone(defaults),storyHeights:[108,108]});
  assert.equal(migrateWallBeams(p).project,p);assert.deepEqual(parseBuilderProject(serializeBuilderProject(p)),p);
});

test('opening a line of walls with a beam is the same beam a saved beam wall becomes',()=>{
  let p=createBuilderProject({...structuredClone(defaults),storyHeights:[108,108]});p=applyBuilderCommand(p,{type:'addWall',level:1,a:[24,108],b:[216,108]});
  const w=getFloor(p,1).walls.find(w=>w.source==='drawn'),opened=openWithBeam(p,1,[w.id]),saved=load('partial-posts-unlocked');
  assert.equal(getFloor(opened,1).walls.find(x=>x.id===w.id).open,true);assert.deepEqual(opened.shell.supportLayout,saved.shell.supportLayout);
  assert.deepEqual(opened.architecture.floors[0].rooms,p.architecture.floors[0].rooms);
  assert.throws(()=>openWithBeam(opened,1,[w.id]),/open already/);
});

test('an opened house is taken exactly as saved; its beams adapt from the next edit',()=>{
  const s=createBuilderSession(createBuilderProject(),catalog,joints),p=load('family-kitchen-wall-posts');
  s.replace(p,{asSaved:true});assert.deepEqual(s.getState().project.shell.supportLayout,p.shell.supportLayout);same('family-kitchen-wall-posts',s.getState().built);
  // Like any beam the owner keeps, the next edit re-checks its size (the old wall-built beam was an unsized 6 × 12 placeholder).
  const room=getFloor(p,1).rooms[0];s.command({type:'setRoom',level:1,id:room.id,patch:{name:'Den'}});
  assert.equal(s.getState().project.shell.supportLayout.assemblies.find(a=>a.id.startsWith('wallbeam-')).beam.material,'glulam');
});
