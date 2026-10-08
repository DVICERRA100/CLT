// Posts where roof lines meet are the owner's to deal with: stand one on a room wall (the wall holds up the roof at that
// point, built as its look: studs or CLT), or move it a short way along the ridge. Stored as project.roofPosts; Undo
// restores it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {validateSolid} from './solid.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor,builderSignature,serializeBuilderProject,parseBuilderProject,validateBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {createSupportContext} from './support-context.mjs';
import {starterProject} from './builder-starters.mjs';
import {roofPostSites,ROOF_POST_SHIFT_MAX_IN} from './hip-framing.mjs';
import {roofFramingCardHTML,roofPostCommand,holdsWords,roofPostWallHTML} from './builder-roof-posts-ui.mjs';
import {autoBuild} from './builder-autobuild.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const run=p=>buildBuilderProject(p,catalog,joints);
const near=(a,b,t=1e-6,m='')=>assert.ok(Math.abs(a-b)<=t,`${m} ${a} != ${b}`);
const hipBox=()=>createBuilderProject({...structuredClone(defaults),roof:'hip',pitch:6,length:360,width:216});
// A box hip roof 360 × 216: the hips meet the ridge at (108,108) and (252,108). A room wall runs under the first.
const withWall=(finish)=>{let p=applyBuilderCommand(hipBox(),{type:'addWall',level:1,a:[108,0],b:[108,216]});const w=getFloor(p,1).walls.find(w=>w.source!=='exterior'&&w.a[0]===108);
  if(finish)p=applyBuilderCommand(p,{type:'setWall',level:1,id:w.id,patch:{finish}});return {p,w};};
const useWall=(p,id,wallId,extra={})=>applyBuilderCommand(p,{type:'setRoofPost',level:p.architecture.floors.length,id,choice:{wallId,...extra}});
const post=(b,id)=>b.solids.parts.find(x=>x.hipRole==='post'&&(x.pieceId??x.id)===id);

test('a house without a choice has no roofPosts and lists where each post may stand',()=>{
  const p=hipBox();assert.equal(p.roofPosts,undefined);
  const sites=roofPostSites(p,catalog);assert.deepEqual(sites.map(s=>s.id),['hip-framing-post-1','hip-framing-post-2']);
  const [a,b]=sites;assert.deepEqual(a.at,[108,108]);assert.deepEqual(a.along,[1,0]);assert.deepEqual(b.along,[-1,0]);assert.equal(a.maxShiftIn,ROOF_POST_SHIFT_MAX_IN);
  assert.deepEqual(a.holds,['ridge','hip','hip']);assert.equal(a.shiftIn,0);assert.equal(a.wallId,null);assert.deepEqual(a.wallsUnder,[]);
  const {p:q,w}=withWall();assert.deepEqual(roofPostSites(q,catalog)[0].wallsUnder,[w.id],'a room wall under the post is offered');
});

test('Use a wall here: the post goes, the wall carries that point as its look, the panels are unchanged, and Undo brings the post back',()=>{
  for(const finish of ['painted','wood']){
    const {p,w}=withWall(finish==='wood'?'wood':null),before=run(p).quantities.timber.hipFraming,q=useWall(p,'hip-framing-post-1',w.id);
    assert.deepEqual(q.roofPosts,[{id:'hip-framing-post-1',wallId:w.id}]);
    const wall=getFloor(q,1).walls.find(x=>x.id===w.id);assert.deepEqual(wall,getFloor(p,1).walls.find(x=>x.id===w.id),'the wall itself is as the owner left it');assert.equal(wall.construction,finish==='wood'?'clt':'framed',finish+' wall built as its look');
    const b=run(q),h=b.quantities.timber.hipFraming;assert.deepEqual(b.quantities.clt,run(p).quantities.clt,'the roof panels do not rest on it: the panel takeoff is unchanged');
    assert.equal(h.postCount,before.postCount-1);assert.equal(post(b,'hip-framing-post-1'),undefined,'the post is gone');assert.ok(post(b,'hip-framing-post-2'),'the other post keeps its id');
    assert.deepEqual(h.wallRests.map(x=>[x.id,x.wallId,x.construction]),[['hip-framing-post-1',w.id,wall.construction]]);
    assert.ok(h.needsDesign.some(x=>finish==='wood'?/CLT room wall/.test(x):/stud wall/.test(x)),'says what carries it, honestly');
    assert.equal(b.quantities.timber.postCount,run(p).quantities.timber.postCount-1,'one post fewer in the takeoff');
  }
  // One Undo step for the wall and the choice together.
  const {p,w}=withWall(),s=createBuilderSession(p,catalog,joints);
  s.command({type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:{wallId:w.id}});
  assert.equal(s.getState().built.quantities.timber.hipFraming.postCount,1);s.undo();
  assert.deepEqual(s.getState().project,p);assert.equal(s.getState().built.quantities.timber.hipFraming.postCount,2);
});

test('moving a post along the ridge: it stands under the ridge there, and the ridge’s size is honestly a placeholder',()=>{
  const p=hipBox(),before=run(p),q=applyBuilderCommand(p,{type:'setRoofPost',level:1,id:'hip-framing-post-2',choice:{shiftIn:24}}),b=run(q),h=b.quantities.timber.hipFraming;
  const moved=post(b,'hip-framing-post-2'),ridge=h.items.find(x=>x.role==='ridge'),ctx=createSupportContext(q.shell);
  near((moved.bounds.x0+moved.bounds.x1)/2,252-24,1e-9,'24″ toward the other peak');near((moved.bounds.y0+moved.bounds.y1)/2,108);
  near(moved.bounds.z1,ctx.heightAtWorld(228,108)-ridge.depthIn,1e-6,'up to the ridge’s underside');near(moved.bounds.z0,0);assert.ok(validateSolid(moved).valid);
  assert.equal(ridge.sizeStatus,'placeholder');assert.equal(ridge.postInsetIn,24);assert.ok(h.needsDesign.some(x=>/reaches past its post/.test(x)));
  assert.equal(h.items.find(x=>x.id==='hip-framing-post-2').shiftIn,24);
  // Everything else is as before: the hips, the ridge solid and the other post.
  const same=b2=>b2.solids.parts.filter(x=>x.hipRole&&(x.pieceId??x.id)!=='hip-framing-post-2').map(x=>x.vertices);assert.deepEqual(same(b),same(before));
  assert.equal(roofPostSites(q,catalog)[1].shiftIn,24);
});

test('a wall across the ridge within reach is offered, and moving onto it lets the wall take over',()=>{
  let p=applyBuilderCommand(hipBox(),{type:'addWall',level:1,a:[132,0],b:[132,216]});const w=getFloor(p,1).walls.find(w=>w.source!=='exterior'&&w.a[0]===132);
  const site=roofPostSites(p,catalog)[0];assert.deepEqual(site.wallsUnder,[]);assert.deepEqual(site.wallsAlong,[{wallId:w.id,shiftIn:24}]);
  const q=useWall(p,'hip-framing-post-1',w.id,{shiftIn:24}),h=run(q).quantities.timber.hipFraming;
  assert.deepEqual(h.wallRests.map(x=>[x.id,x.point]),[['hip-framing-post-1',[132,108]]]);assert.equal(h.items.find(x=>x.role==='ridge').sizeStatus,'placeholder');
});

test('a choice that no longer fits is ignored and the post is back where the lines meet',()=>{
  const {p,w}=withWall(),q=useWall(p,'hip-framing-post-1',w.id),gone=applyBuilderCommand(q,{type:'remove',level:1,id:w.id});
  const h=run(gone).quantities.timber.hipFraming,site=roofPostSites(gone,catalog)[0];
  assert.equal(h.postCount,2);assert.equal(h.wallRests,undefined);assert.equal(site.ignored,true);assert.deepEqual(site.point,[108,108]);
  // An opening in the wall at that point (it is no longer solid there) brings the post back the same way.
  const opened=applyBuilderCommand(q,{type:'setOpenBoundary',level:1,id:w.id,open:true});assert.equal(run(opened).quantities.timber.hipFraming.postCount,2);assert.equal(roofPostSites(opened,catalog)[0].ignored,true);
  // A pyramid has no ridge to move along.
  const pyramid=createBuilderProject({...structuredClone(defaults),roof:'hip',pitch:6,length:240,width:240});
  const r=applyBuilderCommand(pyramid,{type:'setRoofPost',level:1,id:'hip-framing-post',choice:{shiftIn:12}});
  assert.equal(roofPostSites(r,catalog)[0].ignored,true);assert.equal(run(r).quantities.timber.hipFraming.postCount,1);
});

test('the choice is validated, stored canonically and survives a save; null puts the post back',()=>{
  const {p,w}=withWall(),bad=c=>assert.throws(()=>applyBuilderCommand(p,{type:'setRoofPost',level:1,...c}));
  bad({id:'hip-framing-hip-1',choice:{shiftIn:12}});bad({id:'hip-framing-post-1',choice:{shiftIn:3}});bad({id:'hip-framing-post-1',choice:{shiftIn:48}});
  bad({id:'hip-framing-post-1',choice:{}});bad({id:'hip-framing-post-1',choice:{color:'red'}});
  bad({id:'hip-framing-post-1',choice:{wallId:getFloor(p,1).walls.find(x=>x.source==='exterior').id}});bad({id:'hip-framing-post-1',choice:{wallId:'wall-999'}});
  assert.throws(()=>applyBuilderCommand(p,{type:'setRoofPost',level:2,id:'hip-framing-post-1',choice:{shiftIn:12}}));
  let q=applyBuilderCommand(p,{type:'setRoofPost',level:1,id:'hip-framing-post-2',choice:{shiftIn:12}});q=applyBuilderCommand(q,{type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:{shiftIn:18}});
  assert.deepEqual(q.roofPosts.map(x=>x.id),['hip-framing-post-1','hip-framing-post-2'],'sorted by post id');
  assert.deepEqual(parseBuilderProject(serializeBuilderProject(q)),q,'survives a save');assert.notEqual(builderSignature(q),builderSignature(p));
  const back=applyBuilderCommand(applyBuilderCommand(q,{type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:null}),{type:'setRoofPost',level:1,id:'hip-framing-post-2',choice:null});
  assert.equal(back.roofPosts,undefined);assert.equal(builderSignature(back),builderSignature(p));
  const unsorted=structuredClone(q);unsorted.roofPosts.reverse();assert.throws(()=>validateBuilderProject(unsorted));
});

test('compound roofs: a post where lines meet takes the same choices; houses without a choice build as before',()=>{
  const s={...starterProject('ranch').shell,roof:'hip',pitch:6},p=createBuilderProject(s),sites=roofPostSites(p,catalog),b=run(p),h=b.quantities.timber.hipFraming;
  assert.deepEqual(sites.map(x=>x.id),h.items.filter(x=>x.role==='post'&&x.at==='meeting').map(x=>x.id),'one site per post');
  const movable=sites.find(x=>x.along&&x.maxShiftIn>=6);assert.ok(movable,'a post at the end of a ridge can move along it');
  const q=applyBuilderCommand(p,{type:'setRoofPost',level:1,id:movable.id,choice:{shiftIn:6}}),h2=run(q).quantities.timber.hipFraming,moved=run(q).solids.parts.find(x=>(x.pieceId??x.id)===movable.id);
  near((moved.bounds.x0+moved.bounds.x1)/2,movable.at[0]+movable.along[0]*6,1e-6);near((moved.bounds.y0+moved.bounds.y1)/2,movable.at[1]+movable.along[1]*6,1e-6);
  assert.equal(h2.postCount,h.postCount);assert.ok(h2.items.some(x=>x.role==='ridge'&&x.sizeStatus==='placeholder'&&x.postInsetIn===6));
  const c=createSupportContext(q.shell).compoundRoof;for(const v of moved.vertices)assert.ok(v[2]<=c.heightAt(v[0],v[1])+1e-6,'under the roof');
  assert.deepEqual(run(createBuilderProject(s)).quantities.timber.hipFraming,h,'no choice, same framing');
});

test('the post card says what it holds up in words, offers the wall only when one is there, and its commands are one step each',()=>{
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),dim=n=>Math.round(n)+'in',words=html=>html.replace(/<[^>]*>/g,' ');
  assert.equal(holdsWords(['ridge','hip','hip']),'the ridge and two hips');assert.equal(holdsWords(['valley','ridge','hip']),'the ridge, a hip and a valley');
  const card=p=>{const b=run(p),part=b.model.supports.members.find(m=>m.id==='hip-framing-post-1');return roofFramingCardHTML({part,project:p,built:b,catalog,dim,esc});};
  const bare=card(hipBox());assert.match(words(bare),/Roof post/);assert.match(words(bare),/Holds up the ridge and two hips where they meet/);assert.match(bare,/data-roof-post="wall" aria-pressed="false" disabled/);
  assert.match(bare,/data-roof-post-shift="hip-framing-post-1" min="0" max="36"/);assert.doesNotMatch(words(bare),/hip-framing|wall-\d|undefined|NaN|null/);
  const {p,w}=withWall(),offered=card(p);assert.doesNotMatch(offered,/data-roof-post="wall"[^>]*disabled/);assert.match(words(offered),/standing in Room 1\. .*The Room 1 \/ Room 2 wall runs under it: pick Wall/s);
  assert.deepEqual(roofPostCommand(p,catalog,'hip-framing-post-1','wall').command,{type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:{wallId:w.id}});
  assert.deepEqual(roofPostCommand(p,catalog,'hip-framing-post-1','24').command,{type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:{shiftIn:24}});
  assert.equal(roofPostCommand(p,catalog,'hip-framing-post-1','3'),null,'under 6″ at the peak is no change');
  const q=applyBuilderCommand(p,roofPostCommand(p,catalog,'hip-framing-post-1','wall').command);
  assert.match(words(roofPostWallHTML({wall:getFloor(q,1).walls.find(x=>x.id===w.id),kind:'wall',project:q,catalog,esc})),/Also holds up the roof where its lines meet/);
  assert.deepEqual(roofPostCommand(q,catalog,'hip-framing-post-1','reset').command,{type:'setRoofPost',level:1,id:'hip-framing-post-1',choice:null});
  // A valley's card says what it hangs from.
  const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url))),L=autoBuild(createBuilderProject({...starterProject('ranch').shell,roof:'gable',pitch:6}),catalog,joints,spans);
  const v=L.built.model.supports.members.find(m=>m.hipRole==='valley');
  assert.match(words(roofFramingCardHTML({part:v,project:L.project,built:L.built,catalog,dim,esc})),/Valley beam[\s\S]*ridge beam it hangs from/);
});
