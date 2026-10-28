import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {autoBuild,loadsFor} from './builder-autobuild.mjs';
import {beamOptions,sizeForPosts,freshSupportId,wallsUnderBeam,beamWallPlan,drawnBeam,drawnBeamWords,sizedDrawnBeam,supportCarries,postsClearOfStairs} from './builder-beams.mjs';
import {stairGeometry} from './builder-stairs.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {connectorDisplayParts} from './builder-canvas.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const solved=id=>autoBuild(starterProject(id),catalog,joints,spans).project;
const ridge=p=>p.shell.supportLayout.assemblies.find(a=>a.id.startsWith('auto-ridge-'));

test('fewer posts need a deeper beam; a beam whose ends rest on walls can have none',()=>{
  const p=solved('family'),o=beamOptions(p,ridge(p).id,loadsFor(p));
  assert.equal(o.ends.start,'outside');assert.equal(o.ends.end,'outside');
  assert.equal(o.options[0].posts,0);assert.ok(o.options[0].ok,'the ridge can span gable to gable');
  for(let i=1;i<o.options.length;i++)if(o.options[i].ok&&o.options[i-1].ok)assert.ok(o.options[i].beam.depth<=o.options[i-1].beam.depth,'more posts never need a deeper beam');
});

test('a beam the owner changes becomes theirs and survives the automatic construction without a duplicate',()=>{
  const p=solved('family'),r=ridge(p),newId=freshSupportId(p),o=beamOptions(p,r.id,loadsFor(p)),zero=o.options.find(t=>t.posts===0);
  const q=applyBuilderCommand(p,{type:'batch',commands:[{type:'keepSupport',level:2,id:r.id,newId},{type:'setSupportPosts',level:2,id:newId,columns:zero.columns,beam:zero.beam},{type:'setSupport',level:2,id:newId,patch:{connector:'hanger'}}]});
  const after=autoBuild(q,catalog,joints,spans).project,kept=after.shell.supportLayout.assemblies.find(a=>a.id===newId);
  assert.ok(kept,'the kept beam stays');assert.equal(kept.columns.length,0);assert.equal(kept.connector,'hanger');assert.deepEqual(kept.beam,zero.beam);
  const same=after.shell.supportLayout.assemblies.filter(a=>a.supportedFloor===r.supportedFloor&&a.axis===r.axis&&Math.abs(a.position-r.position)<1e-6&&Math.min(a.end,r.end)-Math.max(a.start,r.start)>0);
  assert.equal(same.length,1,'no second beam on the same line');
  assert.throws(()=>applyBuilderCommand(p,{type:'setSupportPosts',level:2,id:r.id,columns:[],beam:zero.beam}),/Keep this beam/);
});

test('a beam flush with the stud wall under it is no wider than the wall',()=>{
  let p=solved('blank');const r=ridge(p);
  p=applyBuilderCommand(p,{type:'addWall',level:1,a:[r.start,r.position],b:[r.end,r.position]});
  p=autoBuild(p,catalog,joints,spans).project;const b=p.shell.supportLayout.assemblies.find(a=>a.supportedFloor==='roof'&&a.axis===r.axis&&Math.abs(a.position-r.position)<1e-6);
  assert.ok(b&&wallsUnderBeam(p,b).length,'a wall runs under the ridge');
  const o=beamOptions(p,b.id,loadsFor(p),{fit:'flush'});assert.ok(o.canFlush);
  for(const t of o.options.filter(t=>t.ok))assert.ok(t.beam.width<=o.wallThicknessIn+1e-6,'flush beams fit the wall');
  const r2=sizeForPosts(p,b.id,loadsFor(p),[(b.start+b.end)/2],{fit:'flush'});assert.ok(!r2.ok||r2.beam.width<=3.5);
});

test('exposed hangers show at the ends and posts of a beam; hidden connectors show nothing',()=>{
  const p=solved('family'),r=ridge(p),newId=freshSupportId(p);
  const q=applyBuilderCommand(p,{type:'batch',commands:[{type:'keepSupport',level:2,id:r.id,newId},{type:'setSupport',level:2,id:newId,patch:{connector:'hanger'}}]});
  const b=buildBuilderProject(q,catalog,joints),shown=connectorDisplayParts(b.solids,q).parts.filter(x=>x.material==='steel');
  assert.ok(shown.length>=r.columns.length,'one per post at least');
  assert.equal(connectorDisplayParts(b.solids,p).parts.filter(x=>x.material==='steel').length,0);
  assert.throws(()=>applyBuilderCommand(q,{type:'setSupport',level:2,id:newId,patch:{connector:'welded'}}),/hidden or a hanger/);
});

test('a beam the owner kept stays seated on the outside walls when the house grows or shrinks',async()=>{
  const {applySliderPatch}=await import('./builder-sliders.mjs');
  const p=solved('family'),r=ridge(p),newId=freshSupportId(p);
  const q=applyBuilderCommand(p,{type:'keepSupport',level:2,id:r.id,newId});
  for(const patch of [{length:p.shell.length+24},{length:p.shell.length-24},{length:p.shell.length-60},{width:p.shell.width-24},{width:p.shell.width+36}]){
    const resized=applySliderPatch(q,patch).project,kept=resized.shell.supportLayout.assemblies.find(a=>a.id===newId);
    assert.ok(kept,JSON.stringify(patch)+': the kept beam is still there');
    assert.equal(kept.position,resized.shell.width/2,JSON.stringify(patch)+': it stays under the ridge');
    const o=beamOptions(resized,newId,loadsFor(resized));
    assert.equal(o.ends.start,'outside',JSON.stringify(patch)+': start still rests on the gable wall');assert.equal(o.ends.end,'outside',JSON.stringify(patch)+': end still rests on the gable wall');
    assert.ok(autoBuild(resized,catalog,joints,spans).project.shell.supportLayout.assemblies.some(a=>a.id===newId),JSON.stringify(patch)+': it survives the automatic construction');
  }
});

test('owner beams adapt to edits the way walls do, through the session',async()=>{
  const {createBuilderSession}=await import('./builder-session.mjs');const {applySliderPatch}=await import('./builder-sliders.mjs');const {getFloor}=await import('./builder-model.mjs');
  const p=solved('family'),r=ridge(p),id=freshSupportId(p),zero=beamOptions(p,r.id,loadsFor(p)).options.find(t=>t.posts===0);
  const session=createBuilderSession(p,catalog,joints);
  session.replace(applyBuilderCommand(p,{type:'batch',commands:[{type:'keepSupport',level:2,id:r.id,newId:id},{type:'setSupportPosts',level:2,id,columns:zero.columns,beam:zero.beam}]}));
  const kept=()=>session.getState().project.shell.supportLayout.assemblies.find(a=>a.id===id);
  const before=structuredClone(kept());
  // An unrelated edit leaves the beam exactly as it was.
  const room=getFloor(session.getState().project,1).rooms[0];session.command({type:'setRoom',level:1,id:room.id,patch:{name:'Den'}});
  assert.deepEqual(kept(),before,'nothing changes for an unrelated edit');assert.deepEqual(session.getState().beamNotes,[]);
  // Shrinking: both ends stay on the gable walls, at their new inside faces.
  session.replace(applySliderPatch(session.getState().project,{length:p.shell.length-60}).project);
  const t=4.125,after=kept();
  assert.equal(after.end,p.shell.length-60-t,'the end follows the moved gable wall');assert.equal(after.start,before.start,'the start stays on the porch wall');
  assert.equal(beamOptions(session.getState().project,id,loadsFor(session.getState().project)).ends.end,'outside');
});

test('a beam end on a stud wall follows the wall, and a span too long for the headroom gets posts, said in words',async()=>{
  const {createBuilderSession}=await import('./builder-session.mjs');const {getFloor}=await import('./builder-model.mjs');
  // Floor panels spanning the house's width, so the stairwell header runs across the living room to the kitchen's stud wall.
  const start=starterProject('family');start.shell.floorAxis='width';
  const p=autoBuild(start,catalog,joints,spans,{locks:{floorAxis:true}}).project,header=p.shell.supportLayout.assemblies.find(a=>a.id.startsWith('auto-stair-')),o=beamOptions(p,header.id,loadsFor(p));
  assert.equal(o.ends.end,'framed');const id=freshSupportId(p),zero=o.options.find(x=>x.posts===0);
  const session=createBuilderSession(p,catalog,joints);
  session.replace(applyBuilderCommand(p,{type:'batch',commands:[{type:'keepSupport',level:1,id:header.id,newId:id},{type:'setSupportPosts',level:1,id,columns:zero.columns,beam:zero.beam}]}));
  const kept=()=>session.getState().project.shell.supportLayout.assemblies.find(a=>a.id===id);
  const q=header.axis==='length'?0:1,c=1-q,wall=getFloor(p,1).walls.find(w=>w.source!=='exterior'&&!w.open&&Math.abs(w.a[q]-w.b[q])<1e-6&&Math.abs(w.a[q]-header.end)<4&&Math.min(w.a[c],w.b[c])<=header.position&&Math.max(w.a[c],w.b[c])>=header.position);
  assert.ok(wall,'the stud wall the beam ends on');
  // Two moves, the second further than any snapping distance: the end follows the wall itself.
  for(const d of [36,60]){const delta=[0,0];delta[q]=d;session.command({type:'moveWall',level:1,id:wall.id,delta});}
  const moved=getFloor(session.getState().project,1).walls.find(w=>w.id===wall.id)??getFloor(session.getState().project,1).walls.find(w=>Math.abs(w.a[q]-(wall.a[q]+96))<1e-6);
  assert.ok(Math.abs(kept().end-moved.a[q])<1e-6,'the beam end moved with the wall');
  const notes=session.getState().beamNotes;
  assert.ok(kept().columns.length>0||kept().beam.depth>=zero.beam.depth,'the longer span is carried');
  if(kept().columns.length>0)assert.match(notes.join(' '),/Added .*post/,'added posts are said in words');
});

const familyWith=axis=>{const st=starterProject('family');st.shell.floorAxis=axis;return autoBuild(st,catalog,joints,spans,{locks:{floorAxis:true}}).project;};
const solveAgain=p=>autoBuild(p,catalog,joints,spans,{locks:{floorAxis:true}}).project;
const headers=p=>p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-stair-'));

test('a beam along the side of the stair becomes a wall that carries it, clear of the treads',()=>{
  const p=familyWith('length'),[h]=headers(p),plan=beamWallPlan(p,h.id),g=stairGeometry(p.shell,1,p.architecture.floors[0].stairs[0]);
  assert.equal(plan.acrossStair,false);assert.equal(plan.walls,1);
  const q=solveAgain(applyBuilderCommand(p,plan.command)),wall=q.architecture.floors[0].walls.find(w=>w.source!=='exterior'&&Math.abs(w.a[0]-w.b[0])<1e-6&&Math.abs(w.a[0]-h.position)<4);
  assert.ok(wall,'a wall on the beam line');assert.equal(wall.bearing,'candidate','it carries the stairwell edge');
  assert.equal(wall.finish,undefined,'a new inside wall is painted');
  assert.ok(wall.a[0]+2<=g.footprint.x0+1e-6,'its face stays clear of the stair');
  assert.equal(headers(q).length,0,'no beam is left beside the wall');
});

test('a stairwell beam across the stair stays a beam and says why; one of the owner\'s becomes a wall up to the stair',()=>{
  const p=familyWith('width'),g0=stairGeometry(p.shell,1,p.architecture.floors[0].stairs[0]);
  const h=headers(p).find(a=>a.position>g0.footprint.y0+1&&a.position<g0.footprint.y1-1);
  assert.match(beamWallPlan(p,h.id).reason,/across the stair/);
  // The person's own beam on that line is theirs to turn into a wall: walls up to the stair, a beam only over it.
  const id=freshSupportId(p),kept=applyBuilderCommand(p,{type:'keepSupport',level:1,id:h.id,newId:id}),plan=beamWallPlan(kept,id);
  assert.equal(plan.acrossStair,true);
  const q=solveAgain(applyBuilderCommand(kept,plan.command)),g=stairGeometry(q.shell,1,q.architecture.floors[0].stairs[0]);
  const left=headers(q).find(a=>Math.abs(a.position-h.position)<1e-6);
  assert.ok(left,'a beam still spans the stair');
  assert.ok(left.start>=g.footprint.x0-1e-6-6&&left.end-left.start<=g.footprint.x1-g.footprint.x0+12,'only over the stair: '+left.start+'→'+left.end);
  assert.ok(!left.columns.some(c=>c.at>g.footprint.x0&&c.at<g.footprint.x1),'no post in the stair');
  assert.ok(q.architecture.floors[0].walls.every(w=>w.source==='exterior'||w.open||!g.footprints.some(r=>{const y=w.a[1];return w.a[1]===w.b[1]&&y>r.y0+1&&y<r.y1-1&&Math.max(w.a[0],w.b[0])>r.x0+1&&Math.min(w.a[0],w.b[0])<r.x1-1;})),'no wall crosses the stair');
});

test('a stairwell beam becomes the stair\'s own side wall, not a wall across the rooms it reached over',()=>{
  const p=familyWith('length'),[h]=headers(p),g=stairGeometry(p.shell,1,p.architecture.floors[0].stairs[0]),[cmd]=beamWallPlan(p,h.id).command.commands;
  const ys=[cmd.a[1],cmd.b[1]].sort((m,n)=>m-n);
  assert.ok(ys[0]>=g.footprint.y0-1e-6&&ys[1]<=g.footprint.y1+1e-6,'beside the stair only');
  const rooms=n=>n.architecture.floors[0].rooms.length;assert.equal(rooms(applyBuilderCommand(p,beamWallPlan(p,h.id).command)),rooms(p),'no room is cut off');
});

test('an owner beam turned into a wall gives way to it in one step; porch and ridge beams say why they stay',()=>{
  const p=familyWith('length'),[h]=headers(p),id=freshSupportId(p);
  const kept=applyBuilderCommand(p,{type:'keepSupport',level:1,id:h.id,newId:id}),plan=beamWallPlan(kept,id);
  assert.equal(plan.command.commands[0].type,'removeSupport');
  const q=applyBuilderCommand(kept,plan.command);assert.ok(!q.shell.supportLayout.assemblies.some(a=>a.id===id));
  assert.match(beamWallPlan(p,ridge(p).id).reason,/peak of the roof/);
  const porch=p.shell.supportLayout.assemblies.find(a=>a.id.startsWith('auto-porch-'));if(porch)assert.match(beamWallPlan(p,porch.id).reason,/porch/);
  assert.match(beamWallPlan(solveAgain(applyBuilderCommand(p,beamWallPlan(p,h.id).command)),'auto-stair-x').reason,/Only a beam/);
});

test('a wall along part of the stairwell edge leaves a header only for the rest, resting on the wall',()=>{
  const p=familyWith('length'),[h]=headers(p),x=h.position-2.0625;
  const q=solveAgain(applyBuilderCommand(p,{type:'addWall',level:1,a:[x,160],b:[x,288]})),[rest]=headers(q);
  assert.ok(rest&&Math.abs(rest.end-160)<1e-6,'the header ends at the wall');assert.equal(rest.columns.length,1,'its end on the wall needs no post');
});

test('a beam drawn by the owner stops at the outside walls, gets posts only where it rests on nothing, and is theirs',()=>{
  const p=familyWith('length');
  const across=sizedDrawnBeam(p,1,[150,0],[150,288]);assert.equal(across.posts,0,'wall to wall: it rests on the outside walls');
  const q=applyBuilderCommand(p,across.command),a=q.shell.supportLayout.assemblies.find(x=>x.id===across.id);
  assert.match(a.id,/^support-\d+$/);assert.equal(a.supportedFloor,2);assert.equal(a.axis,'width');
  assert.ok(a.start>0&&a.end<288,'it stops at the inside faces');
  // A short stroke across the panels in mid-room runs wall to wall, so it holds the floor up at once.
  const mid=sizedDrawnBeam(p,1,[150,100],[150,180]);assert.equal(mid.drawn.reached,true);
  const m=applyBuilderCommand(p,mid.command).shell.supportLayout.assemblies.find(x=>x.id===mid.id);assert.ok(m.start<5&&m.end>280,'wall to wall');
  // A line that runs into the stairwell stops a foot short of it, gets a post there, and says why it holds nothing.
  const free=sizedDrawnBeam(p,1,[100,150],[200,150]),st=stairGeometry(p.shell,1,p.architecture.floors[0].stairs[0]).opening;
  assert.equal(free.drawn.stairStop,true);assert.ok(free.drawn.assembly.end<=st.x0-12+1e-6,'clear of the stairwell edge');assert.ok(free.posts>=1,'a post where it ends in mid-room');
  assert.match(drawnBeamWords(p,free.drawn).text,/stairwell/);
  assert.match(drawnBeam(p,1,[240,120],[250,120]).reason,/Drag along/);
  assert.match(drawnBeam(p,1,[230,140],[250,140]).reason,/stairwell/);
  // Crossing the app's own beam replaces it; crossing one of the owner's is refused in words.
  const swap=sizedDrawnBeam(p,1,[100,272],[400,272]);assert.ok(swap.replaced.length>=1);
  assert.match(sizedDrawnBeam(q,1,[100,272],[400,272]).reason,/can’t cross or overlap/);
  // The solver keeps it and plans around it.
  const solved=solveAgain(q);assert.ok(solved.shell.supportLayout.assemblies.some(x=>x.id===across.id));
});

test('a wall the owner says holds up the floor counts at once, and planning always keeps it as a support line',async()=>{
  const {applySliderPatch}=await import('./builder-sliders.mjs');
  let p=starterProject('blank');p=applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});p=applySliderPatch(p,{length:480,width:300}).project;
  const base=autoBuild(p,catalog,joints,spans).project;
  // Left to the app, a wall at 260 is passed over for two beams; marked, it is the support and the beams fit around it.
  const plain=autoBuild(applyBuilderCommand(base,{type:'addWall',level:1,a:[260,0],b:[260,300]}),catalog,joints,spans).project;
  assert.equal(plain.architecture.floors[0].walls.find(w=>w.a[0]===260&&w.b[0]===260).bearing,'nonbearing');
  const marked=applyBuilderCommand(base,{type:'addWall',level:1,a:[260,0],b:[260,300],support:true}),w=marked.architecture.floors[0].walls.find(w=>w.support);
  assert.equal(w.construction,'framed','a painted wall carries load as studs');assert.equal(w.bearing,'candidate');
  assert.equal(supportCarries(marked,buildBuilderProject(marked,catalog,joints),{wall:w,level:1}).carries,true,'it carries the floor before any planning');
  const planned=autoBuild(marked,catalog,joints,spans).project,pw=planned.architecture.floors[0].walls.find(x=>x.support);
  assert.equal(pw.bearing,'candidate');assert.equal(supportCarries(planned,buildBuilderProject(planned,catalog,joints),{wall:pw,level:1}).carries,true,'and after planning');
  // Back to the app's choice.
  const back=applyBuilderCommand(marked,{type:'setWall',level:1,id:w.id,patch:{support:null}}).architecture.floors[0].walls.find(x=>x.id===w.id);
  assert.equal(back.support,undefined);assert.equal(back.construction,'framed');
  assert.throws(()=>applyBuilderCommand(base,{type:'setWall',level:1,id:base.architecture.floors[0].walls.find(x=>x.source==='exterior').id,patch:{support:true}}),/Outside walls/);
});

test('a beam that stops short or runs with the panels says it carries nothing, and why',()=>{
  // A beam shortened by hand no longer reaches across.
  const p=familyWith('length'),id=freshSupportId(p);
  const q=applyBuilderCommand(p,{type:'addSupport',level:1,assembly:{id,supportedFloor:2,axis:'width',position:150,start:40,end:150,kind:'beam_columns',beam:{material:'glulam',width:5.125,depth:12},
    columns:[{id:id+'-1',at:43,material:'glulam',width:6,depth:6},{id:id+'-2',at:147,material:'glulam',width:6,depth:6}]}}),a=q.shell.supportLayout.assemblies.find(x=>x.id===id);
  const c=supportCarries(q,buildBuilderProject(q,catalog,joints),{assembly:a});
  assert.equal(c.carries,false);assert.match(c.why,/doesn’t reach across/);assert.ok(c.reach[0]<5&&c.reach[1]>280,'it can reach wall to wall');
  const along=sizedDrawnBeam(p,1,[100,272],[200,272]),r=applyBuilderCommand(p,along.command);
  assert.match(supportCarries(r,buildBuilderProject(r,catalog,joints),{assembly:r.shell.supportLayout.assemblies.find(x=>x.id===along.id)}).why,/same way/);
  assert.equal(drawnBeamWords(p,along.drawn).turns,true);assert.match(drawnBeamWords(p,along.drawn,{waiting:true}).text,/^Plan supports turns the floor panels/);
});

test('planning turns the floor panels to rest on a beam the owner drew along them',()=>{
  const st=autoBuild(starterProject('family'),catalog,joints,spans).project;assert.equal(st.shell.floorAxis,'length');
  const along=sizedDrawnBeam(st,1,[100,272],[200,272]),r=applyBuilderCommand(st,along.command),solved=autoBuild(r,catalog,joints,spans);
  assert.equal(solved.buildable,true);assert.equal(solved.project.shell.floorAxis,'width','the panels turned');
  const own=solved.project.shell.supportLayout.assemblies.find(x=>x.id===along.id);assert.ok(own,'the owner’s beam is kept');
  assert.equal(supportCarries(solved.project,solved.built,{assembly:own}).carries,true,'and the floor rests on it');
});

test('the stairwell beam is placed around the owner’s beams instead of failing',()=>{
  const st=autoBuild(starterProject('family'),catalog,joints,spans).project;
  for(const stroke of [[[100,150],[200,150]],[[100,250],[200,250]]]){const d=sizedDrawnBeam(st,1,...stroke);assert.deepEqual(d.replaced,[],'nothing of the app’s is removed');
    const solved=autoBuild(applyBuilderCommand(st,d.command),catalog,joints,spans);assert.equal(solved.buildable,true,JSON.stringify(stroke));
    assert.ok(solved.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-stair-')),'the stairwell edge still has its beam');}
});

test('posts move off a stair to its nearer side',()=>{
  const p=familyWith('length'),st=stairGeometry(p.shell,1,p.architecture.floors[0].stairs[0]).footprint,x=(st.x0+st.x1)/2;
  const a={id:'support-9',supportedFloor:2,axis:'width',position:x,start:4,end:284,kind:'beam_columns',beam:{material:'glulam',width:5.125,depth:12},columns:[]};
  const [moved,kept]=postsClearOfStairs(p,a,[st.y0+10,20]);
  assert.ok(moved<=st.y0-3||moved>=st.y1+3,'clear of the treads: '+moved);assert.equal(kept,20);
});
