import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as builder from './builder-model.mjs';
import {createBuilderProject,applyBuilderCommand as apply,validateBuilderProject,getFloor,builderSignature,snapBuilderPoint,serializeBuilderProject,parseBuilderProject,polygonAreaFt2} from './builder-model.mjs';
import {cloneState,defaults,saveState} from './model.mjs';
import {pushEnclosureWall,addFootprintStep,footprintPreset} from './footprint.mjs';
import {starterProject} from './builder-starters.mjs';
import {openWithBeam} from './builder-wall-beams.mjs';

// Rooms are the spaces walls enclose; drawing a room draws its walls and names the space inside.
const room=(p,a=[24,24],b=[120,120],level=1,name=`Room ${a}-${b}`)=>apply(p,{type:'addRoom',level,a,b,name});
const named=(p,name,level=1)=>getFloor(p,level).rooms.find(r=>r.name===name);
const between=(p,x,y,level=1)=>getFloor(p,level).walls.find(w=>!w.open&&w.roomIds.length===2&&w.roomIds.includes(named(p,x,level).id)&&w.roomIds.includes(named(p,y,level).id));
const wall=(p,a=[24,24],b=[120,24],level=1)=>apply(p,{type:'addWall',level,a,b});
const floor=p=>getFloor(p,1);
const shared=p=>between(p,'Room 24,24-120,120','Room 120,24-216,120');
const interior=p=>floor(p).walls.filter(w=>w.source!=='exterior'&&!w.open);
const adjacent=()=>room(room(createBuilderProject()),[120,24],[216,120]);
const set=(p,w,patch)=>apply(p,{type:'setWall',level:1,id:w.id,patch});
const snapshot=p=>serializeBuilderProject(p);
const unchangedOnThrow=(p,command,pattern)=>{const before=snapshot(p);assert.throws(()=>apply(p,command),pattern);assert.equal(snapshot(p),before);};

test('two floors own separate records and deterministic identities',()=>{
  const shell={...cloneState(defaults),storyHeights:[108,108]},a=createBuilderProject(shell),b=createBuilderProject(shell);
  assert.deepEqual(a,b);assert.notEqual(a.shell.storyHeights,shell.storyHeights);assert.notEqual(a.architecture.floors[0].rooms,a.architecture.floors[1].rooms);
  const p=room(a);assert.ok(named(p,'Room 24,24-120,120'));assert.equal(getFloor(p,2).rooms.length,1,'an empty floor is one open space');assert.deepEqual(getFloor(p,2),getFloor(a,2));assert.equal(a.architecture.floors[0].rooms.length,1);
});
test('full and partial adjacency planarize once; membership and construction retain original identity',()=>{
  let p=room(createBuilderProject(),[24,24],[120,168]),w=interior(p).find(w=>w.a[0]===120&&w.b[0]===120);p=set(p,w,{construction:'clt'});
  p=room(p,[120,72],[216,120]);const s2=between(p,'Room 24,24-120,168','Room 120,72-216,120');assert.equal(s2.construction,'clt');assert.equal(s2.lineage.parentId,w.id);
  const spans=interior(p).filter(w=>w.a[0]===120&&w.b[0]===120);assert.equal(spans.reduce((n,w)=>n+Math.abs(w.b[1]-w.a[1]),0),144,'the shared line is built once');
  assert.deepEqual(validateBuilderProject(p),p);
});
test('all construction switches retain endpoints, identity, room membership and independent bearing',()=>{
  let p=adjacent(),w=shared(p),stable={id:w.id,a:w.a,b:w.b,roomIds:w.roomIds};
  for(const construction of ['clt','framed']){p=set(p,w,{construction});w=floor(p).walls.find(x=>x.id===w.id);assert.deepEqual({id:w.id,a:w.a,b:w.b,roomIds:w.roomIds},stable);assert.equal(w.bearing,'nonbearing');}
  p=set(p,w,{bearing:'candidate'});assert.equal(shared(p).construction,'framed');
  // A beam is never a wall construction (it is a beam assembly; builder-wall-beams.mjs), nor are walls built in pieces.
  for(const construction of ['beam_posts','beam_clt','mixed'])unchangedOnThrow(p,{type:'setWall',level:1,id:w.id,patch:{construction}},/unsupported/);
});
test('shared boundary move updates both enclosed polygons and keeps adjoining assembly choices',()=>{
  let p=adjacent();for(const w of interior(p))p=set(p,w,{construction:'clt'});const w=shared(p),ids=interior(p).map(w=>w.id).sort();
  p=apply(p,{type:'moveWall',level:1,id:w.id,delta:[12,0]});assert.equal(shared(p).id,w.id);assert.equal(shared(p).a[0],132);assert.deepEqual(interior(p).map(w=>w.id).sort(),ids);assert.ok(interior(p).every(w=>w.construction==='clt'));assert.deepEqual(['Room 24,24-120,120','Room 120,24-216,120'].map(n=>polygonAreaFt2(named(p,n).polygon)),[72,56]);
});
test('moving part of a longer boundary creates honest steps while adjacent rooms stay enclosed',()=>{
  let p=room(room(createBuilderProject(),[24,24],[120,168]),[120,72],[216,120]);const A='Room 24,24-120,168',B='Room 120,72-216,120',w=between(p,A,B);
  p=apply(p,{type:'moveWall',level:1,id:w.id,delta:[12,0]});assert.equal(named(p,A).polygon.length,8);assert.equal(between(p,A,B).id,w.id);assert.equal(polygonAreaFt2(named(p,A).polygon),100);assert.equal(polygonAreaFt2(named(p,B).polygon),28);assert.doesNotThrow(()=>validateBuilderProject(p));
});
test('endpoint stretch propagates connected perpendicular boundary without diagonal polygons',()=>{
  let p=room(createBuilderProject()),w=interior(p).find(w=>w.a[1]===24&&w.b[1]===24),id=w.id;
  p=apply(p,{type:'stretchWall',level:1,id,end:'b',point:[144,24]});w=floor(p).walls.find(w=>w.id===id);assert.deepEqual(w.b,[144,24]);assert.equal(polygonAreaFt2(named(p,'Room 24,24-120,120').polygon),80);assert.doesNotThrow(()=>validateBuilderProject(p));
  unchangedOnThrow(p,{type:'stretchWall',level:1,id,end:'b',point:[145,25]},/along/);
});
test('split preserves first identity, construction and records lineage',()=>{
  let p=wall(createBuilderProject()),w=interior(p)[0];p=set(p,w,{construction:'clt'});
  p=apply(p,{type:'splitWall',level:1,id:w.id,t:.5});const [first,second]=interior(p);assert.equal(first.id,w.id);assert.deepEqual(first.b,[72,24]);assert.deepEqual(second.lineage,{parentId:w.id,t0:.5,t1:1});assert.deepEqual([first.construction,second.construction],['clt','clt']);assert.deepEqual([first.segments,second.segments],[[],[]]);
  p=room(p,[24,24],[120,120]);assert.equal(interior(p).filter(x=>x.a[1]===24&&x.b[1]===24).length,2);
});
test('split room segment can move into a step and split point can stretch along its line',()=>{
  let p=room(createBuilderProject()),w=interior(p)[0];p=apply(p,{type:'splitWall',level:1,id:w.id,t:.5});p=apply(p,{type:'stretchWall',level:1,id:w.id,end:'b',point:[84,24]});assert.equal(polygonAreaFt2(named(p,'Room 24,24-120,120').polygon),64);
  p=apply(p,{type:'moveWall',level:1,id:w.id,delta:[0,12]});assert.equal(polygonAreaFt2(named(p,'Room 24,24-120,120').polygon),59);assert.doesNotThrow(()=>validateBuilderProject(p));
});
test('drawn crossing walls split at one connected node and do not duplicate lengths',()=>{
  let p=wall(createBuilderProject(),[24,72],[168,72]);p=wall(p,[96,24],[96,120]);assert.equal(interior(p).length,4);assert.equal(interior(p).reduce((n,w)=>n+Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]),0),240);
  unchangedOnThrow(p,{type:'addWall',level:1,a:[24,72],b:[120,72]},/already/);
});
test('locks protect room geometry and boundary construction; explicit unlock is possible',()=>{
  let p=adjacent(),r=named(p,'Room 24,24-120,120'),w=shared(p);p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{locked:true}});
  unchangedOnThrow(p,{type:'moveWall',level:1,id:w.id,delta:[12,0]},/locked/i);unchangedOnThrow(p,{type:'setWall',level:1,id:w.id,patch:{construction:'clt'}},/locked/i);
  p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{locked:false}});p=set(p,w,{construction:'clt'});p=set(p,w,{locked:true});unchangedOnThrow(p,{type:'splitWall',level:1,id:w.id,t:.5},/locked/i);
});
test('room minima, overlapping rooms, diagonals and invalid mixed geometry reject without mutation',()=>{
  let p=adjacent(),r=named(p,'Room 24,24-120,120'),w=shared(p);p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{minAreaFt2:64}});
  unchangedOnThrow(p,{type:'moveWall',level:1,id:w.id,delta:[-1,0]},/minimum/i);
  // A room drawn inside another splits it: the closet takes its share.
  const closet=room(apply(p,{type:'setRoom',level:1,id:r.id,patch:{minAreaFt2:0}}),[24,24],[60,60],1,'Closet');assert.equal(polygonAreaFt2(named(closet,'Closet').polygon),9);assert.equal(polygonAreaFt2(named(closet,'Room 24,24-120,120').polygon),55);unchangedOnThrow(p,{type:'addWall',level:1,a:[12,12],b:[20,21]},/diagonal/);unchangedOnThrow(p,{type:'setWall',level:1,id:w.id,patch:{construction:'mixed',segments:[{t0:0,t1:.4,construction:'clt'}]}},/unsupported/);
});
test('keep-open tests full wall thickness and column extent, not just centerlines',()=>{
  let p=apply(createBuilderProject(),{type:'addZone',level:1,a:[60,60],b:[120,120]});unchangedOnThrow(p,{type:'addWall',level:1,a:[59,48],b:[59,132]},/keep-open/);unchangedOnThrow(p,{type:'addColumn',level:1,point:[58,90]},/keep-open/);p=apply(p,{type:'addColumn',level:1,point:[48,90]});const c=floor(p).columns[0];unchangedOnThrow(p,{type:'setColumn',level:1,id:c.id,patch:{width:30}},/keep-open/);
});
test('beam can cross explicit sufficient headroom while posts and low beams still block',()=>{
  // An open edge with a beam above it across an open area: the 12-inch beam leaves 96 inches under it, its posts stand outside.
  let p=wall(createBuilderProject({...cloneState(defaults),storyHeights:[108,108]}),[24,96],[168,96]);const w=interior(p)[0];p=openWithBeam(p,1,[w.id]);const beam=p.shell.supportLayout.assemblies[0];assert.equal(beam.id,'wallbeam-'+w.id);
  p=apply(p,{type:'addZone',level:1,a:[72,72],b:[120,120]});const z=floor(p).zones[0];p=apply(p,{type:'setZone',level:1,id:z.id,patch:{locked:false}});p=apply(p,{type:'setZone',level:1,id:z.id,patch:{minHeadroomIn:90}});validateBuilderProject(p);
  unchangedOnThrow(p,{type:'setZone',level:1,id:z.id,patch:{minHeadroomIn:97}},/keep-open/i);unchangedOnThrow(p,{type:'moveSupport',level:1,id:beam.id,delta:[48,0]},/keep-open/i);unchangedOnThrow(p,{type:'setOpenBoundary',level:1,id:w.id,open:false},/keep-open/i);
});
test('exterior resize keeps identity and construction and synchronizes attached room polygons',()=>{
  let p=room(createBuilderProject(),[240,24],[360,120]),w=floor(p).walls.find(w=>w.source==='exterior'&&w.roomIds.length);p=set(p,w,{construction:'framed'});const before=floor(p).walls.filter(w=>w.exteriorId==='exterior-wall-2').map(w=>w.id);
  p=apply(p,{type:'setShell',shell:{...cloneState(p.shell),length:384}});assert.deepEqual(floor(p).walls.filter(w=>w.exteriorId==='exterior-wall-2').map(w=>w.id),before);assert.equal(floor(p).walls.find(x=>x.id===w.id).construction,'framed');assert.equal(polygonAreaFt2(named(p,'Room 240,24-360,120').polygon),96);
});
test('shell changes respect footprint lock, locked attached room, minimum area and zones',()=>{
  let p=room(createBuilderProject(),[240,24],[360,120]),r=named(p,'Room 240,24-360,120');p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{minAreaFt2:80}});unchangedOnThrow(p,{type:'setShell',shell:{...cloneState(p.shell),length:348}},/minimum/);p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{locked:true}});unchangedOnThrow(p,{type:'setShell',shell:{...cloneState(p.shell),length:384}},/locked/i);
  let q=apply(createBuilderProject(),{type:'setRequirements',patch:{lockFootprint:true}});unchangedOnThrow(q,{type:'setShell',shell:pushEnclosureWall(q.shell,'exterior-wall-2',12)},/locked/);q=apply(createBuilderProject(),{type:'addZone',level:1,a:[300,48],b:[348,96]});unchangedOnThrow(q,{type:'setShell',shell:{...cloneState(q.shell),length:320}},/outside|keep-open/);
});
test('custom stepped footprint and recess imports retain actual exterior edge coverage',()=>{
  let shell=footprintPreset(cloneState(defaults),'l');const p=createBuilderProject(shell);assert.equal(floor(p).walls.length,6);assert.deepEqual(parseBuilderProject(serializeBuilderProject(p)),p);
  shell=addFootprintStep(cloneState(defaults),'exterior-wall-2',{startIn:48,lengthIn:72,depthIn:24});assert.equal(floor(createBuilderProject(shell)).walls.length,8);
});
test('deleting a room removes unshared boundaries but preserves a shared remaining enclosure',()=>{
  // Removing a room opens it into the neighbour it shares the most wall with; removing a wall joins its two rooms.
  const p=adjacent(),r=named(p,'Room 24,24-120,120'),other=named(p,'Room 120,24-216,120'),q=apply(p,{type:'remove',level:1,id:r.id});
  assert.equal(named(q,'Room 24,24-120,120'),undefined);assert.equal(floor(q).rooms.length,floor(p).rooms.length-1);
  assert.ok(!interior(q).some(w=>!w.roomIds.length),'no loose walls are left behind');
  const joined=apply(p,{type:'remove',level:1,id:shared(p).id});assert.equal(floor(joined).rooms.length,floor(p).rooms.length-1);
  assert.equal(polygonAreaFt2(floor(joined).rooms.find(x=>x.id===r.id||x.id===other.id).polygon),128);
});
test('floor deletion never silently removes interior work or modified exterior concepts',()=>{
  let p=createBuilderProject({...cloneState(defaults),storyHeights:[108,108]});p=room(p,[24,24],[120,120],2);unchangedOnThrow(p,{type:'setShell',shell:cloneState(defaults)},/contains architecture/);
  p=createBuilderProject({...cloneState(defaults),storyHeights:[108,108]});p=apply(p,{type:'setShell',shell:cloneState(defaults)});assert.equal(p.architecture.floors.length,1);
});
test('batch is atomic, snapping reports sources and Alt bypass retains exact input',()=>{
  const p=createBuilderProject();unchangedOnThrow(p,{type:'batch',commands:[{type:'addColumn',level:1,point:[48,48]},{type:'addRoom',level:1,a:[0,0],b:[400,400]}]},/outside/);
  const snap=snapBuilderPoint(p,1,[23,185],{});assert.deepEqual(snap.point,[24,184]);assert.ok(snap.guides.some(g=>g.kind==='panel'));assert.deepEqual(snapBuilderPoint(p,1,[23,185],{altKey:true}),{point:[23,185],guides:[]});
});
test('portable strict reader preserves legacy metadata and rejects corrupted topology',()=>{
  let p=adjacent();assert.deepEqual(parseBuilderProject(serializeBuilderProject(p)),p);const corrupt=structuredClone(p);corrupt.architecture.floors[0].walls.push({...structuredClone(shared(p)),id:'duplicate'});assert.throws(()=>validateBuilderProject(corrupt),/Coincident/);
  const legacy=JSON.parse(saveState(cloneState(defaults)));legacy.design={name:'Original',id:'legacy-original',parentId:null};const imported=parseBuilderProject(JSON.stringify(legacy));assert.deepEqual(imported.shell,defaults);assert.deepEqual(imported.legacyMetadata.design,legacy.design);assert.ok(imported.migrationNotes.length);assert.deepEqual(parseBuilderProject(serializeBuilderProject(imported)),imported);
  const w=shared(p);assert.notEqual(builderSignature(p),builderSignature(set(p,w,{bearing:'candidate'})));
});

const supportProject=(assembly={},patch={})=>{const shell={...cloneState(defaults),storyHeights:[108,108,108],...patch};shell.supportLayout.assemblies=[{id:'retained-beam',supportedFloor:2,kind:'beam_columns',axis:'length',position:48,start:24,end:300,beam:{material:'glulam',width:6,depth:12},columns:[{id:'retained-left',at:30,material:'glulam',width:6,depth:6},{id:'retained-right',at:294,material:'generic_timber',width:8,depth:6}],...assembly}];return createBuilderProject(shell);};

test('retained support access uses occupied owner floors and preserves original import bytes and identities',()=>{
  const raw=fs.readFileSync(new URL('../qa/rebuild/design-support.json',import.meta.url),'utf8'),source=JSON.parse(raw),p=parseBuilderProject(raw),before=JSON.stringify(p);
  assert.equal(JSON.stringify(p.shell),JSON.stringify(source.state));assert.equal(builder.getFloorSupports(p,1).length,2);assert.equal(builder.getFloorSupports(p,2).length,2);assert.equal(builder.getFloorSupports(p,3).length,0);
  for(const a of p.shell.supportLayout.assemblies){const level=builder.builderSupportLevel(p,a);assert.equal(level,a.supportedFloor-1);assert.strictEqual(builder.getFloorSupports(p,level).find(x=>x.id===a.id),a);}
  const roof=supportProject({supportedFloor:'roof'});assert.equal(builder.builderSupportLevel(roof,roof.shell.supportLayout.assemblies[0]),3);assert.equal(builder.getFloorSupports(roof,3).length,1);assert.throws(()=>builder.getFloorSupports(p,4),/does not exist/);assert.equal(JSON.stringify(p),before);
});

test('support movement translates exact beam and column geometry without migrating architecture',()=>{
  for(const [assembly,delta]of [[{},[9.5,17.25]],[{axis:'width',position:72,start:24,end:180,columns:[{id:'retained-left',at:30,material:'glulam',width:6,depth:6},{id:'retained-right',at:174,material:'generic_timber',width:8,depth:6}]},[9.5,-4.125]],[{supportedFloor:'roof'},[9.5,17.25]]]){
    const p=supportProject(assembly),a=p.shell.supportLayout.assemblies[0],level=a.supportedFloor==='roof'?3:1,before=snapshot(p),q=apply(p,{type:'moveSupport',level,id:a.id,delta}),next=q.shell.supportLayout.assemblies[0],along=a.axis==='length'?0:1;
    assert.equal(next.id,a.id);assert.equal(next.start,a.start+delta[along]);assert.equal(next.end,a.end+delta[along]);assert.equal(next.position,a.position+delta[1-along]);assert.deepEqual(next.columns,a.columns.map(c=>({...c,at:c.at+delta[along]})));assert.deepEqual(q.architecture,p.architecture);assert.deepEqual(q.requirements,p.requirements);assert.equal(snapshot(p),before);assert.deepEqual(parseBuilderProject(snapshot(q)),q);
  }
});

test('support exact edits retain source IDs, merge beam section fields and preserve bearing-wall layup',()=>{
  const p=supportProject(),a=p.shell.supportLayout.assemblies[0],columns=a.columns.map(c=>({...c,at:c.at+1,width:c.width+2})),q=apply(p,{type:'setSupport',level:1,id:a.id,patch:{position:60.375,start:25,end:312,beam:{depth:15,material:'generic_timber'},columns}}),next=q.shell.supportLayout.assemblies[0];
  assert.deepEqual(next.beam,{material:'generic_timber',width:6,depth:15});assert.deepEqual(next.columns,columns);assert.equal(next.id,a.id);assert.equal(next.kind,a.kind);assert.equal(next.supportedFloor,a.supportedFloor);assert.deepEqual(q.architecture,p.architecture);
  const shell={...cloneState(defaults),storyHeights:[108,108]},wallAssembly={id:'retained-clt',supportedFloor:2,kind:'bearing_wall',axis:'length',position:108,start:4.125,end:355.875,layup:'TL300S'};shell.supportLayout.assemblies=[wallAssembly];const w=createBuilderProject(shell),edited=apply(w,{type:'setSupport',level:1,id:wallAssembly.id,patch:{layup:'TL500S',position:120.125}});
  assert.deepEqual(edited.shell.supportLayout.assemblies[0],{...wallAssembly,layup:'TL500S',position:120.125});assert.deepEqual(w.shell.supportLayout.assemblies[0],wallAssembly);
});

test('support edits reject malformed commands, wrong floor, identity replacement, enclosure and member overlap atomically',()=>{
  const p=supportProject(),a=p.shell.supportLayout.assemblies[0];
  for(const [command,pattern]of [[{type:'moveSupport',level:2,id:a.id,delta:[0,12]},/floor/i],[{type:'moveSupport',level:1,id:a.id,delta:[-30,0]},/finite|at least|outside/],[{type:'moveSupport',level:1,id:a.id,delta:[0,NaN]},/finite/],[{type:'setSupport',level:1,id:a.id,patch:{id:'renamed'}},/unsupported|identity/],[{type:'setSupport',level:1,id:a.id,patch:{kind:'bearing_wall'}},/unsupported/],[{type:'setSupport',level:1,id:a.id,patch:{supportedFloor:3}},/unsupported/],[{type:'setSupport',level:1,id:a.id,patch:{beam:{depth:108}}},/clearance/],[{type:'setSupport',level:1,id:a.id,patch:{columns:[{...a.columns[0],id:'replacement'},a.columns[1]]}},/identit/],[{type:'setSupport',level:1,id:a.id,patch:{columns:[a.columns[0]]}},/identit/],[{type:'setSupport',level:1,id:a.id,patch:{columns:a.columns.map(c=>({...c,at:30}))}},/overlap/]])unchangedOnThrow(p,command,pattern);
  const shell=cloneState(p.shell);shell.supportLayout.assemblies.push({...structuredClone(a),id:'other-beam',position:96,columns:a.columns.map(c=>({...c,id:`other-${c.id}`}))});const pair=createBuilderProject(shell);unchangedOnThrow(pair,{type:'moveSupport',level:1,id:a.id,delta:[0,48]},/overlap/);
});

test('support commands enforce legacy and architectural keep-open envelopes while retaining room locks and minima',()=>{
  const shell=cloneState(supportProject().shell);shell.supportLayout.keepOpenZones=[{id:'legacy-open',story:1,x:100,y:72,width:60,depth:48,minHeadroomIn:90}];let p=createBuilderProject(shell),a=p.shell.supportLayout.assemblies[0];p=room(p,[180,72],[276,168]);const r=floor(p).rooms[0];p=apply(p,{type:'setRoom',level:1,id:r.id,patch:{locked:true,minAreaFt2:64}});
  const moved=apply(p,{type:'moveSupport',level:1,id:a.id,delta:[0,48]});assert.deepEqual(moved.architecture,p.architecture);unchangedOnThrow(p,{type:'setSupport',level:1,id:a.id,patch:{position:96,beam:{depth:24}}},/headroom|keep.open/i);unchangedOnThrow(p,{type:'setSupport',level:1,id:a.id,patch:{position:96,columns:[{...a.columns[0],at:120},a.columns[1]]}},/keep.open/i);
  let q=apply(supportProject(),{type:'addZone',level:1,a:[100,72],b:[160,120]}),z=floor(q).zones[0];q=apply(q,{type:'setZone',level:1,id:z.id,patch:{locked:false}});q=apply(q,{type:'setZone',level:1,id:z.id,patch:{minHeadroomIn:90}});assert.doesNotThrow(()=>apply(q,{type:'moveSupport',level:1,id:a.id,delta:[0,48]}));unchangedOnThrow(q,{type:'setSupport',level:1,id:a.id,patch:{position:96,beam:{depth:24}}},/keep.open/i);
});

test('support removal and batches preserve exact recoverable baseline and separate occupied floor work',()=>{
  const p=supportProject(),a=p.shell.supportLayout.assemblies[0],before=snapshot(p),q=apply(p,{type:'removeSupport',level:1,id:a.id});assert.equal(q.shell.supportLayout.assemblies.length,0);assert.deepEqual(q.architecture,p.architecture);assert.equal(snapshot(p),before);assert.deepEqual(parseBuilderProject(before),p);
  unchangedOnThrow(p,{type:'batch',commands:[{type:'moveSupport',level:1,id:a.id,delta:[0,12]},{type:'setSupport',level:1,id:a.id,patch:{end:1000}}]},/outside/);unchangedOnThrow(p,{type:'removeSupport',level:2,id:a.id},/floor/i);
});

test('rooms are the spaces the walls enclose: a wall splits a room, enclosing walls make one, removing one joins them',()=>{
  let p=createBuilderProject();assert.equal(floor(p).rooms.length,1,'an empty floor is one open space');
  p=room(p,[0,0],[200,216],1,'Living');const living=named(p,'Living');
  // A wall across the living room splits it; the larger part keeps the name.
  let q=wall(p,[80,0],[80,216]);assert.equal(polygonAreaFt2(named(q,'Living').polygon),120*216/144);assert.equal(named(q,'Living').id,living.id);assert.equal(floor(q).rooms.length,3);
  // Walls drawn on their own that close in a space make a room to name.
  q=wall(createBuilderProject(),[120,0],[120,216]);assert.equal(floor(q).rooms.length,2);
  // Removing the wall between two rooms joins them under the bigger one.
  const between=floor(p).walls.find(w=>w.roomIds.length===2);q=apply(p,{type:'remove',level:1,id:between.id});assert.equal(floor(q).rooms.length,1);assert.equal(floor(q).rooms[0].id,living.id);
  // Names and types survive edits that leave the space in place.
  q=apply(p,{type:'setRoom',level:1,id:living.id,patch:{use:'living'}});q=apply(q,{type:'addColumn',level:1,point:[300,100]});assert.equal(named(q,'Living').use,'living');
});
test('an open boundary divides two rooms with no wall: nothing is built, no door fits, and it can become a wall again',()=>{
  let p=room(room(createBuilderProject(),[0,0],[200,216],1,'Living'),[200,0],[360,216],1,'Kitchen');
  const w=floor(p).walls.find(x=>x.roomIds.length===2);p=apply(p,{type:'addOpening',level:1,kind:'door',point:[200,100]});
  p=apply(p,{type:'setOpenBoundary',level:1,id:w.id,open:true});
  assert.ok(named(p,'Living')&&named(p,'Kitchen'),'still two rooms');assert.equal(floor(p).openings.length,0,'its door went with the wall');
  assert.throws(()=>apply(p,{type:'addOpening',level:1,kind:'door',point:[200,100]}),/wall/);
  assert.throws(()=>apply(p,{type:'setWall',level:1,id:w.id,patch:{construction:'clt'}}),/open/);
  const back=apply(p,{type:'setOpenBoundary',level:1,id:w.id,open:false});assert.equal(floor(back).walls.find(x=>x.id===w.id).open,undefined);
});
test('a room drawn in the middle of a floor gets an automatic open edge around it, which leaves when no longer needed',()=>{
  let p=room(createBuilderProject(),[96,72],[192,144],1,'Box');
  assert.ok(floor(p).walls.some(w=>w.open==='auto'),'the space around it is divided simply');
  assert.doesNotThrow(()=>validateBuilderProject(p));
  const sig=builderSignature(p);assert.equal(builderSignature(apply(p,{type:'setShell',shell:cloneState(p.shell)})),sig,'re-deriving it changes nothing');
  p=apply(p,{type:'remove',level:1,id:named(p,'Box').id});assert.ok(!floor(p).walls.some(w=>w.open==='auto'));assert.equal(floor(p).rooms.length,1);
});

test('re-applying an unchanged shell leaves every wall end exactly where it was',()=>{
  const p=apply(starterProject('family'),{type:'addWall',level:1,a:[219.9375,0],b:[219.9375,288]}),q=apply(p,{type:'setShell',shell:structuredClone(p.shell)});
  for(const f of p.architecture.floors)assert.deepEqual(getFloor(q,f.level).walls.map(w=>[w.id,w.a,w.b]),f.walls.map(w=>[w.id,w.a,w.b]));
});

test('a grown house with free-standing boxes of walls keeps its open edges when the app plans it',async()=>{
  // Saved from the app: three boxes drawn on a blank 30′ house, then the length dragged to 60′. Working the room outlines
  // out again picked different open edges, so the app's plan looked like it changed the walls and was refused.
  const p=parseBuilderProject(fs.readFileSync(new URL('../qa/rebuild/boxes-grown-to-60ft.json',import.meta.url),'utf8'));
  const walls=q=>q.architecture.floors.map(f=>f.walls.map(w=>[w.id,w.a,w.b,w.open??null]));
  assert.deepEqual(walls(apply(p,{type:'setShell',shell:structuredClone(p.shell)})),walls(p));
  const {autoBuild}=await import('./builder-autobuild.mjs');
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records,joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url))),spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
  const r=autoBuild(p,catalog,joints,spans);
  assert.deepEqual(r.project.architecture.floors.map(f=>f.walls.map(w=>[w.id,w.a,w.b])),p.architecture.floors.map(f=>f.walls.map(w=>[w.id,w.a,w.b])),'planning leaves the walls alone');
});
