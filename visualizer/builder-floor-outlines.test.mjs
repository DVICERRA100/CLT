import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {starters,starterProject} from './builder-starters.mjs';
import {applyBuilderCommand,getFloor,serializeBuilderProject,parseBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {resizeHouse,fitShape} from './builder-resize.mjs';
import {effectiveEnclosure,shellAtLevel,footprintPreset,pushFootprintWall,validateFloorOutlines,pushFloorOutlineWall,matchGroundOutline,enclosureEdges} from './footprint.mjs';
import {setExposedUse,openTops} from './floor-outlines.mjs';
import {changeShell} from './builder-resize.mjs';
import {takeoffFromBuilt} from './builder-pricing.mjs';
import {lookGeometry} from './builder-look-parts.mjs';
import {validate,cloneState,saveState,loadState} from './model.mjs';
import {createSupportContext} from './support-context.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const rect=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
const ids=n=>Array.from({length:n},(_,i)=>'exterior-wall-'+(i+1));
const xs=poly=>[Math.min(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[0]))];
// A blank two-floor house with a drawn ground outline and per-floor outlines [[level, vertices], ...].
function house(ground,uppers,{length=360,width=216,n=2}={}){
  const p=starterProject('blank'),sh={...structuredClone(p.shell),length,width,storyHeights:Array(n).fill(108),footprint:{version:1,vertices:ground,wallIds:ids(ground.length)}};
  if(uppers.length)sh.floorOutlines=uppers.map(([level,v,extra])=>({level,vertices:v,wallIds:ids(v.length),...extra}));
  return applyBuilderCommand(p,{type:'setShell',shell:sh});
}
const twoFloors=()=>{const p=starterProject('blank');return applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),storyHeights:[108,108]}});};
const withSetback=(p,spec)=>applyBuilderCommand(p,{type:'setShell',shell:{...structuredClone(p.shell),recess:{front:{depth:96,segment:null,balconyFloor:2,accessRequired:true,startFloor:2,...spec},back:null}}});
const pieces=(m,app,story)=>m.pieces.filter(x=>x.application===app&&(story===undefined||x.storyIndex===story));
const span=(list,q)=>[Math.min(...list.flatMap(x=>x.polygon.map(p=>p[q]))),Math.max(...list.flatMap(x=>x.polygon.map(p=>p[q])))];

test('each floor reads its own outline through shellAtLevel; a house without per-floor outlines is its own shell',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]);
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,1))),[0,360]);assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(q.shell,2))),[0,264]);
  assert.deepEqual(xs(getFloor(q,2).rooms[0].polygon),[0,264],'floor 2 rooms follow its outline');
  assert.equal(getFloor(q,2).walls.filter(w=>w.source==='exterior').length,4);
  for(const s of starters){const p=starterProject(s.id);for(let l=1;l<=p.shell.storyHeights.length;l++)assert.equal(shellAtLevel(p.shell,l),p.shell,s.id);}
});

test('per-floor outlines are validated: drawn ground, one per upper floor in order, standing on the floor below, inside the overall size',()=>{
  const base=house(rect(0,0,360,216),[]).shell,with_=list=>({...structuredClone(base),floorOutlines:list.map(([level,v])=>({level,vertices:v,wallIds:ids(v.length)}))});
  assert.doesNotThrow(()=>validate(with_([[2,rect(0,0,264,216)]])));
  assert.throws(()=>validate({...with_([[2,rect(0,0,264,216)]]),footprint:null}),/drawn outline first/);
  assert.throws(()=>validate({...structuredClone(base),floorOutlines:[]}),/leave them out/);
  assert.throws(()=>validate(with_([[3,rect(0,0,264,216)]])),/one per upper floor/);
  assert.throws(()=>validate(with_([[2,rect(0,0,400,216)]])),/bounds/,'the overall size is the box around every floor');
  const tiny=with_([[2,[[0,0],[300,0],[300,216],[0,216]]]]);tiny.footprint.vertices=rect(0,0,200,216);
  assert.throws(()=>validate(tiny),/bounds/);
  const apart={...structuredClone(base),length:600,footprint:{version:1,vertices:rect(0,0,300,216),wallIds:ids(4)},floorOutlines:[{level:2,vertices:rect(300,0,600,216),wallIds:ids(4)}]};
  assert.throws(()=>validate(apart),/stand at least partly on floor 1/);
  assert.throws(()=>validate({...with_([[2,rect(0,0,264,216)]]),floorOutlines:[{level:2,vertices:rect(0,0,264,216),wallIds:['a','a','b','c']}]}),/unique stable ID/);
});

test('per-floor outlines survive save, load, clone and the builder file; houses without them gain no field',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]);
  assert.deepEqual(loadState(saveState(q.shell)).floorOutlines,q.shell.floorOutlines);
  assert.deepEqual(parseBuilderProject(serializeBuilderProject(q)).shell.floorOutlines,q.shell.floorOutlines);
  const plain=starterProject('family').shell;assert.equal(Object.hasOwn(cloneState(plain),'floorOutlines'),false);
  assert.equal(Object.hasOwn(JSON.parse(saveState(plain)).state,'floorOutlines'),false);
});

test('a smaller upper floor: its walls, rooms and the main roof follow it; the slab is floor only where both floors are',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),m=buildBuilderProject(q,catalog,joints).model,t=4.125;
  assert.ok(span(pieces(m,'wall',1),0)[1]<=264+1e-6,'floor 2 walls stop at its own end');assert.ok(span(pieces(m,'wall',0),0)[1]>=360-1e-6,'floor 1 walls run the whole house');
  assert.ok(Math.abs(span(pieces(m,'floor'),0)[1]-(264-t))<1e-6,'the floor of floor 2 ends inside its end wall');
  assert.ok(span(pieces(m,'roof'),0)[1]<=264+q.shell.rakeOverhang+12,'the main roof covers the top floor');
  const c=createSupportContext(q.shell);assert.ok(c.occupiedDomains.filter(d=>d.storyIndex===1).every(d=>d.x1<=264),'floor 2 support domains are its own');
});

test('a bigger upper floor overhangs: it builds its walls past the floor below, and planning never crashes',()=>{
  const q=house(rect(0,0,300,216),[[2,rect(0,0,360,216)]]),m=buildBuilderProject(q,catalog,joints).model;
  assert.ok(span(pieces(m,'wall',1),0)[1]>=360-1e-6&&span(pieces(m,'wall',0),0)[1]<=300+1e-6);
  assert.ok(span(pieces(m,'floor'),0)[1]>=360-4.125-1e-6,'the slab reaches under the overhanging floor');
  assert.doesNotThrow(()=>autoBuild(q,catalog,joints,spans));
});

test('per-floor outlines follow resizes and outline edits; an outline tile keeps a floor stepped back at an end and resets any other floor shape',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),r=resizeHouse(q,{length:400});
  assert.equal(r.shell.length,400);assert.ok(xs(r.shell.floorOutlines[0].vertices)[1]>264&&xs(r.shell.floorOutlines[0].vertices)[1]<400,'floor 2 grows with the house');
  assert.equal(footprintPreset(q.shell,'l').floorOutlines,undefined);
  const pushed=pushFootprintWall(q.shell,'exterior-wall-4',-24);
  assert.deepEqual(xs(pushed.floorOutlines[0].vertices),[24,288],'floors keep their place when the ground floor grows to the front');assert.equal(pushed.length,384);
  // Floor 2 stepped back at the back end is a balcony open to the sky (porch-outlines.mjs): the L keeps it, like a
  // balcony under the roof. Any other floor shape (here an overhang) goes with the new outline.
  const l=fitShape(q,'l').project.shell;assert.ok(l.footprint.vertices.length>4);assert.deepEqual(l.floorOutlines.map(f=>f.level),[2]);
  assert.equal(fitShape(house(rect(0,0,300,216),[[2,rect(0,0,360,216)]]),'l').project.shell.floorOutlines,undefined);
});

test('an upper floor drawn the same as the ground floor builds exactly as a house without per-floor outlines',()=>{
  for(const id of ['family','carriage']){
    const p=fitShape(starterProject(id),'l').project,same=structuredClone(p.shell);
    same.floorOutlines=same.storyHeights.slice(1).map((_,i)=>({level:i+2,vertices:structuredClone(same.footprint.vertices),wallIds:[...same.footprint.wallIds]}));
    const q=applyBuilderCommand(p,{type:'setShell',shell:same});assert.doesNotThrow(()=>validateFloorOutlines(same,{wallInsetIn:4.125}));
    const a=buildBuilderProject(p,catalog,joints).model,b=buildBuilderProject(q,catalog,joints).model;
    assert.equal(JSON.stringify(b.pieces),JSON.stringify(a.pieces),id);assert.equal(JSON.stringify(b.totals),JSON.stringify(a.totals),id);
  }
});

test('the open top of a smaller floor below is a balcony deck with a railing along its open edges, and a beam carries the wall above',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),m=buildBuilderProject(q,catalog,joints).model,t=4.125;
  const decks=pieces(m,'balcony',0);assert.ok(decks.length>0&&decks.every(x=>x.exposedUse==='balcony'));
  assert.ok(Math.abs(span(decks,0)[0]-(264-t))<1e-6&&Math.abs(span(decks,0)[1]-(360-t))<1e-6,'from under floor 2\'s end wall to the end wall below');
  const g=m.guardOutlines.map(x=>x.points.map(p=>p.slice(0,2)));assert.equal(g.length,3,'railing along the end and both sides');
  assert.ok(g.some(l=>l.every(p=>p[0]===360)),'along the end wall below');assert.ok(g.filter(l=>l.every(p=>p[1]===0||p[1]===216)).every(l=>Math.min(...l.map(p=>p[0]))===264),'the side railings start at floor 2\'s wall');
  const r=autoBuild(q,catalog,joints,spans),beam=r.project.shell.supportLayout.assemblies.find(a=>a.id.startsWith('auto-setback-f2'));
  assert.equal(r.buildable,true);assert.ok(beam&&Math.abs(beam.position-(264-t/2))<1e-6&&beam.supportedFloor===2,'a beam under floor 2\'s end wall');
});

test('the owner can make an open top a low roof instead: same panels, no railing',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216),{lowRoofs:['exterior-wall-2']}]]),m=buildBuilderProject(q,catalog,joints).model;
  const tops=pieces(m,'balcony',0);assert.ok(tops.length&&tops.every(x=>x.exposedUse==='roof'&&x.regionId.startsWith('low-roof')));
  assert.equal(m.guardOutlines.length,0,'a roof has no railing');
  const plain=buildBuilderProject(house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),catalog,joints).model;
  assert.equal(tops.reduce((n,x)=>n+x.area,0),pieces(plain,'balcony',0).reduce((n,x)=>n+x.area,0));
  assert.throws(()=>validate({...q.shell,floorOutlines:[{...q.shell.floorOutlines[0],lowRoofs:[]}]}),/low roofs/);
});

test('an overhang gets a beam under each of its open edges, a post at each outer corner and one under the ridge post, and builds',()=>{
  const q=house(rect(0,0,300,216),[[2,rect(0,0,360,216)]]),r=autoBuild(q,catalog,joints,spans),list=r.project.shell.supportLayout.assemblies;
  assert.equal(r.buildable,true);
  const edge=list.filter(a=>a.id.startsWith('auto-setback-overhang-f2'));assert.equal(edge.length,3,'both sides and the end');
  const posts=edge.flatMap(a=>a.columns.map(c=>a.axis==='length'?[c.at,a.position]:[a.position,c.at]));
  assert.deepEqual(posts.map(p=>p.map(Math.round)).sort(),[[357,213],[357,3],[357,108]].sort(),'a post at each outer corner, and under the ridge post on the gable wall above');
  assert.ok(edge.every(a=>a.supportedFloor===2));assert.ok(!list.some(a=>a.id.endsWith('-below')),'nothing stacked into thin air');
  const m=r.built.model;assert.ok(pieces(m,'floor',0).some(x=>span([x],0)[1]>=360-1e-6),'the slab reaches the overhang\'s outer face');
});

const noAuto=sh=>{const s=structuredClone(sh);s.supportLayout.assemblies=s.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-'));return s;};
test('dragging an upper floor\'s outside wall shapes that floor alone; matching floor 1 puts the box house back exactly',()=>{
  const p=autoBuild(starterProject('family'),catalog,joints,spans).project,back=enclosureEdges(shellAtLevel(p.shell,2)).find(e=>e.axis==='width'&&e.position===p.shell.length);
  const sh=pushFloorOutlineWall(noAuto(p.shell),2,back.id,96);
  assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(sh,2))),[72,336],'floor 2 stops 8 ft short');assert.deepEqual(xs(effectiveEnclosure(shellAtLevel(sh,1))),[72,432],'floor 1 is unchanged');
  assert.equal(sh.length,432);assert.ok(sh.footprint,'the box gets a drawn outline');
  const q=changeShell(p,sh).project;assert.equal(getFloor(q,2).rooms.every(r=>xs(r.polygon)[1]<=336),true,'floor 2 rooms fit its outline');
  assert.deepEqual(getFloor(q,1).rooms.map(r=>r.polygon),getFloor(p,1).rooms.map(r=>r.polygon),'floor 1 rooms stay put');
  assert.throws(()=>pushFloorOutlineWall(noAuto(p.shell),2,'recess-front-facade-1',12),/Porch step/);
  // Dragging it back drops the outline again, and the box plan returns.
  const again=pushFloorOutlineWall(sh,2,back.id,-96);assert.equal(again.floorOutlines,undefined);assert.equal(again.footprint,null);
  const matched=matchGroundOutline(sh,2);assert.equal(matched.floorOutlines,undefined);assert.equal(matched.footprint,null);
  assert.equal(JSON.stringify(matched),JSON.stringify(noAuto(p.shell)),'the same shell as before the drag');
});

test('dragging an upper floor out past the house makes the house bigger overall and the floor below stays where it was',()=>{
  const p=autoBuild(starterProject('family'),catalog,joints,spans).project,side=enclosureEdges(shellAtLevel(p.shell,2)).find(e=>e.id==='exterior-wall-1');
  const sh=pushFloorOutlineWall(noAuto(p.shell),2,side.id,-48);assert.equal(sh.width,288+48);
  assert.deepEqual(effectiveEnclosure(shellAtLevel(sh,1)).map(p=>p[1]).sort((a,b)=>a-b).at(0),48,'floor 1 moves to keep the new overall box at zero');
  const q=changeShell(p,sh).project;assert.equal(Math.min(...getFloor(q,1).rooms.flatMap(r=>r.polygon.map(p=>p[1]))),48,'floor 1 rooms move with it');
  const r=autoBuild(q,catalog,joints,spans);assert.equal(r.buildable,true);assert.ok(r.project.shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-setback-overhang-f2')));
});

test('an open top is a balcony until the owner picks Roof, and back',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),[top]=openTops(q.shell,{wallThickness:4.125});
  assert.equal(top.use,'balcony');assert.equal(top.level,1);assert.ok(top.areaIn2>0);
  const roof=setExposedUse(q.shell,top.id,'roof',{wallThickness:4.125});assert.deepEqual(roof.floorOutlines[0].lowRoofs,['exterior-wall-2','exterior-wall-3','exterior-wall-1'].sort());
  assert.equal(openTops(roof,{wallThickness:4.125})[0].use,'roof');assert.doesNotThrow(()=>validate(roof));
  const back=setExposedUse(roof,top.id,'balcony',{wallThickness:4.125});assert.equal(back.floorOutlines[0].lowRoofs,undefined);
  assert.equal(setExposedUse(q.shell,top.id,'balcony',{wallThickness:4.125}),q.shell,'no change, same shell');
});

test('a low roof is priced as the Sterling CLT panels it is, the same as the balcony deck it replaces',()=>{
  const deck=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),roof=house(rect(0,0,360,216),[[2,rect(0,0,264,216),{lowRoofs:['exterior-wall-1','exterior-wall-2','exterior-wall-3']}]]);
  const clt=p=>{const b=buildBuilderProject(p,catalog,joints);return takeoffFromBuilt(p,b).lines.find(l=>l.item==='clt_panel');};
  const a=clt(deck),b=clt(roof);assert.ok(a&&b);assert.equal(b.qty,a.qty);assert.equal(b.detail,a.detail);
});

test('the Look step rails open tops and balconies over rooms along their open edges, not the porch cut-out',()=>{
    const q=house(rect(0,0,360,216),[[2,rect(0,0,264,216)]]),open=lookGeometry(q,buildBuilderProject(q,catalog,joints)).rails;
  assert.equal(open.length,3,'end and both sides of the open top');assert.ok(open.every(r=>r.level===2&&r.height===42&&r.z0>100));
  assert.ok(open.some(r=>r.vAxis===1&&Math.abs(r.u-(360-3))<1e-6),'3 in from the outer face of the end wall below, on the deck side');
  const roof=house(rect(0,0,360,216),[[2,rect(0,0,264,216),{lowRoofs:['exterior-wall-1','exterior-wall-2','exterior-wall-3']}]]);
  assert.equal(lookGeometry(roof,buildBuilderProject(roof,catalog,joints)).rails.length,0,'a low roof has no railing');
  const b=withSetback(twoFloors(),{}),r=lookGeometry(b,buildBuilderProject(b,catalog,joints)).rails;
  assert.equal(r.length,1);assert.ok(Math.abs(r[0].u-3)<1e-6&&r[0].level===2,'the balcony over rooms is railed along the front wall below');
});

test('an L-shaped top floor over a box gets its own hip wing roof, framed from the top floor\'s roof lines',()=>{
  const L=[[0,0],[432,0],[432,168],[264,168],[264,288],[0,288]],q=house(rect(0,0,432,288),[[2,L]],{length:432,width:288});
  const hip=applyBuilderCommand(q,{type:'setShell',shell:{...structuredClone(q.shell),roof:'hip',pitch:6}});
  const c=createSupportContext(hip.shell);assert.ok(c.compoundRoof,'the top floor is an L, so its roof has a wing');
  assert.ok(c.roofDomains.every(d=>d.polygon.every(p=>!(p[0]>264+30&&p[1]>168+30))),'no roof over the open top beyond the L');
  const h=buildBuilderProject(hip,catalog,joints).quantities.timber.hipFraming;
  assert.ok(h.compound&&h.valleyCount===1);assert.ok(h.items.find(x=>x.role==='valley').planEnds.some(p=>Math.hypot(p[0]-264,p[1]-168)<1e-6),'the valley starts at the top floor\'s inside corner');
  assert.equal(autoBuild(hip,catalog,joints,spans).buildable,true);
});

test('a hip L with a balcony over rooms on floor 2 builds with its wing roof framed',()=>{
  const p=fitShape(autoBuild(starterProject('family'),catalog,joints,spans).project,'l').project,sh=structuredClone(p.shell);
  sh.roof='hip';sh.recess.front={...sh.recess.front,startFloor:2,balconyFloor:2};
  const q=changeShell(p,sh).project,b=buildBuilderProject(q,catalog,joints);
  assert.ok(b.quantities.timber.hipFraming.compound,'the wing roof is framed');assert.ok(b.model.pieces.some(x=>x.application==='balcony'));
  assert.equal(autoBuild(q,catalog,joints,spans).buildable,true);
});

const overhangBeams=r=>r.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-setback-overhang-'));
test('overhang beams are sized for the floor and the wall they carry, with posts along the way only where no beam within the headroom can span',async()=>{
  const {sizeSupports,loadsFor,areaLoads,maxDepthFor}=await import('./builder-sizing.mjs'),{overhangSpanLimitIn}=await import('./overhang-loads.mjs');
  // A 4 ft overhang along the whole 40 ft side of a house.
  const q=house(rect(0,0,480,240),[[2,rect(0,0,480,288)]],{length:480,width:288}),r=autoBuild(q,catalog,joints,spans);assert.equal(r.buildable,true);
  const {report}=sizeSupports(r.project,loadsFor(r.project)),long=overhangBeams(r).find(a=>a.axis==='length'),x=report.find(x=>x.id===long.id);
  assert.ok(x.overhang&&x.ok,'sized and within its limits');assert.ok(x.wallPlf>0&&x.carriedPlf>0,'it carries the wall above and the roof on that wall');
  assert.ok(x.totalPlf>areaLoads(r.project.shell,2,loadsFor(r.project)).totalPsf*x.tributaryIn/12+x.wallPlf,'more than the floor strip alone');
  const limit=overhangSpanLimitIn({totalPlf:x.totalPlf,livePlf:x.livePlf,kind:'floor',maxDepthIn:maxDepthFor(r.project,long,1)});
  assert.ok(limit<long.end-long.start,'no beam within the headroom spans the whole 40 ft side');
  assert.ok(long.columns.some(c=>/-span-\d+$/.test(c.id)),'so posts stand along the way');assert.ok(x.spanIn<=limit,'and every span is within reach');
  assert.equal(x.widthIn,5.125,'the beam stays in the band under the wall: deeper, not wider');assert.ok(x.posts.every(p=>Math.min(p.widthIn,p.depthIn)===5.125));
  // The short ends need none, and the receipt says so in words.
  assert.ok(overhangBeams(r).filter(a=>a!==long).every(a=>!a.columns.some(c=>/-span-/.test(c.id))));
  const d=r.decisions.find(d=>d.title.startsWith('Overhang beams and posts'));assert.ok(d&&/Floor 2 overhang · 3 beams/.test(d.value)&&/along the way/.test(d.note),'a plain receipt');
});

test('posts along an overhang keep clear of a door in the wall beside it',()=>{
  const q=house(rect(0,0,480,240),[[2,rect(0,0,480,288)]],{length:480,width:288}),plain=autoBuild(q,catalog,joints,spans);
  const at=overhangBeams(plain).find(a=>a.axis==='length').columns.find(c=>/-span-/.test(c.id)).at;
  const door=applyBuilderCommand(q,{type:'addOpening',level:1,kind:'door',point:[at,240]}),r=autoBuild(door,catalog,joints,spans),o=getFloor(r.project,1).openings.find(o=>o.kind==='door'&&Math.abs(o.center[1]-240)<1);
  assert.ok(o,'the door is in the wall under the overhang');assert.equal(r.buildable,true);
  const posts=overhangBeams(r).find(a=>a.axis==='length').columns.filter(c=>/-span-/.test(c.id));
  assert.ok(posts.length&&posts.every(c=>Math.abs(c.at-o.center[0])>=o.width/2+18-1e-6),'a walkway is left in front of the door');
  assert.ok(!overhangBeams(r).some(a=>a.columns.some(c=>/-mid-/.test(c.id))),'the posts placed along the way are enough on their own');
});

test('a floor that reaches past the two floors below carries its overhang posts down to the ground',()=>{
  for(const [name,q] of [['floor 3 past floors 1 and 2',house(rect(0,0,300,216),[[2,rect(0,0,300,216)],[3,rect(0,0,360,216)]],{n:3})],
    ['floor 2 and floor 3 each reaching further',house(rect(0,0,300,216),[[2,rect(0,0,330,216)],[3,rect(0,0,360,216)]],{n:3})]]){
    const r=autoBuild(q,catalog,joints,spans),list=overhangBeams(r);assert.equal(r.buildable,true,name);
    const top=list.filter(a=>a.supportedFloor===3&&a.columns.length),ties=list.filter(a=>/-down-1$/.test(a.id));
    assert.ok(top.length&&ties.length===top.length,name+': each floor 3 overhang beam with posts has a tie on the ground floor under it');
    for(const a of top){const tie=ties.find(b=>b.id===a.id+'-down-1');assert.ok(tie&&tie.supportedFloor===2&&tie.position===a.position,name);
      assert.deepEqual(tie.columns.map(c=>c.at),a.columns.map(c=>c.at),name+': its posts stand on posts of their own');}
    const m=r.built.model,cols=m.supports.members.filter(b=>b.kind==='column'&&b.assemblyId.includes('-down-1'));
    assert.ok(cols.length&&cols.every(b=>Math.abs(b.bounds.z0)<1e-6),name+': the lowest posts stand on the ground');
  }
});

const lowRoofHouse=(extra={})=>house(rect(0,0,360,216),[[2,rect(0,0,264,216),extra]]);
test('a low roof can slope: a gentle shed falling away from the wall above, its side walls rising to meet it',async()=>{
  const {setLowRoofPitch,LOW_ROOF_PITCH}=await import('./floor-outlines.mjs');
  const q=lowRoofHouse(),[top]=openTops(q.shell,{wallThickness:4.125});assert.equal(top.slopeable,true);assert.equal(top.pitch,null);
  const sloped=setExposedUse(q.shell,top.id,'sloped',{wallThickness:4.125});
  assert.deepEqual(sloped.floorOutlines[0].lowRoofPitch,{'exterior-wall-1':3,'exterior-wall-2':3,'exterior-wall-3':3},'a gentle 3 in 12 by default');
  assert.doesNotThrow(()=>validate(sloped));assert.equal(openTops(sloped,{wallThickness:4.125})[0].pitch,LOW_ROOF_PITCH.default);
  const p=applyBuilderCommand(q,{type:'setShell',shell:sloped}),m=buildBuilderProject(p,catalog,joints).model,t=4.125;
  const z=m.stories[0].floorTopZ,low=pieces(m,'balcony',0).filter(x=>x.exposedUse==='roof'&&x.lowRoofPitch===3);assert.ok(low.length,'sloped CLT panels');
  const at=x=>Math.max(...low.flatMap(q=>q.polygon.filter(p=>Math.abs(p[0]-x)<1e-6).map(p=>p[2])));
  assert.ok(Math.abs(at(360-t)-z)<1e-6,'level with the slab at the floor below\'s end wall');assert.ok(Math.abs(at(264)-(z+3/12*(360-t-264)))<1e-6,'higher by 3 in 12 at floor 2\'s wall');
  assert.ok(low.every(x=>x.lengthAxis[2]>0&&Math.abs(x.lengthAxis[0])>.9),'the panels run down the slope');assert.equal(m.guardOutlines.length,0,'a roof has no railing');
  // The floor below's side walls rise with it; nothing else of floor 1 is taller than its slab.
  assert.ok(pieces(m,'wall',0).every(x=>x.polygon.every(p=>p[2]<=z+1e-6)),'the walls below keep their height');
  const side=pieces(m,'gable',0);
  assert.ok(side.length&&side.every(x=>x.polygon.every(p=>p[1]===0||p[1]===216)),'a CLT infill on top of the two side walls only');
  assert.ok(side.every(x=>x.regionId.includes('low-roof-infill')&&Math.min(...x.polygon.map(p=>p[2]))>=z-1e-6));
  assert.ok(Math.abs(Math.max(...side.flatMap(x=>x.polygon.map(p=>p[2])))-at(264))<1e-6,'they reach the roof at floor 2\'s wall');
  // Panels stay honest: Sterling CLT, priced as panels; it still builds.
  assert.ok(low.every(x=>x.layup===p.shell.floorPly));const r=autoBuild(p,catalog,joints,spans);assert.equal(r.buildable,true);
  // Steeper, flat again, and back to a balcony.
  const steeper=setLowRoofPitch(sloped,top.id,4.5,{wallThickness:4.125});assert.equal(openTops(steeper,{wallThickness:4.125})[0].pitch,4.5);
  assert.equal(setLowRoofPitch(sloped,top.id,12,{wallThickness:4.125}).floorOutlines[0].lowRoofPitch['exterior-wall-1'],6,'kept gentle: 6 in 12 at most');
  const flat=setExposedUse(steeper,top.id,'roof',{wallThickness:4.125});assert.equal(flat.floorOutlines[0].lowRoofPitch,undefined);assert.equal(openTops(flat,{wallThickness:4.125})[0].use,'roof');
  assert.equal(setExposedUse(flat,top.id,'sloped',{wallThickness:4.125}).floorOutlines[0].lowRoofPitch['exterior-wall-1'],3);
  assert.equal(setExposedUse(steeper,top.id,'balcony',{wallThickness:4.125}).floorOutlines[0].lowRoofs,undefined);
  assert.throws(()=>validate({...sloped,floorOutlines:[{...sloped.floorOutlines[0],lowRoofPitch:{'exterior-wall-1':9}}]}),/1 to 6 in 12/);
});

test('an open top that turns a corner stays flat; a sloped roof needs it along one wall of the floor above',()=>{
  const q=house(rect(0,0,360,216),[[2,rect(0,0,264,168)]]),[top]=openTops(q.shell,{wallThickness:4.125});
  assert.equal(top.slopeable,false);assert.throws(()=>setExposedUse(q.shell,top.id,'sloped',{wallThickness:4.125}),/one wall of the floor above/);
  // A steepness saved on such an area builds flat rather than failing.
  const roof=setExposedUse(q.shell,top.id,'roof',{wallThickness:4.125});roof.floorOutlines[0].lowRoofPitch=Object.fromEntries(roof.floorOutlines[0].lowRoofs.map(id=>[id,3]));
  const m=buildBuilderProject(applyBuilderCommand(q,{type:'setShell',shell:roof}),catalog,joints).model;
  assert.ok(pieces(m,'balcony',0).every(x=>x.polygon.every(p=>Math.abs(p[2]-m.stories[0].floorTopZ)<1e-6)));
});

test('low roofs wear the Look step\'s roofing and edge trim, not the plain roof colour',async()=>{
  const {lookDisplayParts}=await import('./builder-look-parts.mjs');
  const q=lowRoofHouse(),[top]=openTops(q.shell,{wallThickness:4.125});
  for(const use of ['roof','sloped']){
    const p=applyBuilderCommand(q,{type:'setShell',shell:setExposedUse(q.shell,top.id,use,{wallThickness:4.125})}),b=buildBuilderProject(p,catalog,joints),g=lookGeometry(p,b);
    const roofing=g.roofing.filter(r=>r.lowRoof),fascia=g.fascia.filter(f=>f.lowRoof);
    assert.equal(roofing.length,1,use+': roofing over the low roof');
    const xs=roofing[0].top.map(v=>v[0]),ys=roofing[0].top.map(v=>v[1]);
    assert.deepEqual([Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)],[use==='sloped'?264:259.875,360,0,216],use+': carried over the walls below to their outer faces');
    assert.equal(fascia.length,3,use+': trim along the end and both sides');
    const shown=lookDisplayParts(b.solids,{project:p,built:b});
    const lowParts=shown.parts.filter(x=>x.regionId?.startsWith('low-roof')&&!x.displayOnly);assert.ok(lowParts.length&&lowParts.every(x=>x.lookColor!==undefined),use+': the CLT under it takes the roof colour');
    assert.ok(shown.parts.some(x=>x.lookLayer&&x.id.includes('-roofing-low-')&&x.lookTexture!==undefined),use+': with the roofing material');
    assert.ok(shown.parts.some(x=>x.id.startsWith('look-fascia-low-')),use+': and its trim');
  }
  assert.equal(lookGeometry(q,buildBuilderProject(q,catalog,joints)).roofing.filter(r=>r.lowRoof).length,0,'a balcony has none');
});

test('the low roof steepness is a slider like the other roof controls, applied in one step',async()=>{
  const {sliderSpecs,applySliderPatch,shellValue}=await import('./builder-sliders.mjs');
  const q=lowRoofHouse(),[top]=openTops(q.shell,{wallThickness:4.125}),p=applyBuilderCommand(q,{type:'setShell',shell:setExposedUse(q.shell,top.id,'sloped',{wallThickness:4.125})});
  assert.equal(sliderSpecs(q.shell).some(x=>x.key.startsWith('lowroof:')),false,'none for a balcony');
  const spec=sliderSpecs(p.shell).find(x=>x.key.startsWith('lowroof:'));assert.ok(spec&&spec.min===1&&spec.max===6&&spec.value===3&&spec.unit==='pitch');
  const r=applySliderPatch(p,{[spec.key]:4}).project;assert.equal(shellValue(r.shell,spec.key),4);assert.equal(openTops(r.shell,{wallThickness:4.125})[0].pitch,4);
});
