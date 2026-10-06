import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createBuilderProject,applyBuilderCommand,builderSignature} from './builder-model.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {autoConstruct,autoBuild,chooseLayup,designOnly,sweep,AUTO_SUPPORT_PREFIX} from './builder-autobuild.mjs';
import {resizeFootprint} from './footprint.mjs';
import {defaults} from './model.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const house=(patch={},size={length:360,width:216})=>createBuilderProject(resizeFootprint({...structuredClone(defaults),...patch},size));
const designOf=p=>{const d=structuredClone(p);for(const f of d.architecture.floors)for(const w of f.walls){delete w.construction;delete w.bearing;delete w.segments;}for(const k of ['floorAxis','floorPly','roofPly','wallPly'])delete d.shell[k];d.shell.supportLayout.assemblies=d.shell.supportLayout.assemblies.filter(a=>!a.id.startsWith(AUTO_SUPPORT_PREFIX));return d;};

test('published span cells choose the thinnest compliant layup and refuse spans beyond the tables',()=>{
  const loads={livePsf:40,superimposedDeadPsf:20,snowPsf:30,roofDeadPsf:20};
  assert.equal(chooseLayup(160,'floor',loads,spans).layup,'TL300S');
  assert.equal(chooseLayup(200,'floor',loads,spans).layup,'TL500S');
  assert.equal(chooseLayup(213,'floor',loads,spans).layup,null);
  assert.equal(chooseLayup(180,'roof',loads,spans).layup,'TL300S');
  assert.equal(chooseLayup(200,'roof',loads,spans).layup,'TL500S');
  // A higher stated load moves to the next published table, never interpolates.
  assert.equal(chooseLayup(160,'floor',{...loads,livePsf:45},spans).tableId,'floor_live_50');
});

test('a default house is buildable and gets the thinnest roof the tables allow',()=>{
  const r=autoConstruct(house(),catalog,joints,spans);
  assert.equal(r.buildable,true);assert.equal(r.project.shell.roofPly,'TL300S');
  assert.deepEqual(designOf(r.project),designOf(house()));
  assert.equal(r.built.quantities.structuralApproval,false);
});

test('a wide two-floor house gets an automatic support without moving anything the person designed',()=>{
  const input=house({storyHeights:[108,108]},{length:432,width:288}),r=autoConstruct(input,catalog,joints,spans);
  assert.equal(r.buildable,true);
  const added=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(AUTO_SUPPORT_PREFIX));
  assert.ok(added.length>0,'a solver-owned support was added');
  assert.deepEqual(designOf(r.project),designOf(input));
  assert.ok(r.decisions.some(d=>d.area==='support'));
});

test('existing room walls carry load before any posts are added',()=>{
  // Two 17′ halves: each fits Sterling's 212 in table column measured centre to centre.
  let input=house({storyHeights:[108,108]},{length:408,width:288});
  input=applyBuilderCommand(input,{type:'addRoom',level:1,a:[0,0],b:[204,288],name:'Kitchen'});
  input=applyBuilderCommand(input,{type:'addRoom',level:1,a:[204,0],b:[408,288],name:'Living'});
  const r=autoConstruct(input,catalog,joints,spans);
  assert.equal(r.buildable,true);
  // The only posts are the ridge beam's, at the gable walls; the floor rests on the room wall.
  assert.equal(r.project.shell.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-ridge-')).reduce((n,a)=>n+(a.columns?.length??0),0),0);
  assert.ok(r.project.architecture.floors[0].walls.some(w=>w.source!=='exterior'&&w.bearing==='candidate'));
});

test('builder locks are kept and solving is repeatable',()=>{
  let input=applyBuilderCommand(house(),{type:'setShell',shell:{...house().shell,roofPly:'TL700S'}});
  input=applyBuilderCommand(input,{type:'setConstructionLocks',locks:{roofPly:true}});
  const r=autoConstruct(input,catalog,joints,spans,{locks:input.construction.locks});
  assert.equal(r.project.shell.roofPly,'TL700S');
  const again=autoConstruct(r.project,catalog,joints,spans,{locks:input.construction.locks});
  assert.equal(builderSignature(again.project),builderSignature(r.project));
  // Unlocked interior choices are reset before solving.
  assert.equal(designOnly(r.project).shell.supportLayout.assemblies.some(a=>a.id.startsWith(AUTO_SUPPORT_PREFIX)),false);
});

test('a roof too steep for stock panels is lowered just enough, with the reason',()=>{
  const r=autoBuild(house({roof:'shed',pitch:12},{length:360,width:360}),catalog,joints,spans);
  assert.equal(r.buildable,true);assert.equal(r.adjustments[0].key,'pitch');assert.ok(r.project.shell.pitch<12);
  assert.match(r.adjustments[0].reason,/longer than any Sterling panel/);
  const steeper=autoConstruct(applyBuilderCommand(r.project,{type:'setShell',shell:{...r.project.shell,pitch:r.project.shell.pitch+1}}),catalog,joints,spans);
  assert.equal(steeper.buildable,false,'the chosen pitch is the steepest buildable one (to the search step)');
});

test('wide flat and shed roofs are carried by an automatic beam that also splits the overhang strips',()=>{
  for(const roof of ['flat','shed']){
    const r=autoConstruct(house({roof,pitch:roof==='flat'?0:3}),catalog,joints,spans);
    assert.equal(r.buildable,true,roof);assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith(AUTO_SUPPORT_PREFIX)&&a.kind==='beam_columns'&&a.supportedFloor==='roof'),roof+' gets a roof beam');
    assert.equal(r.built.model.bad.length,0,'no roof strip is left longer than stock');
  }
});

test('roof spans are measured between supports, not including overhangs',()=>{
  const short=autoConstruct(house({eaveOverhang:0}),catalog,joints,spans),long=autoConstruct(house({eaveOverhang:36}),catalog,joints,spans);
  const span=r=>Number(/Longest roof span (\d+)′/.exec(r.decisions.find(d=>d.area==='roof').note)[1]);
  assert.equal(span(short),span(long));
});

test('sweeps report panel counts along a slider',()=>{
  const points=sweep(house(),catalog,joints,spans,{key:'length',values:[300,336,360]});
  assert.equal(points.length,3);assert.ok(points.every(p=>p.buildable&&Number.isInteger(p.panels)));
  assert.ok(points[0].panels<=points[2].panels);
});

test('automatic construction folds into the initiating edit and cannot change the design',()=>{
  const start=autoConstruct(house({storyHeights:[108,108]}),catalog,joints,spans).project,session=createBuilderSession(start,catalog,joints);
  session.configure(resizeFootprint(structuredClone(start.shell),{length:432,width:288}),{});
  const edited=session.getState(),token=edited.autoCorrectionTransaction;assert.ok(token);
  const solved=autoConstruct(edited.project,catalog,joints,spans).project;
  assert.throws(()=>session.applyAutoBuild(applyBuilderCommand(solved,{type:'addRoom',level:1,a:[24,24],b:[96,96]}),{expectedSignature:builderSignature(edited.project),mergeWithPrevious:token}),/may not change rooms/);
  session.applyAutoBuild(solved,{expectedSignature:builderSignature(edited.project),mergeWithPrevious:token});
  assert.equal(builderSignature(session.getState().project),builderSignature(solved));
  session.undo();assert.equal(builderSignature(session.getState().project),builderSignature(start),'one Undo reverses the edit and the construction together');
  session.redo();assert.equal(builderSignature(session.getState().project),builderSignature(solved));
});

// Journeys from the 2026-10-03 UX audit that ended in solver errors instead of a house.
function carriage(){
  let p=createBuilderProject({...structuredClone(defaults),storyHeights:[108,108],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},back:null}});
  for(const c of [{type:'addRoom',level:1,a:[48,24],b:[168,96],name:'Workshop'},{type:'addZone',level:1,a:[192,24],b:[312,180],name:'Open garage'},{type:'addRoom',level:2,a:[48,24],b:[168,108],name:'Living'},{type:'addRoom',level:2,a:[168,24],b:[288,108],name:'Bedroom'}])p=applyBuilderCommand(p,c);
  return p;
}
test('a flat roof never moves the porch or throws while construction is searched',()=>{
  const p=carriage(),flat=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),roof:'flat',pitch:0}});
  const r=autoBuild(flat,catalog,joints,spans,{changed:['roof']});
  assert.equal(r.project.shell.ridge,p.shell.ridge,'the porch stays on the end the person chose');
  if(!r.buildable)assert.ok(r.fixes.length>0,'an unbuildable result always offers a fix');
});
test('rebuilding a resized house cannot be mistaken for a design change',async()=>{
  const {resizeHouse}=await import('./builder-resize.mjs');
  let p=createBuilderProject({...structuredClone(defaults),storyHeights:[108,108],roof:'flat',pitch:0});
  p=applyBuilderCommand(p,{type:'addRoom',level:1,a:[0,0],b:[144,216]});
  const session=createBuilderSession(p,catalog,joints);
  session.replace(resizeHouse(p,{length:432}),{allowAutomatic:true});
  const r=autoBuild(session.getState().project,catalog,joints,spans,{changed:['length']});
  assert.doesNotThrow(()=>session.applyAutoBuild(r.project,{expectedSignature:r.inputSignature,mergeWithPrevious:session.getState().autoCorrectionTransaction}));
});

// Sterling Design Manual p.35: panels may overhang a support by about 3 ft sideways and 5 ft along their span.
test('a panel strip beside the end of a beam is carried by it when it overhangs no more than about 3 ft',async()=>{
  const {starterProject}=await import('./builder-starters.mjs');
  const c=starterProject('carriage'),flat=applyBuilderCommand(c,{type:'setShell',shell:{...structuredClone(c.shell),roof:'flat',pitch:0}});
  assert.equal(autoBuild(flat,catalog,joints,spans).buildable,true,'the 2 ft porch plus 1 ft overhang rests on the roof beam sideways');
});
test('open porches deeper than the sideways overhang get posts at the porch edge, shallow ones do not',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),{withPorchSupports}=await import('./builder-autobuild.mjs');
  const cabin=autoBuild(starterProject('cabin'),catalog,joints,spans),porch=cabin.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-porch-'));
  assert.equal(cabin.buildable,true);
  assert.equal(porch.length,3,'both eaves and the gable ridge');
  assert.ok(porch.every(a=>a.columns.some(c=>c.at<=6)),'each has a post at the porch edge');
  const carriage=autoBuild(starterProject('carriage'),catalog,joints,spans);
  assert.equal(carriage.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-porch-')).length,0,'a 2 ft porch overhangs the house wall');
  const twice=withPorchSupports(withPorchSupports(cabin.project));
  assert.equal(twice.shell.supportLayout.assemblies.length,cabin.project.shell.supportLayout.assemblies.length,'re-applying porch supports is stable');
});
test('wide houses with porches carry interior roof beams through to porch posts',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),{resizeHouse}=await import('./builder-resize.mjs');
  const r=autoBuild(resizeHouse(starterProject('cabin'),{width:528}),catalog,joints,spans);
  assert.equal(r.buildable,true,'44 ft wide cabin with a 6 ft porch');
  const interior=r.project.shell.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof'&&!a.id.startsWith('auto-porch-')).map(a=>a.position);
  for(const v of interior)assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-porch-')&&Math.abs(a.position-v)<1e-6),'porch beam continues line '+v);
});

// The ridge of a gable is where its panels' spans end (span = distance between supports, Sterling Spec p14).
test('every gable roof gets a ridge beam with posts at the gable walls',async()=>{
  const {withRidgeBeam}=await import('./builder-autobuild.mjs');
  const r=autoBuild(house(),catalog,joints,spans),ridge=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-ridge-'));
  assert.equal(r.buildable,true);assert.equal(ridge.length,1);
  assert.equal(ridge[0].position,108,'on the ridge line');assert.equal(ridge[0].columns.length,2);
  assert.ok(r.built.quantities.timber.beamCount>=1,'counted in the parts');
  assert.equal(withRidgeBeam(applyBuilderCommand(r.project,{type:'setShell',shell:{...structuredClone(r.project.shell),roof:'flat',pitch:0}})).shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-ridge-')).length,0,'flat roofs have no ridge');
});
test('upper-floor posts never stand on a floor with nothing below',async()=>{
  const {unsupportedTransfers}=await import('./builder-autobuild.mjs');
  let p=house({storyHeights:[108,108],roof:'flat',pitch:0},{length:432,width:312});
  for(const c of [{type:'addRoom',level:1,a:[0,0],b:[432,120]},{type:'addRoom',level:1,a:[0,120],b:[432,312]},{type:'addRoom',level:2,a:[0,0],b:[432,200]},{type:'addRoom',level:2,a:[0,200],b:[432,312]}])p=applyBuilderCommand(p,c);
  const r=autoBuild(p,catalog,joints,spans);
  assert.equal(r.buildable,true);assert.deepEqual(unsupportedTransfers(r.project),[]);
  const floating=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),supportLayout:{...structuredClone(p.shell.supportLayout),assemblies:[{id:'manual-roof-beam',supportedFloor:'roof',axis:'length',position:156,start:10,end:420,kind:'beam_columns',beam:{material:'glulam',width:6,depth:12},columns:[{id:'manual-roof-beam-a',at:150,material:'glulam',width:6,depth:6},{id:'manual-roof-beam-b',at:300,material:'glulam',width:6,depth:6}]}]}}});
  assert.deepEqual(unsupportedTransfers(floating),['manual-roof-beam'],'posts on floor 2 with nothing below are reported');
});
test('a steep gable whose panels are too long for stock gets roof beams before its pitch is cut',()=>{
  const r=autoBuild(house({pitch:18}),catalog,joints,spans);
  assert.equal(r.buildable,true);assert.equal(r.adjustments.length,0,'the pitch the person chose is kept');
  assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.supportedFloor==='roof'&&!a.id.startsWith('auto-ridge-')),'a roof beam carries the long panels');
});

test('walls the person draws carry load where support is needed, before any new beam or post',()=>{
  // Two floors, 46′ × 30′, stair along the back wall, a wall drawn beside the stair and a cross wall.
  let p=house({storyHeights:[108,108]},{length:552,width:360});
  p=applyBuilderCommand(p,{type:'addStair',level:1,point:[30,360-4.125-18],axis:'x',dir:1,width:36});
  const y=360-4.125-36-2;
  for(const c of [{type:'addWall',level:1,a:[0,y],b:[276,y]},{type:'addWall',level:1,a:[276,0],b:[276,360]},{type:'addWall',level:1,a:[276,y],b:[552,y]}])p=applyBuilderCommand(p,c);
  const r=autoConstruct(p,catalog,joints,spans);
  assert.equal(r.buildable,true);
  const beside=r.project.architecture.floors[0].walls.filter(w=>w.source!=='exterior'&&Math.abs(w.a[1]-y)<1e-6&&Math.abs(w.b[1]-y)<1e-6);
  assert.equal(beside.length,2);assert.ok(beside.every(w=>w.bearing==='candidate'),'the wall beside the stair carries the floor above');
  const auto=r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith(AUTO_SUPPORT_PREFIX));
  assert.ok(!auto.some(a=>a.id.startsWith('auto-stair-')),'no separate stairwell beam beside a load-bearing wall');
  // Upper supports stand on something below.
  assert.ok(!r.problems.some(x=>x.kind==='transfer'));
  const floorBeams=auto.filter(a=>a.supportedFloor===2&&a.kind==='beam_columns');
  assert.ok(floorBeams.length<=1,'at most one new beam under floor 2 ('+floorBeams.map(a=>a.position).join(', ')+')');
});

test('a wall under a support line carries it: no post stands in it, crossing-wall posts stay hidden, upper posts stand over lower ones',()=>{
  // 60′ × 30′ with an 8′ porch; stair along the back wall, a wall beside it to a cross wall, another wall on the right.
  let p=createBuilderProject(resizeFootprint({...structuredClone(defaults),storyHeights:[108,108],recess:{front:{depth:96,segment:null,balconyFloor:null,accessRequired:true},back:null}},{length:720,width:360}));
  p=applyBuilderCommand(p,{type:'addStair',level:1,point:[130,360-4.125-18],axis:'x',dir:1,width:36});
  const y=360-4.125-36-2;
  for(const c of [{type:'addWall',level:1,a:[96,y],b:[420,y]},{type:'addWall',level:1,a:[420,0],b:[420,360]},{type:'addWall',level:1,a:[420,220],b:[720,220]}])p=applyBuilderCommand(p,c);
  const r=autoConstruct(p,catalog,joints,spans);assert.equal(r.buildable,true);
  const s=r.project.shell,walls=r.project.architecture.floors[0].walls.filter(w=>w.source!=='exterior'&&!w.open),lines=s.supportLayout.assemblies.filter(a=>a.id.startsWith(AUTO_SUPPORT_PREFIX+'line-'));
  const point=(a,c)=>a.axis==='length'?[c.at,a.position]:[a.position,c.at],onWall=(pt,w)=>{const q=Math.abs(w.a[1]-w.b[1])<1e-6?0:1;return Math.abs(pt[1-q]-w.a[1-q])<1e-6&&pt[q]>=Math.min(w.a[q],w.b[q])-1e-6&&pt[q]<=Math.max(w.a[q],w.b[q])+1e-6;};
  for(const a of lines.filter(a=>a.supportedFloor===2))for(const c of a.columns){
    const inside=walls.filter(w=>onWall(point(a,c),w));
    for(const w of inside){const along=Math.abs(w.a[1]-w.b[1])<1e-6?'x':'y',across=along==='x'?c.depth:c.width;assert.ok(across<=3.5+1e-6||w.construction==='clt','post '+c.id+' sticks out of wall '+w.id);}
    assert.ok(!walls.some(w=>w.bearing==='candidate'&&onWall(point(a,c),w)&&(a.axis==='length')===(Math.abs(w.a[1]-w.b[1])<1e-6)),'no post along a wall that carries the beam');
  }
  assert.ok(walls.some(w=>Math.abs(w.a[1]-y)<1e-6&&w.bearing==='candidate'),'the wall beside the stair carries load');
  // Every roof post upstairs stands over a post or a load-bearing wall below.
  const below=lines.filter(a=>a.supportedFloor===2);
  for(const a of lines.filter(a=>a.supportedFloor==='roof'))for(const c of a.columns){const pt=point(a,c);
    assert.ok(below.some(b=>b.columns.some(d=>Math.hypot(...point(b,d).map((v,i)=>v-pt[i]))<1e-6))||walls.some(w=>w.bearing==='candidate'&&onWall(pt,w)),'roof post '+c.id+' has nothing directly under it');}
});

test('beams and posts are sized from their loads: bigger beams take the place of posts, and every member is within its limits',()=>{
  let p=createBuilderProject(resizeFootprint({...structuredClone(defaults),storyHeights:[108,108],recess:{front:{depth:96,segment:null,balconyFloor:null,accessRequired:true},back:null}},{length:720,width:360}));
  p=applyBuilderCommand(p,{type:'addStair',level:1,point:[130,360-4.125-18],axis:'x',dir:1,width:36});
  const y=360-4.125-36-2;
  for(const c of [{type:'addWall',level:1,a:[96,y],b:[420,y]},{type:'addWall',level:1,a:[420,0],b:[420,360]},{type:'addWall',level:1,a:[420,220],b:[720,220]}])p=applyBuilderCommand(p,c);
  const r=autoConstruct(p,catalog,joints,spans);assert.equal(r.buildable,true);
  assert.ok(r.sizing.length>0&&r.sizing.every(x=>x.ok),'every beam is within its limits');
  const lines=r.sizing.filter(x=>x.kind==='beam');assert.ok(lines.reduce((n,x)=>n+x.posts.length,0)<=6,'long beams instead of a post every 10 ft');
  for(const x of lines)assert.ok(x.depthIn<=24&&x.depthIn<=108-84,'7 ft clear under every beam');
  assert.ok(r.decisions.some(d=>/^Beam · .*glulam/.test(d.title)));
});

test('every starter house is built with every beam within its limits',async()=>{
  const {starters,starterProject}=await import('./builder-starters.mjs');
  for(const s of starters){const r=autoBuild(starterProject(s.id),catalog,joints,spans);
    assert.equal(r.buildable,true,s.id);assert.deepEqual(r.sizing.filter(x=>!x.ok).map(x=>x.id),[],s.id+' has no beam over its limit');}
});

test('a stair header along a straight flight sits beside the stairwell and gets the room’s headroom, not the stair’s',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),{stairGeometry}=await import('./builder-stairs.mjs');
  const r=autoBuild(starterProject('family'),catalog,joints,spans),f1=r.project.architecture.floors[0],st=f1.stairs[0];
  const side=r.sizing.find(x=>x.kind==='header'&&(st.axis==='x')===(r.project.shell.supportLayout.assemblies.find(a=>a.id===x.id).axis==='length'));
  assert.ok(side,'the family home has a header along its stair');
  assert.equal(side.maxDepthIn,24);assert.ok(side.ok&&side.depthIn>12,'deeper than the 12″ a header over the stair may be');
  const a=r.project.shell.supportLayout.assemblies.find(x=>x.id===side.id),o=stairGeometry(r.project.shell,1,st).opening,[lo,hi]=st.axis==='y'?[o.x0,o.x1]:[o.y0,o.y1];
  assert.ok(a.position+a.beam.width/2<=lo+1e-6||a.position-a.beam.width/2>=hi-1e-6||a.position<=lo||a.position>=hi,'the header is not over the treads');
  assert.ok(a.position<lo||a.position>hi,'its centreline is outside the stairwell');
});

test('a ground-floor beam no section can carry gets a post along the way; an upper-floor one is reported, not built',async()=>{
  const {starterProject}=await import('./builder-starters.mjs'),{resizeHouse}=await import('./builder-resize.mjs');
  const wide=resizeHouse(starterProject('blank'),{length:720,width:336}),long=autoBuild(applyBuilderCommand(wide,{type:'setShell',shell:{...structuredClone(wide.shell),pitch:5}}),catalog,joints,spans),ridge=long.project.shell.supportLayout.assemblies.find(a=>a.id==='auto-ridge-1');
  assert.equal(long.buildable,true);assert.ok(ridge.columns.length>2,'a post along the ridge');assert.ok(long.sizing.every(x=>x.ok));
  let p=resizeHouse(starterProject('carriage'),{length:720});
  p=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),supportLayout:{...structuredClone(p.shell.supportLayout),loads:{...(p.shell.supportLayout.loads??{}),snowPsf:100}}}});
  const heavy=autoBuild(p,catalog,joints,spans);
  assert.equal(heavy.buildable,false);assert.ok(heavy.problems.some(x=>x.kind==='beam'&&x.ids.includes('auto-ridge-1')));
  assert.match(heavy.unresolved,/post along the way/);assert.ok(heavy.fixes.length>0,'checked fixes are offered');
});
